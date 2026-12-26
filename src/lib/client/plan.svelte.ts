import { untrack } from 'svelte';
import { showError } from '#lib/components/ui/toasts.js';
import { newPlan, type Plan, type PlanInput } from '#lib/domain/plan.js';
import { refresh } from './sync.js';

type Source = { plan: Plan | null; today: string };
type Deps = {
	fetch: typeof fetch;
	refresh: () => Promise<void>;
	onerror: (message: string) => void;
};

const TIMEOUT_MS = 8000;
const NO_ANSWER = 'Aplicația nu răspunde. Planul nu s-a schimbat.';
const DAY_OVER = 'Ziua planului s-a încheiat.';

type Change = { edit: (plan: PlanInput) => PlanInput; resolve: (stored: boolean) => void };

/** What the laptop said to a change. */
type Answer =
	| { plan: Plan }
	| { refused: string }
	| { refused: string; /** Of today, if any. */ now: Plan | null };

/**
 * The plan of a page: a change is shown at once and the whole plan is sent
 * after it, one request at a time. What isn't stored goes back. Create it in a
 * component, whose `data` it follows.
 */
export class PlanEditor {
	#source: () => Source;
	#deps: Deps;
	/** As the laptop has it; null until the first change of a new one. */
	#stored: Plan | null;
	/** Of the plan on screen, stored or not. */
	#id: string;
	#shown: Plan | PlanInput = $state.raw()!;
	/** One that was refused, which older data may still hold. */
	#overId: string | null = null;
	#sending = false;
	/** The changes since the last request left. */
	#waiting: Change[] = [];
	/** Changes that the laptop makes; they go after ours. */
	#accepting: { send: () => Promise<Plan | null>; resolve: (done: boolean) => void }[] = [];

	constructor(
		source: () => Source,
		deps: Deps = { fetch: (...args) => fetch(...args), refresh, onerror: showError }
	) {
		this.#source = source;
		this.#deps = deps;
		const { plan, today } = untrack(source);
		this.#stored = plan;
		this.#id = plan?.id ?? crypto.randomUUID();
		this.#shown = plan ?? newPlan(today);
		$effect(() => {
			source();
			untrack(() => this.receive());
		});
	}

	get plan(): Plan | PlanInput {
		return this.#shown;
	}

	/** Shows it at once; true once it is stored. */
	change(edit: (plan: PlanInput) => PlanInput): Promise<boolean> {
		this.#shown = edit(this.#shown);
		const done = new Promise<boolean>((resolve) => this.#waiting.push({ edit, resolve }));
		if (!this.#sending) void this.#sendAll();
		return done;
	}

	/**
	 * For a change that the laptop makes: `send` runs once everything before is stored, and gives
	 * the new plan, or null when there is none. True once the plan is on screen.
	 */
	accept(send: () => Promise<Plan | null>): Promise<boolean> {
		const done = new Promise<boolean>((resolve) => this.#accepting.push({ send, resolve }));
		if (!this.#sending) void this.#sendAll();
		return done;
	}

	/** Called when the data of the page is new; it may be older than what was stored since. */
	receive(): void {
		if (this.#sending) return;
		const { plan, today } = this.#source();
		if (plan) {
			const known = this.#stored;
			const isNew = plan.id !== known?.id || plan.updatedAt > known.updatedAt;
			if (isNew && plan.id !== this.#overId) this.#take(plan);
		} else if (this.#shown.day !== null && today > this.#shown.day) {
			const hadPlan = this.#stored !== null;
			this.#begin(today);
			if (hadPlan) this.#deps.onerror(DAY_OVER);
		}
	}

	#take(plan: Plan): void {
		this.#stored = plan;
		this.#id = plan.id;
		this.#shown = plan;
	}

	#begin(day: string): void {
		this.#stored = null;
		this.#id = crypto.randomUUID();
		this.#shown = newPlan(day);
	}

	async #sendAll(): Promise<void> {
		this.#sending = true;
		while (this.#waiting.length > 0 || this.#accepting.length > 0) {
			if (this.#waiting.length === 0) {
				await this.#acceptNext();
				continue;
			}
			const included = this.#waiting;
			this.#waiting = [];
			const answer = await this.#send();
			if ('plan' in answer) {
				this.#stored = answer.plan;
				// Else a newer change is on screen already.
				if (this.#waiting.length === 0) this.#shown = answer.plan;
				for (const { resolve } of included) resolve(true);
				continue;
			}
			const lost = [...included, ...this.#waiting];
			this.#waiting = [];
			if ('now' in answer) {
				this.#overId = this.#id;
				if (answer.now) this.#take(answer.now);
				else this.#begin(this.#source().today);
				void this.#deps.refresh();
			} else {
				this.#shown = this.#stored ?? newPlan(this.#source().today);
			}
			this.#deps.onerror(answer.refused);
			for (const { resolve } of lost) resolve(false);
		}
		this.#sending = false;
		this.receive();
	}

	async #acceptNext(): Promise<void> {
		const { send, resolve } = this.#accepting.shift()!;
		const plan = await send().catch(() => null);
		if (plan) {
			this.#take(plan);
			// What was changed meanwhile was changed in the plan before it.
			for (const { edit } of this.#waiting) this.#shown = edit(this.#shown);
		}
		resolve(plan !== null);
	}

	async #send(): Promise<Answer> {
		const { day, name, minutes, items } = this.#shown;
		let response: Response;
		let body: unknown;
		try {
			response = await this.#deps.fetch(`/api/plans/${this.#id}`, {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				signal: AbortSignal.timeout(TIMEOUT_MS),
				body: JSON.stringify({ day, name, minutes, items })
			});
			body = await response.json();
		} catch {
			return { refused: NO_ANSWER };
		}
		if (response.ok) return { plan: body as Plan };
		const { error, plan = null } = body as { error?: string; plan?: Plan | null };
		if (response.status >= 500 || !error) return { refused: NO_ANSWER };
		return response.status === 409 ? { refused: error, now: plan } : { refused: error };
	}
}
