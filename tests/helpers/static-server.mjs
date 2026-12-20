// A small static file server for browser tests. It serves a built dist/
// directory on 127.0.0.1 and imitates the parts of Cloudflare Workers static
// assets that matter to the site:
//
//   - headers from dist/_headers ("/*" style patterns; a header set by more
//     than one rule is comma-joined), applied to every response;
//   - static rules from dist/_redirects ("<from> <to> <status>"), matched
//     exactly and applied before any asset;
//   - html_handling "auto-trailing-slash": /about and /about/index.html
//     redirect (307) to /about/;
//   - not_found_handling "404-page": unknown paths get dist/404.html with
//     status 404.
//
// It is a test double, not a production server. Phase 6 checks the real
// behaviour with Wrangler.
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';

const TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.webp': 'image/webp',
	'.avif': 'image/avif',
	'.ico': 'image/x-icon',
	'.xml': 'application/xml; charset=utf-8',
	'.txt': 'text/plain; charset=utf-8',
};

/**
 * Starts the server. Resolves with { url, close }.
 * @param {string} dist Absolute path of the built site.
 */
export async function startStaticServer(dist) {
	const rules = parseHeaders(await readFile(path.join(dist, '_headers'), 'utf8').catch(() => ''));
	const moved = parseRedirects(await readFile(path.join(dist, '_redirects'), 'utf8').catch(() => ''));
	const isFile = (file) => stat(file).then((s) => s.isFile(), () => false);

	const server = createServer(async (request, response) => {
		const url = new URL(request.url ?? '/', 'http://127.0.0.1');
		let pathname;
		try {
			pathname = decodeURIComponent(url.pathname);
		} catch {
			pathname = '/';
		}
		const headers = headersFor(rules, pathname);
		const reply = (status, body, extra = {}) => {
			response.writeHead(status, { ...headers, ...extra });
			response.end(request.method === 'HEAD' ? undefined : body);
		};
		const redirect = (to) => reply(307, '', { Location: to + url.search });

		const rule = moved.get(url.pathname);
		if (rule) return reply(rule.status, '', { Location: rule.to + url.search });

		const target = path.resolve(dist, `.${pathname}`);
		const inside = target === dist || target.startsWith(dist + path.sep);
		if (inside && pathname !== '/_headers' && pathname !== '/_redirects') {
			if (pathname.endsWith('/index.html')) return redirect(pathname.slice(0, -'index.html'.length));
			if (!pathname.endsWith('/') && (await isFile(path.join(target, 'index.html')))) return redirect(`${pathname}/`);
			const file = pathname.endsWith('/') ? path.join(target, 'index.html') : target;
			if (await isFile(file)) {
				return reply(200, await readFile(file), { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
			}
		}
		reply(404, await readFile(path.join(dist, '404.html')), { 'Content-Type': TYPES['.html'] });
	});

	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
	return {
		url: `http://127.0.0.1:${port}`,
		close: () => new Promise((resolve) => server.close(resolve)),
	};
}

/** Parses static _redirects rules into a Map of from -> { to, status }. */
export function parseRedirects(text) {
	const rules = new Map();
	for (const line of text.split('\n')) {
		const [from, to, status] = line.trim().split(/\s+/);
		if (!from || from.startsWith('#') || !to) continue;
		rules.set(from, { to, status: Number(status ?? 302) });
	}
	return rules;
}

/** Parses a _headers file into [{ pattern: RegExp, headers: [name, value][] }]. */
export function parseHeaders(text) {
	const rules = [];
	for (const line of text.split('\n')) {
		if (line.trim() === '' || line.trim().startsWith('#')) continue;
		if (!/^\s/.test(line)) {
			const source = line.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
			rules.push({ pattern: new RegExp(`^${source}$`), headers: [] });
		} else {
			const header = /^\s+([A-Za-z0-9-]+):\s*(.*)$/.exec(line);
			if (header && rules.length > 0) rules.at(-1).headers.push([header[1], header[2].trim()]);
		}
	}
	return rules;
}

function headersFor(rules, pathname) {
	const out = {};
	for (const rule of rules) {
		if (!rule.pattern.test(pathname)) continue;
		for (const [name, value] of rule.headers) out[name] = out[name] ? `${out[name]}, ${value}` : value;
	}
	return out;
}
