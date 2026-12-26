import type { AdviceKind } from '#lib/domain/advice.js';
import type { Plan } from '#lib/domain/plan.js';
import { save } from './save.js';

/** What the pages with a proposal ask of the laptop. Each gives null after showing why it failed. */

export const askAdvice = (request: { kind: AdviceKind; minutes?: number }) =>
	save<{ id: string }>('POST', '/api/advice', request);

/** The rules answer at once instead. */
export const cancelAdvice = (id: string) => save('POST', `/api/advice/${id}/cancel`, {});

export const acceptItem = (itemId: string) =>
	save<{ plan: Plan }>('PATCH', `/api/advice/items/${itemId}`, { status: 'accepted' });

export const dismissItem = (itemId: string) =>
	save('PATCH', `/api/advice/items/${itemId}`, { status: 'dismissed' });

/** `added`: the ids of what came into the plan. */
export const acceptAdvice = (id: string) =>
	save<{ plan: Plan; added: string[] }>('POST', `/api/advice/${id}/accept`, {});

/** Presses wait for the answer to the one before. */
export function oneAtATime(): (send: () => Promise<unknown>) => Promise<void> {
	let sending = false;
	return async (send) => {
		if (sending) return;
		sending = true;
		await send().finally(() => (sending = false));
	};
}
