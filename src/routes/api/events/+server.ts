import { eventStream } from '#lib/server/events.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => eventStream();
