import { usesClaude } from '#lib/server/advice/runner.js';
import { getDb } from '#lib/server/db/index.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({ useClaude: usesClaude(getDb()) });
