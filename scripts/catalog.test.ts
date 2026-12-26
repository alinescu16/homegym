import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { importCatalog, parseCatalog } from './catalog.mjs';

const ROWS: Record<'plank' | 'twist', string> = {
	plank: `['Plank', 'body', 'none', 'core', 1, '3 × 30 s', 'Trunk', 'A strong trunk.', ['Elbows under your shoulders.', 'Hold.'], 'On your knees', 'Longer']`,
	twist: `['Landmine twist', 'fit func', 'bar landmine', 'core', 2, '3 × 8', 'Trunk', 'Turning strength.', ['Turn slowly.'], 'Plank', 'More weight']`
};

type Source = { hidden?: string; rows?: Record<string, string>; extra?: string };

function source({ hidden = `['twist']`, rows = ROWS, extra = '' }: Source = {}) {
	const lines = Object.entries(rows).map(([id, row]) => `  ${JSON.stringify(id)}: ${row},`);
	return `/* A comment. */
const STYLES = { body: ['Calisthenics', 'Your body.'], fit: ['Fitness', 'Muscle.'], func: ['Functional', 'Turning.'] };
const GEAR = { none: 'No equipment', bar: 'Olympic bar', landmine: 'Landmine' };
const HIDDEN = ${hidden};
const EX = {
${lines.join('\n')}
};
${extra}`;
}

let folder: string;
let target: string;
const write = (text: string) => writeFileSync(join(folder, 'catalog.js'), text);

beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), 'homegym-catalog-'));
	target = join(folder, 'base.json');
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

test('reads every field by its place', () => {
	const exercises = parseCatalog(source());
	expect(Object.keys(exercises)).toEqual(['plank', 'twist']);
	expect(exercises.plank).toEqual({
		name: 'Plank',
		styles: ['body'],
		gear: [],
		area: 'core',
		level: 1,
		dose: '3 × 30 s',
		benefit: 'A strong trunk.',
		steps: ['Elbows under your shoulders.', 'Hold.'],
		easier: 'On your knees',
		harder: 'Longer',
		hiddenByDefault: false
	});
	expect(exercises.twist).toMatchObject({
		styles: ['fit', 'func'],
		gear: ['bar', 'landmine'],
		hiddenByDefault: true
	});
});

test.each([
	['a row with 10 fields', { twist: ROWS.twist.replace(`, 'More weight'`, '') }],
	['level 4', { twist: ROWS.twist.replace(`'core', 2`, `'core', 4`) }],
	['steps that are not a list', { twist: ROWS.twist.replace(`['Turn slowly.']`, `'Turn slowly.'`) }]
])('refuses %s and names the exercise', (_, changed) => {
	expect(() => parseCatalog(source({ rows: { ...ROWS, ...changed } }))).toThrow(/twist/);
});

test('refuses an id that could not be a file name, and an unknown hidden one', () => {
	const rows = { ...ROWS, 'Side-Plank': ROWS.plank };
	expect(() => parseCatalog(source({ rows }))).toThrow(/Side-Plank/);
	expect(() => parseCatalog(source({ hidden: `['ghost']` }))).toThrow(/ghost/);
	expect(() => parseCatalog(source({ hidden: `'twist'` }))).toThrow(/HIDDEN/);
	expect(() => parseCatalog('const EX = {};')).toThrow();
	expect(() => parseCatalog('const EX = {')).toThrow();
});

test.each([
	'process.exit(3);',
	`require('node:fs');`,
	`fetch('http://127.0.0.1');`,
	`import('node:fs').catch(() => {});`,
	`this.constructor.constructor('return process')();`,
	`for (;;);`,
	`const spin = () => Promise.resolve().then(spin); spin();`,
	`throw { get message() { for (;;); } };`
])('the catalog cannot reach outside or hang: %s', { timeout: 3000 }, (extra) => {
	expect(() => parseCatalog(source({ extra }))).toThrow();
});

test('importing twice gives the same bytes', () => {
	write(source());
	expect(importCatalog(folder, target)).toEqual({
		added: ['plank', 'twist'],
		removed: [],
		changedText: []
	});
	const first = readFileSync(target, 'utf8');
	expect(first).toMatch(/^\{\n\t"plank": \{\n/);
	expect(first).toMatch(/[^\n]\n$/);
	expect(first).not.toContain('\r');
	expect(importCatalog(folder, target)).toEqual({ added: [], removed: [], changedText: [] });
	expect(readFileSync(target, 'utf8')).toBe(first);
});

test('says what changed and writes only the target', () => {
	write(source());
	importCatalog(folder, target);
	write(source({ rows: { ...ROWS, twist: ROWS.twist.replace('Turn slowly.', 'Turn fast.') } }));
	expect(importCatalog(folder, target)).toEqual({
		added: [],
		removed: [],
		changedText: ['twist']
	});
	expect(readdirSync(folder).sort()).toEqual(['base.json', 'catalog.js']);

	write(source({ hidden: '[]', rows: { twist: ROWS.twist, squat: ROWS.plank } }));
	expect(importCatalog(folder, target)).toEqual({
		added: ['squat'],
		removed: ['plank'],
		changedText: ['twist']
	});
});

test('a catalog that cannot be read leaves the target alone', () => {
	write(source());
	importCatalog(folder, target);
	const before = readFileSync(target, 'utf8');
	write(source({ hidden: `['ghost']` }));
	expect(() => importCatalog(folder, target)).toThrow();
	rmSync(join(folder, 'catalog.js'));
	expect(() => importCatalog(folder, target)).toThrow(/catalog\.js/);
	expect(readFileSync(target, 'utf8')).toBe(before);
	expect(readdirSync(folder)).toEqual(['base.json']);
});
