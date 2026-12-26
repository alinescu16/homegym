/** A day is `YYYY-MM-DD`. */

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(tz: string): Intl.DateTimeFormat {
	let formatter = formatters.get(tz);
	if (!formatter) {
		formatter = new Intl.DateTimeFormat('ro', {
			timeZone: tz,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23'
		});
		formatters.set(tz, formatter);
	}
	return formatter;
}

function partOf(ms: number, tz: string): (type: Intl.DateTimeFormatPartTypes) => string {
	const parts = formatterFor(tz).formatToParts(ms);
	return (type) => parts.find((p) => p.type === type)!.value;
}

/** The day on which the instant `ms` falls in the time zone `tz`. */
export function dayOf(ms: number, tz: string): string {
	const part = partOf(ms, tz);
	return `${part('year')}-${part('month')}-${part('day')}`;
}

/** The time on the clocks of `tz`: "16:02" */
export function timeOf(ms: number, tz: string): string {
	const part = partOf(ms, tz);
	return `${part('hour')}:${part('minute')}`;
}

const DAY_MS = 24 * 60 * 60_000;

/** The instant at which the clocks of `tz` show `time` on `day`; one they skip moves later. */
export function atTime(day: string, time: string, tz: string): number {
	const asUtc = (d: string, t: string) => Date.parse(`${d}T${t}:00Z`);
	const wanted = asUtc(day, time);
	const shows = (ms: number) => asUtc(dayOf(ms, tz), timeOf(ms, tz));
	// The offsets of the day before and the day after: around a change they differ.
	const candidates = [wanted - DAY_MS, wanted + DAY_MS]
		.map((near) => wanted - (shows(near) - near))
		.sort((a, b) => a - b);
	return candidates.find((ms) => shows(ms) === wanted) ?? candidates[1];
}

/** Calendar arithmetic in UTC, where every day has 24 hours. */
export function addDays(day: string, n: number): string {
	const date = new Date(`${day}T00:00:00Z`);
	date.setUTCDate(date.getUTCDate() + n);
	return date.toISOString().slice(0, 10);
}

/** Monday to Sunday. */
export function weekOf(day: string): string[] {
	const fromMonday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
	return Array.from({ length: 7 }, (_, index) => addDays(day, index - fromMonday));
}

/** True for a day that exists, written `YYYY-MM-DD`. */
export function isDay(text: string): boolean {
	return (
		/^\d{4}-\d{2}-\d{2}$/.test(text) &&
		!Number.isNaN(Date.parse(`${text}T00:00:00Z`)) &&
		addDays(text, 0) === text
	);
}
