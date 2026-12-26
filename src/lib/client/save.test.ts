import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const refresh = vi.fn(() => Promise.resolve());
const showError = vi.fn();
const lastRead = vi.fn(() => Promise.resolve());
vi.mock('./sync.js', () => ({ refresh, lastRead }));
vi.mock('#lib/components/ui/toasts.js', () => ({ showError }));

const { isSaving, save } = await import('./save.js');

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal('fetch', fetchMock);

beforeEach(() => {
	vi.clearAllMocks();
	fetchMock.mockReset();
	vi.useFakeTimers();
});
// Lets a wait for the laptop end, so that none leaks into the next test.
afterEach(async () => {
	fetchMock.mockImplementation(() => Promise.resolve(Response.json({ ok: true })));
	await vi.advanceTimersByTimeAsync(60_000);
	vi.useRealTimers();
});

test('requests leave one at a time, in order, with one refresh at the end', async () => {
	const answers: (() => void)[] = [];
	fetchMock.mockImplementation(
		(url) => new Promise((done) => answers.push(() => done(Response.json({ url }))))
	);
	const first = save('PUT', '/a', { count: 1 });
	const second = save('PUT', '/b', { count: 2 });
	await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
	expect(isSaving()).toBe(true);
	answers[0]();
	expect(await first).toEqual({ url: '/a' });
	await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
	expect(refresh).not.toHaveBeenCalled();
	answers[1]();
	expect(await second).toEqual({ url: '/b' });
	expect(isSaving()).toBe(false);
	expect(refresh).toHaveBeenCalledTimes(1);
	expect(fetchMock.mock.calls[1][1]).toMatchObject({
		method: 'PUT',
		body: '{"count":2}',
		headers: { 'content-type': 'application/json' }
	});
});

test('data that was being read since before the answer is not taken for new', async () => {
	let readEnds = () => {};
	lastRead.mockReturnValueOnce(new Promise((done) => (readEnds = done)));
	fetchMock.mockResolvedValueOnce(Response.json({ ok: true }));
	const saved = save('PATCH', '/a', {});
	await vi.waitFor(() => expect(lastRead).toHaveBeenCalled());
	await vi.advanceTimersByTimeAsync(100);
	expect(isSaving()).toBe(true);
	expect(refresh).not.toHaveBeenCalled();
	readEnds();
	await saved;
	expect(isSaving()).toBe(false);
	expect(refresh).toHaveBeenCalledTimes(1);
});

test("a refusal shows the server's sentence, and the next request still leaves", async () => {
	fetchMock
		.mockResolvedValueOnce(Response.json({ error: 'Nu merge.' }, { status: 400 }))
		.mockResolvedValueOnce(Response.json({ ok: true }));
	const results = await Promise.all([save('PATCH', '/a', {}), save('DELETE', '/b')]);
	expect(results).toEqual([null, { ok: true }]);
	expect(showError.mock.calls).toEqual([['Nu merge.']]);
});

test('without an answer it says so and leaves the page as it is', async () => {
	fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
	expect(await save('DELETE', '/a')).toBeNull();
	expect(showError).toHaveBeenCalledWith('Aplicația nu răspunde. Modificarea nu s-a salvat.');
	expect(refresh).not.toHaveBeenCalled();
});

test('an error page instead of JSON still gets a sentence', async () => {
	fetchMock.mockResolvedValueOnce(new Response('<h1>500</h1>', { status: 500 }));
	expect(await save('DELETE', '/a')).toBeNull();
	expect(showError).toHaveBeenCalledWith('Modificarea nu s-a salvat.');
});

test('a burst that ends without an answer reloads once the laptop is back', async () => {
	fetchMock
		.mockResolvedValueOnce(Response.json({ count: 1 }))
		.mockRejectedValue(new TypeError('Failed to fetch'));
	const results = await Promise.all([save('PUT', '/a', {}), save('PUT', '/b', {})]);
	expect(results).toEqual([{ count: 1 }, null]);
	await vi.advanceTimersByTimeAsync(7000);
	expect(fetchMock.mock.calls.slice(2).map(([url]) => url)).toEqual(['/api/health', '/api/health']);
	expect(refresh).not.toHaveBeenCalled();

	fetchMock.mockImplementation(() => Promise.resolve(Response.json({ ok: true })));
	await vi.advanceTimersByTimeAsync(60_000);
	expect(refresh).toHaveBeenCalledTimes(1);
	expect(fetchMock).toHaveBeenCalledTimes(5);
});

test('a change made while waiting for the laptop takes over the reload', async () => {
	fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
	await save('PUT', '/a', {});
	fetchMock.mockImplementation(() => Promise.resolve(Response.json({ ok: true })));
	await save('PUT', '/b', {});
	expect(refresh).toHaveBeenCalledTimes(1);
});
