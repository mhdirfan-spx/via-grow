import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from '@astrojs/cloudflare/entrypoints/server' with { type: 'cf-worker' };

export default defineConfig({
	worker: {
		name: "via-grow",
		compatibilityDate: "2026-12-17",
		compatibilityFlags: ['global_fetch_strictly_public'],
		entrypoint,
		env: {
			ASSETS: bindings.assets(),
			DB: bindings.d1({
				id: '9eb155f8-2f45-4ec7-bb06-92ac69f824c2',
			}),
			KV: bindings.kv({
				id: '11e31bd32b334a3e9b38ce57a32091c7',
			}),
			AUTH_COOKIE_NAME: bindings.text('session_token'),
			AUTH_API_URL: bindings.text('https://accounts.asvia.my.id'),
			AUTH_LOGIN_URL: bindings.text('https://accounts.asvia.my.id'),
		},
		observability: {
			enabled: true,
		},
	},
});
