import { globSync } from 'node:fs';
import { dirname, relative, sep } from 'node:path';
import { expect, test } from 'vitest';
import { PRELOADED_ROUTES } from './routes.js';

test('every page is loaded ahead', () => {
	const pages = globSync('src/routes/**/+page.svelte').map(
		(file) => `/${relative('src/routes', dirname(file)).split(sep).join('/')}`
	);
	expect([...PRELOADED_ROUTES].sort()).toEqual(pages.filter((id) => !id.startsWith('/dev')).sort());
});
