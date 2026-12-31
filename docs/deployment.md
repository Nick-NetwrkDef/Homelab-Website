# Deployment

Cloudflare Workers Static Assets serves only the generated `dist/` directory. The project needs no Worker script, database, private origin, bindings or runtime secrets. Production deployment and DNS changes require owner approval.

## 1. Test locally

No Cloudflare account or credentials are needed.

```bash
npm ci
npm run build
npm run test:deploy
```

To manually serve the build:

```bash
WRANGLER_SEND_METRICS=false CLOUDFLARE_CF_FETCH_ENABLED=false npx wrangler dev --ip 127.0.0.1 --port 8787
```

In a second terminal:

```bash
npm run smoke -- http://127.0.0.1:8787
```

To test indexable output without a real domain, build with `SITE_INDEXABLE=true SITE_ORIGIN=https://www.personal-website.test npm run build`, restart Wrangler, then run the smoke test with `--production --origin https://www.personal-website.test`. Never release a test origin. Confirm hosted redirects, 404s and response headers separately after launch.

## 2. Prepare production

- Complete the [launch checklist](status.md) and [public-source review](publishing.md#public-source-review).
- Choose an owned public domain, confirm costs, inspect existing DNS and approve the account and Worker name.
- Confirm the release build passes with the real canonical HTTPS origin, and complete manual screen-reader and Firefox/Safari accessibility checks.
- Protect `main`: require PRs and the validation/audit/secret-scan jobs; prohibit force pushes, deletion and bypass. A solo owner can require checks without requiring impossible self-approval.
- Enable available Dependabot alerts/security updates, secret scanning, push protection and private vulnerability reporting. If the PR/CI gate cannot be enforced, keep Workers Builds disconnected and use an approved manual deployment after checks pass.

### Release build

Production release uses two non-secret variables:

```bash
SITE_ORIGIN=https://example.org SITE_INDEXABLE=true npm run build:release
```

Replace the example origin with the approved domain (the example itself will fail release preflight). The command checks the exact Node/npm versions, valid origin and placeholders, builds, then verifies the output. Normal builds remain non-indexable.

## 3. Connect GitHub to Workers Builds

After approval, follow [Cloudflare's Workers Builds documentation](https://developers.cloudflare.com/workers/ci-cd/builds/). Install the GitHub app for only the intended repository, then create/connect the Worker. Its name must match `wrangler.jsonc`.

| Setting | Value |
|---|---|
| Root directory | Repository root |
| Production branch | `main` |
| Build command | `npm ci && npm run build:release` |
| Deploy command | `npx wrangler deploy` |
| Production variables | `SITE_INDEXABLE=true`, `SITE_ORIGIN=https://<approved-domain>` |
| Preview builds | Enable only after preview-only Access protection is verified |
| `workers.dev` production URL | Off |
| Preview URLs | Access-protected only |
| Runtime variables and secrets | None |

Keep the pinned toolchain and explicit `npm ci` even if Workers Builds installs dependencies automatically. Verify the hosted Node/npm versions and release success in build logs. Do not set competing version overrides. Confirm production variables are absent from preview settings.

Use only one deployment method: Workers Builds or owner-operated manual deployment (clean reviewed checkout, passing checks, release build, then `npx wrangler deploy`).

Workers Builds manages its own build token. Review its permissions after the first deploy; narrow them incrementally and test. Never commit tokens or create/share credential-bearing deploy hook URLs. Keep preview builds disabled until the owner has verified Cloudflare Access on previews only. Noindex alone is not private.

### Private Worker Previews

Configure Cloudflare Access **before** enabling preview hosts or builds: create a Worker-level Access application with the **Previews only** scope, matching this Worker, and an allow policy for the approved owner identity. Do not use All traffic or an account-wide policy. Confirm an unauthenticated request to a preview (including unique deployment URL, article and asset paths) is denied or redirected to Access; confirm the production domain still serves unauthenticated visitors. Use an innocuous preview for this first verification. Never put confidential source in Git.

In Workers Builds, use the following **preview** settings only; retain the production settings above:

| Setting | Value |
|---|---|
| Build command | `npm ci && npm run build:preview` |
| Preview command | `npm run deploy:preview` |
| Build variables | `SITE_INDEXABLE=false`, `ASTRO_TELEMETRY_DISABLED=1`, `SKIP_DEPENDENCY_INSTALL=true`; no `SITE_ORIGIN` |
| Preview build token | Existing Worker-scoped token; no broader credentials |

The preview build writes to `dist-preview/`, not `dist/`, and verifies noindex, restrictive robots, article routes and the published-only archive/feed. The preview command uses `wrangler preview --config wrangler.preview.jsonc`; it refuses main or a missing Workers Builds branch and never invokes `wrangler deploy`. Both configs must use the same Worker name, compatibility date, and asset handling. The production config serves `dist/` only. A production release rejects preview mode.

After confirming protection, push a reviewed non-main branch and use the authenticated Preview URL from its PR or Workers Builds. Drafts are reachable at their article URLs but not listed in public indexes or feeds. Leave previews disabled if Access cannot be enforced; never enable public previews even temporarily. To disable previews, switch off builds and URLs in Cloudflare and revert the preview URL flag through a PR.

## 4. Configure the domain and HTTPS

1. Inspect existing DNS first. Preserve mail and unrelated records, verify CAA permits certificates, and stop if the hostname already serves something: non-interactive deployments can overwrite conflicting records or routes.
2. Add the approved custom domain in a reviewed change to `wrangler.jsonc`:

   ```jsonc
   "routes": [{ "pattern": "<approved-hostname>", "custom_domain": true }]
   ```

   Cloudflare creates the DNS entry and certificate. Wrangler configuration stays the source of truth.

3. Choose apex or www as canonical; set `SITE_ORIGIN` to that exact hostname. Use an approved proxied placeholder record (e.g. `192.0.2.0`) and a permanent redirect rule on the alternate hostname, preserving the path and handling HTTP and HTTPS.
4. Enable Always Use HTTPS, minimum TLS 1.2 and TLS 1.3 after reviewing scope across the zone.
5. Confirm certificates, then consider HSTS: start at six months and increase to twelve after stability. Use either the zone setting or the global `/*` header rule, not both. Keep `includeSubDomains` and preload off unless explicitly reviewed; HSTS affects existing browser clients until expiry.
6. Keep production `workers.dev` disabled; enable preview URLs only with verified Access protection. Serve assets using Cloudflare's default static caching; do not enable unnecessary Workers Cache.

## 5. Verify the live site

After the first and each subsequent approved deploy:

```bash
npm run smoke -- "https://<approved-domain>" --production --alternate "https://<other-hostname>"
```

Use the actual canonical and redirect hostnames (omit `--alternate` if none). Add `--require-hsts` once HSTS is enabled. The smoke test checks HTTPS, redirects, real 404s, security headers, canonical metadata, feed, robots, sitemap, assets and caching.

Manually confirm desktop/mobile navigation, themes, article readability and social previews; check the browser console for CSP violations. Confirm production does not depend on private hosts. Record the approved Git commit, Cloudflare version, date and successful checks in a **private operational record**, never in this repository.

## Rollback and incidents

With owner approval, stop automatic deployment if needed (disconnect Workers Builds, or use version upload rather than deploy), then identify the last known-good version in the dashboard's Deployments view.

```bash
npx wrangler deployments status
npx wrangler versions list
npx wrangler rollback "<version-id>" -m "<reason>"
```

Rollback serves older assets on current routes; it does not revert DNS, zone settings or redirects configured outside the deployment. Verify production again and fix/revert the triggering commit through a PR before resuming automatic deployment.

If private content was exposed, notify the owner, treat it as public, rotate compromised credentials and plan history cleanup. Rollback or deletion does not remove copies, caches or Git history.
