#!/usr/bin/env node
// Reports the state of every external link in the built site
// (`npm run links:external`).
//
//   node scripts/check-external-links.mjs [project-dir] [--strict]
//
// Run it after `npm run build`. It sends one HEAD request per unique
// external URL (falling back to GET when HEAD is refused), follows
// redirects, and prints one line per URL:
//
//   OK      the link answered with a success status
//   BROKEN  404 or 410: the page is gone; fix or remove the link
//   CHECK   anything else (timeouts, 403, 429, 5xx, network errors). Often
//           temporary or bot protection: review by hand before changing it.
//
// External sites fail for reasons outside this project, so the exit code is
// 0 unless --strict is given, in which case BROKEN links exit 1. Internal
// links are checked by verify:build, offline.
//
// Network note: Node's fetch does not use HTTP(S)_PROXY unless
// NODE_USE_ENV_PROXY=1 is set.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveSiteConfig } from '../site.config.mjs';
import { scanHtml } from './lib/html.mjs';

const args = process.argv.slice(2);
const strict = args.includes('--strict');
const root = path.resolve(args.find((arg) => !arg.startsWith('--')) ?? path.join(import.meta.dirname, '..'));
const dist = path.join(root, 'dist');
const { site: origin } = resolveSiteConfig(process.env);
const TIMEOUT_MS = 15_000;
const CONCURRENCY = 4;
// A generic client name: no personal or project details are sent.
const HEADERS = { 'User-Agent': 'static-site-link-check/1.0', Accept: 'text/html,*/*;q=0.8' };

const pages = new Map(); // url -> Set of pages linking to it
for (const file of (await walk(dist).catch(() => [])).filter((f) => f.endsWith('.html'))) {
	for (const tag of scanHtml(await readFile(path.join(dist, file), 'utf8')).tags) {
		if (tag.name !== 'a') continue;
		const href = tag.attrs.get('href') ?? '';
		if (!/^https?:\/\//i.test(href)) continue;
		let url;
		try {
			url = new URL(href);
		} catch {
			continue; // verify:build reports invalid URLs.
		}
		if (url.origin === origin) continue;
		url.hash = '';
		const key = url.href;
		if (!pages.has(key)) pages.set(key, new Set());
		pages.get(key).add(file);
	}
}

if (pages.size === 0) {
	console.log('No external links found (run `npm run build` first if this is unexpected).');
	process.exit(0);
}

const queue = [...pages.keys()];
const results = [];
await Promise.all(
	Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
		while (queue.length > 0) {
			const url = queue.shift();
			results.push({ url, ...(await probe(url)) });
		}
	}),
);

results.sort((a, b) => a.url.localeCompare(b.url));
let broken = 0;
for (const { url, state, detail } of results) {
	if (state === 'BROKEN') broken++;
	console.log(`${state.padEnd(6)}  ${url}  (${detail}; on ${[...pages.get(url)].join(', ')})`);
}
const check = results.filter((r) => r.state === 'CHECK').length;
console.log(`\n${results.length} external links: ${results.length - broken - check} OK, ${broken} BROKEN, ${check} to check by hand.`);
process.exit(strict && broken > 0 ? 1 : 0);

async function probe(url) {
	try {
		let response = await request(url, 'HEAD');
		if ([403, 405, 501].includes(response.status)) response = await request(url, 'GET');
		const status = response.status;
		if (status >= 200 && status < 300) return { state: 'OK', detail: String(status) };
		if (status === 404 || status === 410) return { state: 'BROKEN', detail: String(status) };
		return { state: 'CHECK', detail: String(status) };
	} catch (error) {
		return { state: 'CHECK', detail: error.name === 'TimeoutError' ? 'timed out' : error.cause?.code ?? error.message };
	}
}

async function request(url, method) {
	const response = await fetch(url, { method, headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) });
	await response.body?.cancel();
	return response;
}

async function walk(dir, base = dir) {
	const out = [];
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) out.push(...(await walk(full, base)));
		else out.push(path.relative(base, full).split(path.sep).join('/'));
	}
	return out;
}
