import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { fail, isCommand, loadEnv, typedPath } from './env.mjs';

/**
 * Brings the old log, a table in a Markdown file, into the app that runs. It only adds what
 * is missing: what was corrected or deleted in the app stays so.
 *
 * @typedef {{ reps?: number; toFailure?: boolean; durationMs?: number; weightG?: number }} ImportedSet
 * @typedef {{ id: string; name: string; logType: string }} KnownExercise
 * @typedef {{
 *   line: number; day: string; exerciseId: string;
 *   nth: number;
 *   sets: ImportedSet[]; note: string;
 * }} Row `nth`: which one of this exercise on this day, from 1; unreadable rows count too.
 * @typedef {{ line: number; text: string; reason: string }} Problem
 */

const COLUMNS = ['date', 'exercise', 'sets x reps or time', 'weight', 'notes'];
const MAX_SETS = 50;
const MAX_REPS = 100;
const MAX_DURATION_S = 12 * 60 * 60;
const MAX_WEIGHT_G = 500_000;
const MAX_NOTE = 500;

/** A sentence about one row. */
class Unclear extends Error {}

/** @param {string} line */
function cellsOf(line) {
	const trimmed = line.trim();
	if (!trimmed.startsWith('|')) return null;
	const cells = trimmed
		.slice(1)
		.split(/(?<!\\)\|/)
		.map((cell) => cell.trim().replaceAll('\\|', '|'));
	if (cells.at(-1) === '') cells.pop();
	return cells;
}

/** @param {string} text */
const plain = (text) => text.toLowerCase().replaceAll('×', 'x').replace(/\s+/g, ' ').trim();

/** Without what people write in several ways. @param {string} name */
const nameKey = (name) =>
	name
		.toLowerCase()
		.normalize('NFD')
		.replace(/[^a-z0-9]/g, '')
		.replace(/s$/, '');

/** @param {string} text @param {string} today */
function readDay(text, today) {
	const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
	const dotted = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text);
	const [year, month, date] = iso ? iso.slice(1) : dotted ? dotted.slice(1).reverse() : [];
	const day = `${year}-${month?.padStart(2, '0')}-${date?.padStart(2, '0')}`;
	const time = Date.parse(`${day}T00:00:00Z`);
	if (!year || Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== day) {
		throw new Unclear(`Nu înțeleg ziua „${text}”. Scrie-o așa: 2026-12-25.`);
	}
	if (day > today) throw new Unclear(`Ziua ${day} e în viitor.`);
	return day;
}

/** @param {string} text @returns {number | null} in seconds */
function readDuration(text) {
	const clock = /^(?:(\d+):)?(\d{1,3}):([0-5]\d)(?: ?min)?$/.exec(text);
	if (clock) return Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
	const one = /^(\d+) ?(s|sec|secunde|min|minute)$/.exec(text);
	return one ? Number(one[1]) * (one[2].startsWith('s') ? 1 : 60) : null;
}

/** @param {string} text @returns {ImportedSet | null} */
function readAmount(text) {
	const failure = /^to failure(?: ?\((\d+)\))?$/.exec(text);
	if (failure) {
		return { ...(failure[1] ? { reps: Number(failure[1]) } : {}), toFailure: true };
	}
	const reps = /^(\d+)(?: ?(?:reps?|repetări|repetari))?$/.exec(text);
	if (reps) return { reps: Number(reps[1]) };
	const seconds = readDuration(text);
	return seconds === null ? null : { durationMs: seconds * 1000 };
}

/** @param {string} text @param {boolean} timed @returns {ImportedSet[]} */
function readSets(text, timed) {
	const unclear = () => new Unclear(`Nu înțeleg seturile „${text}”.`);
	// One set means both sides in the app too, so this says nothing more.
	const whole = plain(text).replace(/ ?(?:\/ ?side|(?:each|per) side|pe (?:fiecare )?parte)$/, '');
	const sets = whole.split(/[,;]/).flatMap((part) => {
		const [, count = '1', amount] = /^(?:(\d+) ?x ?)?(.+)$/.exec(part.trim()) ?? [];
		const set = amount ? readAmount(amount) : null;
		const { reps = 1, durationMs = 1 } = set ?? {};
		const isPossible =
			reps >= 1 && reps <= MAX_REPS && durationMs >= 1 && durationMs <= MAX_DURATION_S * 1000;
		if (!set || !isPossible || Number(count) < 1 || Number(count) > MAX_SETS) throw unclear();
		return Array.from({ length: Number(count) }, () => ({ ...set }));
	});
	if (sets.length > MAX_SETS) throw unclear();
	if (sets.some((set) => (set.durationMs !== undefined) !== timed)) {
		throw new Unclear(
			timed
				? `Exercițiul se face pe timp, dar scrie „${text}”.`
				: `Exercițiul se face pe repetări, dar scrie „${text}”.`
		);
	}
	return sets;
}

const NO_WEIGHT = new Set(['', '-', '–', '—', 'bw']);

/** "2 x 10 kg" are two dumbbells, and the app keeps the weight of one. @param {string} text */
function readWeight(text) {
	const whole = plain(text);
	if (NO_WEIGHT.has(whole)) return null;
	const [, kg] = /^(?:2 ?x ?)?(\d+(?:[.,]\d{1,2})?) ?(?:kg)?$/.exec(whole) ?? [];
	const weightG = kg ? Math.round(Number(kg.replace(',', '.')) * 1000) : NaN;
	if (!(weightG <= MAX_WEIGHT_G)) throw new Unclear(`Nu înțeleg greutatea „${text}”.`);
	return weightG;
}

/** How alike two names are, from 0 to 1, by their pairs of letters. @param {string} a @param {string} b */
function likeness(a, b) {
	/** @param {string} text */
	const pairs = (text) =>
		new Set(Array.from(text.slice(1), (letter, index) => text[index] + letter));
	const [one, other] = [pairs(a), pairs(b)];
	const common = [...one].filter((pair) => other.has(pair)).length;
	return (2 * common) / (one.size + other.size || 1);
}

const NEAR = 0.4;

/**
 * @param {KnownExercise[]} exercises
 * @param {Record<string, string>} map
 * @returns {(name: string) => KnownExercise}
 */
function finder(exercises, map) {
	const byId = new Map(exercises.map((exercise) => [exercise.id, exercise]));
	const settled = new Map(
		Object.entries(map).map(([name, id]) => {
			const exercise = byId.get(id);
			if (!exercise) throw new Error(`Nu există un exercițiu cu id-ul „${id}”, din --map.`);
			return [nameKey(name), exercise];
		})
	);
	return (text) => {
		const key = nameKey(text);
		const chosen = settled.get(key);
		if (chosen) return chosen;
		// Names first: „Push-up” is one exercise and the id `pushup` another.
		const named = exercises.filter(({ name }) => nameKey(name) === key);
		const found = named.length ? named : exercises.filter(({ id }) => nameKey(id) === key);
		if (key && found.length === 1) return found[0];
		const near = exercises
			.map((exercise) => ({
				...exercise,
				score: Math.max(likeness(key, nameKey(exercise.name)), likeness(key, nameKey(exercise.id)))
			}))
			.filter(({ score }) => score >= NEAR)
			.sort((a, b) => b.score - a.score)
			.slice(0, 3)
			.map(({ id, name }) => `${name} (${id})`);
		throw new Unclear(
			`Nu cunosc exercițiul „${text}”.${near.length ? ` Poate: ${near.join(', ')}.` : ''}`
		);
	};
}

/** @param {string | undefined} text */
const isLine = (text) => cellsOf(text ?? '')?.every((cell) => /^:?-+:?$/.test(cell)) ?? false;

/**
 * The rows of the log's table; any other text or table is passed over. Throws only for a
 * wrong `map`.
 * @param {string} text
 * @param {KnownExercise[]} exercises
 * @param {{ today: string; map: Record<string, string> }} options
 * @returns {{ rows: Row[]; problems: Problem[] }}
 */
export function parseLog(text, exercises, { today, map }) {
	const find = finder(exercises, map);
	/** @type {Row[]} */
	const rows = [];
	/** @type {Problem[]} */
	const problems = [];
	/** @type {Map<string, number>} */
	const counts = new Map();
	const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
	/** @type {number[] | null} */
	let places = null;

	for (const [index, line] of lines.entries()) {
		const cells = cellsOf(line);
		if (!cells) {
			places = null;
			continue;
		}
		if (!places) {
			const names = cells.map(plain);
			const found = COLUMNS.map((column) => names.indexOf(column));
			if (!found.includes(-1) && isLine(lines[index + 1])) places = found;
			continue;
		}
		if (isLine(line)) continue;
		const [date, name, sets, weight, note] = places.map((place) => cells[place] ?? '');
		try {
			const day = readDay(date, today);
			const { id, logType } = find(name);
			const key = `${day} ${id}`;
			// Before anything else can go wrong, so that a repaired row doesn't renumber the others.
			const nth = (counts.get(key) ?? 0) + 1;
			counts.set(key, nth);
			const read = readSets(sets, ['time', 'weight_time', 'walk'].includes(logType));
			const hasWeight = logType === 'weight_reps' || logType === 'weight_time';
			const weightG = hasWeight ? readWeight(weight) : null;
			const extra = hasWeight || NO_WEIGHT.has(plain(weight)) ? '' : `Greutate: ${weight}`;
			const whole = [extra ? note.replace(/\.$/, '') : note, extra].filter(Boolean).join('. ');
			if (whole.length > MAX_NOTE) {
				throw new Unclear(`Nota are peste ${MAX_NOTE} de caractere. Scurteaz-o.`);
			}
			rows.push({
				line: index + 1,
				day,
				exerciseId: id,
				nth,
				sets: read.map((set) => (weightG === null ? set : { ...set, weightG })),
				note: whole
			});
		} catch (error) {
			if (!(error instanceof Unclear)) throw error;
			problems.push({ line: index + 1, text: line.trim(), reason: error.message });
		}
	}
	return { rows, problems };
}

/** The same for the same parts, so that a second run finds what the first one added. */
export function importId(/** @type {(string | number)[]} */ ...parts) {
	const hex = createHash('sha256')
		.update(['homegym', ...parts].join('\n'))
		.digest('hex');
	// Version 8 is for ids of one's own making.
	const variant = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
	const groups = [hex.slice(0, 8), hex.slice(8, 12), `8${hex.slice(13, 16)}`];
	return [...groups, variant + hex.slice(17, 20), hex.slice(20, 32)].join('-');
}

const TEN = 10 * 60 * 60_000;
const MINUTE = 60_000;

/** @param {string} tz @returns {(ms: number) => string} */
function dayIn(tz) {
	// The Swedes write dates as the app keeps them.
	const format = new Intl.DateTimeFormat('sv', { timeZone: tz });
	return (ms) => format.format(ms);
}

/** "2 × 10 cu 40 kg, to failure (15)" @param {ImportedSet[]} sets */
function setsText(sets) {
	/** @type {{ text: string; count: number }[]} */
	const groups = [];
	for (const { reps, toFailure, durationMs, weightG } of sets) {
		const amount =
			durationMs !== undefined
				? `${durationMs / 1000} s`
				: toFailure
					? `to failure${reps === undefined ? '' : ` (${reps})`}`
					: String(reps);
		const kg = weightG === undefined ? '' : ` cu ${String(weightG / 1000).replace('.', ',')} kg`;
		const last = groups.at(-1);
		if (last?.text === amount + kg) last.count += 1;
		else groups.push({ text: amount + kg, count: 1 });
	}
	return groups.map(({ text, count }) => `${count} × ${text}`).join(', ');
}

/**
 * @typedef {{ id: string; deletedAt: number | null }} Stored
 * @typedef {{
 *   entry: { sets: { id: string }[] } | null;
 *   exercise: { name: string; logType: string; load: string };
 *   barCounted: boolean;
 * }} LogPage
 */

/** @param {string} url */
function connect(url) {
	/** @param {string} path @param {string} [method] @param {object} [body] */
	const call = (path, method = 'GET', body) =>
		fetch(url + path, {
			method,
			headers: { 'content-type': 'application/json', origin: url },
			signal: AbortSignal.timeout(30_000),
			...(body ? { body: JSON.stringify(body) } : {})
		});
	/** @param {Response} response */
	const json = async (response) => {
		/** @type {unknown} */
		const value = await response.json().catch(() => null);
		if (response.ok && value) return value;
		const { error } = /** @type {{ error?: string }} */ (value ?? {});
		throw new Error(error ?? `Aplicația a răspuns cu eroarea ${response.status}.`);
	};
	return {
		state: async () => {
			try {
				return /** @type {{ serverNow: number; tz: string }} */ (
					await json(await call('/api/state'))
				);
			} catch (cause) {
				throw new Error('Pornește întâi aplicația.', { cause });
			}
		},
		backUp: async () => {
			try {
				await json(await call('/api/backup', 'POST', {}));
			} catch (cause) {
				throw new Error('Nu am putut face întâi o copie, așa că nu am scris nimic.', { cause });
			}
		},
		/** Null for an entry that was deleted. @param {string} id @param {string} exerciseId */
		entry: async (id, exerciseId) => {
			const response = await call(`/api/log/${id}?exercise=${exerciseId}`);
			return response.status === 404 ? null : /** @type {LogPage} */ (await json(response));
		},
		/** @param {'entries' | 'sets'} kind @param {string} id @param {object} changes */
		write: async (kind, id, changes) =>
			/** @type {Stored} */ (await json(await call(`/api/${kind}/${id}`, 'PATCH', changes)))
	};
}

/** @param {string} name @returns {Record<string, { name: string; logType: string }>} */
function readData(name) {
	/** @type {unknown} */
	const data = JSON.parse(readFileSync(join('data', name), 'utf8'));
	return /** @type {Record<string, { name: string; logType: string }>} */ (data);
}

/** @param {string[]} pairs */
function readMap(pairs) {
	return Object.fromEntries(
		pairs.map((pair) => {
			const at = pair.lastIndexOf('=');
			if (at < 1) throw new Error('Scrie --map așa: --map "Numele din jurnal=id"');
			return [pair.slice(0, at), pair.slice(at + 1).trim()];
		})
	);
}

async function main() {
	const { address } = loadEnv();
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: { write: { type: 'boolean' }, map: { type: 'string', multiple: true } }
	});
	const [file] = positionals;
	if (!file) throw new Error('Spune și fișierul: npm run import-log -- <jurnal.md>');

	const app = connect(address);
	const { serverNow, tz } = await app.state();
	const dayOf = dayIn(tz);

	const [base, known] = [readData('exercises.base.json'), readData('exercises.app.json')];
	const exercises = Object.entries(known).flatMap(([id, { logType }]) =>
		base[id] ? [{ id, name: base[id].name, logType }] : []
	);
	const { rows, problems } = parseLog(readFileSync(typedPath(file), 'utf8'), exercises, {
		today: dayOf(serverNow),
		map: readMap(values.map ?? [])
	});

	for (const { line, text, reason } of problems) {
		console.log(`Rândul ${line}: ${reason}\n    ${text}`);
	}
	if (rows.length === 0) throw new Error('Nu am găsit niciun rând de adăugat.');

	/** How many rows of each day came before, and how many there are. */
	const ofDay = Map.groupBy(rows, ({ day }) => day);
	let isBackedUp = false;
	let addedSets = 0;
	let addedEntries = 0;
	for (const row of rows) {
		const { line, day, exerciseId, nth, sets, note } = row;
		const entryId = importId(day, exerciseId, nth);
		const page = await app.entry(entryId, exerciseId);
		const title = `${day}  ${base[exerciseId].name}: ${setsText(sets)}${note ? `. ${note}` : ''}`;
		if (!page) {
			console.log(`  ${title} (șters în aplicație)`);
			continue;
		}
		const ids = sets.map((_, index) => importId(day, exerciseId, nth, index + 1));
		const there = new Set(page.entry?.sets.map(({ id }) => id));
		const missing = ids.flatMap((id, index) => (there.has(id) ? [] : [{ id, index }]));
		if (missing.length === 0) continue;
		if (!values.write) {
			const some = `lipsesc ${missing.length}, dacă nu le-ai șters în aplicație`;
			console.log(`+ ${title}${page.entry ? ` (${some})` : ''}`);
			addedSets += missing.length;
			continue;
		}
		if (!isBackedUp) {
			await app.backUp();
			isBackedUp = true;
		}

		const sameDay = ofDay.get(day) ?? [];
		const place = sameDay.indexOf(row);
		const planned = Date.parse(`${day}T00:00:00Z`) + TEN + place * MINUTE;
		// Of today, maybe still ahead: then a second apart, up to now.
		const latest = serverNow - (sameDay.length - place) * 1000;
		const early = Math.min(planned, latest);
		const startedAt = dayOf(early) === day ? early : serverNow;
		try {
			if (!page.entry) {
				const { name, logType, load } = page.exercise;
				await app.write('entries', entryId, {
					at: serverNow,
					exerciseId,
					exerciseName: name,
					logType,
					load,
					barCounted: page.barCounted,
					startedAt,
					// With the first write, so that it never becomes the one that is open.
					finishedAt: startedAt + sets.length,
					createdAt: startedAt,
					...(note ? { note } : {})
				});
			}
			let added = 0;
			for (const { id, index } of missing) {
				const { deletedAt } = await app.write('sets', id, {
					at: serverNow,
					entryId,
					createdAt: startedAt + index,
					...sets[index]
				});
				if (deletedAt === null) added += 1;
			}
			addedSets += added;
			if (added === 0) continue;
			if (!page.entry) addedEntries += 1;
			console.log(`+ ${title}${page.entry ? ` (adăugate acum: ${added})` : ''}`);
		} catch (cause) {
			const why = cause instanceof Error ? cause.message : '';
			throw new Error(
				`M-am oprit la rândul ${line}. ${why} Rulează din nou aceeași comandă: continuă de aici.`,
				{ cause }
			);
		}
	}

	if (problems.length) console.log(`Rânduri neclare, lăsate deoparte: ${problems.length}.`);
	if (addedSets === 0) console.log('Nimic nou de adăugat.');
	else if (values.write) {
		console.log(`Am scris în jurnal. Seturi: ${addedSets}, exerciții noi: ${addedEntries}.`);
	} else {
		console.log(
			`Seturi de adăugat: ${addedSets}. Ca să le scriu, rulează la fel, cu --write la sfârșit.`
		);
	}
}

if (isCommand(import.meta.url)) await main().catch(fail);
