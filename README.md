# Personal website

A static engineering portfolio and technical blog about infrastructure, networking, cybersecurity and AI. Built with Astro, TypeScript, Markdown and CSS. Designed for Cloudflare Workers Static Assets, with no backend or connection to a private network.

## Run locally

Use Node 24.24.0 and npm 11.21.3 (pinned in `.nvmrc` and `package.json`).

```bash
nvm install
nvm use
npm ci
npm run dev -- --host 127.0.0.1 --port 4321
```

Open http://localhost:4321. If developing remotely, use approved port forwarding rather than exposing the server (replace the example user and hostname):

```bash
ssh -N -L 4321:127.0.0.1:4321 user@remote-host
```

Stop the dev server before running a built-site preview:

```bash
npm run build
npm run preview -- --host 127.0.0.1 --port 4321
```

## Common commands

| Command | Purpose |
|---|---|
| `npm run dev:drafts` | Preview draft articles locally |
| `npm run check` | Types, content schema and file layout |
| `npm run build` / `npm run verify:build` | Generate and verify static output |
| `npm test` | Unit and integration tests |
| `npm run test:browser` | Chromium and accessibility tests |
| `npm run test:deploy` | Local Cloudflare deployment rehearsal |
| `npm run build:release` | Validate and build an approved production origin |

Install Chromium with `npx playwright install chromium`, or point `CHROMIUM_EXECUTABLE` to a compatible binary. See [maintenance](docs/maintenance.md) for the complete check and audit workflow.

## Repository layout

- `src/pages/`, `src/components/`, `src/layouts/`, `src/styles/` — site structure and design
- `src/content/blog/` and `src/content/projects/` — articles and projects
- `public/` — assets copied directly into the website
- `scripts/` and `tests/` — validation and automated tests
- `.github/` — CI and dependency updates
- `docs/` — architecture and operational guides

## Guides

| Guide | Use it to |
|---|---|
| [Architecture](docs/implementation-guide.md) | Understand how the site works |
| [Article workflow](docs/article-workflow.md) | Follow the step-by-step GitHub PR and private preview publishing checklist |
| [Publishing](docs/publishing.md) | Write articles, preview drafts and publish safely |
| [Deployment](docs/deployment.md) | Configure Cloudflare, DNS, HTTPS and rollback |
| [Maintenance](docs/maintenance.md) | Update dependencies, scan for secrets and run checks |
| [Launch checklist](docs/status.md) | Track remaining launch tasks |
| [Contributor instructions](AGENTS.md) | Understand review and approval boundaries |

Treat all Git content as public, including drafts and commit metadata. Never commit credentials, private infrastructure details or unredacted screenshots. Default builds are non-indexable; production deployment requires an approved origin and protected production branch.

Based on Astro's [official blog starter](https://github.com/withastro/astro/tree/main/examples/blog).

## License

Website source code and technical project documentation are licensed under the [MIT License](LICENSE). Original blog articles (including their original accompanying media), personal photographs and personal branding owned by Nick Mast are excluded from MIT and are all rights reserved. See [content licensing](CONTENT-LICENSE.txt). Third-party material remains subject to its own license.
