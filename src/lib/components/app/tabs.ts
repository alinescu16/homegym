import type { Component } from 'svelte';
import CalendarDays from '@lucide/svelte/icons/calendar-days';
import ChartColumn from '@lucide/svelte/icons/chart-column';
import Dumbbell from '@lucide/svelte/icons/dumbbell';
import Settings from '@lucide/svelte/icons/settings';

export type Tab = { href: string; label: string; icon: Component };

export const TABS: Tab[] = [
	{ href: '/', label: 'Azi', icon: CalendarDays },
	{ href: '/exercitii', label: 'Exerciții', icon: Dumbbell },
	{ href: '/progres', label: 'Progres', icon: ChartColumn },
	{ href: '/setari', label: 'Setări', icon: Settings }
];

/** A tab is current on its own page and on those below it; `/` only on its own. */
export function isCurrent(href: string, pathname: string): boolean {
	return pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
}
