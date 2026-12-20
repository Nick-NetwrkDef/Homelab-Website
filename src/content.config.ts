import { defineCollection, reference } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { KEBAB_CASE, parseDateOnly } from './lib/publication';

/**
 * A date-only value, interpreted as UTC midnight. Quote it in YAML
 * ("2026-01-31"). An unquoted YAML date is also accepted when it has no time
 * part.
 */
const dateOnly = z
	.union([z.string(), z.date()])
	.transform((value, ctx) => {
		const date =
			typeof value === 'string'
				? parseDateOnly(value)
				: parseDateOnly(Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10));
		const exact = typeof value === 'string' || date?.getTime() === value.getTime();
		if (!date || !exact) {
			ctx.addIssue({
				code: 'custom',
				message: 'Use a quoted date-only value such as "2026-01-31" (UTC, no time).',
			});
			return z.NEVER;
		}
		return date;
	});

/**
 * Articles: one Markdown file per article, either `<slug>.md` or
 * `<slug>/index.md` (a folder for articles with images). The entry ID, and
 * therefore the URL /blog/<slug>/, comes from the file or folder name; a
 * frontmatter `slug` is not allowed. scripts/check-content.mjs enforces
 * kebab-case names, and duplicate IDs fail the build
 * (prerenderConflictBehavior: 'error').
 */
const blog = defineCollection({
	loader: glob({
		base: './src/content/blog',
		pattern: ['*.md', '*/index.md'],
		generateId: ({ entry }) => entry.replace(/(?:\/index)?\.md$/, ''),
	}),
	schema: z
		.strictObject({
			title: z.string().trim().min(1),
			description: z.string().trim().min(1).max(200),
			pubDate: dateOnly.optional(),
			updatedDate: dateOnly.optional(),
			// Omitting `draft` keeps an article private: it must be set to false
			// explicitly to publish.
			draft: z.boolean().default(true),
			tags: z
				.array(
					z
						.string()
						.trim()
						.regex(KEBAB_CASE, 'Tags must be lowercase kebab-case, e.g. "home-lab".'),
				)
				.default([])
				.refine((tags) => new Set(tags).size === tags.length, 'Tags must not repeat.'),
			series: z.string().trim().min(1).optional(),
			seriesOrder: z.number().int().positive().optional(),
			// The project this article is about: a project file name from
			// src/content/projects/ (e.g. homelab). An unknown name fails the build
			// (checkProjectReferences in src/lib/posts.ts).
			project: reference('projects').optional(),
		})
		.superRefine((post, ctx) => {
			if (!post.draft && !post.pubDate) {
				ctx.addIssue({
					code: 'custom',
					path: ['pubDate'],
					message: 'A published article requires a publication date.',
				});
			}
			if (post.seriesOrder && !post.series) {
				ctx.addIssue({
					code: 'custom',
					path: ['seriesOrder'],
					message: 'A series order requires a series name.',
				});
			}
			if (post.pubDate && post.updatedDate && post.updatedDate < post.pubDate) {
				ctx.addIssue({
					code: 'custom',
					path: ['updatedDate'],
					message: 'Updated date must not precede publication date.',
				});
			}
		}),
});

/**
 * Public project summaries: one YAML file per project in
 * src/content/projects/; the file name is the ID.
 */
const projects = defineCollection({
	loader: glob({ base: './src/content/projects', pattern: '*.yaml' }),
	schema: z.strictObject({
		title: z.string().trim().min(1),
		summary: z.string().trim().min(1).max(300),
		/** Short status line, e.g. "In development · Public repository". */
		status: z.string().trim().min(1).max(80).optional(),
		/** Further paragraphs for the project's own page, after the summary. */
		details: z.array(z.string().trim().min(1)).default([]),
		tags: z
			.array(
				z
					.string()
					.trim()
					.regex(KEBAB_CASE, 'Tags must be lowercase kebab-case, e.g. "home-lab".'),
			)
			.default([]),
		links: z
			.array(
				z.strictObject({
					label: z.string().trim().min(1),
					url: z
						.url()
						.refine((url) => url.startsWith('https://'), 'Project links must use https://'),
				}),
			)
			.default([]),
		/** Show on the home page. */
		featured: z.boolean().default(false),
		/** Sort key: lower numbers first. */
		order: z.number().int().default(100),
		/** True while the entry is a stand-in for owner-approved content. */
		placeholder: z.boolean().default(false),
	}),
});

export const collections = { blog, projects };
