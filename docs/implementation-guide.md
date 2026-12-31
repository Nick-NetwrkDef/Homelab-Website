# Architecture

The site is generated at build time and served as static files. Cloudflare does not need a connection to any private infrastructure.

```text
Markdown + YAML + Astro components
              |
       Astro static build
              |
      dist/ + output checks
              |
    Cloudflare Worker assets
```

## Source and rendering

| Area | Implementation |
|---|---|
| Framework | Astro static output, TypeScript, plain CSS |
| Routes | Home, blog index and articles, projects index and project pages, About, real 404 |
| Content | Strict Markdown and YAML collections in `src/content/` |
| Shared UI | Astro components and layouts |
| Metadata | Canonical URLs, social previews, RSS, conditional sitemap |
| Hosting | `wrangler.jsonc` serves `dist/` with real 404s and trailing-slash redirects |

Strict schemas reject unknown fields, invalid dates/tags, duplicate slugs and project references to nonexistent projects. Public article routes, archive, home, series, projects and feed use one publication query, `getPublishedPosts()`. Drafts and future-dated posts are excluded from every production build. Only the explicit non-indexable hosted preview build writes draft routes into the isolated `dist-preview/` directory; the production Worker configuration continues to serve `dist/`.

## Design

- System fonts, neutral palette, one accent, responsive reading width and UTC dates.
- CSS light/dark preference with an external, pre-paint theme script, accessible toggle, local theme preference only and fallback for older browsers.
- Semantic navigation, skip link, focus outline, reduced-motion support and contained scrolling for wide code/tables.
- Prism highlights with classes instead of inline styles to work with the strict CSP. A small Sätteri plugin makes code blocks keyboard-focusable.
- Regenerate icons and social images with `node scripts/generate-icons.mjs`; review image contents and metadata. Recheck contrast after palette changes.

## Build and security

By default the site uses `https://example.invalid`, noindex, restrictive robots and no sitemap. `SITE_ORIGIN` alone stays nonproduction; adding `SITE_INDEXABLE=true` enables indexing only with a valid origin. Invalid flags and origins fail closed. `.test` is for isolated test fixtures, never a release; do not distinguish previews using `NODE_ENV`.

Release preflight checks Node/npm versions, origin and placeholders. The verifier checks generated files, HTML/XML, links/fragments, metadata, draft leaks and redirects. It rejects source/configuration files, inline scripts/styles and third-party resources in the build.

`public/_headers` applies one global CSP, frame, MIME-sniff, referrer and permissions protections. Only same-origin scripts, styles and images are allowed; hashed assets are cached immutably. Change this policy only in a reviewed change.

The project has no SSR, database, accounts, CMS, analytics or third-party scripts. MDX is disabled because it adds executable content without a current need. npm publication is disabled with `"private": true`; this is independent of GitHub visibility.

See [publishing](publishing.md) for content, [deployment](deployment.md) for hosting and [maintenance](maintenance.md) for validation and safety checks.
