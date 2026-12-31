# Publishing

For routine article releases, follow the [step-by-step article workflow](article-workflow.md) from branch creation through private preview, PR review and production verification.

Treat every tracked file, branch and commit as public. Original articles and accompanying original media are all rights reserved; see the [content license](../CONTENT-LICENSE.txt). Drafts and noindex are publication controls, not privacy controls. Keep confidential notes and raw evidence outside Git.

## Write and preview an article

1. Create an article branch and copy [the template](templates/article.md) to `src/content/blog/<slug>.md`. For images, use `src/content/blog/<slug>/index.md` and store images beside it.
2. Use a unique lowercase kebab-case slug. Keep `draft: true`.
3. Sanitize text, examples, images and metadata before the first commit.
4. Preview locally:

   ```bash
   npm run dev:drafts -- --host 127.0.0.1 --port 4321
   ```

   Drafts and future-dated articles are available at their individual URLs with noindex, not in public listings or feeds. After the protected hosted preview setup is approved, use the Access-protected branch preview link and append `/blog/<slug>/` to review drafts remotely. The separate `npm run build:preview` output is `dist-preview/`; never deploy it as production.

## Article frontmatter

| Field | Rules |
|---|---|
| `title` | Required, non-empty |
| `description` | Required, 1–200 characters |
| `draft` | Defaults to true; exactly boolean false to publish |
| `pubDate` | Required for publication, quoted `YYYY-MM-DD` (UTC), not future-dated |
| `updatedDate` | Optional; same format, not before publication or in the future |
| `tags` | Optional unique lowercase kebab-case tags |
| `series` / `seriesOrder` | Optional series name and unique positive order; order requires series |
| `project` | Optional existing project filename without `.yaml` |

Unknown fields (including a frontmatter slug) fail validation. Only `.md` is supported; enabling MDX would require reviewed loader, content-check and test changes.

An article appears in the built site, archive, feed and sitemap only if `draft: false` and the date is valid and not in the future. Future-dated content appears on a later build, not automatically on its scheduled date.

## Images, code and links

- Use fenced code blocks with language labels and relative images with descriptive alt text, e.g. `![Network overview](./diagram.png)`.
- For captions, use a Markdown image inside a `<figure>` with blank lines around the image and a `<figcaption>`.
- Render diagrams to reviewed PNG/SVG; Mermaid blocks are not rendered automatically. Never use untrusted SVG.
- For theme-specific diagrams, place the light and dark relative Markdown images in `<div class="diagram-light">` and `<div class="diagram-dark">` inside one `<figure class="article-diagram">`, using identical descriptive alt text and a single caption. The global stylesheet shows only the active theme, including when JavaScript is disabled.
- Avoid headings that generate the reserved IDs `main-content`, `series-nav-heading` or `footnote-label`.

Published URLs should remain stable. If an article must move, add all three exact paths to `public/_redirects`:

```text
/blog/old-slug/ /blog/new-slug/ 301
/blog/old-slug /blog/new-slug/ 301
/blog/old-slug/index.html /blog/new-slug/ 301
```

Use an internal, existing trailing-slash destination with 301 or 308. Astro's redirects produce meta-refresh pages, which the verifier rejects.

## Add a project

Create `src/content/projects/<id>.yaml` with a kebab-case ID.

| Field | Rules |
|---|---|
| `title`, `summary` | Required; summary 1–300 characters |
| `status`, `details` | Optional status up to 80 characters and paragraphs |
| `tags`, `links` | Optional kebab-case tags, label and public HTTPS URL pairs |
| `featured`, `order` | Optional; first three featured by order appear on home (default order 100) |
| `placeholder` | Optional true marks a stand-in; releases reject it |

Use only approved public descriptions and links.

## Public-source review

Before any commit, remove private hostnames, IPs, MAC addresses, topology details, credentials, account IDs, client data, device identifiers, QR codes, terminal history, private links and session identifiers. Inspect image metadata and hidden diagram layers, not just visible pixels; remove sensitive information rather than blurring it.

Use example domains (`example.com`) and documentation addresses (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`, `2001:db8::/32`). If a secret was committed, stop, notify the owner, revoke/rotate it and plan history cleanup.

## Publish

1. Review facts, source links, command safety, licensing, accessibility and sanitized assets. The owner approves the article, images, slug and date.
2. Set `draft: false` and the approved publication date. Run the [validation checks](maintenance.md#validate-a-change).
3. Review the actual `dist/` files and rendered article: no private source, draft leaks, inline scripts/styles, third-party resources or unexpected assets. Verify headers, internal links, metadata and feed/sitemap behavior. Run the output and history secret scans and inspect any new dependency/license.
4. Open a PR and wait for passing CI and review. Once automatic deployment is connected, every merge to production can publish.
5. After approved deployment, run the [production smoke test](deployment.md#5-verify-the-live-site) and check the article, social image, archive and feed. Record evidence privately.

Only the owner distributes or syndicates articles. Fix later mistakes with a reviewed change and `updatedDate` for substantive edits. If private material was exposed, follow [incident and rollback guidance](deployment.md#rollback-and-incidents).

Run `npm run demo:pipeline` to see a harmless fixture move through draft, future-dated and published builds without changing real articles.
