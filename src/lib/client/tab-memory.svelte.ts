import type { AfterNavigate, OnNavigate } from '$app/navigation';
import { page } from '$app/state';
import { TABS } from '#lib/components/app/tabs.js';
import { dayOf } from '#lib/domain/day.js';
import type { AppState } from '#lib/domain/log.js';
import { log } from './log.svelte.js';

/** How the screen of a tab was left. */
type Left = { search: string; y: number; day: string };

/** For as long as the app is open: a reload begins anew. Written only in the browser. */
let places = $state.raw<Partial<Record<string, Left>>>({});
/** Where the screen that comes was, when it comes by its tab or by a swipe. */
let comesTo: number | undefined;

const isTab = (path: string) => TABS.some(({ href }) => href === path);
const today = () => dayOf(log.now, (page.data as AppState).tz);

/** What was chosen on a day is over with it: the calendars begin at today again. */
function placeOf(path: string): Left | undefined {
	const place = places[path];
	return place && place.day === today() ? place : undefined;
}

/** The address of a tab, with the day or the filters it was left with. On its own screen it resets them. */
export const tabHref = (path: string): string =>
	path === page.url.pathname ? path : path + (placeOf(path)?.search ?? '');

/** How far down the screen of a tab was left. */
export const leftAt = (path: string): number => placeOf(path)?.y ?? 0;

/** For `onNavigate`, before the page changes. */
export function rememberTab({ from, to, type, ...navigation }: OnNavigate): void {
	comesTo = undefined;
	if (!from || !to || from.url.pathname === to.url.pathname) return;
	const [left, next] = [from.url.pathname, to.url.pathname];
	const target = type === 'link' && 'event' in navigation ? navigation.event.target : null;
	const byTab = target instanceof Element && target.closest('[data-shell="tabs"]') !== null;
	const bySwipe = type === 'goto' && isTab(left);
	const place = placeOf(next);
	if ((byTab || bySwipe) && place?.search === to.url.search) comesTo = place.y;
	if (isTab(left)) {
		places = { ...places, [left]: { search: from.url.search, y: scrollY, day: today() } };
	}
}

/** For `afterNavigate`, when the new page stands at its top. */
export function returnToPlace({ to }: AfterNavigate): void {
	if (comesTo !== undefined && to) scrollTo(0, comesTo);
	comesTo = undefined;
}
