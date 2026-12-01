# CyberSPECTRA constraints register

Source: the owner's constraints file (2026-12-01). Every phase reports which items it implemented.
Items not in the file but needed for this project are added under "Added by builder".

Status key: **Done** (with phase) | **Planned** (phase) | **Adapted** (applies in a changed form) | **N/A** (reason given)

Phases: 0 Foundation | 1 Auth, organisations, roles, workspaces, landing | 2 Schema, seed simulator |
3 Universal upload | 4 Log Lens | 5 Execution gaps, evidence explorer | 6 Negative space, benchmarking, anomaly ML |
7 Review, audit trail, risk ranking | 8 Risk engine (FAIR) | 9 Optimiser, what-if, ROSI |
10 Framework mapping, reports | 11 RAG assistant | 12 Offline package, deployment, full audit, evaluation

## 1. Input edge cases

| Situation | How it is handled | Status |
| --- | --- | --- |
| Search with a typo | Fuzzy matching (PostgreSQL pg_trgm similarity) | Planned 5 |
| Search with an emoji or another language | Unicode NFC normalisation, UTF-8 everywhere, no crash; results simply match or not | Planned 1, 5 |
| Empty search or form field | Server-side validation with a clear message; empty search shows the default list | Planned 1 |
| Pasting a whole paragraph | Max lengths on every field, enforced on the server | Planned 1 |
| Trailing or leading spaces | Trimmed on the server before saving or searching | Planned 1 |
| Double tap on a button | Button disabled while a request runs, plus idempotency keys on create/submit endpoints | Planned 1, 3 |
| Very long username | Length limit on the server; long names truncate in the UI with the full name on hover | Planned 1 |
| File larger than allowed | Size checked in the browser and again on the server (streamed, rejected early) | Planned 3 |
| Dashes in a phone number | Adapted: phone is optional; if collected, normalised with the country code (libphonenumber) | Planned 1 |
| App open in two tabs | Session shared through the cookie; logout in one tab logs out the other (BroadcastChannel); edits use version checks | Planned 1, 7 |
| Delete account, sign up again at once | Soft delete; email released for reuse; old data stays unreachable | Planned 1 |
| Negative age, future birthday or dates | Server-side range checks on every date and number (e.g. a submission period cannot be in the future) | Planned 1, 3 |
| Tapping before the page loads | Actions disabled until data is ready; skeleton loaders | Planned 1 |

## 2. Security attacks and protections

| Item | How it is handled | Status |
| --- | --- | --- |
| Admin pages without auth | Every route checked on the server by role; hidden links are not protection | Planned 1 |
| Changing an ID in the URL (IDOR/BOLA) | Every query is scoped to the user's organisation; PostgreSQL row-level security as a second wall | Planned 1, 2 |
| API keys visible in the browser (Ctrl+Shift+I / F12) | No secrets in frontend code; all keys stay on the server; source maps off in production | Done 0 (structure), checked every phase |
| Changing button or element values in DevTools | The server never trusts the client: prices, roles, IDs and states are re-checked server-side | Planned 1 |
| Negative or fake payment, reusing a coupon | N/A: CyberSPECTRA has no payments or coupons. Same idea applied to budgets and amounts: server rejects negative or impossible values | Adapted 9 |
| Changing own role after login (mass assignment) | Strict request schemas: role, organisation and status fields are never accepted from the user | Planned 1 |
| MFA / 2FA | TOTP (authenticator app) with recovery codes; mandatory for supervisors and admins | Planned 1 |
| SQL injection | SQLAlchemy parameterised queries only; no string-built SQL; DuckDB queries parameterised | Done 0 (approach), Planned all |
| XSS | React escaping, no raw HTML rendering, Content Security Policy, sanitised file names and log content | Planned 1, 4 |
| Malicious file uploads | Allow-list of types, content sniffing (not just extension), size limits, random stored names, never executed, zip-bomb and row limits, CSV formula-injection protection on export | Planned 3 |
| .env leaked from GitHub | .env in .gitignore; gitleaks scan of the full history before every push from Phase 1 | Done 0 (.gitignore), Planned 1 (gitleaks) |
| Forged JWT | Long random secret from the environment, algorithm pinned, short expiry, refresh token rotation, HttpOnly cookie (not localStorage) | Planned 1 |
| Bypassing rate limits, crashing the server | Per-IP and per-account rate limits (login, upload, assistant), request size limits, timeouts | Planned 1 |
| RLS bypass | App connects as a non-owner database role without BYPASSRLS; RLS policies tested directly | Planned 2 |
| Predicting a password reset token | Cryptographically random token, stored hashed, single use, expires in 15 minutes | Planned 1 |
| Brute force, account lockout | Progressive delays and temporary lockout after repeated failures; alert in the audit log | Planned 1 |
| CSRF | SameSite cookies plus a CSRF token on state-changing requests | Planned 1 |
| Cookie flags | HttpOnly, Secure (in production), SameSite=Lax/Strict | Planned 1 |
| HTTPS | Render provides TLS; HSTS header enabled in production | Done 0 (HSTS code), Planned 12 |
| Security headers, clickjacking | nosniff, frame DENY, referrer policy, COOP, permissions policy; CSP added in Phase 1 | Done 0, Planned 1 (CSP) |
| CORS | Allow-list only | Done 0 |
| Debug mode off in production | API docs and stack traces off when ENVIRONMENT=production | Done 0 |
| SSRF | No user-supplied URLs are fetched; threat-feed URLs are fixed in configuration | Planned 8 |
| Open redirects | Redirects only to internal paths | Planned 1 |
| Path traversal | Uploaded files saved under generated names; user paths never joined into file paths | Planned 3 |
| Command injection | No shell commands built from user input | Planned all |
| Hashing vs encryption, salting | Passwords hashed with Argon2id (salted automatically); sensitive fields encrypted where needed | Planned 1 |
| Encryption in transit / at rest | TLS in transit; managed database encryption at rest; pseudonymised analyst names and IPs on ingest | Planned 3, 12 |
| Audit logs | Append-only, hash-chained log of logins, uploads, decisions and role changes | Planned 1 (basic), 7 (hash chain) |
| Log and monitor suspicious activity | Failed logins, permission denials, rate-limit hits logged and shown to admins | Planned 1, 7 |
| Webhook signature verification | N/A: no incoming webhooks planned | N/A |
| Default credentials | No default accounts; the first admin is created by a one-time script with a strong password | Planned 1 |
| Dependency vulnerabilities | npm audit and pip-audit in every phase; Dependabot on GitHub | Planned 1 |
| Clean production logs | Structured JSON logs without passwords, tokens or personal data | Planned 1 |
| Data privacy (GDPR / DPDP Act 2023) | Data minimisation, pseudonymisation, export and delete for own account | Planned 3, 12 |
| Magic links, passkeys, SSO | Not in the core scope; considered for the future roadmap | N/A (future) |
| Penetration test | OWASP ZAP scan and a manual checklist of every item above | Planned 12 |

## 3. Testing tools from the file

| Tool | Use | Status |
| --- | --- | --- |
| autocannon | 100 users at once for 10 seconds, against our own app only | Planned 12 (spot checks earlier) |
| lighthouse | Slow phone and slow network score for the website | Planned 1 onward |
| gitleaks | Scan the full Git history for leaked keys or passwords | Planned 1 onward |

## 4. Engineering practices (from the long list)

| Practice | Status |
| --- | --- |
| Environment variables, secrets management | Done 0 |
| Health checks | Done 0 |
| Timeouts (database connect timeout) | Done 0; external calls Planned 8, 11 |
| Connection pooling | Done 0 (SQLAlchemy pool) |
| Character encoding (UTF-8) | Done 0 |
| Automated testing (unit, integration, end-to-end) | Done 0 (unit + API); Playwright end-to-end from Phase 1 |
| API documentation | Done 0 (Swagger at /api/docs in development) |
| Semantic versioning, Git tags per phase | Done 0 |
| Accessibility, mobile responsiveness | Done 0 (keyboard focus, reduced motion, responsive); checked every phase |
| Authentication, authorisation, RBAC, row-level security, session management, token expiry and refresh | Planned 1, 2 |
| Input validation and data validation on the server, HTTP status codes, error handling | Planned 1 |
| Structured logging, error tracking | Planned 1 |
| API versioning (/api/v1) | Planned 1 |
| Database migrations (Alembic), indexing, normalisation, soft deletes | Planned 2 |
| Race conditions, concurrency control, optimistic locking (version column), pessimistic locking (SELECT FOR UPDATE on review decisions), two users editing one finding | Planned 2, 7 |
| Pagination, selecting only needed columns, fixing N+1 queries | Planned 2 onward |
| Background jobs (analysis runs off the request path), progress shown to the user | Planned 3, 5 |
| Idempotency keys | Planned 3 |
| Caching and cache invalidation (in-process first; Redis only if measurements show a need) | Planned 6 |
| Exponential backoff, retries, circuit breaker for threat feeds and the online AI model | Planned 8, 11 |
| Streaming AI responses token by token | Planned 11 |
| Server-Sent Events for analysis progress | Planned 5 |
| Docker, reverse proxy (nginx), offline package | Planned 12 |
| CI/CD (GitHub Actions: tests, lint, gitleaks, audit on every push) | Planned 1 |
| Branching strategy (main + one branch per phase), code review via pull requests | Planned 1 |
| Feature flags (APP_MODE online/offline is the first one) | Done 0 (mode), more Planned 11 |
| Staging environment (a second Render service) | Planned 12 |
| Graceful shutdown, stateless services | Planned 12 |
| Backups, disaster recovery (database dump and restore drill) | Planned 12 |
| Monitoring, uptime monitoring, alerting | Planned 12 |
| Load testing (autocannon, Locust), profiling, performance budgets | Planned 12 |
| Time zones (store UTC, show IST/local) | Done 0 (UTC in API), Planned all |
| Cost monitoring (stay on free tiers, watch limits) | Planned 12 |
| Kubernetes, service discovery, saga, distributed transactions, dead letter queues, multi-region, leader election, read replicas, partitioning, gRPC, Terraform, Helm, blue-green and canary releases, chaos engineering | N/A for a single-service student SaaS on Render; discussed in the report as future scale-up |
| Message queues, pub/sub, event-driven architecture | Adapted: a PostgreSQL-backed job table instead of Kafka or RabbitMQ |
| Load balancing, CDN | Adapted: Render serves static files through its CDN; one instance is enough for the project |

## 5. Frontend performance and UX

| Item | Status |
| --- | --- |
| Self-hosted fonts, limited weights | Done 0 (Mona Sans bundled) |
| Skeleton loading screens | Planned 1 |
| Prevent duplicate API calls, debounce search | Planned 1, 5 |
| Optimistic updates, undo toasts | Planned 7 |
| Stale-while-revalidate data fetching | Planned 1 (TanStack Query) |
| Split JavaScript by page, lazy-load below-the-fold content | Planned 1 |
| Virtualise long lists (alerts tables with thousands of rows) | Planned 4, 5 |
| Run independent requests in parallel | Planned 1 onward |
| Command menu (Ctrl+K), shortcut hints | Planned 7 |
| View transitions | Planned 1 |
| Tabular numbers in tables and figures | Planned 4 (note: Mona Sans draws a slashed zero in tabular mode; review before use) |
| Balanced headlines | Done 0 |
| Images in WebP or AVIF, BlurHash placeholders | Planned 1 (landing images) |
| Gzip or Brotli compression, browser caching of static files | Planned 12 |
| Hit slop (large tap targets), safe-area insets | Planned 1 |
| One-time code autofill | Planned 1 (MFA field uses autocomplete="one-time-code") |
| Amazon safe triangle (menus) | Planned 1 (navigation menus) |
| Interruptible animations | Planned 1 onward |
| Swipe-to-dismiss sheets, predictive back | Adapted: mobile sheets only if used |
| Server rendering or pre-rendering | Adapted: landing page pre-rendered at build time; the app itself is client-side |
| OpenTelemetry tracing, real-user monitoring | Planned 12 (optional) |

## 6. Design rules (anti AI-slop)

Never: arrows on every button, dots between words, overused eyebrow labels, cream backgrounds, one italic word
in the headline, sparkle icons, everything in a card, the words "quiet" and "real" in copy, numbered sections
unless the content is a sequence, pulsing green dots, blurry glows behind the hero, Instrument Serif, coloured
left borders, three icon cards in a row, pills above the headline, made-up stats, two-word sentences, sections
fading in on scroll, dithering, purple gradients, gradient text, glossy blobs, fake reviews, a stat banner,
emoji icons, everything pill-shaped, everything centred. Every card must say something useful; give the page
one thing worth looking at.

Status: Done 0 (the Phase 0 page follows all of these). Colour scheme still to be chosen by the owner from
screenshots.

## 7. Animation rules

| Rule | Status |
| --- | --- |
| Entrances start at scale 0.97 and opacity 0, never scale 0; no purple gradients | Done 0 |
| Buttons scale to 0.97 while pressed (150 ms ease-out) | Done 0 |
| Wrong password: shake (0, -10, 10, -6, 6, -3, 0 px over 360 ms) and turn red | Planned 1 |
| Steppers slide in the direction of travel | Planned 3 (upload wizard) |
| Accordions animate height with interpolate-size: allow-keywords | Planned 1 onward |
| Animate transform, never top or left | Done 0 |
| Theme switch disables transitions while switching | Planned 1 (if a dark theme is chosen) |
| Tooltips: delay only the first one | Planned 1 |
| Flicks and drags hand off to a spring with the release velocity | Planned when drag interactions exist |
| Carousels: growing resistance past the ends, then spring back | Planned if a carousel is used (landing page) |

## 8. Concurrency (item 7 of the file)

Two examiners opening the same finding: each finding has a version number; saving with an old version returns
409 Conflict with the latest data (optimistic locking). Final decisions (confirm or reject) take a row lock
(SELECT ... FOR UPDATE) so only one wins. Role checks apply on every write. Planned 2 and 7.

## Added by builder

- CSV formula injection when exporting findings to CSV (cells starting with =, +, -, @ are escaped). Planned 10
- Upload row and column limits plus parsing timeouts, so a hostile log file cannot exhaust memory. Planned 3
- Peer benchmarks shown to entities only as aggregates with a minimum group size, so no single peer can be
  identified. Planned 6
- The AI assistant answers only from retrieved, permission-filtered documents (no cross-organisation leakage),
  with prompt-injection defences on uploaded content. Planned 11
