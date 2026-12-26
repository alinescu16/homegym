import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { safeParse, type GenericSchema, type InferOutput } from 'valibot';

/** The error shape of every endpoint; `message` is a Romanian sentence. */
export function apiError(status: number, message: string): Response {
	return Response.json({ error: message }, { status });
}

const OWN_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Only the names of this computer: a foreign page can make its own name lead here, and then
 * the browser lets it read everything. Returns the refusal, or null.
 */
export function checkHost(
	hostname: string,
	configured: string,
	allowed: string[] = []
): Response | null {
	const name = hostname.toLowerCase();
	const own = configured.toLowerCase();
	const isOwn =
		OWN_HOSTS.has(name) ||
		name.endsWith('.ts.net') ||
		allowed.includes(name) ||
		name === (own.includes(':') ? `[${own}]` : own);
	return isOwn ? null : apiError(403, 'Cererea a fost refuzată: adresa nu e a aplicației.');
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * A request that changes something must be JSON and come from a page on `host`.
 * Only hosts are compared: over plain HTTP the server still believes it is https.
 * Returns the refusal, or null when the request may pass.
 */
export function checkMutation(request: Request, host: string): Response | null {
	if (SAFE_METHODS.has(request.method)) return null;
	const type = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
	const origin = URL.parse(request.headers.get('origin') ?? '');
	if (type === 'application/json' && origin?.host === host.toLowerCase()) return null;
	return apiError(403, 'Cererea a fost refuzată: nu vine din aplicație.');
}

const pack = promisify(gzip);
/** Below it, one packet holds the answer anyway. */
const WORTH_PACKING = 1400;

/** Pages and data, a fifth of their size; files and the stream of events pass as they are. */
export async function compress(request: Request, response: Response): Promise<Response> {
	const type = response.headers.get('content-type') ?? '';
	if (
		!response.body ||
		!/^(text\/html|application\/json)/.test(type) ||
		response.headers.has('content-encoding') ||
		response.headers.has('content-disposition') ||
		!/\bgzip\b/.test(request.headers.get('accept-encoding') ?? '')
	) {
		return response;
	}
	const { status } = response;
	const headers = new Headers(response.headers);
	headers.append('vary', 'Accept-Encoding');
	const body = new Uint8Array(await response.arrayBuffer());
	if (body.length < WORTH_PACKING) return new Response(body, { status, headers });
	headers.set('content-encoding', 'gzip');
	headers.delete('content-length');
	return new Response(new Uint8Array(await pack(body)), { status, headers });
}

/** The JSON body checked against `schema`, or the refusal to answer with. */
export async function readBody<S extends GenericSchema>(
	request: Request,
	schema: S
): Promise<{ data: InferOutput<S> } | { response: Response }> {
	const body: unknown = await request.json().catch(() => undefined);
	const result = safeParse(schema, body);
	if (result.success) return { data: result.output };
	return { response: apiError(400, 'Datele trimise nu sunt corecte.') };
}
