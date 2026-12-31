#!/usr/bin/env node
// Explicit, non-indexable draft build; never write to the release's dist/.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { isProtectedPreviewBuild, resolveSiteConfig } from '../site.config.mjs';

const env = { ...process.env, SITE_PREVIEW_BUILD: 'true' };
try {
	isProtectedPreviewBuild(env);
	resolveSiteConfig(env);
} catch (error) {
	console.error(error.message);
	process.exit(1);
}
env.SITE_INDEXABLE = 'false';
delete env.SITE_ORIGIN;
for (const args of [
	['scripts/check-content.mjs'],
	['node_modules/astro/bin/astro.mjs', 'build'],
]) {
	const result = spawnSync(process.execPath, args, { env, stdio: 'inherit' });
	if (result.error) console.error(result.error);
	if (result.status !== 0) process.exit(result.status ?? 1);
}
// Apply an explicit noindex header in addition to per-page metadata.
const headers = 'dist-preview/_headers';
const content = readFileSync(headers, 'utf8');
if (!content.includes('/*\n')) throw new Error('Preview output lacks the global header rule.');
writeFileSync(headers, content.replace('/*\n', '/*\n  X-Robots-Tag: noindex, nofollow\n'));
const verified = spawnSync(process.execPath, ['scripts/verify-build.mjs', '--preview'], { env, stdio: 'inherit' });
if (verified.error) console.error(verified.error);
if (verified.status !== 0) process.exit(verified.status ?? 1);
