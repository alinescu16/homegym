import {
	applyEntry,
	applyFixes,
	applySet,
	liveSets,
	settle,
	type EntryChanges,
	type EntryWithSets,
	type LogEntry,
	type LogSet,
	type SetChanges
} from './log.js';

/** A change on its way to the server, made at `at`. */
export type QueueItem = { key: string; at: number } & (
	| { kind: 'entry'; id: string; changes: EntryChanges }
	| { kind: 'set'; id: string; changes: SetChanges }
);

/** What this device knows beyond the data of the page. */
export type LocalLog = {
	/** Records the server answered with, maybe after the page read its data. */
	answers: { entries: LogEntry[]; sets: LogSet[] };
	/** In the order in which they were made. */
	queue: QueueItem[];
	/** Ids being deleted, while that can be undone. */
	hidden: string[];
};

function keepNewest<R extends { id: string; updatedAt: number }>(
	records: Map<string, R>,
	record: R
): void {
	const known = records.get(record.id);
	if (!known || record.updatedAt > known.updatedAt) records.set(record.id, record);
}

/**
 * The log as this device should show it: the page's data (an entry may be in it
 * twice), then newer answers, then waiting changes, without what is hidden,
 * settled by the same rules as on the server.
 */
export function mergeLog(
	base: EntryWithSets[],
	{ answers, queue, hidden }: LocalLog,
	now: number,
	tz: string
): EntryWithSets[] {
	const entries = new Map<string, LogEntry>();
	const sets = new Map<string, LogSet>();
	for (const { sets: own, ...entry } of base) {
		keepNewest(entries, entry);
		for (const set of own) keepNewest(sets, set);
	}
	for (const entry of answers.entries) keepNewest(entries, entry);
	for (const set of answers.sets) keepNewest(sets, set);
	for (const { kind, id, changes, at } of queue) {
		if (kind === 'entry') {
			const next = applyEntry(entries.get(id) ?? null, id, changes, at, tz);
			if (next) entries.set(id, next);
		} else {
			const next = applySet(sets.get(id) ?? null, id, changes, at);
			if (next) sets.set(id, next);
		}
	}
	for (const id of hidden) {
		entries.delete(id);
		sets.delete(id);
	}

	const setsOf = Map.groupBy(sets.values(), (set) => set.entryId);
	const merged = [...entries.values()]
		.filter((entry) => entry.deletedAt === null)
		.map((entry) => ({ ...entry, sets: liveSets(setsOf.get(entry.id) ?? []) }))
		.sort(
			(a, b) => a.startedAt - b.startedAt || a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)
		);
	return applyFixes(merged, settle(merged, now));
}
