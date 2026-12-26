import { timeOf } from './day.js';
import { liveSets, restAfter, type EntryWithSets, type Feel } from './log.js';
import { PACE_LABELS } from './log-text.js';

/** The log as a table for Excel: in Romanian it reads `;` between fields and a decimal comma. */

const HEADER = [
	'Zi',
	'Ora',
	'Exercițiu',
	'Set',
	'Repetări',
	'To failure',
	'Greutate (kg)',
	'Bara inclusă',
	'Durată (s)',
	'Ritm',
	'Pauză (s)',
	'Cum a fost',
	'Notă'
];

const FEELS: Record<Feel, string> = { easy: 'ușor', right: 'potrivit', hard: 'prea greu' };

const yesNo = (value: boolean) => (value ? 'da' : 'nu');
const seconds = (ms: number | null) => (ms === null ? '' : String(Math.round(ms / 1000)));

/** What was typed by hand: a formula would run when the file is opened. */
const typed = (text: string) => (/^[=+\-@\t\r]/.test(text) ? `'${text}` : text);

const field = (text: string) => (/[;"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);

function rows(entry: EntryWithSets, tz: string): string[][] {
	const sets = liveSets(entry.sets);
	return sets.map((set, index) => [
		entry.day,
		set.startedAt === null ? '' : timeOf(set.startedAt, tz),
		typed(entry.exerciseName),
		String(index + 1),
		set.reps === null ? '' : String(set.reps),
		yesNo(set.toFailure),
		set.weightG === null ? '' : String(set.weightG / 1000).replace('.', ','),
		set.weightG === null ? '' : yesNo(entry.barCounted),
		seconds(set.durationMs),
		set.pace === null ? '' : PACE_LABELS[set.pace],
		seconds(restAfter(sets, index)),
		entry.feel === null ? '' : FEELS[entry.feel],
		typed(entry.note)
	]);
}

/** One line per set, in time order. The mark at the start tells Excel that it is UTF-8. */
export function exportCsv(entries: EntryWithSets[], tz: string): string {
	const table = entries
		.toSorted((a, b) => a.startedAt - b.startedAt || a.createdAt - b.createdAt)
		.flatMap((entry) => rows(entry, tz));
	return `\uFEFF${[HEADER, ...table].map((row) => `${row.map(field).join(';')}\r\n`).join('')}`;
}
