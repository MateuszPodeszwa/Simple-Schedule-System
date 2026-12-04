// src/routes/+page.server.js
import { redirect } from '@sveltejs/kit';

/**
 * Sends the home page to the Shift Hours app (static/shift-hours), which the QR code on the board opens.
 * @example GET / -> 302 /shift-hours/
 */
export function load() {
    throw redirect(302, '/shift-hours/');
}
