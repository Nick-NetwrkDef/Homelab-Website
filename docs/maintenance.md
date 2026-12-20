# Maintenance

## Validate a change

Use the versions pinned in `.nvmrc` and `package.json`. Install Chromium once with `npx playwright install chromium` or use a compatible `CHROMIUM_EXECUTABLE`.

```bash
npm ci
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
- Keep Playwright, axe-core and Wrangler exact-pinned. Review Wrangler's compatibility date and version-specific `allowScripts` approvals for esbuild/workerd when updating.
- Plan Node LTS upgrades before end of support; update Node/npm pins together.
- High/critical audit findings block CI. Triage moderate/low findings within two weeks. Never use `npm audit fix --force`.

### Existing audit exception

Three moderate advisories (`GHSA-4x64-245j-54h4`, `GHSA-2xp8-p559-r942`, `GHSA-9j36-46c5-8qff`) affecting `css-what@7.0.0` appear through `astro@7.5.1 → svgo@4.1.0 → css-select@6.0.0 → css-what`, producing four moderate audit entries. The optional SVG optimizer is disabled. The fix in css-what 8.1.0 is outside the dependency range, and forcing the fix would downgrade Astro. The exception is limited to this build-time path; do not enable `experimental.svgOptimizer` until resolved. Reassess on Astro/svgo updates and before public release. New advisories require separate triage and owner-approved exceptions with rationale and revisit triggers.

## Routine checks

- Quarterly: run `npm run build && npm run links:external`. Investigate `BROKEN` (404/410) and manually review `CHECK` (timeouts, access limits or server errors). Use `--strict` only intentionally. Behind an approved proxy, use `NODE_USE_ENV_PROXY=1`.
- Quarterly and after each deploy: recheck privacy, hosting settings, disabled previews, TLS and the production smoke test.
- Monthly and before risky changes: keep a secure Git bundle outside the repository. Never commit or publish bundles.

  ```bash
  backup="../personal-website-$(date +%Y%m%d).bundle"
  git bundle create "$backup" --all
  git bundle verify "$backup"
  ```

- Keep deployment settings and recovery evidence privately. Enable account MFA, safeguard recovery codes, renew the domain and verify certificates.

Analytics are disabled. Any future analytics requires owner approval, narrow CSP/verifier changes, updated privacy text and production-only verification.
