import { spawnSync } from 'node:child_process';
import { constants, copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fail, isCommand, loadEnv } from './env.mjs';

/**
 * What the setup has to find out and say. The other scripts are imported only once Node is
 * known to be one they work with.
 */

/** @param {string} version */
export function nodeIsGood(version) {
	const [major, minor] = version.replace(/^v/, '').split('.').map(Number);
	return major >= 26 || major === 24 || (major === 22 && minor >= 18);
}

const WEEK_S = 7 * 24 * 60 * 60;

/**
 * After how long a plugged-in laptop sleeps, from `powercfg /query`; 0 is never. By the last
 * two numbers, plugged in and on battery: the words are in the language of Windows. More than
 * a week counts as never: some computers have the largest number there instead of 0.
 * @param {string} output
 */
export function sleepMinutes(output) {
	const numbers = output.match(/0x[0-9a-f]{8}/gi) ?? [];
	const setting = numbers.at(-2);
	if (setting === undefined) return null;
	const seconds = Number(setting);
	return seconds > WEEK_S ? 0 : Math.round(seconds / 60);
}

/** @param {string} text @returns {unknown} */
function parse(text) {
	try {
		/** @type {unknown} */
		const value = JSON.parse(text);
		return value;
	} catch {
		return null;
	}
}

/** From `tailscale status --json`; null while it isn't connected. @param {string} statusJson */
export function tailscaleAddress(statusJson) {
	const status = /** @type {{ BackendState?: string; Self?: { DNSName?: string } } | null} */ (
		parse(statusJson)
	);
	const name = status?.Self?.DNSName?.replace(/\.$/, '');
	return status?.BackendState === 'Running' && name ? `https://${name}` : null;
}

/** From `tailscale serve status --json`. @param {string} serveJson @param {number} port */
export function servesPort(serveJson, port) {
	const serve =
		/** @type {{ Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }> } | null} */ (
			parse(serveJson)
		);
	const proxy = Object.values(serve?.Web ?? {}).flatMap(
		({ Handlers }) => Handlers?.['/']?.Proxy ?? []
	);
	return proxy.some((address) => URL.parse(address)?.port === String(port));
}

/** What a program prints; null when it isn't there or fails. @param {string} file @param {string[]} words */
function output(file, ...words) {
	const { status, stdout } = spawnSync(file, words, { encoding: 'utf8', windowsHide: true });
	return status === 0 ? stdout : null;
}

async function check() {
	if (!nodeIsGood(process.versions.node)) {
		throw new Error(
			`Aplicația nu merge cu Node ${process.versions.node}, ci cu 22 (de la 22.18), cu 24 și de la 26 în sus. Ia versiunea LTS de pe https://nodejs.org și rulează din nou, într-o fereastră nouă.`
		);
	}
	const { copyDatabase, databaseInfo } = await import('./database.mjs');
	const { holdPipe } = await import('./service.mjs');
	const { recoverWhenFree } = await import('./update.mjs');
	const { root, dataDir } = loadEnv();
	await recoverWhenFree(root, () => holdPipe(dataDir));
	const database = join(dataDir, 'homegym.db');
	if (existsSync(database)) {
		const copy = join(dataDir, 'backups', 'before-setup.db');
		try {
			mkdirSync(join(dataDir, 'backups'), { recursive: true });
			copyDatabase(database, copy);
			databaseInfo(copy);
		} catch (cause) {
			const why = cause instanceof Error ? cause.message : '';
			throw new Error(`Nu am putut copia jurnalul, așa că nu am schimbat nimic. ${why}`, { cause });
		}
		console.log(`Am copiat jurnalul în ${copy}.`);
	}
	if (!existsSync(join(root, '.env'))) {
		copyFileSync(join(root, '.env.example'), join(root, '.env'), constants.COPYFILE_EXCL);
		console.log('Am făcut fișierul .env, cu setările obișnuite.');
	}
}

/** @param {number} port @param {boolean} mayServe */
function tellTailscale(port, mayServe) {
	const file = ['tailscale', 'C:\\Program Files\\Tailscale\\tailscale.exe'].find(
		(each) => output(each, 'version') !== null
	);
	if (!file) {
		console.log(
			'Pentru telefon și tabletă instalează Tailscale, pe acest calculator și pe ele: https://tailscale.com/download'
		);
		return;
	}
	const address = tailscaleAddress(output(file, 'status', '--json') ?? '');
	if (!address) {
		console.log('Tailscale nu e conectat. Deschide-l, intră în cont și rulează din nou.');
		return;
	}
	const isServed = () => servesPort(output(file, 'serve', 'status', '--json') ?? '', port);
	const words = ['serve', '--bg', String(port)];
	// It may ask for something, with a link: it is seen.
	if (!isServed() && mayServe) spawnSync(file, words, { stdio: 'inherit' });
	if (isServed()) console.log(`Pe telefon și pe tabletă: ${address}`);
	else {
		console.log(`Ca să meargă pe telefon și pe tabletă, la ${address}, rulează o dată:`);
		console.log(`    tailscale ${words.join(' ')}`);
	}
}

function tellSleep() {
	if (process.platform !== 'win32') return;
	const query = ['/query', 'SCHEME_CURRENT', 'SUB_SLEEP', 'STANDBYIDLE'];
	const minutes = sleepMinutes(output('powercfg.exe', ...query) ?? '');
	if (minutes === 0) {
		console.log('Calculatorul nu adoarme singur când e la priză.');
		return;
	}
	console.log(
		minutes === null
			? 'Când calculatorul doarme, telefonul nu ajunge la aplicație.'
			: `La priză, calculatorul adoarme după ${minutes} min, iar atunci telefonul nu ajunge la aplicație.`
	);
	console.log('Ca să nu adoarmă la priză:');
	console.log('    powercfg /change standby-timeout-ac 0');
}

/** @param {boolean} mayServe */
async function finish(mayServe) {
	const { needHealth } = await import('./service.mjs');
	const { root, dataDir, address, port } = loadEnv();
	await needHealth({ root, dataDir, address });
	console.log(`Aplicația merge: http://localhost:${port}`);
	tellTailscale(port, mayServe);
	tellSleep();
}

function uninstalled() {
	const { root, dataDir } = loadEnv();
	console.log('Aplicația nu mai pornește singură.');
	console.log(`Jurnalul și copiile au rămas în ${dataDir}. Nu am șters nimic din ${root}.`);
	console.log('Dacă ai deschis-o prin Tailscale, închide adresa cu:');
	console.log('    tailscale serve --https=443 off');
}

/** @param {string[]} words */
async function main([command, ...rest]) {
	if (command === 'check') await check();
	else if (command === 'finish') await finish(rest.includes('--tailscale'));
	else if (command === 'address') tellTailscale(loadEnv().port, false);
	else if (command === 'uninstalled') uninstalled();
	else throw new Error('Rulează scripts\\setup.ps1.');
}

if (isCommand(import.meta.url)) await main(process.argv.slice(2)).catch(fail);
