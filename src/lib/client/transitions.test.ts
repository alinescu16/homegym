import type { RouteId } from '$app/types';
import { describe, expect, test } from 'vitest';
import { PRELOADED_ROUTES } from './routes.js';
import { DEPTHS, transitionOf } from './transitions.js';

const at = (route: RouteId | null, path: string = route ?? '/nu-exista') => ({ route, path });

test('every page has its depth', () => {
	expect(Object.keys(DEPTHS).sort()).toEqual([...PRELOADED_ROUTES].sort());
});

describe('transitionOf', () => {
	const exercise = at('/exercitii/[id]', '/exercitii/squat');
	const other = at('/exercitii/[id]', '/exercitii/goblet');
	const log = at('/log/[entryId]', '/log/1');

	test.each([
		['the tabs', at('/'), at('/exercitii'), {}, 'forward'],
		['the tabs, the other way', at('/setari'), at('/exercitii'), {}, 'back'],
		['a tab pressed from a deeper page', exercise, at('/'), { byTab: true }, 'fade'],
		['the tab of the list, from an exercise', exercise, at('/exercitii'), { byTab: true }, 'fade'],
		['the history between tabs', at('/exercitii'), at('/'), { delta: -1 }, 'back'],
		['list to exercise', at('/exercitii'), exercise, {}, 'forward'],
		['and back', exercise, at('/exercitii'), { delta: -1 }, 'back'],
		['and back by a link', exercise, at('/exercitii'), {}, 'back'],
		['forward in the history', at('/exercitii'), exercise, { delta: 1 }, 'forward'],
		['an easier exercise', exercise, other, {}, 'forward'],
		['back from it', other, exercise, { delta: -1 }, 'back'],
		['Azi to the log', at('/'), log, {}, 'forward'],
		['the log to the plan', log, at('/plan'), {}, 'back'],
		['the next of the plan', log, at('/log/[entryId]', '/log/2'), {}, 'fade'],
		['another day', at('/'), at('/'), {}, null],
		['a settings page', at('/setari'), at('/setari/date'), {}, 'forward'],
		['other filters', at('/exercitii'), at('/exercitii'), {}, null],
		['a page that is not there', at('/'), at(null), {}, 'fade']
	] as const)('%s', (_, from, to, how, kind) => {
		expect(transitionOf(from, to, how)).toBe(kind);
	});
});
