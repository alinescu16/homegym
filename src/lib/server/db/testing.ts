import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { giveEquipment } from '../../../../tests/equipment.js';
import { openDatabase } from './migrate.js';

/** A fresh migrated database in its own folder, with the equipment of the tests; `close` removes it. */
export function createTestDb({ asNew = false } = {}): {
	db: DatabaseSync;
	dataDir: string;
	close: () => void;
} {
	const dataDir = mkdtempSync(join(tmpdir(), 'homegym-db-'));
	const db = openDatabase(dataDir);
	if (!asNew) giveEquipment(db);
	return {
		db,
		dataDir,
		close: () => {
			db.close();
			rmSync(dataDir, { recursive: true, force: true });
		}
	};
}
