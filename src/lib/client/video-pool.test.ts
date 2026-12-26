import { expect, test, vi } from 'vitest';
import { keep } from './video-pool.js';

const at = (top: number) =>
	({ getBoundingClientRect: () => ({ top, bottom: top + 200 }) }) as unknown as Element;

test('beyond the limit the farthest one goes, never one that is near', () => {
	vi.stubGlobal('innerHeight', 800);
	const gone: number[] = [];
	const tops = [-3000, 100, 5000, ...Array.from({ length: 27 }, (_, i) => i)];
	const forget = tops.map((top) => keep(at(top), () => gone.push(top)));
	expect(gone).toEqual([]);
	forget.push(keep(at(300), () => gone.push(300)));
	expect(gone).toEqual([5000]);
	forget.push(keep(at(301), () => gone.push(301)));
	expect(gone).toEqual([5000, -3000]);
	// Only near ones are left: they all stay.
	forget.push(keep(at(302), () => gone.push(302)));
	expect(gone).toEqual([5000, -3000]);
	for (const one of forget) one();
	keep(at(9000), () => gone.push(9000))();
	expect(gone).toHaveLength(2);
	vi.unstubAllGlobals();
});
