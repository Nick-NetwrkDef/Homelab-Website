// Serves a fresh build with the pinned Wrangler (`wrangler dev`, the local
// Cloudflare Workers runtime) and runs the HTTP smoke test against it
// No Cloudflare account, login or network deploy is
// involved: wrangler dev runs entirely on this machine.
//
// Run with `npm run test:deploy`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { childEnv, createTempProject } from '../helpers/temp-project.mjs';

// No usage metrics, no banner, no credentials, and no download of the
// Request.cf sample object from workers.cloudflare.com: fully offline.
const WRANGLER_ENV = {
	WRANGLER_SEND_METRICS: 'false',
	WRANGLER_HIDE_BANNER: 'true',
	CLOUDFLARE_CF_FETCH_ENABLED: 'false',
	CLOUDFLARE_API_TOKEN: '',
};

let project;
let wrangler;
let closed;
let base;
let log = '';

before(async () => {
	// One moved article: Cloudflare matches sources exactly, so the
	// slashless and index.html forms each need their own rule.
	project = await createTempProject({
		files: {
			'public/_redirects': '/blog/moved-article/ /blog/ 301\n/blog/moved-article /blog/ 301\n/blog/moved-article/index.html /blog/ 301\n',
		},
	});
	const build = await project.run('npm', ['run', 'build']);
	assert.equal(build.code, 0, build.output);

	const port = await freePort();
	base = `http://127.0.0.1:${port}`;
	wrangler = spawn(
		process.execPath,
		[path.join(project.dir, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'dev', '--ip', '127.0.0.1', '--port', String(port)],
		{ cwd: project.dir, env: childEnv(WRANGLER_ENV), stdio: ['ignore', 'pipe', 'pipe'], detached: true },
	);
	// Listen for 'close' now: if wrangler dies early (even from a signal),
	// teardown must not wait for an event that has already fired.
	closed = once(wrangler, 'close').catch(() => {});
	wrangler.stdout.on('data', (chunk) => (log += chunk));
	wrangler.stderr.on('data', (chunk) => (log += chunk));
	const deadline = Date.now() + 60_000;
	for (;;) {
		try {
			await fetch(`${base}/`);
			break;
		} catch {
			if (Date.now() > deadline || wrangler.exitCode !== null || wrangler.signalCode !== null) {
				throw new Error(`wrangler dev did not start:\n${log}`);
			}
			await new Promise((resolve) => setTimeout(resolve, 250));
		}
	}
});

after(async () => {
	try {
		if (wrangler) {
			const alive = wrangler.exitCode === null && wrangler.signalCode === null;
			try {
				process.kill(-wrangler.pid, 'SIGTERM'); // the whole group, including workerd
			} catch (error) {
				// ESRCH: the group is already gone. EPERM: some sandboxes (OpenShell)
				// forbid signalling a process group; wrangler then stops workerd
				// itself when it receives SIGTERM directly.
				if (error.code === 'EPERM') wrangler.kill('SIGTERM');
			}
			if (alive) await closed;
		}
	} finally {
		await project?.cleanup();
	}
});

describe('wrangler dev (local Workers runtime)', () => {
	it('parses every _headers rule', () => {
		assert.match(log, /Parsed 2 valid header rules/);
		assert.doesNotMatch(log, /invalid header rule/i);
	});

	it('passes the smoke test', async () => {
		const result = await project.run(process.execPath, ['scripts/smoke-test.mjs', base]);
		assert.equal(result.code, 0, result.output);
		assert.match(result.output, /Smoke test passed/);
	});

	it('serves _redirects rules as permanent redirects, with the security headers', async () => {
		for (const from of ['/blog/moved-article/', '/blog/moved-article', '/blog/moved-article/index.html']) {
			const response = await fetch(`${base}${from}?ref=x`, { redirect: 'manual' });
			assert.equal(response.status, 301, from);
			const location = new URL(response.headers.get('location'), base);
			assert.equal(location.pathname, '/blog/', from);
			assert.equal(location.search, '?ref=x', `${from} keeps the query`);
			assert.equal(response.headers.get('x-frame-options'), 'DENY', from);
			assert.match(response.headers.get('content-security-policy') ?? '', /default-src 'none'/, from);
		}
	});

	it('redirects index.html URLs and keeps headers on redirects', async () => {
		const response = await fetch(`${base}/blog/index.html`, { redirect: 'manual' });
		assert.equal(response.status, 307);
		assert.equal(response.headers.get('location'), '/blog/');
		assert.equal(response.headers.get('x-frame-options'), 'DENY');
	});
});

function freePort() {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const { port } = server.address();
			server.close(() => resolve(port));
		});
	});
}
