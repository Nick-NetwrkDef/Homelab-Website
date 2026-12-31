# Maintenance

## Validate a change

Use the versions pinned in `.nvmrc` and `package.json`. Install Chromium once with `npx playwright install chromium` or use a compatible `CHROMIUM_EXECUTABLE`.

```bash
npm ci --strict-allow-scripts
npm run check
npm run build
npm run verify:build
npm test
npm run test:browser
npm run test:deploy
npm audit --audit-level=high
```

CI also verifies package signatures and scans full Git history using pinned Gitleaks v8.30.1 (Go module hash pinned in the workflow). Install the same version into a separate tool directory:

```bash
GOBIN="$HOME/.local/bin" go install github.com/zricethezav/gitleaks/v8@v8.30.1
go version -m "$HOME/.local/bin/gitleaks"
```

With the scanner on PATH, scan staged changes, history and build output with redaction enabled:

```bash
gitleaks git --staged --redact --no-banner
gitleaks git --redact --no-banner
gitleaks dir dist --redact --no-banner
```

Review the diff, tracked files, images and metadata manually. A clean scan alone does not establish that content is public-safe.

## Dependencies and security

Dependabot proposes weekly npm and Actions updates. Review release notes, licenses, pins and CI before merging. Keep GitHub Actions SHA-pinned, read-only, with no persisted checkout credentials or deployment secrets; do not use `pull_request_target` for these tests.

- Keep TypeScript 6.x until Astro's checker supports 7.
- Keep Playwright, axe-core and Wrangler exact-pinned. Review Wrangler's compatibility date and version-specific `allowScripts` approvals for esbuild/workerd when updating. Inspect new lifecycle scripts before approving exact versions; CI uses `npm ci --strict-allow-scripts` so unreviewed install scripts fail validation rather than being silently skipped.
- Plan Node LTS upgrades before end of support; update Node/npm pins together.
- High/critical audit findings block CI. Triage moderate/low findings within two weeks. Never use `npm audit fix --force`.

### Temporary scoped security overrides (2026-12-30)

Keep the scoped overrides and version-specific esbuild/workerd script approvals with the locked Astro 7.5.3 and Wrangler 4.177.0 dependencies. The upstream Astro 7.5.5 still uses SVGO 4.1.0, which declares css-select 6.x and css-what 7.x; Wrangler 4.177.0 still requires an override to resolve patched ws through Miniflare. Upgrading either direct dependency alone does not remediate these advisories.

- `astro → svgo → css-select`: override to css-select 7.0.0 with domutils 4.1.2 and css-what 8.1.0. Also override SVGO's direct css-what dependency to 8.1.0 to keep selector parsing consistent and clear the prior moderate exception. This addresses the domutils advisories ([GHSA-42h4-gpjh-8xhf](https://github.com/advisories/GHSA-42h4-gpjh-8xhf), [GHSA-67qx-9g9r-35qr](https://github.com/advisories/GHSA-67qx-9g9r-35qr) and associated moderate findings) and [GHSA-4x64-245j-54h4](https://github.com/advisories/GHSA-4x64-245j-54h4), [GHSA-2xp8-p559-r942](https://github.com/advisories/GHSA-2xp8-p559-r942), [GHSA-9j36-46c5-8qff](https://github.com/advisories/GHSA-9j36-46c5-8qff). The selector/parser upgrades cross upstream major-version constraints; css-select 7 is ESM-only and requires Node 20.19+, supported by our pinned Node 24.24.0. Keep the optional SVG optimizer disabled; the regression test exercises SVGO's selector handling without enabling the optimizer in site builds.
- `wrangler → miniflare → ws`: override ws 8.23.1 to 8.23.4, within the same major version, to address [GHSA-rx28-c24h-x234](https://github.com/advisories/GHSA-rx28-c24h-x234), [GHSA-w7p6-25gg-jppr](https://github.com/advisories/GHSA-w7p6-25gg-jppr) and subsequent 8.23.x fixes. The regression test checks the resolved WebSocket implementation over loopback; the existing Wrangler smoke tests remain required.

The overrides are restricted to these dependency chains; no audit gate or security policy is relaxed. The previous css-what audit exception is retired, not broadened. Review the overrides and pin removal on every Astro/SVGO or Wrangler/Miniflare update, or within two weeks (by 2027-01-13), whichever arrives first. Replace overrides with upstream supported releases once available, regenerate the lockfile, and rerun audit, signature verification, regression tests, and the full validation/CI workflow. Do not remove the overrides while vulnerable versions resolve, enable the optional SVG optimizer, or use `npm audit fix --force` to resolve version constraints.

## Routine checks

- Quarterly: run `npm run build && npm run links:external`. Investigate `BROKEN` (404/410) and manually review `CHECK` (timeouts, access limits or server errors). Use `--strict` only intentionally. Behind an approved proxy, use `NODE_USE_ENV_PROXY=1`.
- Quarterly and after each deploy: recheck privacy, hosting settings, Access-protected previews (or disabled if unverified), TLS and the production smoke test.
- Monthly and before risky changes: keep a secure Git bundle outside the repository. Never commit or publish bundles.

  ```bash
  backup="../personal-website-$(date +%Y%m%d).bundle"
  git bundle create "$backup" --all
  git bundle verify "$backup"
  ```

- Keep deployment settings and recovery evidence privately. Enable account MFA, safeguard recovery codes, renew the domain and verify certificates.

Analytics are disabled. Any future analytics requires owner approval, narrow CSP/verifier changes, updated privacy text and production-only verification.
