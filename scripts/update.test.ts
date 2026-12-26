import { execFileSync } from 'node:child_process';
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	utimesSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { openDatabase } from '../src/lib/server/db/migrate.js';
import { buildBeside, recoverBuild, repositoryOf, takeCode, update } from './update.mjs';

let dir: string;
let root: string;
let dataDir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'homegym-update-'));
	// Real paths have spaces.
	root = join(dir, 'My Gym');
	dataDir = join(root, 'data-local');
	mkdirSync(root);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const BASE = `CREATE TABLE settings (key TEXT, value TEXT);
	CREATE TABLE entries (id TEXT, day TEXT, deleted_at INTEGER);
	CREATE TABLE sets (id TEXT, entry_id TEXT, deleted_at INTEGER);
	INSERT INTO entries VALUES ('e', '2026-12-25', NULL)`;
const migrations = (count: number) => [
	BASE,
	...Array.from({ length: count - 1 }, (_, index) => `CREATE TABLE more${index} (a)`)
];

const db = () => join(dataDir, 'homegym.db');
const backup = (name: string) => join(dataDir, 'backups', name);
function log(id: string, file = db()): void {
	const open = new DatabaseSync(file);
	open.prepare(`INSERT INTO sets VALUES (?, 'e', NULL)`).run(id);
	open.close();
}
function look(file = db()): { schema: unknown; sets: string } {
	const open = new DatabaseSync(file, { readOnly: true });
	try {
		return {
			schema: open.prepare('PRAGMA user_version').get()!.user_version,
			sets: open
				.prepare('SELECT id FROM sets ORDER BY id')
				.all()
				.map(({ id }) => id)
				.join()
		};
	} finally {
		open.close();
	}
}
function build(text: string, folder = 'build'): void {
	mkdirSync(join(root, folder, 'server'), { recursive: true });
	writeFileSync(join(root, folder, 'index.js'), text);
	writeFileSync(join(root, folder, 'server', 'page.js'), `${text} page`);
}
const built = (folder = 'build') => [
	readFileSync(join(root, folder, 'index.js'), 'utf8'),
	readFileSync(join(root, folder, 'server', 'page.js'), 'utf8'),
	readdirSync(join(root, folder), { recursive: true }).length
];
const marker = () => existsSync(join(root, '.updating'));

const FAILED = 'Actualizarea nu a reușit. Am pus la loc versiunea dinainte.';

type Options = Parameters<typeof update>[0];
/** Steps that only write files, and say when they ran. */
function steps(more: Partial<Options> = {}) {
	const did: string[] = [];
	const said: string[] = [];
	let code = 'old';
	const step =
		<A extends unknown[], R>(
			name: string,
			instead: ((...given: A) => R) | undefined,
			own: (...given: A) => R
		) =>
		(...given: A): R => {
			did.push(name);
			return (instead ?? own)(...given);
		};
	const options: Options = {
		root,
		dataDir,
		code: {
			apply: step('apply', undefined, () => void (code = 'new')),
			undo: step('undo', undefined, () => void (code = 'old'))
		},
		run: (name) => {
			did.push(name);
			if (more.run) return more.run(name);
			if (name === 'build') build('new');
		},
		stop: step('stop', more.stop, () => Promise.resolve()),
		hold: step('hold', more.hold, () =>
			Promise.resolve(() => {
				did.push('release');
				return Promise.resolve();
			})
		),
		start: step('start', more.start, () => Promise.resolve()),
		healthy: step('healthy', more.healthy, () => Promise.resolve(true)),
		say: (text) => void said.push(text),
		...('code' in more ? { code: more.code! } : {})
	};
	return { did, said, code: () => code, go: () => update(options) };
}

beforeEach(() => {
	openDatabase(dataDir, migrations(2)).close();
	log('a');
	build('old');
});

describe('all well', () => {
	test('in order, with the last sets in the copy', async () => {
		build('older', 'build-old');
		writeFileSync(join(root, 'build-old', 'left.js'), 'left');
		const seen: Record<string, unknown> = {};
		const { did, said, code, go } = steps({
			stop: () => {
				seen.first = look(backup('before-update.db')).sets;
				log('b');
				return Promise.resolve();
			},
			run: (name) => {
				seen[name] = [marker(), existsSync(join(root, 'build')), built('build-old')];
				if (name === 'install') seen.second = look(backup('before-update.db')).sets;
				else build('new');
			},
			start: () => {
				seen.start = marker();
				return Promise.resolve();
			}
		});
		expect(await go()).toBe(true);
		expect(did).toEqual([
			'stop',
			'hold',
			'apply',
			'install',
			'build',
			'release',
			'start',
			'healthy'
		]);
		expect(seen).toEqual({
			first: 'a',
			second: 'a,b',
			install: [true, false, ['old', 'old page', 3]],
			build: [true, false, ['old', 'old page', 3]],
			start: false
		});
		expect(built()).toEqual(['new', 'new page', 3]);
		expect(existsSync(join(root, 'build-old'))).toBe(false);
		expect(look().sets).toBe('a,b');
		expect(code()).toBe('new');
		expect(said.join()).not.toContain('nu a reușit');
	});

	test('without new code, a build or a log', async () => {
		rmSync(dataDir, { recursive: true });
		rmSync(join(root, 'build'), { recursive: true });
		const { did, go } = steps({ code: null });
		expect(await go()).toBe(true);
		expect(did).toEqual(['stop', 'hold', 'install', 'build', 'release', 'start', 'healthy']);
		expect(built()[0]).toBe('new');
		expect(existsSync(db())).toBe(false);
	});
});

describe('back to the version before', () => {
	const no = () => {
		throw new Error('boom');
	};
	test.each<[string, Partial<Options>, string[]]>([
		[
			'install fails',
			{ run: no },
			['stop', 'hold', 'apply', 'install', 'undo', 'release', 'start']
		],
		[
			'build fails half way',
			{
				run: (name) => {
					if (name !== 'build') return;
					mkdirSync(join(root, 'build'));
					writeFileSync(join(root, 'build', 'half.js'), '');
					no();
				}
			},
			['stop', 'hold', 'apply', 'install', 'build', 'undo', 'release', 'start']
		],
		[
			'never healthy',
			{ healthy: () => Promise.resolve(false) },
			[
				...['stop', 'hold', 'apply', 'install', 'build', 'release', 'start', 'healthy'],
				...['stop', 'hold', 'undo', 'release', 'start']
			]
		]
	])('%s', async (_, more, order) => {
		const before = built();
		const { did, said, code, go } = steps(more);
		expect(await go()).toBe(false);
		expect(did).toEqual(order);
		expect(built()).toEqual(before);
		expect(code()).toBe('old');
		expect(marker()).toBe(false);
		expect(said.at(-1)).toBe(FAILED);
		expect(look()).toEqual({ schema: 2, sets: 'a' });
		expect(readdirSync(join(dataDir, 'backups'))).toEqual(['before-update.db']);
	});

	test('it can not be started at all', async () => {
		let starts = 0;
		const { go } = steps({
			start: () => (++starts === 1 ? Promise.reject(new Error('boom')) : Promise.resolve())
		});
		expect(await go()).toBe(false);
		expect(starts).toBe(2);
		expect(built()[0]).toBe('old');
	});

	test('the code does not go in', async () => {
		const code = { apply: no, undo: () => {} };
		const { did, go } = steps({ code });
		expect(await go()).toBe(false);
		expect(did).toEqual(['stop', 'hold', 'release', 'start']);
		expect(built()[0]).toBe('old');
	});

	test('sets logged meanwhile stay when the schema is the same', async () => {
		const { go } = steps({
			healthy: () => {
				log('b');
				return Promise.resolve(false);
			}
		});
		expect(await go()).toBe(false);
		expect(look()).toEqual({ schema: 2, sets: 'a,b' });
	});

	test('a raised schema goes back too, before the build does', async () => {
		let buildThen: unknown;
		const { said, go } = steps({
			healthy: () => {
				openDatabase(dataDir, migrations(4)).close();
				log('b');
				return Promise.resolve(false);
			},
			// By this one the database is back already.
			code: { apply: () => {}, undo: () => void (buildThen = [look().schema, built()[0]]) }
		});
		expect(await go()).toBe(false);
		expect(buildThen).toEqual([2, 'old']);
		expect(look()).toEqual({ schema: 2, sets: 'a' });
		const saved = readdirSync(join(dataDir, 'backups')).find((name) =>
			name.startsWith('before-restore-')
		)!;
		expect(look(backup(saved))).toEqual({ schema: 4, sets: 'a,b' });
		expect(said.join('\n')).toContain(saved);
		expect(said.at(-1)).toBe(FAILED);
	});

	test('but never to a copy from another time', async () => {
		const { said, go } = steps({
			healthy: () => {
				openDatabase(dataDir, migrations(4)).close();
				log('b');
				const old = new Date(Date.now() - 60 * 60_000);
				utimesSync(backup('before-v3.db'), old, old);
				return Promise.resolve(false);
			}
		});
		expect(await go()).toBe(false);
		expect(look()).toEqual({ schema: 4, sets: 'a,b' });
		expect(built()[0]).toBe('old');
		const sentence = said.find((text) => text.includes(db()))!;
		expect(sentence).toContain(backup('before-v3.db'));
	});
});

describe('cut off', () => {
	const start = (files: Record<string, string | null>) => {
		rmSync(join(root, 'build'), { recursive: true });
		for (const [folder, text] of Object.entries(files)) if (text !== null) build(text, folder);
		writeFileSync(join(root, '.updating'), '');
	};
	test.each<[string, Record<string, string | null>, string]>([
		['the build missing', { 'build-old': 'old' }, 'old'],
		['the build half written', { build: 'half', 'build-old': 'old' }, 'old'],
		['before the move', { build: 'old' }, 'old']
	])('%s', async (_, files, expected) => {
		start(files);
		recoverBuild(root);
		expect(built()[0]).toBe(expected);
		expect(marker()).toBe(false);
		expect(existsSync(join(root, 'build-old'))).toBe(false);
		recoverBuild(root);
		expect(built()[0]).toBe(expected);

		start(files);
		const { did, go } = steps({
			run: (name) => {
				if (name === 'install') expect(built('build-old')[0]).toBe(expected);
				else build('new');
			}
		});
		expect(await go()).toBe(true);
		expect(did.slice(0, 3)).toEqual(['hold', 'release', 'stop']);
	});

	test('without the mark nothing moves', () => {
		build('new');
		build('old', 'build-old');
		recoverBuild(root);
		expect([built()[0], built('build-old')[0]]).toEqual(['new', 'old']);
	});

	test('the half build of an update that goes on is left alone', async () => {
		start({ build: 'half', 'build-old': 'old' });
		const { go } = steps({ hold: () => Promise.reject(new Error('Se face deja o actualizare.')) });
		await expect(go()).rejects.toThrow('Se face deja o actualizare.');
		expect(built()[0]).toBe('half');
		expect(marker()).toBe(true);
	});
});

describe('nothing is changed', () => {
	const unchanged = (code: string) => {
		expect(built()).toEqual(['old', 'old page', 3]);
		expect(existsSync(join(root, 'build-old'))).toBe(false);
		expect(marker()).toBe(false);
		expect(code).toBe('old');
		expect(look()).toMatchObject({ schema: 2 });
	};

	test('the first backup fails', async () => {
		writeFileSync(join(dataDir, 'backups'), 'a file, not a folder');
		const { did, code, go } = steps();
		await expect(go()).rejects.toThrow();
		expect(did).toEqual([]);
		unchanged(code());
	});

	test('the stop fails', async () => {
		const { did, code, go } = steps({ stop: () => Promise.reject(new Error('nu răspunde')) });
		await expect(go()).rejects.toThrow('nu răspunde');
		expect(did).toEqual(['stop']);
		unchanged(code());
	});

	test('it runs in another window, without the launcher', async () => {
		const app = openDatabase(dataDir, migrations(2));
		try {
			const { did, code, go } = steps();
			await expect(go()).rejects.toThrow(
				'Aplicația e pornită din altă fereastră. Închide-o întâi.'
			);
			expect(did).toEqual(['stop', 'hold', 'release']);
			unchanged(code());
		} finally {
			app.close();
		}
	});

	test('another update is under way', async () => {
		const { did, code, go } = steps({
			hold: () => Promise.reject(new Error('Se face deja o actualizare.'))
		});
		await expect(go()).rejects.toThrow('Se face deja o actualizare.');
		expect(did).toEqual(['stop', 'hold']);
		unchanged(code());
	});

	test('the second backup fails: the app is started again', async () => {
		const { did, code, go } = steps({
			stop: () => {
				rmSync(join(dataDir, 'backups'), { recursive: true });
				writeFileSync(join(dataDir, 'backups'), 'a file, not a folder');
				return Promise.resolve();
			}
		});
		await expect(go()).rejects.toThrow();
		expect(did).toEqual(['stop', 'hold', 'release', 'start']);
		unchanged(code());
	});
});

describe('new code from a bundle', () => {
	const env = {
		...process.env,
		GIT_CONFIG_GLOBAL: '/dev/null',
		GIT_AUTHOR_NAME: 'x',
		GIT_AUTHOR_EMAIL: 'x@example.com',
		GIT_COMMITTER_NAME: 'x',
		GIT_COMMITTER_EMAIL: 'x@example.com'
	};
	const git = (cwd: string, ...words: string[]) =>
		execFileSync('git', words, {
			cwd,
			env,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe']
		}).trim();
	let source: string;
	let clone: string;
	const commit = (text: string) => {
		writeFileSync(join(source, 'page.txt'), text);
		git(source, 'add', '.');
		git(source, 'commit', '-qm', text);
	};
	const bundle = (name = 'homegym.bundle') => {
		const file = join(dir, name);
		git(source, 'bundle', 'create', '-q', file, 'HEAD', 'build-v1');
		return file;
	};
	const page = () => readFileSync(join(clone, 'page.txt'), 'utf8');
	const LOG = 'the log itself';

	beforeEach(() => {
		source = join(dir, 'source');
		clone = join(dir, 'My Clone');
		mkdirSync(source);
		git(source, 'init', '-q', '-b', 'build-v1');
		writeFileSync(join(source, '.gitignore'), '/data-local\n');
		commit('one');
		execFileSync('git', ['clone', '-q', bundle(), clone], { env, stdio: 'ignore' });
		mkdirSync(join(clone, 'data-local'));
		writeFileSync(join(clone, 'data-local', 'homegym.db'), LOG);
	});
	const isLogKept = () =>
		expect(readFileSync(join(clone, 'data-local', 'homegym.db'), 'utf8')).toBe(LOG);

	test('taken, and taken back', () => {
		const old = git(clone, 'rev-parse', 'HEAD');
		commit('two');
		const code = takeCode(clone, bundle('cu spațiu.bundle'))!;
		expect(page()).toBe('one');
		code.apply();
		expect(page()).toBe('two');
		expect(git(clone, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('build-v1');
		isLogKept();
		code.undo();
		expect(page()).toBe('one');
		expect(git(clone, 'rev-parse', 'HEAD')).toBe(old);
		isLogKept();
	}, 30_000);

	test('nothing newer', () => {
		const first = bundle('first.bundle');
		expect(takeCode(clone, first)).toBeNull();
		commit('two');
		takeCode(clone, bundle())!.apply();
		expect(takeCode(clone, first)).toBeNull();
	}, 30_000);

	test('refused with a sentence, and nothing changed', () => {
		commit('two');
		const good = bundle();
		const refused = (file: string, sentence: string, where = clone) => {
			expect(() => takeCode(where, file)).toThrow(sentence);
			expect(page()).toBe('one');
			isLogKept();
		};
		refused(join(dir, 'nu-e.bundle'), 'Nu găsesc fișierul');
		writeFileSync(join(dir, 'broken.bundle'), 'x'.repeat(100));
		refused(join(dir, 'broken.bundle'), 'nu e un pachet bun');

		git(source, 'checkout', '-q', '--orphan', 'other');
		commit('other');
		git(source, 'branch', '-f', 'build-v1');
		refused(bundle('other.bundle'), 'nu continuă');

		// Also inside another clone, a plain folder isn't one.
		mkdirSync(join(clone, 'data-local', 'plain'));
		refused(good, 'nu a fost făcut cu git clone', join(clone, 'data-local', 'plain'));

		const path = process.env.PATH;
		process.env.PATH = '';
		try {
			refused(good, 'Nu găsesc Git');
		} finally {
			process.env.PATH = path;
		}

		writeFileSync(join(clone, 'page.txt'), 'mine');
		expect(() => takeCode(clone, good)).toThrow('page.txt');
		expect(page()).toBe('mine');
	}, 30_000);

	describe('from the repository', () => {
		/** Its `main`, begun without the history that the installed app has. */
		const publish = () => git(source, 'checkout', '-q', '--orphan', 'main');
		const take = () => takeCode(clone, { url: source });
		const head = () => git(clone, 'rev-parse', 'HEAD');

		test('from the old history to the new one and back, then on as usual', () => {
			const old = head();
			writeFileSync(join(clone, '.env'), 'PORT=1');
			publish();
			commit('two');
			const code = take()!;
			expect(page()).toBe('one');
			code.apply();
			expect(page()).toBe('two');
			expect(head()).toBe(code.commit);
			isLogKept();
			code.undo();
			expect(page()).toBe('one');
			expect(head()).toBe(old);
			expect(git(clone, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('build-v1');

			take()!.apply();
			expect(git(clone, 'rev-parse', 'build-v1')).toBe(old);
			expect(take()).toBeNull();
			commit('three');
			const next = take()!;
			next.apply();
			expect(page()).toBe('three');
			next.undo();
			expect(page()).toBe('two');
			isLogKept();
			expect(readFileSync(join(clone, '.env'), 'utf8')).toBe('PORT=1');
		}, 30_000);

		test('refused with a sentence, and nothing changed', () => {
			expect(() => take()).toThrow('Nu pot lua versiunea nouă');
			publish();
			commit('two');
			writeFileSync(join(clone, 'page.txt'), 'mine');
			expect(() => take()).toThrow('page.txt');
			expect(page()).toBe('mine');
			writeFileSync(join(clone, 'page.txt'), 'one');
			take()!.apply();

			// Rewritten after that, it no longer continues what is installed.
			commit('three');
			take()!.apply();
			git(source, 'reset', '-q', '--hard', 'HEAD~1');
			commit('other');
			expect(() => take()).toThrow('nu continuă');
			expect(page()).toBe('three');
		}, 30_000);

		test('the address: that of package.json, or another', () => {
			writeFileSync(
				join(clone, 'package.json'),
				'{ "repository": { "url": "git+https://example.com/gym.git" } }'
			);
			expect(repositoryOf(clone)).toBe('https://example.com/gym.git');
			vi.stubEnv('UPDATE_FROM', '/other');
			expect(repositoryOf(clone)).toBe('/other');
			vi.unstubAllEnvs();
		});
	});

	describe('built beside the running app', () => {
		const beside = (run: Parameters<typeof buildBeside>[2]) =>
			buildBeside(clone, git(clone, 'rev-parse', 'HEAD'), run);
		const make = (name: string, text: string, folder = clone) => {
			mkdirSync(join(folder, name), { recursive: true });
			writeFileSync(join(folder, name, 'it.js'), text);
		};
		const read = (name: string) => readFileSync(join(clone, name, 'it.js'), 'utf8');
		const names = { install: 'node_modules', build: 'build' };
		beforeEach(() => {
			make('node_modules', 'old');
			make('build', 'old');
		});

		test.each([true, false])(
			'the update went well: %s',
			(isDone) => {
				const work = beside((step, folder) => {
					expect(readFileSync(join(folder, 'page.txt'), 'utf8')).toBe('one');
					make(names[step], 'new', folder);
				});
				work.prepare();
				expect([read('node_modules'), read('build')]).toEqual(['old', 'old']);
				// As the update does it.
				rmSync(join(clone, 'build'), { recursive: true });
				work.take('install');
				work.take('build');
				expect([read('node_modules'), read('build')]).toEqual(['new', 'new']);
				work.end(isDone);
				expect(read('node_modules')).toBe(isDone ? 'new' : 'old');
				expect(existsSync(join(clone, '.next-version'))).toBe(false);
				isLogKept();
			},
			30_000
		);

		test('one that can not be built changes nothing', () => {
			const work = beside(() => {
				throw new Error('Nu merge.');
			});
			expect(() => work.prepare()).toThrow('Nu merge.');
			expect([read('node_modules'), read('build')]).toEqual(['old', 'old']);
			expect(existsSync(join(clone, '.next-version'))).toBe(false);
		}, 30_000);
	}, 30_000);
});
