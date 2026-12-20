/**
 * The one public-content query. Every public surface (home page, archive,
 * article routes, series navigation, RSS) must use these functions, never
 * getCollection('blog') directly, so drafts and future-dated articles cannot
 * leak through a forgotten filter.
 */
import { type CollectionEntry, getCollection } from 'astro:content';
import { compareNewestFirst, isPublished } from './publication';

export type Post = CollectionEntry<'blog'>;

/**
 * Local draft preview: true only in the dev server started with
 * `npm run dev:drafts` (astro dev --mode drafts). `import.meta.env.DEV` is
 * false in every `astro build`, so production output can never include
 * drafts, whatever the mode.
 */
export const isDraftPreview = import.meta.env.DEV && import.meta.env.MODE === 'drafts';

/** Published articles, newest first. */
export async function getPublishedPosts(): Promise<Post[]> {
	const now = new Date();
	const posts = await getCollection('blog', ({ data }) => isPublished(data, now));
	return posts.sort(compareNewestFirst);
}

/**
 * Articles that get a route: published articles, plus drafts and future-dated
 * articles in local draft preview only.
 */
export async function getRoutablePosts(): Promise<Post[]> {
	if (!isDraftPreview) return getPublishedPosts();
	return (await getCollection('blog')).sort(compareNewestFirst);
}

/**
 * Fails the build when any article, drafts included, names a project that
 * does not exist. Astro itself only logs an error for a broken reference.
 * Called from the project pages, which every build generates.
 */
export async function checkProjectReferences(): Promise<void> {
	const projects = new Set((await getCollection('projects')).map((project) => project.id));
	for (const post of await getCollection('blog')) {
		const id = post.data.project?.id;
		if (id && !projects.has(id)) {
			throw new Error(`Article "${post.id}" names project "${id}", which is not in src/content/projects/.`);
		}
	}
}

/** Published articles about one project (frontmatter `project`), newest first. */
export async function getProjectPosts(projectId: string): Promise<Post[]> {
	return (await getPublishedPosts()).filter((post) => post.data.project?.id === projectId);
}

/** True if the article is published (as opposed to visible only in draft preview). */
export function isPublic(post: Post): boolean {
	return isPublished(post.data);
}

/**
 * Other parts of the article's series, in series order (same visibility
 * rules). Two parts with the same seriesOrder fail the build.
 */
export function getSeriesPosts(post: Post, candidates: Post[]): Post[] {
	const { series } = post.data;
	if (!series) return [];
	const parts = candidates.filter((candidate) => candidate.data.series === series);
	const seen = new Map<number, string>();
	for (const part of parts) {
		const order = part.data.seriesOrder;
		if (order === undefined) continue;
		const other = seen.get(order);
		if (other) throw new Error(`Series "${series}": "${other}" and "${part.id}" both have seriesOrder ${order}.`);
		seen.set(order, part.id);
	}
	return parts
		.sort(
			(a, b) =>
				(a.data.seriesOrder ?? Number.MAX_SAFE_INTEGER) -
					(b.data.seriesOrder ?? Number.MAX_SAFE_INTEGER) || compareNewestFirst(b, a),
		);
}
