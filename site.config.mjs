// Build-mode policy: which origin the site is built for, and whether the
// output may be indexed by search engines. Read by astro.config.mjs and by
// scripts/release-check.mjs; unit-tested in tests/site-config.test.mjs.
//
// Environment variables (non-secret; set them in the build environment):
//
//   SITE_ORIGIN     The canonical origin, e.g. https://www.example.com
//                   (scheme + host only). Default: https://example.invalid
//   SITE_INDEXABLE  "true" produces indexable production output. Anything
//                   else, including unset, produces nonproduction output:
//                   every page is noindex, robots.txt disallows crawling,
//                   and no sitemap is generated.
//
// Fail-closed rules: SITE_INDEXABLE=true without a valid, non-placeholder
// https origin fails the build. NODE_ENV is deliberately not consulted.

/** Reserved origin used whenever no approved origin is configured. */
export const PLACEHOLDER_ORIGIN = 'https://example.invalid';

/**
 * Hosts that can never be a production origin: reserved and documentation
 * names (RFC 2606, RFC 6761), and names used only inside private networks
 * (RFC 6762 appendix G, RFC 8375, .internal).
 */
const RESERVED_HOST =
	/(^|\.)(localhost|invalid|local|example|internal|home\.arpa|lan|home|corp|localdomain|intranet|private)$|(^|\.)example\.(com|net|org)$/i;

/**
 * True for the reserved test domain (RFC 6761 .test). Indexable builds may
 * use it for local inspection and tests; a release must not (release check
 * and verify-build --release).
 * @param {string} host
 */
export function isTestHost(host) {
	return /(^|\.)test$/i.test(host);
}

/**
 * Validates an origin. Returns the normalised origin ("https://host"), or
 * throws an Error explaining what is wrong.
 * @param {string} value
 * @param {{ production?: boolean }} [options] production: also reject
 *   reserved and placeholder hosts.
 */
export function validateOrigin(value, { production = false } = {}) {
	let url;
	try {
		url = new URL(value);
	} catch {
		throw new Error(`SITE_ORIGIN is not a valid URL: ${JSON.stringify(value)}`);
	}
	if (url.protocol !== 'https:') throw new Error(`SITE_ORIGIN must use https:// (got ${url.protocol}).`);
	if (url.username || url.password) throw new Error('SITE_ORIGIN must not contain credentials.');
	if (url.port) throw new Error('SITE_ORIGIN must not include a port.');
	if (url.pathname !== '/' || url.search || url.hash || !/^https:\/\/[^/]+\/?$/.test(value)) {
		throw new Error(`SITE_ORIGIN must be an origin only, with no path, query or fragment (got ${value}).`);
	}
	const host = url.hostname;
	// A trailing dot ("example.com.") is a valid absolute DNS name, but it
	// would slip past the anchored checks below and end up in every
	// canonical URL. Canonical origins never have one.
	if (host.endsWith('.')) throw new Error(`SITE_ORIGIN host must not end with a dot (got ${host}).`);
	if (/^[\d.]+$/.test(host) || host.startsWith('[')) {
		throw new Error('SITE_ORIGIN must be a domain name, not an IP address.');
	}
	if (!host.includes('.')) throw new Error(`SITE_ORIGIN host must be a fully qualified domain (got ${host}).`);
	if (production && RESERVED_HOST.test(host)) {
		throw new Error(`SITE_ORIGIN ${url.origin} is a reserved or placeholder domain; set the approved origin.`);
	}
	return url.origin;
}

/** Hosted preview artifacts must be non-indexable and never built on main.
 * @param {Record<string, string | undefined>} env
 */
export function isProtectedPreviewBuild(env) {
	const flag = env.SITE_PREVIEW_BUILD;
	if (flag === undefined || flag === '' || flag === 'false') return false;
	if (flag !== 'true') throw new Error('SITE_PREVIEW_BUILD must be "true" or "false".');
	if (env.SITE_INDEXABLE === 'true') throw new Error('A protected preview cannot be indexable.');
	if (env.WORKERS_CI_BRANCH === 'main' || (env.WORKERS_CI === '1' && !env.WORKERS_CI_BRANCH)) {
		throw new Error('A protected preview must not build on main or an unknown Workers Builds branch.');
	}
	return true;
}

/**
 * Resolves the build configuration from environment variables.
 * @param {Record<string, string | undefined>} env
 * @returns {{ site: string, indexable: boolean }}
 */
export function resolveSiteConfig(env) {
	isProtectedPreviewBuild(env);
	const indexable = env.SITE_INDEXABLE === 'true';
	const raw = env.SITE_ORIGIN?.trim();
	if (indexable) {
		if (!raw) throw new Error('SITE_INDEXABLE=true requires SITE_ORIGIN (the approved https origin).');
		return { site: validateOrigin(raw, { production: true }), indexable: true };
	}
	if (env.SITE_INDEXABLE !== undefined && env.SITE_INDEXABLE !== '' && env.SITE_INDEXABLE !== 'false') {
		throw new Error(`SITE_INDEXABLE must be "true" or "false" (got ${JSON.stringify(env.SITE_INDEXABLE)}).`);
	}
	return { site: raw ? validateOrigin(raw) : PLACEHOLDER_ORIGIN, indexable: false };
}
