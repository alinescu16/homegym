import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';

// So that `dev` sees the same variables as `start`.
if (existsSync('.env')) process.loadEnvFile('.env');

/** SvelteKit compresses only the kinds of files that it knows, and the body is the largest of all. */
function adapterWithBody(): ReturnType<typeof adapter> {
	const node = adapter();
	return {
		...node,
		adapt(builder) {
			const compress = builder.compress.bind(builder);
			builder.compress = async (directory) => {
				const done = await compress(directory);
				const path = join(directory, 'body.bin');
				if (!existsSync(path)) return done;
				const body = readFileSync(path);
				writeFileSync(`${path}.gz`, gzipSync(body, { level: 9 }));
				writeFileSync(`${path}.br`, brotliCompressSync(body));
				return [...done, 'body.bin'];
			};
			return node.adapt(builder);
		}
	};
}

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapterWithBody(),
			// Turns SvelteKit's own check off: `checkMutation` is stricter and is the single rule.
			csp: {
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					// The attributes `style` that the components set as they move.
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:'],
					'object-src': ['none'],
					'base-uri': ['none'],
					'form-action': ['self'],
					'frame-ancestors': ['none']
				}
			},
			csrf: { trustedOrigins: ['*'] }
		})
	],
	test: {
		expect: { requireAssertions: true },
		include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
		setupFiles: ['scripts/quiet-sqlite.mjs'],
		environment: 'node',
		// A file that doesn't exist: without it the real program would be found on PATH.
		env: { CLAUDE_PATH: resolve('tests/no-claude.mjs') }
	}
});
