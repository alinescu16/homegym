import { resolve } from 'node:path';

export type Env = {
	dataDir: string;
	tz: string;
	host: string;
	port: number;
	/** More names under which pages ask for the app, in lower case. */
	allowedHosts: string[];
	claudePath?: string;
	mediaDir?: string;
	backupDir?: string;
	devUi: boolean;
};

/** A whole name such as gym.example.com. */
const HOST_NAME =
	/^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

export function parseEnv(source: Record<string, string | undefined>): Env {
	const read = (name: string) => source[name]?.trim() || undefined;

	const tz = read('APP_TZ') ?? 'Europe/Bucharest';
	try {
		new Intl.DateTimeFormat('ro', { timeZone: tz });
	} catch {
		throw new Error(`APP_TZ nu este un fus orar cunoscut: "${tz}".`);
	}

	const rawPort = read('PORT') ?? '4321';
	const port = Number(rawPort);
	if (!/^\d+$/.test(rawPort) || port < 1 || port > 65535) {
		throw new Error(`PORT trebuie să fie un număr între 1 și 65535, nu "${rawPort}".`);
	}

	const allowedHosts = (read('ALLOWED_HOSTS') ?? '')
		.split(',')
		.map((name) => name.trim().toLowerCase())
		.filter(Boolean);
	const wrong = allowedHosts.find((name) => !HOST_NAME.test(name));
	if (wrong !== undefined) {
		throw new Error(
			`ALLOWED_HOSTS trebuie să aibă nume întregi, despărțite prin virgulă, fără https://, port sau *, nu "${wrong}".`
		);
	}

	const env: Env = {
		dataDir: resolve(read('DATA_DIR') ?? 'data-local'),
		tz,
		host: read('HOST') ?? '127.0.0.1',
		port,
		allowedHosts,
		devUi: read('DEV_UI') === '1'
	};
	const claudePath = read('CLAUDE_PATH');
	const mediaDir = read('MEDIA_DIR');
	const backupDir = read('BACKUP_DIR');
	if (claudePath) env.claudePath = claudePath;
	if (mediaDir) env.mediaDir = resolve(mediaDir);
	if (backupDir) env.backupDir = resolve(backupDir);
	return env;
}

let cached: Env | undefined;

export function getEnv(): Env {
	return (cached ??= parseEnv(process.env));
}
