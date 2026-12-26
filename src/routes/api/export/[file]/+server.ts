import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { dayOf } from '#lib/domain/day.js';
import { exportCsv } from '#lib/domain/export.js';
import { vacuumInto } from '#lib/server/backup.js';
import { getDb } from '#lib/server/db/index.js';
import { readAll } from '#lib/server/db/log.js';
import { getEnv } from '#lib/server/env.js';
import { apiError } from '#lib/server/http.js';
import type { RequestHandler } from './$types';

/** The whole database as one file, also what is still only in its `-wal`. */
function wholeDatabase(db: DatabaseSync): Uint8Array<ArrayBuffer> {
	const folder = mkdtempSync(join(tmpdir(), 'homegym-export-'));
	try {
		const file = join(folder, 'homegym.db');
		vacuumInto(db, file);
		return new Uint8Array(readFileSync(file));
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

export const GET: RequestHandler = ({ params: { file } }) => {
	const db = getDb();
	const now = Date.now();
	const { tz } = getEnv();
	const download = (body: BodyInit, type: string, extension: string) =>
		new Response(body, {
			headers: {
				'content-type': type,
				'content-disposition': `attachment; filename="homegym-${dayOf(now, tz)}.${extension}"`,
				'cache-control': 'no-store'
			}
		});
	if (file === 'jurnal.csv') {
		return download(exportCsv(readAll(db, now), tz), 'text/csv; charset=utf-8', 'csv');
	}
	if (file === 'homegym.db') return download(wholeDatabase(db), 'application/vnd.sqlite3', 'db');
	return apiError(404, 'Nu există un fișier cu numele acesta.');
};
