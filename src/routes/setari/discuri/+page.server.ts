import { getBars, getEquipment, getPlates } from '#lib/server/db/equipment.js';
import { getDb } from '#lib/server/db/index.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const db = getDb();
	return { equipment: getEquipment(db), bars: getBars(db), plates: getPlates(db) };
};
