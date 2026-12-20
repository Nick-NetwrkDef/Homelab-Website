import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { SITE } from '../consts';
import { getPublishedPosts } from '../lib/posts';

/** RSS feed of published articles only (shared public-content query). */
export async function GET(context: APIContext) {
	const posts = await getPublishedPosts();
	return rss({
		title: SITE.title,
		description: SITE.description,
		site: context.site ?? '',
		customData: `<language>${SITE.lang}</language>`,
		items: posts.map((post) => ({
			title: post.data.title,
			description: post.data.description,
			pubDate: post.data.pubDate,
			categories: post.data.tags,
			link: `/blog/${post.id}/`,
		})),
	});
}
