// Unit tests for the publication rules (src/lib/publication.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	compareNewestFirst,
	isPublished,
	KEBAB_CASE,
	parseDateOnly,
} from '../src/lib/publication.ts';

const NOW = new Date('2026-06-15T12:00:00Z');
const day = (s) => new Date(`${s}T00:00:00Z`);

describe('isPublished', () => {
	it('publishes only draft: false with a past or present date', () => {
		assert.equal(isPublished({ draft: false, pubDate: day('2026-06-15') }, NOW), true);
		assert.equal(isPublished({ draft: false, pubDate: day('2020-01-01') }, NOW), true);
	});
	it('never publishes drafts', () => {
		assert.equal(isPublished({ draft: true, pubDate: day('2020-01-01') }, NOW), false);
	});
	it('never publishes future-dated articles', () => {
		assert.equal(isPublished({ draft: false, pubDate: day('2026-06-16') }, NOW), false);
	});
	it('never publishes without a valid date', () => {
		assert.equal(isPublished({ draft: false }, NOW), false);
		assert.equal(isPublished({ draft: false, pubDate: new Date('invalid') }, NOW), false);
	});
	it('requires draft to be exactly false', () => {
		// @ts-expect-error -- simulating malformed data
		assert.equal(isPublished({ draft: 'false', pubDate: day('2020-01-01') }, NOW), false);
		// @ts-expect-error -- simulating malformed data
		assert.equal(isPublished({ pubDate: day('2020-01-01') }, NOW), false);
	});
});

describe('compareNewestFirst', () => {
	it('sorts newest first and breaks ties by ID', () => {
		const posts = [
			{ id: 'b', data: { pubDate: day('2026-01-01') } },
			{ id: 'old', data: { pubDate: day('2025-01-01') } },
			{ id: 'a', data: { pubDate: day('2026-01-01') } },
			{ id: 'new', data: { pubDate: day('2026-03-01') } },
		];
		assert.deepEqual(posts.sort(compareNewestFirst).map((p) => p.id), ['new', 'a', 'b', 'old']);
	});
});

describe('parseDateOnly', () => {
	it('parses YYYY-MM-DD as UTC midnight', () => {
		assert.equal(parseDateOnly('2026-01-31')?.toISOString(), '2026-01-31T00:00:00.000Z');
	});
	it('rejects times, zones, and impossible dates', () => {
		for (const value of ['2026-01-31T10:00:00Z', '2026-1-31', '31/01/2026', '2026-02-30', '2026-13-01', '']) {
			assert.equal(parseDateOnly(value), undefined, value);
		}
	});
});

describe('KEBAB_CASE', () => {
	it('accepts lowercase kebab-case only', () => {
		for (const ok of ['a', 'home-lab', 'ipv6-routing-2026']) assert.match(ok, KEBAB_CASE);
		for (const bad of ['Home-Lab', 'home_lab', 'home--lab', '-home', 'home-', 'home lab', '']) {
			assert.doesNotMatch(bad, KEBAB_CASE, bad);
		}
	});
});
