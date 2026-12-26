import { getEnv } from '#lib/server/env.js';
import { catalog } from '#lib/server/library.js';
import { serveMedia } from '#lib/server/media.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, request }) =>
	serveMedia(request, getEnv().mediaDir, params.file, (id) => catalog().has(id));

export const HEAD = GET;
