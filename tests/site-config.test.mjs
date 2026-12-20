// Unit tests for the build-mode policy (site.config.mjs).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isTestHost, PLACEHOLDER_ORIGIN, resolveSiteConfig, validateOrigin } from '../site.config.mjs';

describe('resolveSiteConfig', () => {
	it('defaults to a nonproduction build on the reserved origin', () => {
		assert.deepEqual(resolveSiteConfig({}), { site: PLACEHOLDER_ORIGIN, indexable: false });
		assert.deepEqual(resolveSiteConfig({ SITE_INDEXABLE: 'false' }), { site: PLACEHOLDER_ORIGIN, indexable: false });
	});
	it('uses a given origin without making the build indexable', () => {
		assert.deepEqual(resolveSiteConfig({ SITE_ORIGIN: 'https://preview.example.com' }), {
			site: 'https://preview.example.com',
			indexable: false,
		});
	});
	it('makes output indexable only with SITE_INDEXABLE=true and an approved origin', () => {
		assert.deepEqual(resolveSiteConfig({ SITE_INDEXABLE: 'true', SITE_ORIGIN: 'https://www.personal-website.test/' }), {
			site: 'https://www.personal-website.test',
			indexable: true,
		});
	});
	it('fails closed when indexable output lacks a valid origin', () => {
		assert.throws(() => resolveSiteConfig({ SITE_INDEXABLE: 'true' }), /requires SITE_ORIGIN/);
		assert.throws(() => resolveSiteConfig({ SITE_INDEXABLE: 'true', SITE_ORIGIN: '' }), /requires SITE_ORIGIN/);
		assert.throws(() => resolveSiteConfig({ SITE_INDEXABLE: 'true', SITE_ORIGIN: PLACEHOLDER_ORIGIN }), /reserved or placeholder/);
		assert.throws(() => resolveSiteConfig({ SITE_INDEXABLE: 'true', SITE_ORIGIN: 'https://example.com' }), /reserved or placeholder/);
		assert.throws(() => resolveSiteConfig({ SITE_INDEXABLE: 'true', SITE_ORIGIN: 'https://www.example.org' }), /reserved or placeholder/);
		assert.throws(() => resolveSiteConfig({ SITE_INDEXABLE: 'true', SITE_ORIGIN: 'http://www.personal-website.test' }), /https/);
	});
	it('rejects ambiguous flag values instead of guessing', () => {
		for (const value of ['1', 'yes', 'TRUE', 'True']) {
			assert.throws(() => resolveSiteConfig({ SITE_INDEXABLE: value }), /must be "true" or "false"/, value);
		}
	});
});

describe('validateOrigin', () => {
	it('accepts an https origin and normalises it', () => {
		assert.equal(validateOrigin('https://blog.personal-website.test'), 'https://blog.personal-website.test');
		assert.equal(validateOrigin('https://Blog.Personal-Website.test/'), 'https://blog.personal-website.test');
	});
	it('rejects anything that is not a bare https origin on a domain', () => {
		for (const bad of [
			'not a url',
			'ftp://personal-website.test',
			'http://personal-website.test',
			'https://user:pass@personal-website.test',
			'https://personal-website.test:8443',
			'https://personal-website.test/blog',
			'https://personal-website.test/?q=1',
			'https://personal-website.test/#top',
			'https://192.0.2.10',
			'https://[2001:db8::1]',
			'https://localhost',
		]) {
			assert.throws(() => validateOrigin(bad), Error, bad);
		}
	});
	it('rejects reserved and placeholder hosts for production', () => {
		for (const bad of [
			'https://example.invalid',
			'https://example.com',
			'https://www.example.net',
			'https://site.example',
			'https://router.local',
			'https://nas.home.arpa',
			'https://app.localhost',
			'https://svc.internal',
			'https://blog.lan',
			'https://nas.home',
			'https://intranet.corp',
			'https://host.localdomain',
		]) {
			assert.throws(() => validateOrigin(bad, { production: true }), /reserved or placeholder/, bad);
		}
	});
	it('rejects a trailing dot, which would bypass the reserved-host checks', () => {
		for (const bad of ['https://example.com.', 'https://localhost.', 'https://www.personal-website.test.', 'https://blog.real-domain.dev.']) {
			assert.throws(() => validateOrigin(bad), /must not end with a dot/, bad);
			assert.throws(() => resolveSiteConfig({ SITE_INDEXABLE: 'true', SITE_ORIGIN: bad }), /must not end with a dot/, bad);
		}
	});
});

describe('isTestHost', () => {
	it('matches only the reserved .test domain', () => {
		assert.equal(isTestHost('www.personal-website.test'), true);
		assert.equal(isTestHost('TEST'), true);
		assert.equal(isTestHost('www.contest.dev'), false);
		assert.equal(isTestHost('test.example.dev'), false);
	});
});
