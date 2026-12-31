#!/usr/bin/env node
// Workers Builds only: do not deploy previews from main, nor upload dist/.
import { spawnSync } from 'node:child_process';
import { isProtectedPreviewBuild, resolveSiteConfig } from '../site.config.mjs';

const env = { ...process.env, SITE_PREVIEW_BUILD: 'true' };
try {
	if (env.WORKERS_CI !== '1' || !env.WORKERS_CI_BRANCH) {
		throw new Error('Preview deployment requires the non-main Workers Builds environment.');
	}
	isProtectedPreviewBuild(env);
	resolveSiteConfig(env);
} catch (error) {
	console.error(error.message);
	process.exit(1);
}
env.SITE_INDEXABLE = 'false';
delete env.SITE_ORIGIN;
for (const args of [
	['scripts/verify-build.mjs', '--preview'],
	['node_modules/wrangler/bin/wrangler.js', 'preview', '--config', 'wrangler.preview.jsonc'],
]) {
	const result = spawnSync(process.execPath, args, { env, stdio: 'inherit' });
	if (result.error) console.error(result.error);
	if (result.status !== 0) process.exit(result.status ?? 1);
}
