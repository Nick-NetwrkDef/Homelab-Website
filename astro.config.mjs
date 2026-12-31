// @ts-check

import { satteri } from '@astrojs/markdown-satteri';
import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';
import { isProtectedPreviewBuild, resolveSiteConfig } from './site.config.mjs';

// Origin and indexability come only from SITE_ORIGIN / SITE_INDEXABLE (see
// site.config.mjs). Without them the build is nonproduction:
// https://example.invalid, noindex everywhere, robots.txt disallows all, and
// no sitemap. An invalid combination throws here and fails the build.
const { site, indexable } = resolveSiteConfig(process.env);
const protectedPreview = isProtectedPreviewBuild(process.env);

/**
 * Makes every code block and table keyboard-focusable, so keyboard users can
 * scroll them horizontally (WCAG 2.1.1): both scroll inside their own box
 * (global.css). Astro's default highlighter (Shiki) does this for code;
 * Prism does not, so this restores it, and tables need it too.
 * @type {import('satteri').HastPluginDefinition}
 */
const focusableCodeBlocks = {
	name: 'focusable-code-blocks',
	element: {
		filter: ['pre', 'table'],
		visit(node, ctx) {
			ctx.setProperty(node, 'tabIndex', 0);
		},
	},
};

// https://astro.build/config
export default defineConfig({
	site,
	// Never put draft artifacts in the production asset directory.
	outDir: protectedPreview ? './dist-preview' : './dist',
	// Directory-style output (/about/index.html) with slash-terminated URLs
	// everywhere: links, canonical URLs, sitemap and feed.
	trailingSlash: 'always',
	// Stylesheets are always separate files, never inlined <style> elements,
	// so the Content Security Policy needs no 'unsafe-inline'.
	build: { format: 'directory', inlineStylesheets: 'never' },
	// The sitemap exists only in indexable (production) builds. It excludes
	// 404 pages automatically, and drafts never become pages.
	integrations: [indexable && sitemap()],
	// Two pages or content entries with the same URL fail the build instead of
	// one silently replacing the other.
	prerenderConflictBehavior: 'error',
	// No Astro dev toolbar overlay in `astro dev` (owner request, 2026-12-20).
	// It never ships in built output either way.
	devToolbar: { enabled: false },
	markdown: {
		// Prism marks tokens with classes only (no inline style attributes), so
		// code colours follow the theme through CSS and a strict Content
		// Security Policy needs no 'unsafe-inline' for styles.
		syntaxHighlight: 'prism',
		processor: satteri({ hastPlugins: [focusableCodeBlocks] }),
	},
	vite: {
		// Build-time constant read by BaseHead.astro and robots.txt.ts.
		define: { __SITE_INDEXABLE__: JSON.stringify(indexable), __PROTECTED_PREVIEW__: JSON.stringify(protectedPreview) },
	},
});
