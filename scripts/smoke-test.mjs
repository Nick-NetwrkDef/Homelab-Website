#!/usr/bin/env node
// HTTP smoke test of a served copy of the site.
//
//   node scripts/smoke-test.mjs <base-url> [--production] [--origin <url>]
//                               [--alternate <url>] [--require-hsts]
//
//   <base-url>      Where the site is served, e.g. http://127.0.0.1:8787
//                   (wrangler dev) or the production https origin.
//   --production    Expect an indexable release build: canonical URLs on the
//                   expected origin, robots.txt allowing crawling, a sitemap,
//                   no placeholder origin. Without it, expect nonproduction
//                   output (noindex, robots.txt disallowing everything).
//   --origin <url>  Expected canonical origin (default: the base URL's
//                   origin). Lets a production build be checked locally.
//   --alternate <url>  The non-canonical hostname (apex or www), e.g.
//                   https://example.com. Its https and http URLs must
//                   redirect permanently to the same path on the origin.
//   --require-hsts  Fail unless Strict-Transport-Security is set with a
//                   max-age of at least 6 months (once HSTS is enabled;
//                   docs/deployment.md).
//
// Read-only: it sends GET and HEAD requests and changes nothing. Over https
// it also checks that plain http redirects to https. Exits 1 on any failure.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { scanHtml } from './lib/html.mjs';
import { children, childText, parseXml } from './lib/xml.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => {
	const index = args.indexOf(name);
	return index === -1 ? undefined : args[index + 1];
};
const VALUE_OPTIONS = ['--origin', '--alternate'];
const baseArg = args.find((arg, i) => !arg.startsWith('--') && !VALUE_OPTIONS.includes(args[i - 1]));
if (!baseArg) {
	console.error(
		'Usage: node scripts/smoke-test.mjs <base-url> [--production] [--origin <url>] [--alternate <url>] [--require-hsts]',
	);
	process.exit(2);
}
const base = new URL(baseArg).origin;
const production = flag('--production');
const origin = new URL(option('--origin') ?? base).origin;
const alternate = option('--alternate') && new URL(option('--alternate')).origin;
const https = base.startsWith('https:');

const expectedCsp = await readCsp();
const results = [];
const check = (ok, label, detail = '') => results.push({ ok: Boolean(ok), label, detail });

const get = (pathname, init = {}) => fetch(base + pathname, { redirect: 'manual', ...init });

// ----------------------------------------------------------------- pages
const PAGES = ['/', '/blog/', '/projects/', '/about/'];
let homeHtml = '';
for (const pathname of PAGES) {
	const response = await get(pathname);
	const html = await response.text();
	if (pathname === '/') homeHtml = html;
	check(response.status === 200, `GET ${pathname} returns 200`, `got ${response.status}`);
	check(/^text\/html/.test(response.headers.get('content-type') ?? ''), `${pathname} is served as HTML`);
	checkSecurityHeaders(response, pathname);
	checkPageMetadata(html, pathname, false);
}

// ------------------------------------------------- redirects and the 404 page
for (const [from, to] of [
	['/about', '/about/'],
	['/about/index.html', '/about/'],
]) {
	const response = await get(from);
	const location = response.headers.get('location');
	check(
		[301, 302, 307, 308].includes(response.status) && location && new URL(location, base).pathname === to,
		`GET ${from} redirects to ${to}`,
		`got ${response.status} ${location ?? ''}`,
	);
}

// Moved articles (public/_redirects): each rule is served as written.
for (const [from, to, status] of await readRedirects()) {
	const response = await get(from);
	const location = response.headers.get('location');
	check(
		response.status === Number(status) && location && new URL(location, base).pathname === to,
		`GET ${from} redirects (${status}) to ${to}`,
		`got ${response.status} ${location ?? ''}`,
	);
	checkSecurityHeaders(response, `redirect ${from}`);
}

const missing = await get('/this-page-must-not-exist/');
const missingHtml = await missing.text();
check(missing.status === 404, 'a missing page returns 404 (not a soft 404)', `got ${missing.status}`);
check(/<meta name="robots" content="noindex/.test(missingHtml), 'the 404 page is noindex');
checkSecurityHeaders(missing, '404 response');

const headersFile = await get('/_headers');
check(headersFile.status === 404, '_headers itself is not served', `got ${headersFile.status}`);

// ------------------------------------------------------- robots, feed, sitemap
const robots = await get('/robots.txt');
const robotsText = await robots.text();
check(robots.status === 200 && /^text\/plain/.test(robots.headers.get('content-type') ?? ''), 'robots.txt is served as text');
if (production) {
	check(
		robotsText === `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap-index.xml\n`,
		'robots.txt allows crawling and names the sitemap',
	);
} else {
	check(robotsText === 'User-agent: *\nDisallow: /\n', 'robots.txt disallows crawling (nonproduction)');
}

const feed = await get('/rss.xml');
const feedXml = parseOrNull(await feed.text());
check(feed.status === 200 && feedXml?.name === 'rss', 'rss.xml is a well-formed RSS feed');
if (production && feedXml) {
	const channel = children(feedXml, 'channel')[0];
	check(channel && childText(channel, 'link') === `${origin}/`, `feed links use ${origin}`);
}

const sitemap = await get('/sitemap-index.xml');
if (production) {
	const index = parseOrNull(await sitemap.text());
	check(sitemap.status === 200 && index?.name === 'sitemapindex', 'sitemap-index.xml is a well-formed sitemap index');
	for (const entry of index ? children(index, 'sitemap') : []) {
		const loc = childText(entry, 'loc') ?? '';
		const onOrigin = loc.startsWith(`${origin}/`);
		check(onOrigin, `sitemap ${loc} is on ${origin}`);
		if (!onOrigin) continue;
		const part = await get(new URL(loc).pathname);
		check(part.status === 200 && parseOrNull(await part.text())?.name === 'urlset', `${new URL(loc).pathname} is a well-formed sitemap`);
	}
} else {
	check(sitemap.status === 404, 'no sitemap in a nonproduction build', `got ${sitemap.status}`);
}

// ----------------------------------------------------------- static assets
const assets = new Set();
for (const tag of scanHtml(homeHtml).tags) {
	const url = tag.name === 'script' ? tag.attrs.get('src') : tag.name === 'link' ? tag.attrs.get('href') : undefined;
	if (url?.startsWith('/') && !url.startsWith('//')) assets.add(url);
}
for (const asset of assets) {
	const response = await get(asset, { method: 'HEAD' });
	check(response.status === 200, `asset ${asset} returns 200`, `got ${response.status}`);
	if (asset.startsWith('/_astro/')) {
		check(/immutable/.test(response.headers.get('cache-control') ?? ''), `${asset} is cached as immutable`);
	}
	if (asset.endsWith('.css')) check(/^text\/css/.test(response.headers.get('content-type') ?? ''), `${asset} is served as CSS`);
	if (asset.endsWith('.js')) check(/javascript/.test(response.headers.get('content-type') ?? ''), `${asset} is served as JavaScript`);
}
check(assets.size >= 3, 'the home page references its stylesheet, script and icons', `found ${assets.size}`);

// The social preview image (og:image) is an absolute URL on the origin;
// fetch its path from the server under test.
const ogImage = scanHtml(homeHtml).tags.find((t) => t.name === 'meta' && t.attrs.get('property') === 'og:image')?.attrs.get('content');
if (!ogImage) check(false, 'the home page has an og:image');
else {
	if (production) check(ogImage.startsWith(`${origin}/`), `og:image is on ${origin}`, ogImage);
	const image = await get(new URL(ogImage).pathname, { method: 'HEAD' });
	check(
		image.status === 200 && /^image\//.test(image.headers.get('content-type') ?? ''),
		`social image ${new URL(ogImage).pathname} is served as an image`,
		`got ${image.status} ${image.headers.get('content-type') ?? ''}`,
	);
}

// --------------------------------------------------------------- transport
if (https) {
	const plain = await fetch(base.replace(/^https:/, 'http:') + '/', { redirect: 'manual' }).catch(() => undefined);
	const location = plain?.headers.get('location') ?? '';
	check(
		plain && [301, 302, 307, 308].includes(plain.status) && location.startsWith('https://'),
		'plain http redirects to https',
		plain ? `got ${plain.status} ${location}` : 'no response',
	);
	const hsts = (await get('/', { method: 'HEAD' })).headers.get('strict-transport-security');
	if (flag('--require-hsts')) {
		// max-age=0 is the documented way to switch HSTS off, so a bare
		// "max-age is present" test is not enough. 15552000 s = 6 months.
		const maxAge = Number(/max-age=(\d+)/i.exec(hsts ?? '')?.[1] ?? 0);
		check(maxAge >= 15552000, 'Strict-Transport-Security is set with max-age of at least 6 months', hsts ?? 'missing');
	} else {
		results.push({ ok: true, label: `HSTS: ${hsts ?? 'not set (expected until enabled; docs/deployment.md)'}`, detail: '', note: true });
	}
	if (hsts && /includeSubDomains|preload/i.test(hsts)) {
		results.push({ ok: true, label: 'HSTS includes includeSubDomains or preload: confirm the owner approved it (docs/deployment.md)', detail: '', note: true });
	}
}

// The non-canonical hostname must redirect permanently, in one hop, keeping
// the path.
if (alternate) {
	// An https alternate is checked over https and plain http.
	for (const scheme of alternate.startsWith('https:') ? ['https:', 'http:'] : ['http:']) {
		for (const pathname of ['/', '/about/']) {
			const from = alternate.replace(/^https?:/, scheme) + pathname;
			const response = await fetch(from, { redirect: 'manual' }).catch(() => undefined);
			const location = response?.headers.get('location') ?? '';
			check(
				response && [301, 308].includes(response.status) && location === origin + pathname,
				`${from} redirects permanently to ${origin + pathname}`,
				response ? `got ${response.status} ${location}` : 'no response',
			);
		}
	}
}

// ------------------------------------------------------------------ report
let failed = 0;
for (const { ok, label, detail, note } of results) {
	if (!ok) failed++;
	console.log(`${note ? 'NOTE' : ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail ? ` (${detail})` : ''}`);
}
console.log(
	`\n${failed === 0 ? 'Smoke test passed' : `Smoke test failed: ${failed} check(s)`} — ${base} ` +
		`(${production ? `production, origin ${origin}` : 'nonproduction'}).`,
);
process.exit(failed === 0 ? 0 : 1);

// ----------------------------------------------------------------- helpers

function checkSecurityHeaders(response, where) {
	const h = (name) => response.headers.get(name);
	check(h('content-security-policy') === expectedCsp, `${where}: Content-Security-Policy matches public/_headers`, h('content-security-policy') ?? 'missing');
	check(h('x-content-type-options') === 'nosniff', `${where}: X-Content-Type-Options nosniff`);
	check(h('x-frame-options') === 'DENY', `${where}: X-Frame-Options DENY`);
	check(h('referrer-policy') === 'strict-origin-when-cross-origin', `${where}: Referrer-Policy`);
	check(/camera=\(\)/.test(h('permissions-policy') ?? ''), `${where}: Permissions-Policy`);
}

function checkPageMetadata(html, pathname) {
	const tags = scanHtml(html).tags;
	const robots = tags.find((t) => t.name === 'meta' && t.attrs.get('name') === 'robots')?.attrs.get('content');
	const canonical = tags.find((t) => t.name === 'link' && t.attrs.get('rel') === 'canonical')?.attrs.get('href');
	if (production) {
		check(robots === undefined, `${pathname} is indexable`, `robots: ${robots}`);
		check(canonical === origin + pathname, `${pathname} canonical URL is ${origin + pathname}`, canonical ?? 'missing');
		check(!html.includes('example.invalid'), `${pathname} has no placeholder origin`);
		check(!html.includes('data-placeholder'), `${pathname} has no placeholder content`);
	} else {
		check(robots === 'noindex, nofollow', `${pathname} is noindex (nonproduction)`, `robots: ${robots}`);
	}
}

function parseOrNull(text) {
	try {
		return parseXml(text);
	} catch {
		return null;
	}
}

/** The rules in public/_redirects, if the file exists: [from, to, status]. */
async function readRedirects() {
	const text = await readFile(path.join(import.meta.dirname, '..', 'public', '_redirects'), 'utf8').catch(() => '');
	return text
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith('#'))
		.map((line) => line.split(/\s+/));
}

/** The CSP the site is meant to send: the "/*" rule in public/_headers. */
async function readCsp() {
	const text = await readFile(path.join(import.meta.dirname, '..', 'public', '_headers'), 'utf8');
	const match = /^\/\*\s*$([\s\S]*?)(?=^\S|(?![\s\S]))/m.exec(text);
	return /^\s+Content-Security-Policy:\s*(.+)$/im.exec(match?.[1] ?? '')?.[1].trim();
}
