/**
 * Site identity and navigation: the single source of truth for the names and
 * descriptions used in page metadata, the header, the footer and the feed.
 *
 * Owner-supplied facts only. Do not invent biography, employment history,
 * credentials, project outcomes, links or contact details. Until the owner
 * supplies a value, keep a clearly labelled placeholder and list it in
 * PLACEHOLDERS below.
 */

export const SITE = {
	/** Site name (owner decision, 2026-12-20). */
	title: 'nm.',
	/** Owner-approved wording (2026-12-20). */
	description:
		'Technical articles and engineering projects about homelab infrastructure, networking, cybersecurity, infrastructure automation, distributed systems, and AI engineering.',
	/** Public author name (owner decision, 2026-12-20). */
	author: 'Nick Mast',
	/** Language of the site content (BCP 47). */
	lang: 'en',
	/** Locale used to format dates. Dates are always formatted in UTC. */
	locale: 'en-US',
} as const;

/**
 * Values and content that are still local placeholders. While this list is not
 * empty, every page shows a "placeholder content" notice, and the production
 * release build refuses to run (Phase 4). Remove an entry only after the owner
 * has supplied or approved the real value.
 */
export const PLACEHOLDERS: readonly string[] = [];

/** Primary navigation, in display order. Paths end with "/". */
export const NAV_LINKS = [
	{ href: '/blog/', label: 'Blog' },
	{ href: '/projects/', label: 'Projects' },
	{ href: '/about/', label: 'About' },
] as const;
