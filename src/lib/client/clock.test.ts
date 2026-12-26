import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const START = Date.UTC(2026, 11, 25, 9, 5);
let clock: typeof import('./clock.js');

beforeEach(async () => {
	vi.useFakeTimers({ now: START });
	vi.resetModules();
	clock = await import('./clock.js');
});
afterEach(() => vi.useRealTimers());

const offset = () => clock.now() - Date.now();
/** An answer that says the server is `ms` ahead, `roundTrip` after it was asked for. */
const sample = (ms: number, roundTrip?: number) =>
	clock.syncClock(Date.now() + ms, roundTrip === undefined ? undefined : Date.now() - roundTrip);

test('without an answer it is the own clock', () => {
	expect(clock.now()).toBe(START);
});

test('the largest difference counts: slow answers only make it smaller', () => {
	for (const ms of [-3000, -40, -900]) sample(ms, 100);
	expect(offset()).toBe(-40);
});

test('a phone that is behind gets the time of the server', () => {
	sample(120_000);
	expect(clock.now()).toBe(START + 120_000);
	vi.advanceTimersByTime(5000);
	expect(clock.now()).toBe(START + 125_000);
});

test('after the phone corrects its own clock, a quick answer resets it', () => {
	sample(600_000, 200);
	sample(0, 200);
	expect(offset()).toBe(0);
});

test.each([
	['a round trip of 5 s', 0, 5000],
	['a negative round trip', 0, -1],
	['an unknown round trip', 0, undefined],
	['a difference of exactly 4.5 minutes', 600_000 - 270_000, 200]
])('%s resets nothing', (_name, ms, roundTrip) => {
	sample(600_000, 200);
	sample(ms, roundTrip);
	expect(offset()).toBe(600_000);
	sample(600_000 - 270_001, 4999);
	expect(offset()).toBe(329_999);
});
