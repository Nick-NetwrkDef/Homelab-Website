#!/usr/bin/env node
// Demonstrates the publication pipeline with a harmless fixture article
// (`npm run demo:pipeline`).
//
// In a temporary copy of the site (never the real src/content/ or dist/), it
// builds the same fixture article three times, as a draft, with a future
// date, and as published, and shows on which public surfaces it appears.
// The copy is deleted afterwards, so no sample article is left anywhere.
// The automated tests (npm test) check the same rules with assertions.
import { article, createTempProject } from '../tests/helpers/temp-project.mjs';

const SLUG = 'pipeline-demo-fixture';
const MARKER = 'PIPELINE-DEMO-FIXTURE';
const SCENARIOS = [
	['Draft (draft: true)', { draft: true, pubDate: '2020-01-01' }],
	['Future date (draft: false, pubDate 2999-01-01)', { draft: false, pubDate: '2999-01-01' }],
	['Published (draft: false, pubDate 2020-01-01)', { draft: false, pubDate: '2020-01-01' }],
];
const SURFACES = [
	['Article page', (p) => p.exists(`dist/blog/${SLUG}/index.html`)],
	['Blog archive', async (p) => (await p.read('dist/blog/index.html')).includes(`/blog/${SLUG}/`)],
	['Home page', async (p) => (await p.read('dist/index.html')).includes(`/blog/${SLUG}/`)],
	['RSS feed', async (p) => (await p.read('dist/rss.xml')).includes(`/blog/${SLUG}/`)],
	['Sitemap (indexable build)', async (p) => (await p.exists('dist/sitemap-0.xml')) && (await p.read('dist/sitemap-0.xml')).includes(`/blog/${SLUG}/`)],
	['Any file in dist/', async (p) => (await p.distFiles()).some(({ text }) => text.includes(MARKER))],
];
// The sitemap only exists in indexable builds, so the demo builds for the
// reserved test domain. Nothing is served or published.
const ENV = { SITE_INDEXABLE: 'true', SITE_ORIGIN: 'https://www.personal-website.test' };
/** What the publication rules expect: not a draft, and not dated in the future. */
const published = ({ draft, pubDate }) => draft === false && new Date(pubDate) <= new Date();

console.log('Publication pipeline demo: one fixture article, three states.\n');
const rows = [];
for (const [label, frontmatter] of SCENARIOS) {
	const project = await createTempProject({
		files: {
			[`src/content/blog/${SLUG}.md`]: article(
				{ title: 'Pipeline demo fixture', description: 'A harmless fixture used only by the demo.', ...frontmatter },
				`Fixture body ${MARKER}.`,
			),
		},
	});
	let failed = false;
	try {
		process.stdout.write(`Building: ${label} ... `);
		const build = await project.run('npm', ['run', 'build'], ENV);
		if (build.code !== 0) {
			console.log('build failed');
			console.error(build.output);
			failed = true;
		} else {
			const verify = await project.run('npm', ['run', 'verify:build'], ENV);
			console.log(verify.code === 0 ? 'built and verified.' : 'built, but verification FAILED.');
			if (verify.code !== 0) {
				console.error(verify.output);
				failed = true;
			}
			const cells = [];
			for (const [, test] of SURFACES) cells.push((await test(project)) ? 'yes' : '-');
			rows.push([label, published(frontmatter), ...cells]);
		}
	} finally {
		// Never process.exit() inside the try: the copy must always be removed.
		await project.cleanup();
	}
	if (failed) {
		process.exitCode = 1;
		break;
	}
}

if (process.exitCode) {
	console.error('\nThe demo stopped at the failure above. The temporary copies were deleted.');
} else {
	const header = ['Fixture state', ...SURFACES.map(([name]) => name)];
	const table = rows.map(([label, , ...cells]) => [label, ...cells]);
	const widths = header.map((h, i) => Math.max(h.length, ...table.map((r) => r[i].length)));
	const line = (cells) => cells.map((c, i) => c.padEnd(widths[i])).join(' | ');
	console.log(`\n${line(header)}\n${widths.map((w) => '-'.repeat(w)).join('-|-')}`);
	for (const row of table) console.log(line(row));
	// The conclusion is checked, not assumed: a published fixture must appear
	// on every surface, and an unpublished one on none.
	const wrong = rows.filter(([, isPublished, ...cells]) => cells.some((c) => (c === 'yes') !== isPublished));
	if (wrong.length > 0) {
		console.error(`\nUNEXPECTED: ${wrong.map(([label]) => label).join('; ')} did not match the publication rules.`);
		process.exitCode = 1;
	} else {
		console.log('\nOnly the published state appears anywhere. The temporary copies were deleted.');
	}
}
