import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { Plan, PlanInput, PlanItem } from '#lib/domain/plan.js';

vi.mock('./sync.js', () => ({ refresh: vi.fn() }));
vi.mock('#lib/components/ui/toasts.js', () => ({ showError: vi.fn() }));

const { PlanEditor } = await import('./plan.svelte.js');

const TODAY = '2026-12-25';
const NO_ANSWER = 'Aplicația nu răspunde. Planul nu s-a schimbat.';

const item = (exerciseId: string): PlanItem => ({
	id: exerciseId,
	exerciseId,
	sets: 3,
	targetLow: 5,
	targetHigh: 8,
	weightG: null
});
const stored = (fields: Partial<Plan> = {}): Plan => ({
	id: 'P',
	day: TODAY,
	name: null,
	minutes: 60,
	items: [],
	createdAt: 1,
	updatedAt: 1,
	...fields
});
const minutes = (value: number) => (plan: PlanInput) => ({ ...plan, minutes: value });

type Sent = { url: string; body: PlanInput; answer: (response: Response | Error) => Promise<void> };
let sent: Sent[];
const refresh = vi.fn(() => Promise.resolve());
const onerror = vi.fn();
const flush = () => new Promise<void>((done) => setTimeout(done));

const fetchMock = ((url: string, { body }: RequestInit) =>
	new Promise((done, fail) => {
		sent.push({
			url,
			body: JSON.parse(body as string) as PlanInput,
			answer: (response) => {
				if (response instanceof Error) fail(response);
				else done(response);
				return flush();
			}
		});
	})) as typeof fetch;

/** As the server answers: the plan as it was sent, newer than before. */
const accept = ({ url, body, answer }: Sent, updatedAt: number) =>
	answer(Response.json({ ...body, id: url.split('/').at(-1), createdAt: 1, updatedAt }));

function edit(first: { plan: Plan | null; today?: string }) {
	let data = { today: TODAY, ...first };
	const editor = new PlanEditor(() => data, { fetch: fetchMock, refresh, onerror });
	return {
		editor,
		/** New data of the page, as its effect would pass it on. */
		receive: (next: { plan: Plan | null; today?: string }) => {
			data = { today: TODAY, ...next };
			editor.receive();
		}
	};
}

beforeEach(() => {
	sent = [];
	vi.clearAllMocks();
});

test('an empty plan is shown and nothing is sent until it changes', async () => {
	const { editor } = edit({ plan: null });
	expect(editor.plan).toMatchObject({ day: TODAY, name: null, minutes: 60, items: [] });
	expect(sent).toEqual([]);
	const done = editor.change((plan) => ({ ...plan, items: [item('squat')] }));
	expect(editor.plan.items).toHaveLength(1);
	expect(sent[0].url).toMatch(/^\/api\/plans\/[0-9a-f-]{36}$/);
	expect(sent[0].body).toEqual({ day: TODAY, name: null, minutes: 60, items: [item('squat')] });
	await accept(sent[0], 5);
	expect(await done).toBe(true);
	expect(editor.plan).toMatchObject({ updatedAt: 5 });
	void editor.change(minutes(20));
	expect(sent[1].url).toBe(sent[0].url);
});

test('changes made while one is on its way leave together, the last one wins', async () => {
	const { editor } = edit({ plan: stored() });
	const changes = [20, 40, 90].map((value) => editor.change(minutes(value)));
	expect(editor.plan.minutes).toBe(90);
	expect(sent.map(({ body }) => body.minutes)).toEqual([20]);
	await accept(sent[0], 2);
	expect(editor.plan.minutes).toBe(90);
	expect(sent.map(({ body }) => body.minutes)).toEqual([20, 90]);
	await accept(sent[1], 3);
	expect(await Promise.all(changes)).toEqual([true, true, true]);
	expect(sent).toHaveLength(2);
	expect(editor.plan).toEqual(stored({ minutes: 90, updatedAt: 3 }));
});

test.each([
	['no answer', () => new TypeError('Failed to fetch'), NO_ANSWER],
	['too late', () => new DOMException('late', 'TimeoutError'), NO_ANSWER],
	['an error of the server', () => new Response('<h1>500</h1>', { status: 500 }), NO_ANSWER],
	['a refusal', () => Response.json({ error: 'Prea multe.' }, { status: 400 }), 'Prea multe.']
])('%s: the stored plan comes back', async (_, response, sentence) => {
	const { editor } = edit({ plan: stored() });
	const first = editor.change(minutes(20));
	await accept(sent[0], 2);
	expect(await first).toBe(true);
	const others = [editor.change(minutes(40)), editor.change(minutes(90))];
	await sent[1].answer(response());
	expect(await Promise.all(others)).toEqual([false, false]);
	expect(editor.plan).toEqual(stored({ minutes: 20, updatedAt: 2 }));
	expect(onerror.mock.calls).toEqual([[sentence]]);
	expect(sent).toHaveLength(2);
});

test('another plan of today is taken over', async () => {
	const { editor } = edit({ plan: null });
	const done = editor.change(minutes(20));
	const plan = stored({ id: 'other', items: [item('bench')] });
	await sent[0].answer(Response.json({ error: 'Ai deja un plan.', plan }, { status: 409 }));
	expect(await done).toBe(false);
	expect(editor.plan).toEqual(plan);
	expect(onerror.mock.calls).toEqual([['Ai deja un plan.']]);
	expect(refresh).toHaveBeenCalledTimes(1);
	void editor.change(minutes(40));
	expect(sent[1].url).toBe('/api/plans/other');
});

test('after a refusal without a plan an empty one begins', async () => {
	const { editor, receive } = edit({ plan: stored({ items: [item('bench')] }) });
	const done = editor.change(minutes(20));
	await sent[0].answer(
		Response.json({ error: 'Ziua planului s-a încheiat.', plan: null }, { status: 409 })
	);
	expect(await done).toBe(false);
	expect(editor.plan).toMatchObject({ minutes: 60, items: [] });
	expect(onerror).toHaveBeenCalledTimes(1);
	expect(refresh).toHaveBeenCalledTimes(1);
	receive({ plan: null, today: '2026-12-26' });
	expect(onerror).toHaveBeenCalledTimes(1);
	void editor.change(minutes(40));
	expect(sent[1].url).not.toBe('/api/plans/P');
	expect(sent[1].body).toMatchObject({ day: '2026-12-26', minutes: 40 });
});

test('new data is taken only when it is newer, and nothing waits', async () => {
	const { editor, receive } = edit({ plan: stored({ updatedAt: 5 }) });
	receive({ plan: stored({ minutes: 20, updatedAt: 4 }) });
	expect(editor.plan.minutes).toBe(60);
	receive({ plan: stored({ minutes: 20, updatedAt: 6 }) });
	expect(editor.plan.minutes).toBe(20);

	void editor.change(minutes(40));
	receive({ plan: stored({ minutes: 90, updatedAt: 7 }) });
	expect(editor.plan.minutes).toBe(40);
	await accept(sent[0], 8);
	expect(editor.plan.minutes).toBe(40);

	receive({ plan: stored({ id: 'other', minutes: 20, updatedAt: 1 }) });
	expect(editor.plan).toMatchObject({ id: 'other', minutes: 20 });
});

test('no plan in new data: nothing on the same day, a new one on the next', () => {
	const { editor, receive } = edit({ plan: stored({ items: [item('bench')] }) });
	receive({ plan: null });
	expect(editor.plan.items).toHaveLength(1);
	expect(onerror).not.toHaveBeenCalled();
	receive({ plan: null, today: '2026-12-26' });
	receive({ plan: null, today: '2026-12-26' });
	expect(editor.plan).toMatchObject({ day: '2026-12-26', items: [] });
	expect(onerror.mock.calls).toEqual([['Ziua planului s-a încheiat.']]);
	void editor.change(minutes(20));
	expect(sent[0].url).not.toBe('/api/plans/P');
});

test('each request may take 8 s', async () => {
	const timeout = vi.spyOn(AbortSignal, 'timeout');
	const { editor } = edit({ plan: stored() });
	void editor.change(minutes(20));
	void editor.change(minutes(40));
	await accept(sent[0], 2);
	expect(timeout.mock.calls).toEqual([[8000], [8000]]);
});

describe('a change that the laptop makes', () => {
	/** As `save` gives it: the plan, or null after a refusal. */
	function sender() {
		let answer!: (plan: Plan | null) => Promise<void>;
		const send = vi.fn(
			() =>
				new Promise<Plan | null>((done) => {
					answer = (plan) => {
						done(plan);
						return flush();
					};
				})
		);
		return { send, answer: (plan: Plan | null) => answer(plan) };
	}

	test('waits for what is on its way, then is taken over', async () => {
		const { editor } = edit({ plan: stored({ items: [item('bench')] }) });
		const { send, answer } = sender();
		const before = editor.change(minutes(20));
		const accepted = editor.accept(send);
		void editor.change(minutes(40));
		expect(send).not.toHaveBeenCalled();
		await accept(sent[0], 2);
		expect(await before).toBe(true);
		expect(send).not.toHaveBeenCalled();
		await accept(sent[1], 3);
		expect(send).toHaveBeenCalledTimes(1);
		const items = [item('bench'), item('squat')];
		await answer(stored({ minutes: 40, items, updatedAt: 4 }));
		expect(await accepted).toBe(true);
		expect(editor.plan).toEqual(stored({ minutes: 40, items, updatedAt: 4 }));
		expect(sent).toHaveLength(2);
	});

	test('a change made meanwhile comes on top of it', async () => {
		const { editor } = edit({ plan: stored({ items: [item('bench')] }) });
		const { send, answer } = sender();
		const accepted = editor.accept(send);
		await flush();
		const changed = editor.change((plan) => ({
			...plan,
			items: plan.items.map((each) => (each.id === 'bench' ? { ...each, sets: 5 } : each))
		}));
		expect(editor.plan.items).toEqual([{ ...item('bench'), sets: 5 }]);
		expect(sent).toHaveLength(0);
		await answer(stored({ items: [item('bench'), item('squat')], updatedAt: 2 }));
		expect(await accepted).toBe(true);
		const items = [{ ...item('bench'), sets: 5 }, item('squat')];
		expect(editor.plan.items).toEqual(items);
		expect(sent[0].body.items).toEqual(items);
		await accept(sent[0], 3);
		expect(await changed).toBe(true);
	});

	test('a refusal leaves the plan as it was', async () => {
		const { editor } = edit({ plan: stored() });
		const { send, answer } = sender();
		const accepted = editor.accept(send);
		await flush();
		void editor.change(minutes(20));
		await answer(null);
		expect(await accepted).toBe(false);
		expect(sent[0].body.minutes).toBe(20);
		await accept(sent[0], 2);
		expect(editor.plan).toEqual(stored({ minutes: 20, updatedAt: 2 }));
		expect(onerror).not.toHaveBeenCalled();
	});

	test('it can be the first of the day', async () => {
		const { editor } = edit({ plan: null });
		const { send, answer } = sender();
		const accepted = editor.accept(send);
		await flush();
		await answer(stored({ items: [item('squat')] }));
		expect(await accepted).toBe(true);
		void editor.change(minutes(20));
		expect(sent[0].url).toBe('/api/plans/P');
	});
});
