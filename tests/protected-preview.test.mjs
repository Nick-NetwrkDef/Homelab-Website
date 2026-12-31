import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { it } from 'node:test';
import { article, createTempProject, TINY_PNG } from './helpers/temp-project.mjs';
import { isProtectedPreviewBuild, resolveSiteConfig } from '../site.config.mjs';

const files = {
	'src/content/blog/public-fixture.md': article({ title: 'Publishable fixture', description: 'Published.', draft: false, pubDate: '2020-01-01' }),
	'src/content/blog/private-fixture/index.md': article({ title: 'PREVIEW-ONLY-1234', description: 'Unpublished.', draft: true }, 'Preview body.\n\n![Fixture image](./image.png)'),
	'src/content/blog/private-fixture/image.png': TINY_PNG,
	'src/content/blog/future-fixture.md': article({ title: 'PREVIEW-ONLY-FUTURE', description: 'Future.', draft: false, pubDate: '2999-01-01' }),
};

it('guard fails closed on indexable, main, unknown Workers Builds branch and malformed preview flags', () => {
	assert.equal(isProtectedPreviewBuild({}), false);
	assert.equal(isProtectedPreviewBuild({ SITE_PREVIEW_BUILD: 'true', WORKERS_CI: '1', WORKERS_CI_BRANCH: 'article/test' }), true);
	for (const env of [
		{ SITE_PREVIEW_BUILD: 'true', SITE_INDEXABLE: 'true', SITE_ORIGIN: 'https://example.test' },
		{ SITE_PREVIEW_BUILD: 'true', WORKERS_CI_BRANCH: 'main' },
		{ SITE_PREVIEW_BUILD: 'true', WORKERS_CI: '1' },
		{ SITE_PREVIEW_BUILD: 'yes' },
	]) assert.throws(() => resolveSiteConfig(env));
});

it('production and preview Wrangler configurations use distinct asset directories', async () => {
	const readConfig = async (file) => JSON.parse((await readFile(new URL(file, import.meta.url), 'utf8')).replace(/^\s*\/\/[^\n]*$/gm, ''));
	const prod = await readConfig('../wrangler.jsonc');
	const preview = await readConfig('../wrangler.preview.jsonc');
	assert.equal(prod.name, preview.name);
	assert.equal(prod.compatibility_date, preview.compatibility_date);
	assert.equal(prod.assets.directory, './dist');
	assert.equal(preview.assets.directory, './dist-preview');
	assert.equal(prod.assets.html_handling, preview.assets.html_handling);
	assert.equal(prod.assets.not_found_handling, preview.assets.not_found_handling);
	assert.equal(preview.routes, undefined);
	assert.equal(preview.workers_dev, false);
});

it('builds drafts only into distinct protected output, while archive/feed stay published-only', async () => {
	const project = await createTempProject({ files });
	try {
		const normal = await project.run('npm', ['run', 'build']);
		assert.equal(normal.code, 0, normal.output);
		const before = await project.distFiles();
		assert.equal(await project.exists('dist/blog/private-fixture/index.html'), false);
		assert.equal(await project.exists('dist/blog/future-fixture/index.html'), false);
		const preview = await project.run('npm', ['run', 'build:preview'], { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'feature/test' });
		assert.equal(preview.code, 0, preview.output);
		for (const slug of ['private-fixture', 'future-fixture']) {
			const html = await project.read(`dist-preview/blog/${slug}/index.html`);
			assert.match(html, /data-draft-preview/);
			assert.match(html, /noindex, nofollow/);
		}
		assert.match(await project.read('dist-preview/blog/private-fixture/index.html'), /alt="Fixture image"/);
		assert.equal(await project.exists('dist-preview/sitemap-index.xml'), false);
		assert.match(await project.read('dist-preview/robots.txt'), /Disallow: \//);
		assert.match(await project.read('dist-preview/_headers'), /X-Robots-Tag: noindex, nofollow/);
		assert.doesNotMatch(await project.read('dist/_headers'), /X-Robots-Tag/);
		for (const file of ['index.html', 'blog/index.html', 'rss.xml']) {
			const text = await project.read('dist-preview/' + file);
			assert.doesNotMatch(text, /PREVIEW-ONLY|private-fixture|future-fixture/);
		}
		assert.deepEqual(await project.distFiles(), before, 'preview build must not touch dist/');
		const verify = await project.run('npm', ['run', 'verify:build']);
		assert.equal(verify.code, 0, verify.output);
		for (const [command, env] of [
			['build:preview', { SITE_INDEXABLE: 'true', SITE_ORIGIN: 'https://example.test' }],
			['build:preview', { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' }],
			['deploy:preview', {}],
			['deploy:preview', { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' }],
			['build:release', { SITE_PREVIEW_BUILD: 'true', SITE_INDEXABLE: 'true', SITE_ORIGIN: 'https://example.test' }],
		]) {
			const result = await project.run('npm', ['run', command], env);
			assert.notEqual(result.code, 0, `${command}: ${result.output}`);
		}
		assert.deepEqual(await project.distFiles(), before, 'rejected invocations must not modify production output');
	} finally { await project.cleanup(); }
});
