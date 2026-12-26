import { addDays } from './day.js';

const kg = new Intl.NumberFormat('ro', { maximumFractionDigits: 3 });

const dayParts: Intl.DateTimeFormatOptions = {
	timeZone: 'UTC',
	weekday: 'long',
	day: 'numeric',
	month: 'long'
};
const thisYear = new Intl.DateTimeFormat('ro', dayParts);
const otherYear = new Intl.DateTimeFormat('ro', { ...dayParts, year: 'numeric' });

/** Kilograms without the unit: "2,5" */
export function formatKgNumber(grams: number): string {
	return kg.format(grams / 1000);
}

export function formatKg(grams: number): string {
	return `${formatKgNumber(grams)} kg`;
}

/** Grams from typed kilograms, with a comma or a point and at most two decimals; else null. */
export function parseKg(text: string): number | null {
	const match = /^(\d+)(?:[.,](\d{1,2}))?\s*(?:kg)?$/i.exec(text.trim());
	return match ? Math.round(Number(`${match[1]}.${match[2] ?? 0}`) * 1000) : null;
}

/** "1 set", "19 seturi", "20 de seturi" */
export function countText(n: number, one: string, few: string): string {
	if (n === 1) return `${n} ${one}`;
	const rest = n % 100;
	return n === 0 || (rest >= 1 && rest <= 19) ? `${n} ${few}` : `${n} de ${few}`;
}

/** `m:ss`, or `h:mm:ss` from one hour; whole seconds, never below zero. */
export function formatClock(ms: number): string {
	const total = Math.max(0, Math.floor(ms / 1000));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor(total / 60) % 60;
	const seconds = String(total % 60).padStart(2, '0');
	return hours
		? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
		: `${minutes}:${seconds}`;
}

/** "vineri, 25 decembrie" */
export function formatDate(day: string): string {
	return thisYear.format(new Date(`${day}T00:00:00Z`));
}

/** "vineri, 12 decembrie", with the year only when it differs from today's. */
export function formatDateIn(day: string, today: string): string {
	return day.slice(0, 4) === today.slice(0, 4)
		? formatDate(day)
		: otherYear.format(new Date(`${day}T00:00:00Z`));
}

/** The same without the weekday: "12 decembrie", "12 decembrie 2025" */
export function shortDate(day: string, today: string): string {
	const text = formatDateIn(day, today);
	return text.slice(text.indexOf(', ') + 2);
}

/** "azi", "ieri" or the date without the weekday, inside a sentence. */
export function shortDay(day: string, today: string): string {
	if (day === today) return 'azi';
	return day === addDays(today, -1) ? 'ieri' : shortDate(day, today);
}

/** "Azi", "Ieri" or the date, with the year only when it differs from today's. */
export function formatDay(day: string, today: string): string {
	if (day === today) return 'Azi';
	if (day === addDays(today, -1)) return 'Ieri';
	return formatDateIn(day, today);
}

/** "96 KB", "4,4 MB" */
export function formatBytes(bytes: number): string {
	const kilobytes = bytes / 1024;
	if (kilobytes < 1000) return `${Math.ceil(kilobytes)} KB`;
	return `${(kilobytes / 1024).toFixed(1).replace('.', ',')} MB`;
}
