import { spawnSync } from 'node:child_process';
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { dirname, delimiter, join } from 'node:path';
import { checkClosed, copyDatabase, databaseInfo, replaceDatabase } from './database.mjs';
import { fail, isCommand, loadEnv, typedPath } from './env.mjs';
import { flush, renameWithRetry } from './files.mjs';
import {
	builtVersion,
	checkInstalled,
	holdPipe,
	startService,
	stopService,
	waitForHealth
} from './service.mjs';

/**
 * Brings the new version in the place of the old one, or puts the old one back. Everything is
 * imported at the top: this file itself changes while it runs.
 */

/** There while `build` isn't whole. */
const MARK = '.updating';

/** Where the new version is built while the old one runs. */
const BESIDE = '.next-version';

/** @param {string} root @param {string} name */
const remove = (root, name) =>
	rmSync(join(root, name), { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });

/** @param {string} root */
function mark(root) {
	writeFileSync(join(root, MARK), '');
	flush(join(root, MARK));
}

/**
 * After an update that was cut off, the build it began with. Without one it hadn't been moved
 * yet. Only for who has the launcher's pipe: another update may be under way.
 * @param {string} root
 */
export function recoverBuild(root) {
	if (!existsSync(join(root, MARK))) return;
	if (existsSync(join(root, 'build-old'))) {
		remove(root, 'build');
		renameWithRetry(join(root, 'build-old'), join(root, 'build'));
	}
	remove(root, MARK);
}

/**
 * The same for who hasn't the pipe. Throws while another update is under way.
 * @param {string} root
 * @param {() => Promise<() => Promise<void>>} hold
 */
export async function recoverWhenFree(root, hold) {
	if (!existsSync(join(root, MARK))) return;
	const release = await hold();
	try {
		recoverBuild(root);
	} finally {
		await release();
	}
}

/**
 * Git in a folder; throws a sentence when there is none.
 * @param {string} root
 */
export function gitIn(root) {
	/** @param {string[]} words */
	const git = (...words) => {
		// Those of a hook or of another repository would point elsewhere.
		const { GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE, ...env } = process.env;
		void [GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE];
		const { error, status, stdout, stderr } = spawnSync('git', words, {
			cwd: root,
			// A public repository needs no name; one that asks for it is said, not waited for.
			env: { ...env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
			encoding: 'utf8',
			windowsHide: true
		});
		if (error) {
			throw new Error(
				'Nu găsesc Git. Instalează-l de la https://git-scm.com și încearcă din nou.',
				{ cause: error }
			);
		}
		return { ok: status === 0, text: stdout.trim(), problem: stderr.trim() };
	};
	/** @param {string} sentence @param {string[]} words */
	const need = (sentence, ...words) => {
		const { ok, text, problem } = git(...words);
		if (!ok) throw new Error(`${sentence}${problem ? `\n${problem}` : ''}`);
		return text;
	};
	return { git, need };
}

/** Where new versions come from: UPDATE_FROM, or the address in package.json. @param {string} root */
export function repositoryOf(root) {
	const own = process.env.UPDATE_FROM?.trim();
	if (own) return own;
	/** @type {unknown} */
	const file = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
	const { repository } = /** @type {{ repository: { url: string } }} */ (file);
	return repository.url.replace(/^git\+/, '');
}

/** The branch with the code in that repository. */
const BRANCH = 'main';

/**
 * New code from a Git bundle or from a repository, not yet applied; null when it holds nothing
 * newer. Throws a sentence, with nothing changed, when it can't be used.
 * @param {string} root
 * @param {string | { url: string }} from
 * @returns {{ commit?: string; apply(): void; undo(): void } | null}
 */
export function takeCode(root, from) {
	const { git, need } = gitIn(root);
	const NO_CLONE = `Folderul ${root} nu a fost făcut cu git clone, așa că nu poate lua cod nou.`;
	const top = need(NO_CLONE, 'rev-parse', '--show-toplevel');
	if (realpathSync.native(top) !== realpathSync.native(root)) throw new Error(NO_CLONE);
	let name;
	if (typeof from === 'string') {
		if (!existsSync(from)) throw new Error(`Nu găsesc fișierul ${from}.`);
		const BROKEN = `Fișierul ${from} nu e un pachet bun. Copiază-l din nou.`;
		need(BROKEN, 'bundle', 'verify', '--quiet', from);
		need(BROKEN, 'fetch', '--quiet', '--no-tags', from, 'HEAD');
		name = from;
	} else {
		name = from.url;
		const AWAY = `Nu pot lua versiunea nouă de la ${name}. Nu am schimbat nimic.`;
		need(AWAY, 'fetch', '--quiet', '--no-tags', name, `refs/heads/${BRANCH}`);
	}
	const next = need(NO_CLONE, 'rev-parse', 'FETCH_HEAD');
	const old = need(NO_CLONE, 'rev-parse', 'HEAD');
	if (git('merge-base', '--is-ancestor', next, old).ok) return null;
	const continues = git('merge-base', '--is-ancestor', old, next).ok;
	// The repository began anew, without the history from before it: an app installed from a bundle
	// of that time has no commit in common with it.
	const isAnew = typeof from !== 'string' && !git('merge-base', old, next).ok;
	if (!continues && !isAnew) {
		throw new Error(`Codul din ${name} nu continuă versiunea instalată. Nu am schimbat nimic.`);
	}
	const changed = need(NO_CLONE, 'status', '--porcelain', '--untracked-files=no');
	if (changed) {
		throw new Error(`Aceste fișiere ale aplicației au fost modificate aici:\n${changed}`);
	}
	const NOT_PUT = 'Codul nou nu a putut fi pus.';
	const NOT_BACK = 'Codul vechi nu a putut fi pus la loc.';
	if (continues) {
		return {
			commit: next,
			apply: () => void need(NOT_PUT, 'merge', '--quiet', '--ff-only', next),
			undo: () => void need(NOT_BACK, 'reset', '--quiet', '--keep', old)
		};
	}
	// To the commit itself, so that the branch of before keeps the old version. Neither overwrites
	// a file that Git doesn't have.
	const branch = git('symbolic-ref', '--quiet', '--short', 'HEAD').text;
	const go = ['checkout', '--quiet', '--no-overwrite-ignore'];
	return {
		commit: next,
		apply: () => void need(NOT_PUT, ...go, '--detach', next),
		undo: () => void need(NOT_BACK, ...go, ...(branch ? [branch] : ['--detach', old]), '--')
	};
}

/** So that a power cut right after can't leave empty files. @param {string} folder */
function flushAll(folder) {
	for (const file of readdirSync(folder, { recursive: true, withFileTypes: true })) {
		if (file.isFile()) flush(join(file.parentPath, file.name));
	}
}

/**
 * The database of before, when the new version has already changed its schema.
 * @param {string} dataDir
 * @param {{ schema: number; since: number }} before
 * @param {(text: string) => void} say
 */
function restoreSchema(dataDir, { schema, since }, say) {
	const current = join(dataDir, 'homegym.db');
	if (databaseInfo(current).schema === schema) return;
	// Made by the first migration that ran.
	const copy = join(dataDir, 'backups', `before-v${schema + 1}.db`);
	// An older one lacks the sets logged since.
	const isOfNow = (statSync(copy, { throwIfNoEntry: false })?.mtimeMs ?? 0) >= since;
	if (!isOfNow) {
		const own = join(dataDir, 'backups', 'before-update.db');
		say(
			`Baza de date a rămas cum e, făcută de versiunea nouă: ${current}. Nu am folosit ${copy}, care nu e de acum. Copia dinaintea actualizării e ${own}.`
		);
		return;
	}
	const { saved } = replaceDatabase(dataDir, copy);
	say(`Am pus la loc și baza de date dinainte. Cea a versiunii noi e păstrată în ${saved}.`);
}

/**
 * True when the new version runs; false when the one before was put back. Throws, with
 * nothing changed, when it can't begin.
 * @param {{
 *   root: string; dataDir: string; code: ReturnType<typeof takeCode>;
 *   prepare?: () => void; run: (step: 'install' | 'build') => void;
 *   stop: () => Promise<void>; hold: () => Promise<() => Promise<void>>;
 *   start: () => Promise<void>; healthy: () => Promise<boolean>; say: (text: string) => void;
 * }} options `prepare` runs while the old version still does; when it throws, nothing has changed
 */
export async function update({
	root,
	dataDir,
	code,
	prepare,
	run,
	stop,
	hold,
	start,
	healthy,
	say
}) {
	const current = join(dataDir, 'homegym.db');
	const copy = join(dataDir, 'backups', 'before-update.db');
	const backUp = () => {
		if (!existsSync(current)) return null;
		mkdirSync(join(dataDir, 'backups'), { recursive: true });
		copyDatabase(current, copy);
		return { schema: databaseInfo(copy).schema, since: statSync(copy).mtimeMs };
	};

	await recoverWhenFree(root, hold);
	prepare?.();
	say('Fac o copie a jurnalului.');
	backUp();
	say('Opresc aplicația.');
	await stop();
	/** @type {(() => Promise<void>) | null} */
	let release = await hold();
	/** @type {ReturnType<typeof backUp>} */
	let before;
	try {
		checkClosed(dataDir);
	} catch (error) {
		await release();
		throw new Error('Aplicația e pornită din altă fereastră. Închide-o întâi.', { cause: error });
	}
	try {
		// Now it has the last sets too.
		before = backUp();
	} catch (error) {
		await release();
		await start();
		throw error;
	}

	let isMoved = false;
	try {
		code?.apply();
		// One of an earlier update must not be taken for that of this one.
		remove(root, 'build-old');
		mark(root);
		isMoved = true;
		if (existsSync(join(root, 'build'))) {
			renameWithRetry(join(root, 'build'), join(root, 'build-old'));
		}
		run('install');
		run('build');
		flushAll(join(root, 'build'));
		remove(root, MARK);
		await release();
		release = null;
		say('Pornesc versiunea nouă.');
		await start();
		if (await healthy()) {
			remove(root, 'build-old');
			return true;
		}
		say('Versiunea nouă nu răspunde.');
	} catch (error) {
		say(error instanceof Error ? error.message : String(error));
	}

	if (!release) {
		await stop();
		release = await hold();
	}
	/** One that fails is no reason to leave out the others. @param {() => void} step */
	const attempt = (step) => {
		try {
			step();
			return true;
		} catch (error) {
			say(error instanceof Error ? error.message : String(error));
			return false;
		}
	};
	// First the database: the old build refuses a newer one.
	let isBack = attempt(() => before && restoreSchema(dataDir, before, say));
	if (isMoved) {
		isBack =
			attempt(() => {
				if (existsSync(join(root, 'build-old'))) mark(root);
				recoverBuild(root);
			}) && isBack;
	}
	if (code) isBack = attempt(() => code.undo()) && isBack;
	await release();
	await start();
	say(
		isBack
			? 'Actualizarea nu a reușit. Am pus la loc versiunea dinainte.'
			: `Actualizarea nu a reușit și nu am putut pune totul la loc. Jurnalul e întreg, în ${dataDir}.`
	);
	return false;
}

const COMMANDS = { install: 'npm ci', build: 'npm run build' };

/** @param {keyof typeof COMMANDS} step @param {string} cwd */
function runNpm(step, cwd) {
	// Constant text, and the only way in which Node starts npm on Windows. The npm of this Node,
	// also when a service or `ssh` has no other on its PATH.
	const PATH = [dirname(process.execPath), process.env.PATH].join(delimiter);
	const env = process.platform === 'win32' ? process.env : { ...process.env, PATH };
	const { status } = spawnSync(COMMANDS[step], { shell: true, stdio: 'inherit', cwd, env });
	if (status !== 0) throw new Error(`Pasul „${COMMANDS[step]}” nu a reușit.`);
}

/**
 * Builds in a folder of its own while the app runs, so that it stops only for the change. Not on
 * Windows, where files in use can't be moved.
 * @param {string} root
 * @param {string} commit
 * @param {(step: 'install' | 'build', folder: string) => void} run
 * @returns {{ prepare(): void; take(step: 'install' | 'build'): void; end(isDone: boolean): void }}
 */
export function buildBeside(root, commit, run) {
	const folder = join(root, BESIDE);
	const clean = () => remove(root, BESIDE);
	/** @param {string[]} words */
	const git = (...words) => {
		const { status, stderr } = spawnSync('git', words, { cwd: root, encoding: 'utf8' });
		if (status !== 0) throw new Error(`Codul nu a putut fi pregătit.\n${stderr}`);
	};
	return {
		prepare() {
			clean();
			try {
				git('clone', '--quiet', '--shared', '--no-checkout', root, folder);
				git('-C', folder, 'checkout', '--quiet', '--detach', commit);
				run('install', folder);
				run('build', folder);
			} catch (error) {
				clean();
				throw error;
			}
		},
		take(step) {
			const name = step === 'install' ? 'node_modules' : 'build';
			if (existsSync(join(root, name)))
				renameWithRetry(join(root, name), join(folder, `${name}-old`));
			renameWithRetry(join(folder, name), join(root, name));
		},
		end(isDone) {
			const old = join(folder, 'node_modules-old');
			if (!isDone && existsSync(old)) {
				remove(root, 'node_modules');
				renameWithRetry(old, join(root, 'node_modules'));
			}
			clean();
		}
	};
}

/** What is committed; throws when a file of the app was changed here. @param {string} root */
function committed(root) {
	/** @param {string[]} words */
	const git = (...words) =>
		spawnSync('git', words, { cwd: root, encoding: 'utf8' }).stdout?.trim() ?? '';
	const changed = git('status', '--porcelain', '--untracked-files=no');
	if (changed)
		throw new Error(`Aceste fișiere ale aplicației au fost modificate aici:\n${changed}`);
	return git('rev-parse', 'HEAD');
}

async function main() {
	const { root, dataDir, address, port } = loadEnv();
	checkInstalled();
	const given = process.argv[2];
	// Of the setup, which builds what is here.
	const isRebuild = given === '--rebuild';
	const code = isRebuild
		? null
		: takeCode(root, given ? typedPath(given) : { url: repositoryOf(root) });
	if (!code && !isRebuild) {
		console.log('Ai deja versiunea cea mai nouă.');
		return;
	}
	const beside =
		process.platform === 'win32'
			? null
			: buildBeside(root, code?.commit ?? committed(root), runNpm);
	if (beside) console.log('Construiesc versiunea nouă. Aplicația merge în continuare.');
	let isDone = false;
	try {
		isDone = await update({
			root,
			dataDir,
			code,
			...(beside ? { prepare: () => beside.prepare() } : {}),
			run: (step) => (beside ? beside.take(step) : runNpm(step, root)),
			stop: async () => void (await stopService(dataDir)),
			hold: () => holdPipe(dataDir),
			start: () => startService(dataDir),
			healthy: () => waitForHealth({ address, version: builtVersion(root), timeoutMs: 60_000 }),
			say: (text) => console.log(text)
		});
	} finally {
		beside?.end(isDone);
	}
	if (!isDone) process.exitCode = 1;
	// The setup says it itself.
	else if (!isRebuild) console.log(`Versiunea nouă merge: http://localhost:${port}`);
}

if (isCommand(import.meta.url)) await main().catch(fail);
