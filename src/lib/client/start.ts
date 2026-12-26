import { goto } from '$app/navigation';
import { page } from '$app/state';
import { dayOf } from '#lib/domain/day.js';
import type { PlanItem } from '#lib/domain/plan.js';
import { now } from './clock.js';
import { log } from './log.svelte.js';

/** With the exercise, so that it opens also while the entry is still in the queue. */
export function logHref({ id, exerciseId }: { id: string; exerciseId: string }): string {
	return `/log/${id}?${new URLSearchParams({ exercise: exerciseId })}`;
}

/** The first page at a day; without one, at today. */
export function dayHref(day: string | null, tz: string): string {
	return day === null || day === dayOf(log.now, tz) ? '/' : `/?zi=${day}`;
}

/** Opens the logging page: of the entry that is going on, or of a new one. `day` is a past one to fill in. */
export async function startExercise(exerciseId: string, day?: string): Promise<void> {
	const { open } = log;
	if (!day && open?.exerciseId === exerciseId) {
		await goto(logHref(open));
		return;
	}
	const href = logHref({ id: crypto.randomUUID(), exerciseId });
	await goto(day ? `${href}&${new URLSearchParams({ day })}` : href);
}

/** The same for an exercise of the plan of today: an entry from before midnight isn't of it. */
export async function startItem({ exerciseId }: Pick<PlanItem, 'exerciseId'>): Promise<void> {
	const { open } = log;
	const isOpen = open?.exerciseId === exerciseId && open.day === dayOf(now(), page.data.tz!);
	await goto(logHref(isOpen ? open : { id: crypto.randomUUID(), exerciseId }));
}
