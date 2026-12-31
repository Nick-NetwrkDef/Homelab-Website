# Contributor instructions

Read the [architecture](docs/implementation-guide.md) and the guide relevant to your task before making changes.

## Boundaries

- Work on a feature branch and open a PR. Do not merge, rewrite history, create a remote, change visibility or grant access without approval.
- Deployment, Cloudflare connection, DNS, previews exposed publicly, purchases, analytics and article publication/distribution require explicit owner approval.
- Do not change unrelated repositories, host networking, sandbox restrictions or system packages.

## Implementation

- Keep Astro static: no SSR, database, CMS, accounts or third-party scripts. Use TypeScript, Markdown and plain CSS.
- Use `getPublishedPosts()` for every public article surface, never the unfiltered blog collection. Hosted draft routes are allowed only in the isolated, verified `dist-preview/` output behind preview-only Cloudflare Access; never use that directory in a production deployment. Keep MDX disabled and preserve published URLs; use `public/_redirects` for moves.
- Maintain the restrictive CSP in `public/_headers`. No inline scripts/styles, event handlers or new third-party resources. Never weaken the policy to pass a build.
- Use the pinned Node/npm and `npm ci`; commit lockfile changes with dependency changes. Follow [maintenance](docs/maintenance.md) for dependency and secret-scan policy.
- Bind dev/preview servers to loopback and stop them after use. Do not open ports or loosen network restrictions. Default builds are nonproduction; do not bypass release checks or make previews indexable.
- Only local `wrangler dev` is allowed without deployment approval; disable metrics and remote sample fetches as shown in the [deployment guide](docs/deployment.md). No live Cloudflare login, deploy, version upload or rollback.

## Before review

Run the [validation commands](docs/maintenance.md#validate-a-change) and report actual results, including anything not run. Scan staged files before committing, then history and output; review the diff. Update only relevant guides or the launch checklist.

## Public source and editorial content

Use a public-safe Git identity. Sanitize before the first commit, including on draft branches. Never commit or print secrets, private hostnames/addresses, customer data, raw logs, private session links, identifiers or unredacted assets. Keep all genuinely private notes outside Git. Treat `public/` and `dist/` as distributable. Never put raw notes or drafts there.

Articles default to `draft: true`; the author chooses what to write and when to publish. Preview with `npm run dev:drafts` on loopback. Use approved public facts and links; never invent accomplishments, results or credentials.
