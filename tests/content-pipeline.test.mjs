// End-to-end tests of the publication pipeline. Each test builds an isolated
// temporary copy of the site (tests/helpers/temp-project.mjs) with fixture
// articles, then inspects the generated output. Nothing touches the real
// src/content/ or dist/.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { article, childEnv, createTempProject, TINY_PNG } from './helpers/temp-project.mjs';

// Unique markers: if any appears in the output, unpublished content leaked.
const LEAK = {
	draft: 'LEAKCHECK-DRAFT-3f9c1a',
	defaultFlag: 'LEAKCHECK-DEFAULTFLAG-8b2e7d',
	future: 'LEAKCHECK-FUTURE-5d4a90',
	seriesDraft: 'LEAKCHECK-SERIESDRAFT-c71e22',
	draftImage: 'leakcheck-draft-image-a1b2c3',
};

const published = article(
	{
		title: 'Fixture published article',
		description: 'A harmless test fixture that must appear on public surfaces.',
		draft: false,
		pubDate: '2020-01-01',
		updatedDate: '2020-02-01',
		tags: ['fixture', 'testing'],
		project: 'fixture-project',
	},
	[
		'Intro paragraph with `inline code`.',
		'',
		'```bash',
		'echo "a long command line that should scroll inside its container rather than widening the page"',
		'```',
		'',
		'| Column | Value |',
		'| --- | --- |',
		'| a | b |',
		'',
		'<figure>',
		'',
		'![A one-pixel test image](./figure.png)',
		'',
		'<figcaption>Fixture caption.</figcaption>',
		'</figure>',
	].join('\n'),
);

const FIXTURES = {
	'src/content/projects/fixture-project.yaml': 'title: Fixture project\nsummary: A project that fixture articles are about.\n',
	'src/content/blog/published-fixture/index.md': published,
	'src/content/blog/published-fixture/figure.png': TINY_PNG,
	'src/content/blog/draft-fixture/index.md': article(
		{ title: `Draft ${LEAK.draft}`, description: `Draft ${LEAK.draft}`, draft: true, pubDate: '2020-01-01', project: 'fixture-project' },
		`Draft body ${LEAK.draft}\n\n![Draft image](./${LEAK.draftImage}.png)`,
	),
	[`src/content/blog/draft-fixture/${LEAK.draftImage}.png`]: TINY_PNG,
	'src/content/blog/default-flag-fixture.md': article(
		{ title: `Default ${LEAK.defaultFlag}`, description: `No draft key ${LEAK.defaultFlag}`, pubDate: '2020-01-01' },
		`Body ${LEAK.defaultFlag}`,
	),
	'src/content/blog/future-fixture.md': article(
		{ title: `Future ${LEAK.future}`, description: `Future ${LEAK.future}`, draft: false, pubDate: '2999-01-01', project: 'fixture-project' },
		`Body ${LEAK.future}`,
	),
	'src/content/blog/series-part-one.md': article({
		title: 'Series part one',
		description: 'First part.',
		draft: false,
		pubDate: '2021-01-01',
		series: 'Fixture series',
		seriesOrder: 1,
	}),
	'src/content/blog/series-part-two.md': article({
		title: 'Series part two',
		description: 'Second part.',
		draft: false,
		pubDate: '2021-02-01',
		series: 'Fixture series',
		seriesOrder: 2,
	}),
	'src/content/blog/series-part-draft.md': article(
		{
			title: `Series draft ${LEAK.seriesDraft}`,
			description: 'Unpublished third part.',
			draft: true,
			series: 'Fixture series',
			seriesOrder: 3,
		},
		`Body ${LEAK.seriesDraft}`,
	),
};

// An indexable build on a reserved test domain, so the sitemap is generated.
const INDEXABLE = { SITE_INDEXABLE: 'true', SITE_ORIGIN: 'https://www.personal-website.test' };

const PUBLIC_IDS = ['series-part-two', 'series-part-one', 'published-fixture']; // newest first
const HIDDEN_IDS = ['draft-fixture', 'default-flag-fixture', 'future-fixture', 'series-part-draft'];

function assertNoLeaks(files, label) {
	for (const { file, text } of files) {
		for (const marker of Object.values(LEAK)) {
			assert.ok(!text.includes(marker), `${label}: ${file} contains unpublished marker ${marker}`);
			assert.ok(!file.includes(marker), `${label}: unpublished asset emitted as ${file}`);
		}
		for (const id of HIDDEN_IDS) {
			assert.ok(!text.includes(`/blog/${id}/`), `${label}: ${file} links to unpublished /blog/${id}/`);
		}
	}
}

describe('publication pipeline with fixtures', () => {
	let project;
	let build;
	before(async () => {
		project = await createTempProject({ files: FIXTURES });
		// The real build script (content check + astro build). A time zone west
		// of UTC proves dates are formatted in UTC.
		build = await project.run('npm', ['run', 'build'], { ...INDEXABLE, TZ: 'America/Los_Angeles' });
	});
	after(() => project?.cleanup());

	it('builds successfully', () => {
		assert.equal(build.code, 0, build.output);
	});

	it('passes build verification (npm run verify:build)', async () => {
		const result = await project.run('npm', ['run', 'verify:build'], INDEXABLE);
		assert.equal(result.code, 0, result.output);
		assert.match(result.output, /3 articles/);
	});

	it('creates pages for published articles only', async () => {
		for (const id of PUBLIC_IDS) assert.ok(await project.exists(`dist/blog/${id}/index.html`), id);
		for (const id of HIDDEN_IDS) assert.ok(!(await project.exists(`dist/blog/${id}/index.html`)), id);
	});

	it('leaks no draft, default-flag or future content anywhere in dist/', async () => {
		assertNoLeaks(await project.distFiles(), 'build');
	});

	it('lists published articles newest first in the archive', async () => {
		const html = await project.read('dist/blog/index.html');
		const order = [...html.matchAll(/href="\/blog\/([a-z0-9-]+)\/"/g)].map((m) => m[1]);
		assert.deepEqual(order, PUBLIC_IDS);
		assert.ok(!html.includes('data-empty-archive'));
	});

	it('lists only published articles on their project page, and links back from the article', async () => {
		const html = await project.read('dist/projects/fixture-project/index.html');
		const listed = [...html.matchAll(/href="\/blog\/([a-z0-9-]+)\/"/g)].map((m) => m[1]);
		assert.deepEqual(listed, ['published-fixture']);
		const article = await project.read('dist/blog/published-fixture/index.html');
		assert.ok(article.includes('href="/projects/fixture-project/"'));
	});

	it('shows the latest published articles on the home page', async () => {
		const html = await project.read('dist/index.html');
		for (const id of PUBLIC_IDS) assert.ok(html.includes(`href="/blog/${id}/"`), id);
	});

	it('puts only published articles in the RSS feed', async () => {
		const xml = await project.read('dist/rss.xml');
		const links = [...xml.matchAll(/<item>[\s\S]*?<link>([^<]+)<\/link>/g)].map((m) => new URL(m[1]).pathname);
		assert.deepEqual(links, PUBLIC_IDS.map((id) => `/blog/${id}/`));
	});

	it('puts only published articles in the sitemap', async () => {
		const xml = await project.read('dist/sitemap-0.xml');
		for (const id of PUBLIC_IDS) assert.ok(xml.includes(`/blog/${id}/`), id);
		for (const id of HIDDEN_IDS) assert.ok(!xml.includes(`/blog/${id}/`), id);
	});

	it('emits canonical, Open Graph and article metadata in indexable builds', async () => {
		const origin = INDEXABLE.SITE_ORIGIN;
		const html = await project.read('dist/blog/published-fixture/index.html');
		assert.ok(html.includes(`<link rel="canonical" href="${origin}/blog/published-fixture/">`));
		assert.ok(html.includes(`<meta property="og:url" content="${origin}/blog/published-fixture/">`));
		assert.ok(html.includes(`<meta property="og:image" content="${origin}/social/default.png">`));
		assert.ok(html.includes('<meta property="og:type" content="article">'));
		assert.ok(html.includes('<meta property="article:published_time" content="2020-01-01T00:00:00.000Z">'));
		assert.ok(html.includes('<meta property="article:modified_time" content="2020-02-01T00:00:00.000Z">'));
		assert.ok(html.includes('<meta property="article:tag" content="fixture">'));
		assert.ok(html.includes('<link rel="sitemap" href="/sitemap-index.xml">'));
		assert.doesNotMatch(html, /name="robots"/, 'published pages carry no robots restriction');
		assert.doesNotMatch(html, /example\.invalid/);
	});

	it('allows crawling and points to the sitemap in indexable builds', async () => {
		const robots = await project.read('dist/robots.txt');
		assert.equal(robots, `User-agent: *\nAllow: /\n\nSitemap: ${INDEXABLE.SITE_ORIGIN}/sitemap-index.xml\n`);
		assert.match(await project.read('dist/sitemap-index.xml'), /sitemap-0\.xml/);
		const sitemap = await project.read('dist/sitemap-0.xml');
		for (const page of ['/', '/about/', '/blog/', '/projects/']) {
			assert.ok(sitemap.includes(`<loc>${INDEXABLE.SITE_ORIGIN}${page}</loc>`), page);
		}
		assert.doesNotMatch(sitemap, /404/, 'the 404 page is not listed');
	});

	it('keeps the 404 page out of search indexes', async () => {
		const html = await project.read('dist/404.html');
		assert.ok(html.includes('<meta name="robots" content="noindex">'));
		assert.doesNotMatch(html, /rel="canonical"|property="og:url"/);
	});

	it('renders article metadata, code, tables and figures', async () => {
		const html = await project.read('dist/blog/published-fixture/index.html');
		assert.match(html, /<h1[^>]*>Fixture published article<\/h1>/);
		assert.match(html, /<time datetime="2020-01-01">\s*Jan 1, 2020\s*<\/time>/, 'publication date in UTC');
		assert.match(html, /<time datetime="2020-02-01">\s*Feb 1, 2020\s*<\/time>/, 'updated date in UTC');
		assert.match(html, /<li class="tag-pill"[^>]*>fixture<\/li>/);
		assert.match(html, /<pre class="language-bash"[^>]*tabindex="0"/, 'code block is highlighted and focusable');
		assert.match(html, /<span class="token /, 'Prism token classes');
		assert.match(html, /<table tabindex="0">/);
		assert.match(html, /<figure>[\s\S]*<img [^>]*alt="A one-pixel test image"[^>]*>[\s\S]*<figcaption>Fixture caption\.<\/figcaption>[\s\S]*<\/figure>/);
		assert.doesNotMatch(html, / style="/, 'no inline style attributes');
	});

	it('shows series navigation with published parts only', async () => {
		const html = await project.read('dist/blog/series-part-one/index.html');
		assert.match(html, /Series: Fixture series/);
		assert.match(html, /<span aria-current="page"[^>]*>Series part one<\/span>/);
		assert.match(html, /href="\/blog\/series-part-two\/"/);
		assert.ok(!html.includes(LEAK.seriesDraft));
	});

	it('still excludes drafts when built with --mode drafts', async () => {
		const result = await project.astro(['build', '--mode', 'drafts'], INDEXABLE);
		assert.equal(result.code, 0, result.output);
		for (const id of HIDDEN_IDS) assert.ok(!(await project.exists(`dist/blog/${id}/index.html`)), id);
		assertNoLeaks(await project.distFiles(), 'build --mode drafts');
	});

	it('shows drafts only in the local draft-preview dev server', async () => {
		const normal = await fetchFromDevServer(project, [], ['/blog/draft-fixture/'], INDEXABLE);
		assert.equal(normal['/blog/draft-fixture/'].status, 404, 'normal dev server hides drafts');

		// Even with indexable settings, a previewed draft is noindex.
		const preview = await fetchFromDevServer(project, ['--mode', 'drafts'], ['/blog/draft-fixture/', '/blog/'], INDEXABLE);
		assert.equal(preview['/blog/draft-fixture/'].status, 200);
		assert.match(preview['/blog/draft-fixture/'].body, /Draft preview\./);
		assert.match(preview['/blog/draft-fixture/'].body, /<meta name="robots" content="noindex">/);
		assert.ok(!preview['/blog/'].body.includes('/blog/draft-fixture/'), 'drafts stay out of the archive');
	});
});

describe('empty archive', () => {
	let project;
	let build;
	before(async () => {
		project = await createTempProject();
		build = await project.astro(['build']);
	});
	after(() => project?.cleanup());

	it('builds with no articles', () => {
		assert.equal(build.code, 0, build.output);
	});

	it('passes build verification as a nonproduction build', async () => {
		const result = await project.run('npm', ['run', 'verify:build']);
		assert.equal(result.code, 0, result.output);
		assert.match(result.output, /nonproduction build for https:\/\/example\.invalid\): \d+ pages, 0 articles/);
	});

	it('shows an informative empty state and an empty feed', async () => {
		assert.match(await project.read('dist/blog/index.html'), /data-empty-archive/);
		assert.match(await project.read('dist/index.html'), /No articles are published yet\./);
		assert.doesNotMatch(await project.read('dist/rss.xml'), /<item>/);
	});

	// The default build (no SITE_INDEXABLE) is nonproduction output.
	it('marks every page noindex in a default (nonproduction) build', async () => {
		const pages = (await project.distFiles()).filter(({ file }) => file.endsWith('.html'));
		assert.ok(pages.length >= 5);
		for (const { file, text } of pages) {
			assert.ok(text.includes('<meta name="robots" content="noindex, nofollow">'), file);
			assert.ok(!text.includes('rel="sitemap"'), file);
		}
	});

	it('disallows crawling and omits the sitemap in a default build', async () => {
		assert.equal(await project.read('dist/robots.txt'), 'User-agent: *\nDisallow: /\n');
		assert.ok(!(await project.exists('dist/sitemap-index.xml')));
		assert.ok(!(await project.exists('dist/sitemap-0.xml')));
		assert.match(await project.read('dist/rss.xml'), /https:\/\/example\.invalid\//, 'placeholder origin');
	});
});

describe('build configuration errors', () => {
	const cases = [
		['indexable without an origin', { SITE_INDEXABLE: 'true' }, /requires SITE_ORIGIN/],
		['indexable on a placeholder domain', { SITE_INDEXABLE: 'true', SITE_ORIGIN: 'https://example.com' }, /reserved or placeholder/],
		['an http origin', { SITE_ORIGIN: 'http://www.personal-website.test' }, /https/],
		['an ambiguous flag', { SITE_INDEXABLE: 'yes' }, /must be "true" or "false"/],
	];
	let project;
	before(async () => {
		project = await createTempProject();
	});
	after(() => project?.cleanup());

	for (const [name, env, message] of cases) {
		it(`fails the build for ${name}`, async () => {
			const result = await project.astro(['build'], env);
			assert.notEqual(result.code, 0, 'build must fail');
			assert.match(result.output, message);
			assert.ok(!(await project.exists('dist/index.html')), 'no output on failure');
		});
	}
});

describe('release preflight (scripts/release-check.mjs)', () => {
	// Run directly (not through npm), so the npm pin is checked only when a
	// test sets npm_config_user_agent itself.
	const releaseCheck = (project, env) =>
		project.run(process.execPath, ['scripts/release-check.mjs', project.dir], { npm_config_user_agent: '', ...env });

	it('fails while placeholders remain, and builds nothing', async () => {
		// The site itself has no placeholders left, so plant one of each kind.
		const project = await createTempProject({
			files: {
				'src/content/projects/stand-in.yaml': 'title: Stand-in\nsummary: Placeholder.\nplaceholder: true\n',
				'src/pages/stand-in.astro':
					"---\nimport Placeholder from '../components/Placeholder.astro';\n---\n\n<Placeholder>Stand-in</Placeholder>\n",
			},
		});
		try {
			const consts = await project.read('src/consts.ts');
			const planted = consts.replace(/(export const PLACEHOLDERS: readonly string\[\] = \[)/, "$1'Stand-in entry',");
			assert.notEqual(planted, consts, 'PLACEHOLDERS list found');
			await project.write({ 'src/consts.ts': planted });
			const result = await project.run('npm', ['run', 'build:release'], {
				SITE_INDEXABLE: 'true',
				SITE_ORIGIN: 'https://www.personal-website.test',
			});
			assert.equal(result.code, 1);
			assert.match(result.output, /Placeholder still listed in src\/consts\.ts/);
			assert.match(result.output, /Placeholder project: src\/content\/projects\//);
			assert.match(result.output, /<Placeholder> still used in src\/pages\//);
			assert.ok(!(await project.exists('dist/index.html')), 'nothing built');
		} finally {
			await project.cleanup();
		}
	});

	it('checks the build mode and origin even when placeholders are resolved', async () => {
		// A copy with every placeholder resolved, so only the mode and origin
		// rules can fail.
		const project = await createTempProject();
		try {
			const consts = await project.read('src/consts.ts');
			assert.match(consts, /export const PLACEHOLDERS: readonly string\[\] = \[/, 'PLACEHOLDERS list found');
			const cleared = consts.replace(/(export const PLACEHOLDERS: readonly string\[\] = \[)[\s\S]*?(\];)/, '$1$2');
			// Pin the running Node, so only the rules under test can fail.
			const files = { 'src/consts.ts': cleared, '.nvmrc': `${process.versions.node}\n` };
			for (const { file, text } of await sourceFiles(project)) {
				if (file in files) continue;
				if (file.startsWith('src/content/projects/')) files[file] = text.replace(/^placeholder: true$/m, 'placeholder: false');
				else if (file !== 'src/components/Placeholder.astro') files[file] = text.replace(/<Placeholder[\s>]/g, '<Resolved ');
			}
			await project.write(files);

			const nonproduction = await releaseCheck(project, {});
			assert.equal(nonproduction.code, 1);
			assert.match(nonproduction.output, /Release check failed \(1 problem\)/);
			assert.match(nonproduction.output, /SITE_INDEXABLE must be "true"/);

			const testDomain = await releaseCheck(project, INDEXABLE);
			assert.equal(testDomain.code, 1);
			assert.match(testDomain.output, /Release check failed \(1 problem\)/);
			assert.match(testDomain.output, /reserved test domain/);

			const placeholderOrigin = await releaseCheck(project, { SITE_INDEXABLE: 'true', SITE_ORIGIN: 'https://example.invalid' });
			assert.equal(placeholderOrigin.code, 1);
			assert.match(placeholderOrigin.output, /reserved or placeholder/);

			// Toolchain pins: a Node that differs from .nvmrc and an
			// npm that differs from packageManager both fail.
			await project.write({ '.nvmrc': '24.22.1\n' });
			const toolchain = await releaseCheck(project, {
				...INDEXABLE,
				npm_config_user_agent: 'npm/10.9.2 node/v24.22.1 linux x64 workspaces/false',
			});
			assert.equal(toolchain.code, 1);
			assert.match(toolchain.output, /Release check failed \(3 problems\)/);
			assert.match(toolchain.output, /does not match \.nvmrc \(24\.22\.1\)/);
			assert.match(toolchain.output, /npm 10\.9\.2 does not match packageManager \(npm@11\.21\.3\)/);
		} finally {
			await project.cleanup();
		}
	});
});

async function sourceFiles(project) {
	const out = [];
	async function walk(dir) {
		for (const entry of await readdir(path.join(project.dir, dir), { withFileTypes: true })) {
			const rel = `${dir}/${entry.name}`;
			if (entry.isDirectory()) await walk(rel);
			else if (/\.(astro|md|ts|yaml)$/.test(entry.name)) out.push({ file: rel, text: await project.read(rel) });
		}
	}
	await walk('src');
	return out;
}

describe('metadata validation', () => {
	const base = { title: 'Valid title', description: 'Valid description.', draft: false, pubDate: '2020-01-01' };
	const cases = [
		['published article without a date', { ...base, pubDate: undefined }, /requires a publication date/],
		['series order without a series', { ...base, seriesOrder: 1 }, /series order requires a series name/],
		['updated before published', { ...base, updatedDate: '2019-12-31' }, /must not precede publication date/],
		['date with a time', { ...base, pubDate: '2020-01-01T10:00:00Z' }, /date-only value/],
		['impossible date', { ...base, pubDate: '2020-02-30' }, /date-only value/],
		['missing title', { ...base, title: undefined }, /title/],
		['description over 200 characters', { ...base, description: 'x'.repeat(201) }, /description/],
		['unknown key (typo or slug override)', { ...base, slug: 'other-url' }, /slug/],
		['non-kebab-case tag', { ...base, tags: ['Home Lab'] }, /kebab-case/],
		['draft given as a string', { ...base, draft: 'false' }, /draft/],
	];

	// Astro only logs a broken reference; the project pages fail the build on
	// it, for drafts too.
	it('rejects a draft about an unknown project', async () => {
		const project = await createTempProject({
			files: { 'src/content/blog/invalid.md': article({ title: 'T', description: 'D', project: 'no-such-project' }) },
		});
		try {
			const result = await project.astro(['build']);
			assert.notEqual(result.code, 0, 'build must fail');
			assert.match(result.output, /names project "no-such-project"/);
			assert.ok(!(await project.exists('dist/index.html')), 'no output on failure');
		} finally {
			await project.cleanup();
		}
	});

	for (const [name, frontmatter, message] of cases) {
		it(`rejects ${name}`, async () => {
			const clean = Object.fromEntries(Object.entries(frontmatter).filter(([, v]) => v !== undefined));
			const project = await createTempProject({ files: { 'src/content/blog/invalid.md': article(clean) } });
			try {
				const result = await project.astro(['build']);
				assert.notEqual(result.code, 0, 'build must fail');
				assert.match(result.output, /InvalidContentEntryDataError/, 'fails on the schema');
				assert.match(result.output, message);
				assert.ok(!(await project.exists('dist/index.html')), 'no output on failure');
			} finally {
				await project.cleanup();
			}
		});
	}
});

describe('duplicate URLs and file layout', () => {
	it('fails the build when two articles share a slug', async () => {
		// Astro's own duplicate detection is not reliable on a fresh content
		// store (CI), so `npm run build` runs the content check first.
		const valid = article({ title: 'Dup', description: 'Dup.', draft: false, pubDate: '2020-01-01' });
		const project = await createTempProject({
			files: { 'src/content/blog/dup.md': valid, 'src/content/blog/dup/index.md': valid },
		});
		try {
			const result = await project.run('npm', ['run', 'build']);
			assert.notEqual(result.code, 0, 'build must fail');
			assert.match(result.output, /duplicate slug "dup"/);
			assert.ok(!(await project.exists('dist/index.html')), 'nothing built');
		} finally {
			await project.cleanup();
		}
	});

	it('fails the build when two parts of a series share a seriesOrder', async () => {
		const part = (title) =>
			article({ title, description: 'D.', draft: false, pubDate: '2020-01-01', series: 'Fixture series', seriesOrder: 1 });
		const project = await createTempProject({
			files: { 'src/content/blog/part-a.md': part('Part A'), 'src/content/blog/part-b.md': part('Part B') },
		});
		try {
			const build = await project.run('npm', ['run', 'build']);
			assert.equal(build.code, 1);
			assert.match(build.output, /Series "Fixture series": "part-[ab]" and "part-[ab]" both have seriesOrder 1/);
		} finally {
			await project.cleanup();
		}
	});

	it('rejects badly named, misplaced and MDX content files', async () => {
		const valid = article({ title: 'T', description: 'D.' });
		const project = await createTempProject({
			files: {
				'src/content/blog/Bad_Name.md': valid,
				'src/content/blog/nested/notes/other.md': valid,
				'src/content/blog/component.mdx': valid,
				'src/content/projects/Bad Project.yaml': 'title: x\nsummary: y\n',
				'src/pages/raw-article.md': valid,
				'src/pages/notes.mdown': valid,
				// Operating-system and editor files are skipped, not reported.
				'src/content/blog/.DS_Store': '',
				'src/content/blog/.draft.md.swp': '',
				'src/content/blog/draft.md~': valid,
				'src/content/projects/.DS_Store': '',
			},
		});
		try {
			const check = await project.run(process.execPath, ['scripts/check-content.mjs', project.dir]);
			assert.equal(check.code, 1);
			for (const expected of [
				/Bad_Name\.md: file name must be kebab-case/,
				/nested\/: an article folder needs an index\.md/,
				/nested\/notes\/other\.md: only index\.md is loaded/,
				/component\.mdx: MDX is not enabled/,
				/Bad Project\.yaml: file name must be kebab-case/,
				/raw-article\.md: Markdown pages bypass/,
				/notes\.mdown: Markdown pages bypass/,
			]) {
				assert.match(check.output, expected);
			}
			assert.match(check.output, /Content check failed \(7 problems\)/);
			assert.doesNotMatch(check.output, /DS_Store|\.swp|md~/);
		} finally {
			await project.cleanup();
		}
	});
});

/**
 * Starts `astro dev` on a loopback port, fetches the paths, stops the
 * server, and returns { [path]: { status, body } }.
 */
async function fetchFromDevServer(project, args, paths, env = {}) {
	const port = 20000 + Math.floor(Math.random() * 20000);
	const child = spawn(
		process.execPath,
		[`${project.dir}/node_modules/astro/bin/astro.mjs`, 'dev', '--host', '127.0.0.1', '--port', String(port), ...args],
		{ cwd: project.dir, env: childEnv(env), stdio: ['ignore', 'pipe', 'pipe'] },
	);
	// Listen for 'close' now, so teardown can't wait for an event that has
	// already fired (for example after a signal death).
	const closed = once(child, 'close').catch(() => {});
	let log = '';
	child.stdout.on('data', (chunk) => (log += chunk));
	child.stderr.on('data', (chunk) => (log += chunk));
	try {
		// Use the address Astro reports. If the requested port is busy, Vite
		// moves to another one, and a request to the requested port would
		// reach some other server.
		const deadline = Date.now() + 30_000;
		let base;
		for (;;) {
			const reported = /http:\/\/127\.0\.0\.1:(\d+)/.exec(log.replace(/\x1b\[[0-9;]*m/g, ''));
			if (reported) {
				base = `http://127.0.0.1:${reported[1]}`;
				try {
					await fetch(base + '/');
					break;
				} catch {
					// Not ready yet.
				}
			}
			if (Date.now() > deadline || child.exitCode !== null || child.signalCode !== null) {
				throw new Error(`dev server did not start:\n${log}`);
			}
			await new Promise((resolve) => setTimeout(resolve, 250));
		}
		const results = {};
		for (const p of paths) {
			const response = await fetch(base + p);
			results[p] = { status: response.status, body: await response.text() };
		}
		return results;
	} finally {
		if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
		await closed;
	}
}
