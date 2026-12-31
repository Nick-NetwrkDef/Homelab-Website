// Browser smoke and accessibility tests.
//
// Builds an isolated copy of the site with published fixture articles,
// serves it with the production response headers (including the Content
// Security Policy) from tests/helpers/static-server.mjs, and drives Chromium
// with Playwright:
//
//   - every page loads with no console errors, page errors, CSP violations,
//     broken images or horizontal overflow, at mobile and desktop widths;
//   - navigation, the skip link, keyboard focus and the theme toggle work
//     under the enforced CSP; the site still works without JavaScript;
//   - the article renders code (highlighted, focusable, scrolling in place),
//     tables and figures;
//   - axe-core finds no WCAG 2.2 A/AA violations, in both themes.
//
// Run with `npm run test:browser` (needs Chromium; see README).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { chromium } from 'playwright';
import { article, createTempProject, TINY_PNG } from '../helpers/temp-project.mjs';
import { startStaticServer } from '../helpers/static-server.mjs';

const AXE_SOURCE = await readFile(createRequire(import.meta.url).resolve('axe-core'), 'utf8');
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const ARTICLE = '/blog/browser-fixture/';
const DIAGRAM_ARTICLE = '/blog/diagram-fixture/';
const PAGES = ['/', '/blog/', '/projects/', '/about/', ARTICLE, '/no-such-page/'];
const VIEWPORTS = { mobile: { width: 375, height: 740 }, desktop: { width: 1280, height: 800 } };

const FIXTURE = article(
	{
		title: 'Browser fixture article',
		description: 'A published article used by the browser tests.',
		draft: false,
		pubDate: '2020-01-01',
		tags: ['fixture'],
	},
	[
		'Intro paragraph with an [internal link](/about/) and a footnote.[^note]',
		'',
		'## Code',
		'',
		'```bash',
		`echo "${'a-very-long-command-line-that-must-scroll-inside-its-own-box '.repeat(3).trim()}"`,
		'if [ -f /etc/hostname ]; then cat /etc/hostname; fi',
		'```',
		'',
		'## Table',
		'',
		// Wide enough to scroll inside its box at every tested width, so the
		// keyboard and axe checks cover a real scrolling table.
		`| ${Array.from({ length: 8 }, (_, i) => `Column${i}`).join(' | ')} |`,
		`|${'---|'.repeat(8)}`,
		`| ${Array.from({ length: 8 }, (_, i) => `averylongunbreakablecellvalue${i}`).join(' | ')} |`,
		'',
		'## Compact table',
		'',
		'| Technology | Purpose |',
		'| --- | --- |',
		'| DNS | Name resolution |',
		'',
		'<figure>',
		'',
		'![A one-pixel test image](./pixel.png)',
		'',
		'<figcaption>Fixture caption.</figcaption>',
		'</figure>',
		'',
		'[^note]: Fixture footnote.',
	].join('\n'),
);

const DIAGRAM_FIXTURE = article(
	{
		title: 'Theme-aware diagram fixture',
		description: 'Exercises light and dark images in Markdown under the site CSP.',
		draft: false,
		pubDate: '2020-01-01',
	},
	[
		'<figure class="article-diagram">',
		'<div class="diagram-light">',
		'',
		'![Example diagram](./diagram-light.svg)',
		'',
		'</div>',
		'<div class="diagram-dark">',
		'',
		'![Example diagram](./diagram-dark.svg)',
		'',
		'</div>',
		'<figcaption>Theme-aware diagram caption.</figcaption>',
		'</figure>',
	].join('\n'),
);
const testDiagram = (fill) =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48" viewBox="0 0 64 48"><rect width="64" height="48" fill="${fill}"/></svg>`;

let project;
let server;
let browser;

before(async () => {
	project = await createTempProject({
		files: {
			'src/content/blog/browser-fixture/index.md': FIXTURE,
			'src/content/blog/browser-fixture/pixel.png': TINY_PNG,
			'src/content/blog/diagram-fixture/index.md': DIAGRAM_FIXTURE,
			'src/content/blog/diagram-fixture/diagram-light.svg': testDiagram('#ffffff'),
			'src/content/blog/diagram-fixture/diagram-dark.svg': testDiagram('#0d1117'),
		},
	});
	const build = await project.run('npm', ['run', 'build']);
	assert.equal(build.code, 0, build.output);
	server = await startStaticServer(path.join(project.dir, 'dist'));
	// CHROMIUM_EXECUTABLE lets a machine whose preinstalled browser does not
	// match the pinned Playwright release use it anyway (see AGENTS.md).
	browser = await chromium.launch(
		process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {},
	);
});

after(async () => {
	await browser?.close();
	await server?.close();
	await project?.cleanup();
});

/**
 * Opens a page in a fresh context and records problems while it loads.
 * @param {string} pathname
 * @param {import('playwright').BrowserContextOptions} [options]
 */
async function open(pathname, options = {}) {
	const context = await browser.newContext({ viewport: VIEWPORTS.desktop, ...options });
	const page = await context.newPage();
	const problems = [];
	page.on('console', (message) => {
		if (message.type() !== 'error') return;
		// The 404 page's own document response is expected to be a 404.
		if (pathname === '/no-such-page/' && /status of 404/.test(message.text())) return;
		problems.push(`console: ${message.text()}`);
	});
	page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
	await page.addInitScript(() => {
		document.addEventListener('securitypolicyviolation', (event) => {
			console.error(`CSP violation: ${event.violatedDirective} blocked ${event.blockedURI || 'inline content'}`);
		});
	});
	const response = await page.goto(server.url + pathname, { waitUntil: 'load' });
	return { context, page, response, problems };
}

describe('pages under the production headers', () => {
	for (const [name, viewport] of Object.entries(VIEWPORTS)) {
		for (const pathname of PAGES) {
			it(`${pathname} at ${name} width: loads cleanly`, async () => {
				const { context, page, response, problems } = await open(pathname, { viewport });
				try {
					assert.equal(response.status(), pathname === '/no-such-page/' ? 404 : 200);
					const csp = response.headers()['content-security-policy'] ?? '';
					assert.match(csp, /default-src 'none'/, 'CSP header is applied');
					assert.equal(response.headers()['x-frame-options'], 'DENY');

					// Content images are lazy-loaded, so one below the fold may not
					// have started loading at the load event. Bring each into view
					// and give it time to finish before checking.
					for (const image of await page.locator('img').all()) await image.scrollIntoViewIfNeeded();
					await page
						.waitForFunction(() => [...document.images].every((img) => img.complete), null, { timeout: 3000 })
						.catch(() => {});
					const broken = await page.$$eval('img', (images) =>
						images.filter((img) => !img.complete || img.naturalWidth === 0).map((img) => img.src),
					);
					assert.deepEqual(broken, [], 'all images load');
					const overflow = await page.evaluate(
						() => document.documentElement.scrollWidth - document.documentElement.clientWidth,
					);
					assert.ok(overflow <= 0, `no horizontal page overflow (${overflow}px)`);
					assert.equal(await page.locator('main h1').count(), 1);
					assert.deepEqual(problems, []);
				} finally {
					await context.close();
				}
			});
		}
	}
});

describe('interaction', () => {
	it('moves focus to the skip link first, and from it to the main content', async () => {
		const { context, page, problems } = await open('/about/');
		try {
			await page.keyboard.press('Tab');
			assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), 'Skip to content');
			const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
			assert.notEqual(outline, 'none', 'focused element has a visible outline');
			await page.keyboard.press('Enter');
			assert.equal(await page.evaluate(() => document.activeElement?.id), 'main-content');
			assert.deepEqual(problems, []);
		} finally {
			await context.close();
		}
	});

	it('navigates with the header links at mobile width', async () => {
		const { context, page, problems } = await open('/', { viewport: VIEWPORTS.mobile });
		try {
			for (const [label, target] of [
				['Blog', '/blog/'],
				['Projects', '/projects/'],
				['About', '/about/'],
			]) {
				await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: label }).click();
				await page.waitForURL(server.url + target);
				assert.equal(
					await page.getByRole('navigation', { name: 'Main' }).locator('[aria-current="page"]').textContent(),
					label,
				);
			}
			assert.deepEqual(problems, []);
		} finally {
			await context.close();
		}
	});

	it('toggles and remembers the theme under the CSP', async () => {
		const { context, page, problems } = await open('/', { colorScheme: 'light' });
		try {
			const toggle = page.locator('[data-theme-toggle]');
			assert.ok(await toggle.isVisible(), 'toggle is shown when JavaScript runs');
			assert.equal(await page.getAttribute('html', 'data-theme'), 'light');
			assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
			const lightBackground = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);

			await toggle.click();
			assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
			assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
			assert.notEqual(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), lightBackground);

			await page.reload();
			assert.equal(await page.getAttribute('html', 'data-theme'), 'dark', 'choice persists');
			await toggle.focus();
			await page.keyboard.press('Space');
			assert.equal(await page.getAttribute('html', 'data-theme'), 'light', 'works from the keyboard');
			assert.deepEqual(problems, []);
		} finally {
			await context.close();
		}
	});

	it('keeps the visitor\'s choice for the page when storage is unavailable', async () => {
		const { context, page, problems } = await open('/', { colorScheme: 'dark' });
		try {
			// Reload with storage blocked, as in some privacy modes.
			await page.addInitScript(() => {
				Object.defineProperty(window, 'localStorage', {
					get() {
						throw new DOMException('Storage is disabled', 'SecurityError');
					},
				});
			});
			await page.reload();
			assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
			await page.locator('[data-theme-toggle]').click();
			assert.equal(await page.getAttribute('html', 'data-theme'), 'light');
			// An operating-system change must not undo the explicit choice. Wait
			// for each media-query change event, so theme.js's listener has run
			// before the assertion (two back-to-back emulations fire none).
			await page.evaluate(() => {
				window.__schemeChanges = 0;
				matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => window.__schemeChanges++);
			});
			await page.emulateMedia({ colorScheme: 'light' });
			await page.waitForFunction(() => window.__schemeChanges === 1, undefined, { timeout: 3000 });
			await page.emulateMedia({ colorScheme: 'dark' });
			await page.waitForFunction(() => window.__schemeChanges === 2, undefined, { timeout: 3000 });
			assert.equal(await page.getAttribute('html', 'data-theme'), 'light');
			assert.deepEqual(problems, []);
		} finally {
			await context.close();
		}
	});

	it('works without JavaScript, following the system colour scheme', async () => {
		const { context, page, problems } = await open('/', { javaScriptEnabled: false, colorScheme: 'dark' });
		try {
			assert.equal(await page.locator('[data-theme-toggle]').isVisible(), false, 'toggle stays hidden');
			const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
			assert.equal(background, 'rgb(13, 17, 23)', 'dark background from prefers-color-scheme');
			assert.ok(await page.getByRole('link', { name: 'Blog' }).first().isVisible());
			assert.deepEqual(problems, []);
		} finally {
			await context.close();
		}
	});
});

describe('article rendering', () => {
	it('renders highlighted, focusable, self-scrolling code, tables and figures', async () => {
		const { context, page, problems } = await open(ARTICLE, { viewport: VIEWPORTS.mobile });
		try {
			const pre = page.locator('pre.language-bash');
			assert.equal(await pre.getAttribute('tabindex'), '0');
			const scroll = await pre.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
			assert.ok(scroll.scroll > scroll.client, 'the long line scrolls inside the code block');
			await pre.focus();
			await page.keyboard.press('ArrowRight');
			// Keyboard scrolling is animated, so wait for it rather than reading
			// scrollLeft immediately.
			await page.waitForFunction(() => document.querySelector('pre.language-bash').scrollLeft > 0, null, {
				timeout: 3000,
			});

			const colours = await page.evaluate(() => {
				const token = document.querySelector('pre.language-bash .token.keyword, pre.language-bash .token.builtin, pre.language-bash .token.string');
				const block = document.querySelector('pre.language-bash code');
				return token && block ? [getComputedStyle(token).color, getComputedStyle(block).color] : null;
			});
			assert.ok(colours, 'Prism token found');
			assert.notEqual(colours[0], colours[1], 'tokens are coloured by the stylesheet');

			const tables = page.locator('main table');
			assert.equal(await tables.count(), 2);
			const table = tables.first();
			assert.equal(await table.getAttribute('tabindex'), '0', 'a scrolling table is keyboard-focusable');
			const tableScroll = await table.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
			assert.ok(tableScroll.scroll > tableScroll.client, 'the wide table scrolls inside its box');
			await table.focus();
			await page.keyboard.press('ArrowRight');
			await page.waitForFunction(() => document.querySelector('main table').scrollLeft > 0, null, { timeout: 3000 });

			// The footnotes heading is visually hidden (.sr-only from the
			// Markdown processor) but still names the footnote references.
			const label = await page.locator('#footnote-label').boundingBox();
			assert.ok(label && label.width <= 1 && label.height <= 1, `footnote label is visually hidden (${JSON.stringify(label)})`);

			assert.equal(await page.locator('main figure figcaption').textContent(), 'Fixture caption.');
			assert.equal(await page.locator('main figure img').getAttribute('alt'), 'A one-pixel test image');
			assert.deepEqual(problems, []);
		} finally {
			await context.close();
		}
	});

	for (const [name, viewport] of Object.entries(VIEWPORTS)) {
		it(`centers compact tables at ${name} width without clipping cells`, async () => {
			const { context, page, problems } = await open(ARTICLE, { viewport });
			try {
				const compact = page.locator('main table').last();
				const bounds = await compact.evaluate((el) => {
					const prose = el.closest('.prose').getBoundingClientRect();
					const first = el.querySelector('th:first-child').getBoundingClientRect();
					const last = el.querySelector('th:last-child').getBoundingClientRect();
					return {
						left: first.left - prose.left,
						right: prose.right - last.right,
						scroll: el.scrollWidth,
						client: el.clientWidth,
					};
				});
				assert.ok(bounds.left > 0 && bounds.right > 0, 'table has space on both sides');
				assert.ok(Math.abs(bounds.left - bounds.right) <= 2, `cells are centered: ${JSON.stringify(bounds)}`);
				assert.equal(bounds.scroll, bounds.client, 'compact table does not need scrolling');
				assert.deepEqual(problems, []);
			} finally {
				await context.close();
			}
		});
	}
});

describe('theme-aware article diagrams', () => {
	async function checkDiagram(page, scheme) {
		const figure = page.locator('main figure.article-diagram');
		const visible = figure.locator(`.diagram-${scheme} img`);
		const hidden = figure.locator(`.diagram-${scheme === 'light' ? 'dark' : 'light'} img`);
		assert.equal(await figure.count(), 1);
		assert.equal(await figure.locator('img').count(), 2, 'both SVGs are rendered');
		assert.equal(await figure.getByRole('img', { name: 'Example diagram' }).count(), 1, 'only the active diagram is accessible');
		assert.equal(await visible.isVisible(), true);
		assert.equal(await hidden.isVisible(), false);
		assert.equal(await figure.locator('figcaption').textContent(), 'Theme-aware diagram caption.');
		assert.notEqual(await visible.getAttribute('src'), await hidden.getAttribute('src'), 'distinct theme assets');
		await visible.scrollIntoViewIfNeeded();
		await visible.evaluate((img) => img.decode());
		assert.ok(await visible.evaluate((img) => img.naturalWidth > 0), 'active diagram loads');
	}

	it('uses the selected theme even when it differs from the system scheme', async () => {
		const { context, page, problems } = await open(DIAGRAM_ARTICLE, { colorScheme: 'dark' });
		try {
			await checkDiagram(page, 'dark');
			await page.locator('[data-theme-toggle]').click();
			await checkDiagram(page, 'light');
			await page.reload();
			await checkDiagram(page, 'light');
			await page.locator('[data-theme-toggle]').click();
			await checkDiagram(page, 'dark');
			assert.deepEqual(problems, []);
		} finally {
			await context.close();
		}
	});

	for (const colorScheme of ['light', 'dark']) {
		it(`follows the ${colorScheme} system scheme without JavaScript`, async () => {
			const { context, page, problems } = await open(DIAGRAM_ARTICLE, { javaScriptEnabled: false, colorScheme });
			try {
				await checkDiagram(page, colorScheme);
				assert.deepEqual(problems, []);
			} finally {
				await context.close();
			}
		});
	}
});

describe('accessibility (axe-core, WCAG 2.2 A and AA)', () => {
	for (const colorScheme of ['light', 'dark']) {
		for (const pathname of PAGES) {
			it(`${pathname} in the ${colorScheme} theme has no violations`, async () => {
				const { context, page } = await open(pathname, { colorScheme });
				try {
					// page.evaluate runs through the DevTools protocol, which the
					// page's CSP does not restrict.
					await page.evaluate(AXE_SOURCE);
					const violations = await page.evaluate(
						(tags) =>
							window.axe
								.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })
								.then((r) => r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)),
						WCAG_TAGS,
					);
					assert.deepEqual(violations, []);
				} finally {
					await context.close();
				}
			});
		}
	}
});
