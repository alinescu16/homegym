import { getEquipment } from '#lib/server/db/equipment.js';
import { getDb } from '#lib/server/db/index.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({ equipment: getEquipment(getDb()) });
