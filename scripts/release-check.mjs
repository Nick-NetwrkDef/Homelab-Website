#!/usr/bin/env node
// Release preflight, run by `npm run build:release` before building.
// Fails closed (exit 1) unless the build is configured as an approved,
// indexable production build with no placeholders left:
//
//   0. The running Node matches .nvmrc exactly, and the running npm (when run
//      through npm, as `npm run build:release` is) matches packageManager
//      exactly. Workers Builds uses its own default versions unless it
//      honours these pins, and `engines` only warns.
//   1. SITE_INDEXABLE=true and SITE_ORIGIN is a valid, non-placeholder https
//      origin (site.config.mjs). Reserved test domains (*.test) are rejected
//      here as well: tests may build indexable output for them, but such an
//      origin must never be released.
//   2. PLACEHOLDERS in src/consts.ts is empty.
//   3. No project file has `placeholder: true`.
//   4. No page or component still renders <Placeholder>.
//
// The post-build output checks (no data-placeholder, no placeholder origin,
// etc.) are in scripts/verify-build.mjs.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { isTestHost, resolveSiteConfig } from '../site.config.mjs';

const root = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '..'));
const problems = [];

// 0. Toolchain pins.
const pinnedNode = (await readFile(path.join(root, '.nvmrc'), 'utf8')).trim();
if (process.versions.node !== pinnedNode) {
	problems.push(`Node ${process.versions.node} does not match .nvmrc (${pinnedNode}).`);
}
const { packageManager } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const pinnedNpm = /^npm@(\d+\.\d+\.\d+)$/.exec(packageManager ?? '')?.[1];
const runningNpm = /(?:^|\s)npm\/(\S+)/.exec(process.env.npm_config_user_agent ?? '')?.[1];
if (!pinnedNpm) problems.push('package.json packageManager must pin an exact npm version (npm@x.y.z).');
else if (runningNpm && runningNpm !== pinnedNpm) {
	problems.push(`npm ${runningNpm} does not match packageManager (npm@${pinnedNpm}).`);
}

// 1. Build mode and origin.
if (process.env.SITE_PREVIEW_BUILD === 'true') problems.push('Release builds cannot use SITE_PREVIEW_BUILD.');
let config;
try {
	config = resolveSiteConfig(process.env);
	if (!config.indexable) problems.push('SITE_INDEXABLE must be "true" for a release build.');
	else if (isTestHost(new URL(config.site).hostname)) {
		problems.push(`SITE_ORIGIN ${config.site} is a reserved test domain.`);
	}
} catch (error) {
	problems.push(error.message);
}

// 2. Placeholder list.
const { PLACEHOLDERS } = await import(path.join(root, 'src/consts.ts'));
for (const item of PLACEHOLDERS) problems.push(`Placeholder still listed in src/consts.ts: ${item}`);

// 3 and 4. Placeholder projects and <Placeholder> usage.
async function files(dir) {
	const out = [];
	for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) out.push(...(await files(full)));
		else out.push(full);
	}
	return out;
}
for (const file of await files(path.join(root, 'src/content/projects'))) {
	if (/^placeholder:\s*true\b/m.test(await readFile(file, 'utf8'))) {
		problems.push(`Placeholder project: ${path.relative(root, file)}`);
	}
}
for (const file of await files(path.join(root, 'src'))) {
	if (!/\.(astro|md|ts)$/.test(file) || file.endsWith('Placeholder.astro')) continue;
	if (/<Placeholder[\s>]/.test(await readFile(file, 'utf8'))) {
		problems.push(`<Placeholder> still used in ${path.relative(root, file)}`);
	}
}

if (problems.length > 0) {
	console.error(`Release check failed (${problems.length} problem${problems.length === 1 ? '' : 's'}):`);
	for (const problem of problems) console.error(`  - ${problem}`);
	console.error('\nNothing was built. See docs/deployment.md, "Release build".');
	process.exit(1);
}
console.log(
	`Release check passed: indexable build for ${config.site}, Node ${process.versions.node}, npm ${runningNpm ?? 'not checked (run through npm)'}.`,
);
