const PROBE_MS = 5000;

let reachable = $state(true);
let kept = 0;

/** Whether the laptop answered the last request; `navigator.onLine` doesn't know that. */
export const net = {
	get reachable() {
		return reachable;
	}
};

/** For the wrapped `fetch` of `hooks.client.ts`, which sees every request. */
export function setReachable(answered: boolean): void {
	reachable = answered;
}

/** Asks the laptop whether it is there. */
export async function probe(): Promise<boolean> {
	try {
		const response = await fetch('/api/health', {
			cache: 'no-store',
			signal: AbortSignal.timeout(PROBE_MS)
		});
		return response.ok;
	} catch {
		return false;
	}
}

/** Called by a `load` that returns its kept answer because the read failed. */
export function fellBack(): void {
	kept += 1;
}

/** Grows with each such answer, so a refresh knows whether its data is really new. */
export function fallbacks(): number {
	return kept;
}
