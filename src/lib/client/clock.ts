/** The clock of the server, as well as this device knows it. */

/** Beyond this a smaller difference isn't a slow answer: the device corrected its own clock. */
const CORRECTED_MS = 4.5 * 60_000;
const QUICK_MS = 5000;

let offset: number | undefined;

/**
 * Learns from an answer that carried the server's time. A slow answer only makes
 * the difference look smaller, so the largest one seen is the right one.
 * `sentAt` is `Date.now()` just before the request, when that is known.
 */
export function syncClock(serverNow: number, sentAt?: number): void {
	const received = Date.now();
	const sample = serverNow - received;
	const roundTrip = sentAt === undefined ? Infinity : received - sentAt;
	const isQuick = roundTrip >= 0 && roundTrip < QUICK_MS;
	if (offset === undefined || sample > offset || (isQuick && sample < offset - CORRECTED_MS)) {
		offset = sample;
	}
}

/** `Date.now()` on the server. */
export function now(): number {
	return Date.now() + (offset ?? 0);
}
