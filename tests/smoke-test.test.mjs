// Tests for the HTTP smoke test (scripts/smoke-test.mjs), run against the
// Cloudflare-like test server. tests/deploy/ runs it against wrangler dev.
import assert from 'node:assert/strict';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createTempProject } from './helpers/temp-project.mjs';
import { startStaticServer } from './helpers/static-server.mjs';

const INDEXABLE = { SITE_INDEXABLE: 'true', SITE_ORIGIN: 'https://www.personal-website.test' };

describe('smoke test', () => {
	let project;
	const smoke = (url, ...args) => project.run(process.execPath, ['scripts/smoke-test.mjs', url, ...args]);
	const serve = async (fn) => {
		const server = await startStaticServer(path.join(project.dir, 'dist'));
		try {
			return await fn(server.url);
		} finally {
			await server.close();
		}
	};

	before(async () => {
		project = await createTempProject();
	});
	after(() => project?.cleanup());

	it('passes a nonproduction build', async () => {
		const build = await project.run('npm', ['run', 'build']);
		assert.equal(build.code, 0, build.output);
		const result = await serve((url) => smoke(url));
		assert.equal(result.code, 0, result.output);
		assert.match(result.output, /Smoke test passed .* \(nonproduction\)/);
		assert.doesNotMatch(result.output, /^FAIL/m);
	});

	it('checks every moved-article redirect in public/_redirects', async () => {
		// The three rules one moved article needs.
		const redirects = path.join(project.dir, 'public', '_redirects');
		await writeFile(redirects, '/blog/moved-article/ /blog/ 301\n/blog/moved-article /blog/ 301\n/blog/moved-article/index.html /blog/ 301\n');
		try {
			const build = await project.run('npm', ['run', 'build']);
			assert.equal(build.code, 0, build.output);
			const result = await serve((url) => smoke(url));
			assert.equal(result.code, 0, result.output);
			for (const from of ['/blog/moved-article/', '/blog/moved-article', '/blog/moved-article/index.html']) {
				assert.ok(result.output.includes(`PASS  GET ${from} redirects (301) to /blog/`), result.output);
			}
		} finally {
			await rm(redirects);
		}
	});

	it('fails when the security headers are missing', async () => {
		await rm(path.join(project.dir, 'dist', '_headers'));
		const result = await serve((url) => smoke(url));
		assert.equal(result.code, 1);
		assert.match(result.output, /FAIL {2}\/: Content-Security-Policy matches public\/_headers/);
		assert.match(result.output, /FAIL {2}404 response: X-Frame-Options DENY/);
	});

	it('checks a production build, and reports leftover placeholders', async () => {
		const build = await project.run('npm', ['run', 'build'], INDEXABLE);
		assert.equal(build.code, 0, build.output);
		// The site has no placeholders left, so plant one on the About page.
		const about = path.join(project.dir, 'dist', 'about', 'index.html');
		await writeFile(about, (await readFile(about, 'utf8')).replace('</main>', '<div data-placeholder>x</div></main>'));
		const result = await serve((url) => smoke(url, '--production', '--origin', INDEXABLE.SITE_ORIGIN));
		assert.equal(result.code, 1, 'the planted placeholder is reported');
		const failures = result.output.split('\n').filter((line) => line.startsWith('FAIL'));
		assert.deepEqual(failures, ['FAIL  /about/ has no placeholder content']);
		assert.match(result.output, /PASS {2}\/about\/ canonical URL is https:\/\/www\.personal-website\.test\/about\//);
		assert.match(result.output, /PASS {2}sitemap-index\.xml is a well-formed sitemap index/);
		assert.match(result.output, /PASS {2}og:image is on https:\/\/www\.personal-website\.test/);
		assert.match(result.output, /PASS {2}social image \/social\/default\.png is served as an image/);
	});

	it('checks that the alternate hostname redirects permanently to the origin', async () => {
		// Three stand-ins for the alternate hostname: one redirects correctly,
		// one sends a temporary redirect, and one a permanent redirect that
		// drops the path.
		const redirector = (status, keepPath) =>
			createServer((req, res) => {
				res.writeHead(status, { location: INDEXABLE.SITE_ORIGIN + (keepPath ? req.url : '/') });
				res.end();
			});
		const good = redirector(301, true);
		const bad = redirector(302, false);
		const pathless = redirector(301, false);
		for (const server of [good, bad, pathless]) server.listen(0, '127.0.0.1');
		await Promise.all([once(good, 'listening'), once(bad, 'listening'), once(pathless, 'listening')]);
		try {
			const run = (server) =>
				serve((url) =>
					smoke(url, '--production', '--origin', INDEXABLE.SITE_ORIGIN, '--alternate', `http://127.0.0.1:${server.address().port}`),
				);
			const ok = await run(good);
			assert.match(ok.output, /PASS {2}http:\/\/127\.0\.0\.1:\d+\/about\/ redirects permanently to https:\/\/www\.personal-website\.test\/about\//);
			const wrong = await run(bad);
			assert.match(wrong.output, /FAIL {2}http:\/\/127\.0\.0\.1:\d+\/about\/ redirects permanently .* \(got 302 https:\/\/www\.personal-website\.test\/\)/);
			const dropped = await run(pathless);
			assert.match(dropped.output, /FAIL {2}http:\/\/127\.0\.0\.1:\d+\/about\/ redirects permanently .* \(got 301 https:\/\/www\.personal-website\.test\/\)/);
		} finally {
			good.close();
			bad.close();
			pathless.close();
		}
	});

	it('expects nonproduction output unless told otherwise', async () => {
		// The production build from the previous test, checked as nonproduction.
		const result = await serve((url) => smoke(url));
		assert.equal(result.code, 1);
		assert.match(result.output, /FAIL {2}robots\.txt disallows crawling \(nonproduction\)/);
		assert.match(result.output, /FAIL {2}no sitemap in a nonproduction build/);
	});
});
