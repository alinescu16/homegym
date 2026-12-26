import { error } from '@sveltejs/kit';
import { browser } from '$app/env';
import { fellBack } from '#lib/client/net.svelte.js';
import { isDay } from '#lib/domain/day.js';
import type { LogPageData } from '#lib/domain/log.js';
import type { PageLoad } from './$types';

/** The last good answer, only in the browser: the server has other visitors. */
let kept: { id: string; exerciseId: string; data: LogPageData } | undefined;

/** What is known without the laptop about this entry, or about a new one of the same exercise. */
function fromKept(id: string, exerciseId: string | null): LogPageData | null {
	if (!kept) return null;
	const { data } = kept;
	if (kept.id === id) return data;
	if (kept.exerciseId !== exerciseId) return null;
	const { entry, plan } = data;
	// The advice was for the entry that is now the last one.
	return {
		...data,
		entry: null,
		last: entry ?? data.last,
		suggestion: null,
		plan: plan && { ...plan, entries: entry ? [...plan.entries, entry] : plan.entries }
	};
}

export const load: PageLoad = async ({ fetch, params: { entryId }, url }) => {
	const wanted = url.searchParams.get('exercise');
	const day = url.searchParams.get('day') ?? '';
	const page = { day: isDay(day) ? day : null, hideTabs: true };

	let response: Response | undefined;
	try {
		const query = wanted ? `?${new URLSearchParams({ exercise: wanted })}` : '';
		response = await fetch(`/api/log/${entryId}${query}`);
		if (response.ok) {
			const data = (await response.json()) as LogPageData;
			const exerciseId = data.entry?.exerciseId ?? data.exercise?.id ?? '';
			if (browser) kept = { id: entryId, exerciseId, data };
			return { log: data, ...page };
		}
	} catch {
		// The same as an answer that isn't the data.
	}
	if (response?.status === 404) error(404);
	const data = fromKept(entryId, wanted);
	if (!data) error(503, { message: 'Aplicația nu răspunde', offline: true });
	fellBack();
	return { log: data, ...page };
};
