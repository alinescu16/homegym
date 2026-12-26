import { expect, test } from 'vitest';
import { isCurrent } from './tabs.js';

test('a tab is current on its own page and below it', () => {
	expect(isCurrent('/', '/')).toBe(true);
	expect(isCurrent('/', '/exercitii')).toBe(false);
	expect(isCurrent('/exercitii', '/exercitii')).toBe(true);
	expect(isCurrent('/exercitii', '/exercitii/goblet-squat')).toBe(true);
	expect(isCurrent('/exercitii', '/exercitii-noi')).toBe(false);
});
