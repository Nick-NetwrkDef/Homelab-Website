# Launch checklist

The site, content pipeline, CI, security headers and local deployment rehearsal are implemented. Production deployment has not been configured in the code.

- [ ] Approve the public-ready source snapshot and public-safe Git identity; a new public repository must not import previous private Git objects or references.
- [ ] Review passing CI, current dependency advisories, source and generated assets.
- [ ] Complete a manual accessibility pass (screen reader, Firefox and Safari/WebKit).
- [ ] Choose the canonical domain, approve hosting costs and account access, and verify the release build.
- [ ] Protect the production branch and enable available GitHub security features.
- [ ] Connect the intended repository to Cloudflare only after approval and an enforced deployment gate.
- [ ] Verify DNS, HTTPS, preview-only Access protection (or disabled previews), build credential scope, headers and production smoke tests.
- [ ] Enable HSTS only after HTTPS is verified.

Follow [deployment](deployment.md), [publishing](publishing.md) and [maintenance](maintenance.md). Keep account-specific evidence, logs and deployment records private. A successful local rehearsal is not proof of production behavior.
