#!/usr/bin/env node
// Content layout checks that Astro's schema validation cannot express.
// Run by `npm run check` (and on its own with `npm run check:content`).
//
// Rules:
// - Articles live directly in src/content/blog/ as `<slug>.md`, or as
//   `<slug>/index.md` in a folder that may also hold the article's images.
// - Slugs (and project IDs) are lowercase kebab-case, unique, and become
//   permanent URLs once published.
// - No MDX and no stray Markdown that the loader would
//   silently ignore.
// - Projects live in src/content/projects/ as `<id>.yaml`.
// - No Markdown routes under src/pages/: articles must go through the
//   content collection and its publication rules.
//
// Usage: node scripts/check-content.mjs [projectRoot]
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '..'));
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const errors = [];
const rel = (p) => path.relative(root, p);

async function entries(dir) {
	try {
		return await readdir(dir, { withFileTypes: true });
	} catch (error) {
		if (error.code === 'ENOENT') return [];
		throw error;
	}
}

async function walk(dir) {
	const files = [];
	for (const entry of await entries(dir)) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) files.push(...(await walk(full)));
		else files.push(full);
	}
	return files;
}

// Operating-system and editor files (.DS_Store, Thumbs.db, vim swap files,
// backups ending in ~). The content loaders ignore them, and verify:build
// keeps hidden files out of dist/, so they are skipped rather than reported.
const JUNK = /^\.|~$|^(Thumbs\.db|desktop\.ini)$/i;
// Every extension Astro routes as a Markdown page (Astro 7:
// SUPPORTED_MARKDOWN_FILE_EXTENSIONS), plus MDX.
const MARKDOWN = /\.(md|mdx|markdown|mdown|mkdn|mkd|mdwn)$/i;

// --- Articles ---------------------------------------------------------------
const blogDir = path.join(root, 'src/content/blog');
const slugs = new Map();
for (const entry of await entries(blogDir)) {
	const full = path.join(blogDir, entry.name);
	if (JUNK.test(entry.name)) continue;
	if (entry.isFile()) {
		if (entry.name.endsWith('.mdx')) {
			errors.push(`${rel(full)}: MDX is not enabled; use Markdown (.md).`);
			continue;
		}
		if (!entry.name.endsWith('.md')) {
			errors.push(`${rel(full)}: only .md articles belong at the top level; put images in the article's folder.`);
			continue;
		}
		const slug = entry.name.slice(0, -3);
		if (!KEBAB.test(slug)) errors.push(`${rel(full)}: file name must be kebab-case, e.g. my-article.md.`);
		if (slugs.has(slug)) errors.push(`${rel(full)}: duplicate slug "${slug}" (also ${slugs.get(slug)}).`);
		slugs.set(slug, rel(full));
	} else if (entry.isDirectory()) {
		const slug = entry.name;
		if (!KEBAB.test(slug)) errors.push(`${rel(full)}/: folder name must be kebab-case.`);
		const index = path.join(full, 'index.md');
		const hasIndex = await stat(index).then(() => true, () => false);
		if (!hasIndex) errors.push(`${rel(full)}/: an article folder needs an index.md.`);
		else {
			if (slugs.has(slug)) errors.push(`${rel(index)}: duplicate slug "${slug}" (also ${slugs.get(slug)}).`);
			slugs.set(slug, rel(index));
		}
		for (const file of await walk(full)) {
			if (file === index || JUNK.test(path.basename(file))) continue;
			if (MARKDOWN.test(file)) {
				errors.push(`${rel(file)}: only index.md is loaded from an article folder; this file would be ignored.`);
			}
		}
	}
}

// --- Projects ---------------------------------------------------------------
const projectsDir = path.join(root, 'src/content/projects');
for (const entry of await entries(projectsDir)) {
	const full = path.join(projectsDir, entry.name);
	if (JUNK.test(entry.name)) continue;
	if (!entry.isFile() || !entry.name.endsWith('.yaml')) {
		errors.push(`${rel(full)}: only <id>.yaml files belong in src/content/projects/.`);
		continue;
	}
	const id = entry.name.slice(0, -5);
	if (!KEBAB.test(id)) errors.push(`${rel(full)}: file name must be kebab-case, e.g. my-project.yaml.`);
}

// --- Pages ------------------------------------------------------------------
for (const file of await walk(path.join(root, 'src/pages'))) {
	if (MARKDOWN.test(file)) {
		errors.push(`${rel(file)}: Markdown pages bypass the content collection's publication rules; move it to src/content/blog/.`);
	}
}

if (errors.length > 0) {
	console.error(`Content check failed (${errors.length} problem${errors.length === 1 ? '' : 's'}):`);
	for (const error of errors) console.error(`  - ${error}`);
	process.exit(1);
}
console.log(`Content check passed: ${slugs.size} article(s), layout and names OK.`);
