#!/usr/bin/env node
// Verifies the generated site in dist/ (`npm run verify:build`).
// Run it after `npm run build` with the same SITE_ORIGIN /
// SITE_INDEXABLE variables; the build-mode expectations come from them.
//
//   node scripts/verify-build.mjs [project-dir] [--release]
//
// --release (used by `npm run build:release`) adds the publication checks:
// indexable mode, no placeholders, no placeholder or test origin.
//
// Checks, in order:
//   - Inventory: required files exist; only publishable file types (an
//     allowlist), no hidden files or source folders; no test leak markers
//     or local paths in any file.
//   - Every HTML page: doctype, language, one title/description/h1/main,
//     unique ids, alt text, no inline scripts or styles, no event-handler
//     attributes, no javascript: URLs, no frames or third-party resources,
//     robots/canonical/Open Graph metadata for the build mode, and every
//     internal link, image and fragment resolves.
//   - Published set: every article page is listed in /blog/ and the RSS
//     feed (and the sitemap when indexable), and none has a future date.
//   - XML: every .xml file is well-formed; feed and sitemap structure and
//     URLs are checked.
//   - robots.txt and _headers match the policy; _redirects, if present,
//     holds only static, internal, permanent redirects to existing pages.
// Standard library only. Exits 1 with every problem listed.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { isTestHost, resolveSiteConfig } from '../site.config.mjs';
import { scanHtml } from './lib/html.mjs';
import { children, childText, parseXml } from './lib/xml.mjs';

const args = process.argv.slice(2);
const release = args.includes('--release');
const preview = args.includes('--preview');
if (release && preview) { console.error('Release and preview verification are mutually exclusive.'); process.exit(1); }
const root = path.resolve(args.find((arg) => !arg.startsWith('--')) ?? path.join(import.meta.dirname, '..'));
const dist = path.join(root, preview ? 'dist-preview' : 'dist');

const errors = [];
const warnings = [];
const error = (where, message) => errors.push(`${where}: ${message}`);

let config;
try {
	config = resolveSiteConfig(process.env);
} catch (cause) {
	finish([`configuration: ${cause.message}`]);
}
const { site: origin, indexable } = config;
const mode = preview ? 'protected preview, nonproduction' : indexable ? 'indexable' : 'nonproduction';
if (preview && indexable) error('configuration', 'a protected preview cannot be indexable');
if (release && process.env.SITE_PREVIEW_BUILD === 'true') error('configuration', 'a release cannot use preview mode');

if (release) {
	if (!indexable) error('configuration', 'a release build must be indexable (SITE_INDEXABLE=true)');
	if (isTestHost(new URL(origin).hostname)) error('configuration', `${origin} is a reserved test domain`);
}

// ---------------------------------------------------------------- inventory
const files = await walk(dist).catch(() => []);
if (files.length === 0) finish([preview ? 'dist-preview/ is missing or empty; run npm run build:preview first' : 'dist/ is missing or empty; run npm run build first']);
const fileSet = new Set(files);

const REQUIRED = [
	'index.html',
	'404.html',
	'blog/index.html',
	'projects/index.html',
	'about/index.html',
	'rss.xml',
	'robots.txt',
	'favicon.svg',
	'favicon.ico',
	'apple-touch-icon.png',
	'social/default.png',
	'theme.js',
	'_headers',
];
for (const file of REQUIRED) if (!fileSet.has(file)) error(file, 'required file is missing');

// Allowlist: everything else (source, configuration such as .mjs, .json
// and .jsonc, maps, archives, logs, keys) fails. To publish a new type
// (a PDF, a font), review why it is needed and add it here.
const PUBLISHABLE_TYPE = /\.(html|css|js|xml|txt|svg|png|ico|webp|avif|jpe?g|gif)$/i;
const PUBLISHABLE_NAME = new Set(['_headers', '_redirects']);
const FORBIDDEN_TOP = new Set(['docs', 'src', 'tests', 'scripts', 'node_modules', '_worker.js']);
for (const file of files) {
	const segments = file.split('/');
	if (segments.some((s) => s.startsWith('.') && s !== '.well-known')) error(file, 'hidden file or folder');
	if (!PUBLISHABLE_TYPE.test(file) && !(segments.length === 1 && PUBLISHABLE_NAME.has(file))) {
		error(file, 'not a publishable file type (source, configuration, map, archive or temporary file?)');
	}
	if (FORBIDDEN_TOP.has(segments[0])) error(file, `"${segments[0]}" must not be published`);
}

const texts = new Map();
for (const file of files) {
	const text = (await readFile(path.join(dist, file))).toString('latin1');
	texts.set(file, text);
	if (/LEAKCHECK-/i.test(text)) error(file, 'contains a test leak marker (unpublished fixture content)');
	if (text.includes(root)) error(file, 'contains the local project path');
	if (release && text.includes('example.invalid')) error(file, 'contains the placeholder origin example.invalid');
}

// ------------------------------------------------------------------- pages
const pages = new Map(); // page URL path -> { file, ids, noindex }
const pendingFragments = [];
const articles = new Map(); // published slug -> publication date
const draftRoutes = new Set();
const today = new Date().toISOString().slice(0, 10);

for (const file of files.filter((f) => f.endsWith('.html'))) {
	const html = (await readFile(path.join(dist, file), 'utf8')).toString();
	const urlPath = file === 'index.html' ? '/' : file.endsWith('/index.html') ? `/${file.slice(0, -10)}` : `/${file}`;
	const { doctype, tags, problems } = scanHtml(html);
	const where = file;
	for (const problem of problems) error(where, problem);
	if (doctype?.toLowerCase() !== 'html') error(where, 'missing <!DOCTYPE html>');

	const byName = (name) => tags.filter((t) => t.name === name);
	const meta = (key, value) => byName('meta').filter((t) => t.attrs.get(key) === value);
	const links = (rel) => byName('link').filter((t) => t.attrs.get('rel')?.split(/\s+/).includes(rel));

	if (!byName('html')[0]?.attrs.get('lang')) error(where, '<html> has no lang attribute');
	const titles = byName('title');
	if (titles.length !== 1 || !titles[0].text?.trim()) error(where, 'needs exactly one non-empty <title>');
	const descriptions = meta('name', 'description');
	if (descriptions.length !== 1 || !descriptions[0].attrs.get('content')?.trim()) {
		error(where, 'needs exactly one non-empty meta description');
	}
	if (byName('h1').length !== 1) error(where, `needs exactly one <h1> (found ${byName('h1').length})`);
	if (byName('main').length !== 1) error(where, 'needs exactly one <main>');
	if (byName('meta').filter((t) => t.attrs.get('charset')?.toLowerCase() === 'utf-8').length !== 1) {
		error(where, 'needs <meta charset="utf-8">');
	}
	if (meta('name', 'viewport').length !== 1) error(where, 'needs a viewport meta tag');

	const ids = new Set();
	for (const tag of tags) {
		const id = tag.attrs.get('id');
		if (id === undefined) continue;
		if (ids.has(id)) error(where, `duplicate id "${id}"`);
		ids.add(id);
	}

	// Scripts, styles and active content.
	for (const tag of tags) {
		for (const name of tag.attrs.keys()) {
			if (name.startsWith('on')) error(where, `event-handler attribute ${name} on <${tag.name}>`);
		}
		if (tag.attrs.has('style')) error(where, `inline style attribute on <${tag.name}>`);
		if (tag.name === 'style') error(where, 'inline <style> element');
		if (tag.name === 'script' && !tag.attrs.has('src') && tag.attrs.get('type') !== 'application/ld+json') {
			error(where, 'inline <script> (the Content Security Policy blocks it)');
		}
		if (['iframe', 'frame', 'object', 'embed'].includes(tag.name)) error(where, `<${tag.name}> is not allowed`);
		if (tag.name === 'img' && !tag.attrs.has('alt')) error(where, `<img src="${tag.attrs.get('src')}"> has no alt attribute`);
		if (tag.attrs.has('data-draft-preview') && (!preview || !/^blog\/[^/]+\/index\.html$/.test(file))) error(where, 'draft-preview notice in non-preview article output');
		if (release && tag.attrs.has('data-placeholder')) error(where, 'placeholder content remains');
		if (release && tag.attrs.has('data-preview-notice')) error(where, 'placeholder preview notice remains');
	}

	// URLs: internal ones must resolve; resources must be same-origin.
	for (const tag of tags) {
		for (const [attr, raw] of urlAttributes(tag)) {
			const value = raw.trim();
			if (value === '') continue;
			if (/^javascript:/i.test(value)) {
				error(where, `javascript: URL in <${tag.name} ${attr}>`);
				continue;
			}
			if (/^(mailto|tel):/i.test(value)) continue;
			if (value.startsWith('//')) {
				error(where, `protocol-relative URL ${value}`);
				continue;
			}
			let url;
			try {
				url = new URL(value, origin + urlPath);
			} catch {
				error(where, `invalid URL ${value} in <${tag.name} ${attr}>`);
				continue;
			}
			const isAnchor = tag.name === 'a';
			if (url.origin !== origin) {
				if (!/^https?:$/.test(url.protocol)) {
					error(where, `unsupported URL scheme ${url.protocol} in <${tag.name} ${attr}>`);
				} else if (!isAnchor) {
					error(where, `third-party or wrong-origin URL ${value} in <${tag.name} ${attr}>`);
				} else {
					warnings.push(`${where}: external link ${value}${url.protocol === 'http:' ? ' (insecure http)' : ''}`);
				}
				continue;
			}
			const target = resolvePath(url.pathname);
			if (!target.file) {
				error(where, `${target.problem}: ${value}`);
				continue;
			}
			if (url.hash.length > 1) pendingFragments.push({ where, target: target.file, id: decodeURIComponent(url.hash.slice(1)), value });
		}
	}

	// Robots, canonical and social metadata for the build mode.
	const robots = meta('name', 'robots').map((t) => t.attrs.get('content'));
	const markedNoindex = robots.some((r) => /noindex/.test(r ?? ''));
	const is404 = file === '404.html';
	const unpublishedPreview = preview && /^blog\/[^/]+\/index\.html$/.test(file) && tags.some((t) => t.attrs.has('data-draft-preview'));
	const expectedRobots = !indexable ? 'noindex, nofollow' : is404 ? 'noindex' : undefined;
	if (robots.length > 1) error(where, 'more than one robots meta tag');
	if (robots[0] !== expectedRobots) {
		error(where, `robots meta is ${JSON.stringify(robots[0] ?? null)}, expected ${JSON.stringify(expectedRobots ?? null)} (${mode} build)`);
	}
	const canonical = links('canonical').map((t) => t.attrs.get('href'));
	const ogUrl = meta('property', 'og:url').map((t) => t.attrs.get('content'));
	if (is404 || unpublishedPreview) {
		if (canonical.length || ogUrl.length) error(where, '404 or unpublished preview must not have a canonical URL or og:url');
	} else {
		const expected = origin + urlPath;
		if (canonical.length !== 1 || canonical[0] !== expected) error(where, `canonical URL must be ${expected}`);
		if (ogUrl.length !== 1 || ogUrl[0] !== expected) error(where, `og:url must be ${expected}`);
	}
	for (const property of ['og:title', 'og:description', 'og:image', 'og:image:alt', 'og:type']) {
		if (meta('property', property).length !== 1) error(where, `needs exactly one ${property}`);
	}
	if (links('alternate').filter((t) => t.attrs.get('type') === 'application/rss+xml').length !== 1) {
		error(where, 'needs one RSS discovery link');
	}
	if (links('sitemap').length !== (indexable ? 1 : 0)) {
		error(where, indexable ? 'needs a sitemap link' : 'must not link a sitemap in a nonproduction build');
	}

	pages.set(urlPath, { file, ids, noindex: markedNoindex });

	const article = /^blog\/([^/]+)\/index\.html$/.exec(file);
	if (article && preview && tags.some((t) => t.attrs.has('data-draft-preview'))) {
		draftRoutes.add(article[1]);
		if (!markedNoindex) error(where, 'unpublished preview must be noindex');
	} else if (article) {
		const published = byName('time')[0]?.attrs.get('datetime');
		articles.set(article[1], published);
		if (!/^\d{4}-\d{2}-\d{2}$/.test(published ?? '')) error(where, 'article has no publication date');
		else if (published > today) error(where, `article is dated in the future (${published})`);
		// Any other date on the page (the updated date, article:*_time) must
		// not be in the future either.
		const dates = [
			...byName('time').slice(1).map((t) => t.attrs.get('datetime')),
			...byName('meta')
				.filter((t) => /^article:(published|modified)_time$/.test(t.attrs.get('property') ?? ''))
				.map((t) => t.attrs.get('content')),
		];
		for (const date of dates) {
			if (date && date.slice(0, 10) > today) error(where, `date in the future: ${date}`);
		}
	}
}

for (const { where, target, id, value } of pendingFragments) {
	const page = [...pages.values()].find((p) => p.file === target);
	if (page && !page.ids.has(id)) error(where, `fragment target #${id} does not exist: ${value}`);
}

// ----------------------------------------------------------- published set
const archive = new Set();
const archiveTags = texts.has('blog/index.html') ? scanHtml(texts.get('blog/index.html')).tags : [];
for (const tag of archiveTags) {
	const slug = /^\/blog\/([^/]+)\/$/.exec(tag.name === 'a' ? (tag.attrs.get('href') ?? '') : '')?.[1];
	if (slug) archive.add(slug);
}
for (const slug of draftRoutes) {
	if (archive.has(slug)) error('blog/index.html', `unpublished preview ${slug} is listed in archive`);
}
for (const slug of articles.keys()) {
	if (!archive.has(slug)) error(`blog/${slug}/index.html`, 'article page is not listed in /blog/ (unpublished content?)');
}

// --------------------------------------------------------------------- XML
const xml = new Map();
for (const file of files.filter((f) => f.endsWith('.xml'))) {
	try {
		xml.set(file, parseXml(await readFile(path.join(dist, file), 'utf8')));
	} catch (cause) {
		error(file, `not well-formed XML (${cause.message})`);
	}
}

const feed = xml.get('rss.xml');
if (feed) {
	const channel = children(feed, 'channel')[0];
	if (feed.name !== 'rss' || feed.attrs.version !== '2.0' || !channel) {
		error('rss.xml', 'must be an RSS 2.0 document with a channel');
	} else {
		for (const field of ['title', 'link', 'description']) if (!childText(channel, field)) error('rss.xml', `channel has no ${field}`);
		if (childText(channel, 'link') !== `${origin}/`) error('rss.xml', `channel link must be ${origin}/`);
		const feedSlugs = new Set();
		for (const item of children(channel, 'item')) {
			const link = childText(item, 'link') ?? '';
			for (const field of ['title', 'link', 'guid', 'pubDate']) if (!childText(item, field)) error('rss.xml', `item ${link} has no ${field}`);
			if (Number.isNaN(Date.parse(childText(item, 'pubDate') ?? ''))) error('rss.xml', `item ${link} has an invalid pubDate`);
			const slug = link.startsWith(`${origin}/blog/`) ? /^\/blog\/([^/]+)\/$/.exec(new URL(link).pathname)?.[1] : undefined;
			if (!slug) error('rss.xml', `item link ${link} is not an article URL on ${origin}`);
			else feedSlugs.add(slug);
		}
		for (const slug of articles.keys()) if (!feedSlugs.has(slug)) error('rss.xml', `published article ${slug} is missing`);
		for (const slug of feedSlugs) if (!articles.has(slug)) error('rss.xml', `item ${slug} has no article page`);
	}
}

const sitemapFiles = files.filter((f) => /^sitemap[^/]*\.xml$/.test(f));
if (!indexable) {
	for (const file of sitemapFiles) error(file, 'nonproduction builds must not contain a sitemap');
} else if (!fileSet.has('sitemap-index.xml')) {
	error('sitemap-index.xml', 'indexable builds need a sitemap');
} else if (xml.has('sitemap-index.xml')) {
	const index = xml.get('sitemap-index.xml');
	const listed = new Set();
	if (index.name !== 'sitemapindex') error('sitemap-index.xml', 'root element must be <sitemapindex>');
	for (const entry of children(index, 'sitemap')) {
		const loc = childText(entry, 'loc') ?? '';
		const file = loc.startsWith(`${origin}/`) ? loc.slice(origin.length + 1) : undefined;
		const urlset = file && xml.get(file);
		if (!urlset || urlset.name !== 'urlset') {
			error('sitemap-index.xml', `${loc} is not a sitemap in this build`);
			continue;
		}
		for (const url of children(urlset, 'url')) {
			const pageLoc = childText(url, 'loc') ?? '';
			const page = pageLoc.startsWith(`${origin}/`) ? pages.get(new URL(pageLoc).pathname) : undefined;
			if (!page) error(file, `${pageLoc} is not a page on ${origin} in this build`);
			else if (page.noindex) error(file, `${pageLoc} is marked noindex`);
			else listed.add(new URL(pageLoc).pathname);
		}
	}
	for (const [urlPath, page] of pages) {
		if (!page.noindex && !listed.has(urlPath)) error('sitemap', `indexable page ${urlPath} is missing`);
	}
}

// -------------------------------------------------- robots.txt and _headers
const expectedRobotsTxt = indexable
	? `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap-index.xml\n`
	: 'User-agent: *\nDisallow: /\n';
if (texts.has('robots.txt') && texts.get('robots.txt') !== expectedRobotsTxt) {
	error('robots.txt', `does not match the ${mode} policy (was the build run with the same SITE_* variables?)`);
}
if (texts.has('_headers')) checkHeaders(texts.get('_headers'));
if (texts.has('_redirects')) checkRedirects(texts.get('_redirects'));

// ------------------------------------------------------------------ report
finish(errors, warnings);

// ----------------------------------------------------------------- helpers

/** URL-bearing attributes of a tag, as [attribute, value] pairs. */
function urlAttributes(tag) {
	const out = [];
	for (const attr of ['href', 'src', 'action', 'poster', 'formaction']) {
		if (tag.attrs.has(attr)) out.push([attr, tag.attrs.get(attr)]);
	}
	for (const attr of ['srcset', 'imagesrcset']) {
		for (const candidate of tag.attrs.get(attr)?.split(',') ?? []) out.push([attr, candidate.trim().split(/\s+/)[0]]);
	}
	if (tag.name === 'meta' && /^(og:url|og:image|og:image:url|og:image:secure_url|twitter:image)$/.test(tag.attrs.get('property') ?? tag.attrs.get('name') ?? '')) {
		out.push(['content', tag.attrs.get('content') ?? '']);
	}
	return out;
}

/** Maps a URL path to a file in dist/, following the trailing-slash policy. */
function resolvePath(pathname) {
	let decoded;
	try {
		decoded = decodeURIComponent(pathname);
	} catch {
		return { problem: 'undecodable path' };
	}
	if (decoded.endsWith('/')) {
		const file = `${decoded.slice(1)}index.html`;
		return fileSet.has(file) ? { file } : { problem: 'broken internal link' };
	}
	const file = decoded.slice(1);
	if (fileSet.has(file)) return { file };
	if (fileSet.has(`${file}/index.html`)) return { problem: 'internal link without the trailing slash' };
	return { problem: 'broken internal link' };
}

/**
 * Checks public/_redirects: only for published URLs that moved, so
 * every rule must be static (no splats or placeholders), internal and
 * permanent (301 or 308). Each source is a form of a page URL (/old/, /old
 * or /old/index.html) that no longer exists; each target ends in "/" and is
 * a page in this build.
 */
function checkRedirects(text) {
	const where = '_redirects';
	const sources = new Set();
	for (const [index, raw] of text.split('\n').entries()) {
		const line = raw.trim();
		if (line === '' || line.startsWith('#')) continue;
		const at = `line ${index + 1}`;
		const [from, to, status, ...rest] = line.split(/\s+/);
		if (rest.length > 0 || !to) {
			error(where, `${at}: expected "<from> <to> <status>"`);
			continue;
		}
		if (!['301', '308'].includes(status)) error(where, `${at}: status must be 301 or 308 (a permanent redirect), got ${status ?? 'none'}`);
		let staticPaths = true;
		for (const [label, url] of [['source', from], ['target', to]]) {
			if (!url.startsWith('/') || url.startsWith('//')) error(where, `${at}: ${label} must be a path on this site: ${url}`);
			else if (/[*:?#]/.test(url)) error(where, `${at}: ${label} must be a static path (no splats, placeholders, queries or fragments): ${url}`);
			else continue;
			staticPaths = false;
		}
		if (staticPaths && !to.endsWith('/')) error(where, `${at}: target must end with "/": ${to}`);
		// Cloudflare matches a source exactly, so one moved page needs up to
		// three rules: /old/, /old and /old/index.html. Each must be the
		// URL of a page, never another file.
		const page = from.endsWith('/') ? from : from.endsWith('/index.html') ? from.slice(0, -'index.html'.length) : `${from}/`;
		if (staticPaths && !from.endsWith('/') && !from.endsWith('/index.html') && /\.[^/]*$/.test(from)) {
			error(where, `${at}: source must be a page URL ("/old/", "/old" or "/old/index.html"), not a file: ${from}`);
		}
		if (pages.has(page)) error(where, `${at}: ${from} is still a page in this build; the redirect would hide it`);
		if (to.startsWith('/') && !to.startsWith('//') && !pages.has(to)) error(where, `${at}: target ${to} is not a page in this build`);
		if (sources.has(from)) error(where, `${at}: duplicate source ${from}`);
		sources.add(from);
	}
}

/** Checks public/_headers against the security header policy. */
function checkHeaders(text) {
	const where = '_headers';
	const SECURITY_HEADERS = [
		'content-security-policy',
		'x-content-type-options',
		'x-frame-options',
		'referrer-policy',
		'permissions-policy',
		'strict-transport-security',
	];
	const rules = new Map();
	let current;
	let pattern;
	for (const [index, line] of text.split('\n').entries()) {
		if (line.trim().length > 2000) error(where, `line ${index + 1} is over 2,000 characters (Cloudflare ignores it)`);
		if (line.trim() === '' || line.trim().startsWith('#')) continue;
		if (!/^\s/.test(line)) {
			pattern = line.trim();
			// Cloudflare applies every matching rule, so a second block for the
			// same pattern would add values this check never sees.
			if (rules.has(pattern)) error(where, `line ${index + 1}: the URL pattern ${pattern} appears twice; merge the rules`);
			current = new Map();
			if (!rules.has(pattern)) rules.set(pattern, current);
		} else if (!current) {
			error(where, `line ${index + 1}: header before any URL pattern`);
		} else if (/^\s+!\s*\S/.test(line)) {
			// "! Name" removes a header set by an earlier rule. Allowed, except
			// for the security headers, which must reach every response.
			const removed = /^\s+!\s*([A-Za-z0-9-]+)/.exec(line)?.[1].toLowerCase();
			if (SECURITY_HEADERS.includes(removed)) error(where, `line ${index + 1}: removes the security header ${removed}`);
		} else {
			const header = /^\s+([A-Za-z0-9-]+):\s*(\S.*)$/.exec(line);
			if (!header) {
				error(where, `line ${index + 1}: not a "Name: value" header`);
				continue;
			}
			const name = header[1].toLowerCase();
			// Cloudflare joins repeated values with a comma, and browsers then
			// use the last Referrer-Policy token or Permissions-Policy entry, so
			// a second value can weaken the one checked below. Security headers
			// are therefore set once, in "/*" only. That includes the CSP: an
			// extra policy would only tighten, but the smoke test expects the
			// pages, redirects and 404 it checks to carry exactly the "/*"
			// policy, so one rule keeps the build and hosted checks in agreement.
			if (SECURITY_HEADERS.includes(name)) {
				if (current.has(name)) error(where, `line ${index + 1}: sets ${name} twice in one rule (Cloudflare joins the values)`);
				if (pattern !== '/*') error(where, `line ${index + 1}: sets the security header ${name} outside the "/*" rule`);
			}
			current.set(name, header[2].trim());
		}
	}
	if (rules.size > 100) error(where, `${rules.size} rules; Cloudflare applies at most 100`);
	const all = rules.get('/*');
	if (!all) {
		error(where, 'no "/*" rule');
		return;
	}
	if (preview && all.get('x-robots-tag') !== 'noindex, nofollow') error(where, 'protected preview must send X-Robots-Tag: noindex, nofollow');
	if (release && all.has('x-robots-tag')) error(where, 'release must not send a global X-Robots-Tag override');
	const required = {
		'x-content-type-options': 'nosniff',
		'x-frame-options': 'DENY',
		'referrer-policy': 'strict-origin-when-cross-origin',
	};
	for (const [name, value] of Object.entries(required)) {
		if (all.get(name) !== value) error(where, `"/*" must set ${name}: ${value}`);
	}
	const permissions = all.get('permissions-policy') ?? '';
	for (const feature of ['camera=()', 'microphone=()', 'geolocation=()']) {
		if (!permissions.includes(feature)) error(where, `Permissions-Policy must include ${feature}`);
	}
	const csp = all.get('content-security-policy');
	if (!csp) {
		error(where, '"/*" must set Content-Security-Policy');
		return;
	}
	// Browsers use the first occurrence of a directive and ignore the rest, so
	// a repeated directive is reported rather than silently merged.
	const directives = new Map();
	for (const [rawName, ...values] of csp.split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0])) {
		const name = rawName.toLowerCase();
		if (directives.has(name)) error(where, `CSP repeats ${name}; browsers use only the first`);
		else directives.set(name, values);
	}
	const sources = (name) => directives.get(name) ?? directives.get('default-src') ?? [];
	for (const [name, values] of directives) {
		for (const raw of values) {
			// CSP keywords and schemes are case-insensitive ('UNSAFE-INLINE'
			// works in browsers), so compare in lower case.
			const value = raw.toLowerCase();
			if (/^'unsafe-(inline|eval|hashes)'$|^'wasm-unsafe-eval'$/.test(value)) error(where, `CSP ${name} allows ${raw}`);
			// Broad: '*', a scheme on its own (https:, data:, blob:), or a
			// wildcard host (https://*, *.com, https://*.example.com).
			if (value === '*' || /^[a-z][a-z0-9+.-]*:$/.test(value) || /^([a-z][a-z0-9+.-]*:\/\/)?\*/.test(value)) {
				error(where, `CSP ${name} allows the broad source ${raw}`);
			}
		}
	}
	if (!directives.has('default-src')) error(where, 'CSP needs default-src');
	if (sources('object-src').join(' ') !== "'none'") error(where, "CSP object-src must resolve to 'none'");
	if (directives.get('frame-ancestors')?.join(' ') !== "'none'") error(where, "CSP needs frame-ancestors 'none'");
	if (!directives.has('base-uri')) error(where, 'CSP needs base-uri');
	if (!directives.has('form-action')) error(where, 'CSP needs form-action');
}

async function walk(dir, base = dir) {
	const out = [];
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) out.push(...(await walk(full, base)));
		else out.push(path.relative(base, full).split(path.sep).join('/'));
	}
	return out.sort();
}

function finish(problems, notes = []) {
	for (const note of notes) console.warn(`note: ${note}`);
	if (problems.length > 0) {
		console.error(`Build verification failed (${problems.length} problem${problems.length === 1 ? '' : 's'}):`);
		for (const problem of problems) console.error(`  - ${problem}`);
		process.exit(1);
	}
	console.log(
		`Build verification passed (${mode}${release ? ', release' : ''} build for ${origin}): ` +
			`${pages.size} pages, ${articles.size} articles, ${files.length} files.`,
	);
	process.exit(0);
}
