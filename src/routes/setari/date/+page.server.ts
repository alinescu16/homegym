import { dayOf } from '#lib/domain/day.js';
import { getBackups } from '#lib/server/backup.js';
import { getEnv } from '#lib/server/env.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
	backup: getBackups().status(),
	today: dayOf(Date.now(), getEnv().tz)
});
