/**
 * Publication rules shared by every public surface (pages, feed, sitemap).
 *
 * This module is deliberately free of Astro imports, so the rules can be
 * unit-tested with Node's test runner (tests/publication.test.mjs).
 */

/** The subset of article metadata that decides publication. */
export interface PublicationFields {
	draft: boolean;
	pubDate?: Date;
}

/**
 * True when an article may appear publicly: explicitly not a draft, with a
 * publication date that is not in the future. Missing or invalid dates never
 * publish. Future-dated articles appear only after a later build; this is not
 * a scheduling service.
 */
export function isPublished(data: PublicationFields, now: Date = new Date()): boolean {
	return (
		data.draft === false &&
		data.pubDate instanceof Date &&
		!Number.isNaN(data.pubDate.getTime()) &&
		data.pubDate.getTime() <= now.getTime()
	);
}

/** Newest first; ties broken by ID so the order is stable between builds. */
export function compareNewestFirst(
	a: { id: string; data: { pubDate?: Date } },
	b: { id: string; data: { pubDate?: Date } },
): number {
	const aTime = a.data.pubDate?.getTime() ?? 0;
	const bTime = b.data.pubDate?.getTime() ?? 0;
	return bTime - aTime || a.id.localeCompare(b.id);
}

/** Kebab-case: lowercase letters and digits separated by single hyphens. */
export const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Parses a date-only value ("YYYY-MM-DD") as UTC midnight. Rejects times,
 * time zones and impossible dates such as 2026-02-30.
 */
export function parseDateOnly(value: string): Date | undefined {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
	const date = new Date(`${value}T00:00:00.000Z`);
	if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return undefined;
	return date;
}
