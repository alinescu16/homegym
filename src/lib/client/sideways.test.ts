import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { OWN_DRAG } from './sideways.js';

test('whatever has its own drag says so, and no page is changed from it', () => {
	const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
		.filter((name) => name.endsWith('.svelte'))
		.map((name) => [name.replaceAll('\\', '/'), readFileSync(join('src', name), 'utf8')]);
	const named = files.filter(([, text]) => text.includes(OWN_DRAG)).map(([name]) => name);
	expect(named.sort()).toEqual([
		'lib/components/app/DayCalendar.svelte',
		'lib/components/app/LineChart.svelte',
		'lib/components/app/MuscleBody.svelte',
		'lib/components/app/SwipeRow.svelte',
		'lib/components/ui/Wheel.svelte'
	]);
	// A new one that follows a finger, or that scrolls sideways, is found by how it does it.
	const own = /onpointermove|\{@attach gesture|overflow-x-(?:auto|scroll)|scroll-snap-type/;
	const drags = files.filter(([, text]) => own.test(text)).map(([name]) => name);
	expect(drags.filter((name) => !named.includes(name))).toEqual([]);
});
