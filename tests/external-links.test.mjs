// Tests for the external link report (scripts/check-external-links.mjs),
// against a local server standing in for external sites.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { childEnv, repoRoot } from './helpers/temp-project.mjs';

describe('external link report', () => {
	let dir;
	let server;
	let base;
	before(async () => {
		server = createServer((request, response) => {
			const routes = { '/ok': 200, '/gone': 404, '/error': 500 };
			if (request.url === '/head-refused') response.writeHead(request.method === 'HEAD' ? 405 : 200);
			else response.writeHead(routes[request.url] ?? 404);
			response.end();
		});
		await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
		base = `http://127.0.0.1:${server.address().port}`;
		dir = await mkdtemp(path.join(tmpdir(), 'personal-website-links-'));
		await mkdir(path.join(dir, 'dist', 'about'), { recursive: true });
		const links = ['/ok', '/gone', '/error', '/head-refused', '/ok#section'].map((p) => `<a href="${base}${p}">x</a>`);
		await writeFile(path.join(dir, 'dist', 'index.html'), `<!doctype html><main>${links.join('')}<a href="mailto:x@example.com">m</a></main>`);
		await writeFile(
			path.join(dir, 'dist', 'about', 'index.html'),
			`<!doctype html><a href="https://example.invalid/blog/">internal</a><a href="/blog/">internal</a><a href="${base}/ok">x</a>`,
		);
	});
	after(async () => {
		await new Promise((resolve) => server.close(resolve));
		await rm(dir, { recursive: true, force: true });
	});

	const report = (...args) =>
		new Promise((resolve) => {
			const child = spawn(process.execPath, [path.join(repoRoot, 'scripts', 'check-external-links.mjs'), dir, ...args], {
				env: childEnv({ NO_PROXY: '127.0.0.1' }),
			});
			let output = '';
			child.stdout.on('data', (c) => (output += c));
			child.stderr.on('data', (c) => (output += c));
			child.on('close', (code) => resolve({ code, output }));
		});

	it('classifies each unique external link and still exits 0', async () => {
		const { code, output } = await report();
		assert.equal(code, 0, output);
		assert.match(output, new RegExp(`OK +${base}/ok +\\(200; on about/index\\.html, index\\.html\\)`));
		assert.match(output, new RegExp(`BROKEN +${base}/gone +\\(404`));
		assert.match(output, new RegExp(`CHECK +${base}/error +\\(500`));
		assert.match(output, new RegExp(`OK +${base}/head-refused +\\(200`), 'falls back to GET');
		assert.doesNotMatch(output, /example\.invalid|mailto:|\/blog\//, 'skips internal and non-web links');
		assert.match(output, /4 external links: 2 OK, 1 BROKEN, 1 to check by hand\./);
	});

	it('fails on broken links only with --strict', async () => {
		const { code } = await report('--strict');
		assert.equal(code, 1);
	});
});
