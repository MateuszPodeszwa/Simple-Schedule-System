// src/routes/calculator/+page.server.js
import { redirect } from '@sveltejs/kit';

/**
 * The old calculator address now opens the new Shift Hours app, so existing links and QR codes keep working.
 * The previous calculator component is kept in +page.svelte for reference.
 * @example GET /calculator -> 302 /shift-hours/
 */
export function load() {
    throw redirect(302, '/shift-hours/');
}
