import type { APIContext } from 'astro';

/**
 * robots.txt. Nonproduction builds disallow all crawling; indexable
 * production builds allow it and point to the sitemap. Remember: robots.txt
 * is advice to well-behaved crawlers, not access control.
 */
export function GET(context: APIContext) {
	const body = __SITE_INDEXABLE__
		? `User-agent: *\nAllow: /\n\nSitemap: ${new URL('sitemap-index.xml', context.site)}\n`
		: 'User-agent: *\nDisallow: /\n';
	return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
