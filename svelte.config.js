import { mdsvex } from "mdsvex";
import adapter from "@sveltejs/adapter-netlify";

/**
 * Static apps served straight from static/ (not SvelteKit routes). The prerenderer follows
 * redirects to them and cannot resolve a folder index, so 404s for these paths are expected.
 * @example '/shift-hours/' is static/shift-hours/index.html
 */
const STATIC_APPS = ['/shift-hours/'];

/** @type {import('@sveltejs/kit').Config} */
const config = {
    kit: {
		adapter: adapter(),
		prerender: {
			handleHttpError: ({ path, message }) => {
				if (STATIC_APPS.some((prefix) => path.startsWith(prefix))) return;
				throw new Error(message);
			}
		}
	},

    preprocess: [mdsvex()],
    extensions: [".svelte", ".svx"]
};

export default config;
