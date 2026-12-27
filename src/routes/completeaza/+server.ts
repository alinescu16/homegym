import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/** The suggestions had a page of their own: a phone may still have it open. */
export const GET: RequestHandler = () => redirect(307, '/plan');
