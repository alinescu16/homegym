import { expect, test } from 'vitest';
import { canDo, EQUIPMENT_IDS, gearUse, missingGear, type Equipment } from './equipment.js';

const RARE = ['bands', 'clamps', 'roller', 'handles', 'rope'];
const MISSING = ['rack', 'step', 'pack'];
const start = Object.fromEntries(
	EQUIPMENT_IDS.map((id) => [
		id,
		{ owned: !MISSING.includes(id), use: RARE.includes(id) ? 'rare' : 'use' }
	])
) as Equipment;

test.each([
	[[], true],
	[['bar', 'landmine'], true],
	[['bar', 'landmine', 'vhandle'], true],
	[['dumbbells', 'step'], false],
	[['bar', 'bench', 'rack'], false],
	[['sled'], false]
])('canDo %j', (gear, expected) => expect(canDo(gear, start)).toBe(expected));

test('a landmine lift needs the bar, the landmine and the handle', () => {
	for (const id of ['bar', 'landmine', 'vhandle'] as const) {
		const without = { ...start, [id]: { owned: false, use: 'use' as const } };
		expect(missingGear(['bar', 'landmine', 'vhandle'], without)).toEqual([id]);
	}
});

test('what is missing comes in the order of the gear', () => {
	expect(missingGear(['step', 'sled', 'bar', 'rack'], start)).toEqual(['step', 'sled', 'rack']);
});

test('never still counts as owned, and the strictest piece decides', () => {
	const equipment = {
		...start,
		landmine: { owned: true, use: 'never' as const },
		bar: { owned: true, use: 'rare' as const }
	};
	expect(canDo(['bar', 'landmine'], equipment)).toBe(true);
	expect(gearUse(['bar', 'landmine'], equipment)).toBe('never');
	expect(gearUse(['bar'], equipment)).toBe('rare');
	expect(gearUse([], equipment)).toBe('use');
	expect(gearUse(['sled'], equipment)).toBe('use');
});
