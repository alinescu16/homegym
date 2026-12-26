import { getDb } from '#lib/server/db/index.js';
import { getLimits } from '#lib/server/rules.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({ limits: getLimits(getDb()) });
