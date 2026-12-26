import { json } from '@sveltejs/kit';
import { version } from '$app/env';
import { getDb } from '#lib/server/db/index.js';
import { schemaVersion } from '#lib/server/db/migrate.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () =>
	json({ ok: true, version, schema: schemaVersion(getDb()) });
