import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { parseEnv } from './env.js';

test('defaults', () => {
	expect(parseEnv({})).toEqual({
		dataDir: resolve('data-local'),
		tz: 'Europe/Bucharest',
		host: '127.0.0.1',
		port: 4321,
		allowedHosts: [],
		devUi: false
	});
});

test('empty values count as missing', () => {
	expect(parseEnv({ HOST: '', PORT: '', DATA_DIR: ' ', CLAUDE_PATH: '' })).toEqual(parseEnv({}));
});

test('reads every variable', () => {
	const env = parseEnv({
		DATA_DIR: 'x',
		APP_TZ: 'UTC',
		HOST: '0.0.0.0',
		PORT: '80',
		ALLOWED_HOSTS: ' Gym.example.com, b.example.com,',
		CLAUDE_PATH: 'c',
		MEDIA_DIR: 'm',
		BACKUP_DIR: 'b',
		DEV_UI: '1'
	});
	expect(env).toEqual({
		dataDir: resolve('x'),
		tz: 'UTC',
		host: '0.0.0.0',
		port: 80,
		allowedHosts: ['gym.example.com', 'b.example.com'],
		claudePath: 'c',
		mediaDir: resolve('m'),
		backupDir: resolve('b'),
		devUi: true
	});
});

test.each(['abc', '0', '65536', '43.5'])('rejects port %s', (PORT) => {
	expect(() => parseEnv({ PORT })).toThrow(/PORT/);
});

test('rejects an unknown time zone', () => {
	expect(() => parseEnv({ APP_TZ: 'Europa/Bucuresti' })).toThrow(/APP_TZ/);
});

test.each([
	'*.example.com',
	'https://gym.example.com',
	'gym.example.com:443',
	'a b',
	'com',
	'-a.b'
])('rejects the host %s', (name) => {
	expect(() => parseEnv({ ALLOWED_HOSTS: `ok.example.com,${name}` })).toThrow(/ALLOWED_HOSTS/);
});
