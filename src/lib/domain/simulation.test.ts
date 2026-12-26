import { describe, expect, test } from 'vitest';
import { catalog } from '../server/library.js';
import { addDays } from './day.js';
import { entry, set } from './log-fixtures.js';
import type { EntryWithSets } from './log.js';
import { buildableWeights, type Bars, type Load } from './plates.js';
import { suggestNext } from './progression.js';
import { checkRules, DEFAULT_LIMITS, type DayCounts, type RulesInput } from './rules.js';

/** Twelve weeks of training, to see what the rules lead to, not only what they say once. */

const DAY = 24 * 60 * 60_000;
const DAYS = 12 * 7;
const kg = (weightG: number) => weightG * 1000;
const plates = [
	[2.5, 4],
	[5, 4],
	[10, 4],
	[15, 2],
	[20, 2]
].map(([weight, count]) => ({ weightG: kg(weight), count }));
const bars: Bars = {
	olympic: { weightG: kg(15), maxPerEndG: null },
	z: { weightG: null, maxPerEndG: null },
	dumbbell: { weightG: null, maxPerEndG: null }
};

type Lift = { load: Load; targetLow: number; targetHigh: number; maxG: number };
const LIFTS: Record<string, Lift> = {
	bench: { load: 'barbell', targetLow: 5, targetHigh: 8, maxG: kg(45) },
	deadlift: { load: 'barbell', targetLow: 5, targetHigh: 8, maxG: kg(90) },
	'light dumbbells': { load: 'dumbbell_pair', targetLow: 8, targetHigh: 12, maxG: kg(11) },
	'heavy dumbbells': { load: 'dumbbell_pair', targetLow: 8, targetHigh: 12, maxG: kg(24) }
};
/** What is done with a proposal: just that, or as much as goes, leaving one rep. */
const HABITS = {
	obeys: (asked: number, possible: number) => Math.min(asked, possible),
	eager: (_: number, possible: number) => Math.min(20, Math.max(possible - 1, 0))
};
/** Days between two times, with a break in the middle. */
const BREAKS = [0, 24, 45, 100];

type Time = { day: number; weightG: number; reps: number[]; targetReps: number };

function train(lift: Lift, does: (typeof HABITS)['obeys'], breakDays: number): Time[] {
	const weights = buildableWeights(lift.load, bars, plates);
	const history: EntryWithSets[] = [];
	const times: Time[] = [];
	for (let time = 0; time < DAYS / 3.5; time++) {
		const day = Math.floor(time * 3.5) + (time >= 12 ? breakDays : 0);
		const { weightG, targetReps } = suggestNext(history, lift, weights, day * DAY)!;
		// Stronger by 1% each time, and weaker by a tenth after a break.
		const maxG = lift.maxG * 1.01 ** time * (time >= 12 && breakDays ? 0.9 : 1);
		const possible = Math.max(0, Math.floor(30 * (maxG / weightG - 1)));
		const reps = [1, 0.92, 0.85].map((share) => does(targetReps, Math.floor(possible * share)));
		const startedAt = day * DAY;
		const sets = reps.map((count, index) =>
			set({ id: `${index}`, startedAt: startedAt + index, reps: count, weightG })
		);
		history.unshift(entry({ startedAt, sets }));
		times.push({ day, weightG, reps, targetReps });
	}
	return times;
}

const runs = Object.entries(LIFTS).flatMap(([name, lift]) =>
	Object.entries(HABITS).flatMap(([habit, does]) =>
		BREAKS.map((breakDays) => ({ name, habit, breakDays, lift, does }))
	)
);

describe('the weights', () => {
	test.each(runs)('$name, $habit, break of $breakDays days', ({ lift, does, breakDays }) => {
		const times = train(lift, does, breakDays);
		const real = times.map(({ reps }) => reps.some((count) => count >= lift.targetLow / 2));
		for (const [index, { day, weightG, targetReps }] of times.entries()) {
			expect(targetReps).toBeLessThanOrEqual(20);
			const past = times[index - 1];
			// What was far too heavy isn't asked for again before the lighter one was done anew.
			if (index > 1 && !real[index - 1] && past.weightG > times[index - 2].weightG) {
				expect(weightG).toBeLessThan(past.weightG);
			}
			const from = real.lastIndexOf(true, index - 1);
			if (index === 0 || from === -1) continue;
			const before = times[from];
			if (day - times[index - 1].day > 21) {
				expect(weightG).toBeLessThanOrEqual(before.weightG);
				expect(targetReps).toBe(lift.targetLow);
			}
			if (weightG > before.weightG * 1.15) {
				// At least the two extra reps that the smallest big jump asks for.
				expect(Math.min(...before.reps)).toBeGreaterThanOrEqual(lift.targetHigh + 2);
			}
		}
		// It does lead somewhere.
		const grew = (time: Time) =>
			time.weightG > times[0].weightG || time.targetReps > lift.targetHigh;
		expect(times.some(grew)).toBe(true);
	});
});

type Session = [exerciseId: string, sets: number][];
const A: Session = [
	['squat', 3],
	['bench', 3],
	['bbrow', 3]
];
const B: Session = [
	['deadlift', 3],
	['ohp', 3],
	['bbrow', 3],
	['pushup', 2]
];
const on = (days: number[], session: Session, day: number): Session =>
	days.includes(day % 7) ? session : [];
const weekOfDay = (day: number) => Math.floor(day / 7);

const SCHEDULES: Record<string, { plan: (day: number) => Session; most: number }> = {
	'three days a week': {
		plan: (day) => on([0, 2, 4], (weekOfDay(day) + (day % 7) / 2) % 2 ? A : B, day),
		most: 0
	},
	'one, two, then three days': {
		plan: (day) => on([0, 2, 4].slice(0, weekOfDay(day) + 1), A, day),
		most: 0
	},
	'two weeks off': {
		plan: (day) => ([4, 5].includes(weekOfDay(day)) ? [] : on([0, 2, 4], A, day)),
		most: 0
	},
	'three and two days in turn': {
		plan: (day) => on(weekOfDay(day) % 2 ? [0, 3] : [0, 2, 4], A, day),
		most: 1
	},
	'four and two long days in turn': {
		plan: (day) => on(weekOfDay(day) % 2 ? [0, 3] : [0, 2, 4, 5], [...A, ...B], day),
		most: 2
	},
	'twice as much from the seventh week on': {
		plan: (day) => on([0, 2, 4], weekOfDay(day) < 6 ? A : [...A, ...A], day),
		most: 4
	}
};

describe('growing too fast', () => {
	const musclesOf: RulesInput['musclesOf'] = (id) => {
		const { countsSets, mainMuscles, helpMuscles } = catalog().get(id)!;
		return countsSets ? { main: mainMuscles, help: helpMuscles } : { main: [], help: [] };
	};

	test.each(Object.entries(SCHEDULES))('%s', (_, { plan, most }) => {
		const days: DayCounts[] = [];
		const perMonth = [0, 0, 0];
		const warnedDays: number[] = [];
		for (let day = 0; day < DAYS; day++) {
			const today = addDays('2027-01-04', day);
			const counts = plan(day).map(([exerciseId, sets]) => ({ exerciseId, sets }));
			if (counts.length) days.push({ day: today, counts });
			const given = { today, days, firstDay: '2027-01-04', limits: DEFAULT_LIMITS, musclesOf };
			const lines = checkRules(given).filter(({ id }) => id === 'too_fast').length;
			expect(lines).toBeLessThanOrEqual(1);
			perMonth[Math.floor(day / 28)] += lines;
			if (lines) warnedDays.push(day);
		}
		expect(Math.max(...perMonth)).toBeLessThanOrEqual(most);
		expect(warnedDays.every((day) => day >= 21)).toBe(true);
		if (most === 4) expect(warnedDays.length).toBeGreaterThan(0);
	});
});
