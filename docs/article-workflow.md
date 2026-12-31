# Article publishing workflow

Use this checklist for each new article on [nickmast.dev](https://nickmast.dev/). Cloudflare Workers Builds and preview-only Cloudflare Access are already configured; routine publishing does not require Cloudflare configuration changes.

```text
main
  -> article/<slug> branch (draft)
  -> pull request + CI + private Cloudflare preview
  -> review and revise on the same branch
  -> approve publication date and set draft: false
  -> passing checks + merge into main
  -> automatic production deployment + live verification
```

**Privacy boundary:** The hosted preview requires authentication, but the GitHub repository, branches and commit history are public. Never commit confidential drafts, credentials, private infrastructure details or unredacted screenshots. Noindex and the draft flag are not privacy controls. See the [public-source review](publishing.md#public-source-review).

## 1. Start a new article branch

Use a clean checkout of the Homelab-Website repository. The commands below use Bash (including WSL) and the example slug `learning-opentofu`. Replace that slug consistently with a unique lowercase, hyphen-separated name for each new article.

```bash
git status --short
git switch main
git pull --ff-only origin main
git switch -c article/learning-opentofu
```

Resolve uncommitted changes before switching branches. If the pull fails, resolve the divergence rather than forcing an update. Create one branch and one PR per article.

## 2. Create the Markdown file and assets

```bash
mkdir src/content/blog/learning-opentofu &&
cp docs/templates/article.md src/content/blog/learning-opentofu/index.md
```

The folder layout keeps the author's images beside the article:

```text
src/content/blog/learning-opentofu/
├── index.md
├── hero.webp
├── architecture-light.svg
└── architecture-dark.svg
```

For a text-only article, `src/content/blog/learning-opentofu.md` also works. Do not create both variants of the same slug. The file or folder name determines the URL: `/blog/learning-opentofu/`.

Example frontmatter:

```yaml
---
title: "My OpenTofu Journey"
description: "What I learned implementing OpenTofu in my homelab."
draft: true
tags: [homelab, opentofu, infrastructure]
project: homelab
# pubDate: "YYYY-MM-DD"  # Set the actual date at publication review.
---
```

The title, description and article body are yours to write. Use an existing project ID or omit the optional project field. Leave `draft: true` until approval. Do not add a separate slug field.

Reference assets using relative Markdown paths. Give meaningful images descriptive alt text and captions:

```markdown
<figure class="article-photo--portrait">

![Homelab rack with networking, compute, and storage hardware.](./hero.webp)

<figcaption>My homelab rack.</figcaption>
</figure>
```

Use the portrait class for tall photographs; ordinary figures do not need it. For light/dark diagrams, follow the [theme-aware figure pattern](publishing.md#images-code-and-links) or the first article's [source](../src/content/blog/building-a-homelab/index.md). The existing CSS centers tables and figures and contains horizontal scrolling for wide tables. Refer to [publishing](publishing.md#article-frontmatter) for all supported frontmatter fields.

- [ ] Article slug, title, description, tags and project reference are correct.
- [ ] Photos, diagrams, screenshots and metadata are sanitized; rights to the material are confirmed.
- [ ] Draft flag is true; publication date is not yet set.

## 3. Preview and validate locally

Use the Node and npm versions pinned in `.nvmrc` and `package.json`. If using nvm, run `nvm install` and `nvm use`.

```bash
npm ci
npm run check
npm run dev:drafts -- --host 127.0.0.1 --port 4321
```

Open `http://127.0.0.1:4321/blog/learning-opentofu/`. Draft routes appear directly, not in the blog archive or feed. Stop the server with Ctrl+C when finished.

Optional local rehearsal of the isolated hosted-preview output:

```bash
SITE_INDEXABLE=false npm run build:preview
```

This writes and verifies `dist-preview/`; it does not upload anything. Never commit generated build directories or run a manual live deploy for an article.

## 4. Push the article and open a PR

Review the files before staging them. In particular, inspect image contents and metadata for identifiers and credentials that automated scanners might miss.
For the text-only variant, replace the example directory in the staging commands with the actual Markdown file.

```bash
git add src/content/blog/learning-opentofu/
git diff --cached --stat
git diff --cached --check
git diff --cached
# Run the staged secret scan from docs/maintenance.md before committing.
git commit -m "Add draft OpenTofu article"
git push -u origin article/learning-opentofu
```

On GitHub, open a pull request with base `main` and head `article/learning-opentofu`. Give it a short description of the article and its assets. The push triggers a Cloudflare preview build; the PR starts GitHub Actions validation. Do not merge yet.

## 5. Review the private Cloudflare preview

1. On the PR, find the **Workers Builds: homelab-website** check and select **Details**, or locate the branch under the Worker's preview builds in Cloudflare.
2. Wait for a successful build for the latest commit. Open the branch preview URL shown by Cloudflare (do not guess the hostname or use an old deployment URL).
3. Confirm that an unauthenticated request in a private browser window is denied or redirected to Cloudflare Access. The production domain should still be public. If access protection is missing, stop and follow the [preview security guidance](deployment.md#private-worker-previews).
4. Authenticate with the approved account. Append `/blog/learning-opentofu/` to the preview's origin to view the draft directly. The draft is intentionally absent from the homepage, blog archive and RSS feed.

Repeat this checklist for each revision:

- [ ] Article content, technical claims, links and command examples are accurate.
- [ ] Desktop and mobile layouts are readable; tables and code do not widen the page.
- [ ] Light and dark themes show the intended diagrams.
- [ ] Photos, figures, captions and alt text are correct; no sensitive material is visible.
- [ ] Preview is protected and the latest revision has built successfully.

Make edits on the same branch, then:

```bash
git add src/content/blog/learning-opentofu/
git diff --cached --check
# Review and scan staged changes before committing.
git commit -m "Revise OpenTofu article after preview review"
git push
```

The updated commit starts another preview and another CI run. Refresh the branch preview after the new build succeeds. A previously successful check on an older commit is not approval of the revised article.

## 6. Prepare the approved article for publication

Only after the author approves the content, images, slug and date, change the frontmatter:

```yaml
draft: false
pubDate: "YYYY-MM-DD"
```

Replace the placeholder with the actual approved publication date (UTC, not in the future). A future-dated post does not appear until a later eligible build; no timed publication is scheduled automatically.

Run the [validation checklist](maintenance.md#validate-a-change), including local content checks, automated tests, dependency audit and secret scans. Rehearse the production output using the approved site origin:

```bash
SITE_ORIGIN=https://nickmast.dev SITE_INDEXABLE=true npm run build:release
SITE_INDEXABLE=false npm run build:preview
```

The release build writes verified, indexable output to `dist/` and the preview build writes non-indexable output to `dist-preview/`. Neither command deploys anything. Inspect the release article, images, page title, canonical URL, published date, homepage, archive, RSS, sitemap and associated project page. Review the staged diff and scan before committing.

```bash
git add src/content/blog/learning-opentofu/index.md
git diff --cached --check
# Review and scan staged changes before committing.
git commit -m "Prepare OpenTofu article for publication"
git push
```

- [ ] Article is no longer a draft and has the approved date; unused editorial comments removed.
- [ ] Release and private preview builds pass.
- [ ] The latest PR commit passes all required checks, including validation/browser/deployment tests, dependency audit, secret scan, CodeQL and Cloudflare preview build.
- [ ] PR is up to date with `main`, has no conflicts and is approved for publication. Resolve any updates and recheck before merging.

Do not merge a draft merely to store it on `main`: even when draft routes and listings are excluded, Astro can emit unreferenced draft image assets in the production output. Keep unfinished articles on their own branches.

## 7. Merge and verify production

Merge the approved PR into `main` in GitHub. This triggers the configured production Workers Build automatically. Do not run `wrangler deploy` yourself.

1. In Cloudflare, open **Workers & Pages → homelab-website → Builds** (production deployments).
2. Confirm the build is for the merged `main` commit, uses the release build and completes successfully.
3. Open the published article on [nickmast.dev](https://nickmast.dev/), at `/blog/learning-opentofu/`, without signing in.
4. Confirm the correct article and date appear in the homepage, blog archive, linked project (if specified), RSS and sitemap.
5. Run the public smoke test from a checkout with dependencies installed:

   ```bash
   npm run smoke -- "https://nickmast.dev" --production
   ```

- [ ] Production build and deploy succeeded.
- [ ] Article opens publicly without authentication and has the approved appearance.
- [ ] Live navigation, feed, sitemap and smoke checks pass. Record the deployed commit/version and results privately.

If production fails, check the build logs or live verification result and follow [deployment and rollback guidance](deployment.md#rollback-and-incidents). Do not turn off Access protection, bypass CI or make unapproved production changes to fix a preview.

After publication, return to an up-to-date main branch before starting the next article:

```bash
git switch main
git pull --ff-only origin main
```

Use a new reviewed PR for later edits and add an approved `updatedDate` for substantive changes. Preserve the published URL.
