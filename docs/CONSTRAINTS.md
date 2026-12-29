# CyberSPECTRA constraints register

Source: the owner's constraints file (2026-12-01). Every phase reports which items it implemented.
Items not in the file but needed for this project are added under "Added by builder".

Status key: **Done** (with phase) | **Planned** (phase) | **Adapted** (applies in a changed form) | **N/A** (reason given)

Phases: 0 Foundation | 1.1 Auth, organisations, roles, workspaces, landing | 1.2 MFA, reset, invitations, links, sessions, CI, UI makeover | 2 Schema, RLS, seed simulator, demo, UI/UX overhaul | 3 Universal upload, idle timeout |
4 Log Lens | 5 Execution gaps, evidence explorer | 6 Negative space, benchmarking, anomaly ML |
7 Review, audit trail, risk ranking | 8 Risk engine (FAIR) | 9 Optimiser, what-if, ROSI |
10 Framework mapping, reports | 11 RAG assistant | 12 Offline package, deployment, full audit, evaluation

## 1. Input edge cases

| Situation | How it is handled | Status |
| --- | --- | --- |
| Search with a typo | Fuzzy matching (PostgreSQL pg_trgm similarity) | Done 5 (pg_trgm word similarity on case titles, alert rules and finding subjects, so one wrong letter still matches; substring matching kept; wildcards escaped; falls back to substring if a server refuses the extension) |
| Search with an emoji or another language | Unicode NFC normalisation, UTF-8 everywhere, no crash; results simply match or not | Done 1.1 (forms); Done 2 (records search); Done 3 (uploads in UTF-16 or Windows-1252 converted to UTF-8) |
| Empty search or form field | Server-side validation with a clear message; empty search shows the default list | Done 1.1 (forms); Done 2 (records search) |
| Pasting a whole paragraph | Max lengths on every field, enforced on the server | Done 1.1 |
| Trailing or leading spaces | Trimmed on the server before saving or searching | Done 1.1 |
| Double tap on a button | Button disabled while a request runs, plus idempotency keys on create/submit endpoints | Done 1.1 (disable + unique email); Done 3 (Idempotency-Key on uploads; import start row-locked so two clicks cannot start two imports) |
| Very long username | Length limit on the server; long names truncate in the UI with the full name on hover | Done 1.1 |
| File larger than allowed | Size checked in the browser and again on the server (streamed, rejected early) | Done 3 (50 MB, 500,000 rows, 200 columns; tested) |
| Dashes in a phone number | Adapted: phone is optional; if collected, normalised with the country code (libphonenumber) | Planned 1 |
| App open in two tabs | Session shared through the cookie; logout in one tab logs out the other (BroadcastChannel); edits use version checks | Done 1.1 (logout sync); Done 5 (rules and workflow standards carry a version: a save from a stale tab answers 409 with the current values); findings review Planned 7 |
| Delete account, sign up again at once | Soft delete; email released for reuse; old data stays unreachable | Planned 1 |
| Negative age, future birthday or dates | Server-side range checks on every date and number (e.g. a submission period cannot be in the future) | Done 2 (database CHECK constraints); Done 3 (uploaded dates before 2000 or in the future, negative counts and closures before opening are rejected per row with a reason) |
| Tapping before the page loads | Actions disabled until data is ready; skeleton loaders | Done 1.1; Done 2 (skeleton shaped like the content on every data view; DEV_LATENCY_MS to see them) |

## 2. Security attacks and protections

| Item | How it is handled | Status |
| --- | --- | --- |
| Admin pages without auth | Every route checked on the server by role; hidden links are not protection | Done 1.1 (admin returns 404 to non-admins) |
| Changing an ID in the URL (IDOR/BOLA) | Every query is scoped to the user's organisation; PostgreSQL row-level security as a second wall | Done 1.1 (scoped queries, 404); Done 2 (RLS on every SOC table, tested); Done 4 (Log Lens files: 404 for other organisations and for linked supervisors; RLS on lens_datasets); Done 5 (findings, evidence, runs, rules history: RLS forced on all five new tables; other organisations and unlinked supervisors get 404; admins read no findings; tested) |
| API keys visible in the browser (Ctrl+Shift+I / F12) | No secrets in frontend code; all keys stay on the server; source maps off in production | Done 0 (structure), checked every phase |
| Changing button or element values in DevTools | The server never trusts the client: prices, roles, IDs and states are re-checked server-side | Done 1.1 |
| Negative or fake payment, reusing a coupon | N/A: CyberSPECTRA has no payments or coupons. Same idea applied to budgets and amounts: server rejects negative or impossible values | Adapted 9 |
| Changing own role after login (mass assignment) | Strict request schemas: role, organisation and status fields are never accepted from the user | Done 1.1 (unknown fields rejected) |
| MFA / 2FA | TOTP (RFC 6238, verified against official test vectors) with 8 single-use recovery codes; secrets encrypted at rest; codes cannot be replayed; mandatory for supervisors and admins | Done 1.2 |
| SQL injection | SQLAlchemy parameterised queries only; no string-built SQL; DuckDB queries parameterised | Done 2 (records search tested with SQL and LIKE wildcards: treated as text); checked every phase; Done 4 (Log Lens filters are structured data checked against the file's own column keys, values bound as parameters; tested with injected column keys and values) |
| XSS | React escaping, no raw HTML rendering, Content Security Policy, sanitised file names and log content | Done 1.2 (escaping, CSP); Done 4 (log content: terminal escape codes and control characters stripped on ingest, values capped at 2,000 characters, always rendered as text; tested with a script tag in a log) |
| Malicious file uploads | Allow-list of types, content sniffing (not just extension), size limits, random stored names, never executed, zip-bomb and row limits, CSV formula-injection protection on export | Done 3 (content sniffing refuses programs, archives, PDFs, Office, images, binary and XML; random names outside the website; DuckDB sandboxed to the folder with no network or extensions and locked settings; hostile column names only ever quoted identifiers; formula-like cells flagged; Done 5: the findings CSV export prefixes cells starting with = + - @ with an apostrophe, tested); Done 4 (Log Lens: same refusals, raw text accepted only as data, hostile field names become labels for generated column keys) |
| .env leaked from GitHub | .env in .gitignore; gitleaks scans the full history on every push (GitHub Actions) | Done 1.2 |
| Forged JWT | Adapted: no JWT at all. Random 256-bit session tokens, stored hashed, revocable, in an HttpOnly cookie (not localStorage) | Done 1.1 |
| Bypassing rate limits, crashing the server | Per-IP and per-account rate limits (login, upload, assistant), request size limits, timeouts | Done 1.1 (login, sign-up); Done 2 (demo login, sample data, demo rebuild, page size max 100); Done 3 (30 uploads an hour per organisation, 50 MB, 500,000 rows); assistant Planned 11; Done 4 (30 Log Lens files an hour, 25 kept, 300 dashboard requests a minute per user) |
| RLS bypass | RLS enabled and FORCED (applies to the table owner too); the app must connect as a non-superuser (superusers always bypass); CI creates a normal user; tests prove no rows without a scope, no rows of another organisation even when asked by ID, and no writes into another organisation; scope set per transaction so it cannot leak through pooled connections | Done 2 |
| Predicting a password reset token | 256-bit random token, stored hashed, single use, expires in 15 minutes, older links cancelled, token kept after # so it never reaches logs | Done 1.2 |
| Brute force, account lockout | Temporary lockout after 5 failures, per-email and per-IP limits, logged in the audit log | Done 1.1 |
| CSRF | SameSite cookies plus a CSRF token on state-changing requests, and an Origin check | Done 1.1 |
| Cookie flags | HttpOnly, Secure (in production), SameSite=Lax/Strict | Done 1.1 |
| HTTPS | Render provides TLS; HSTS header enabled in production | Done 0 (HSTS code), Planned 12 |
| Security headers, clickjacking | nosniff, frame DENY, referrer policy, COOP, permissions policy; CSP on the API and in the built website; no-store caching | Done 1.2 |
| CORS | Allow-list only | Done 0 |
| Debug mode off in production | API docs and stack traces off when ENVIRONMENT=production | Done 0 |
| SSRF | No user-supplied URLs are fetched; threat-feed URLs are fixed in configuration | Planned 8 |
| Open redirects | Redirects only to internal paths | Done 1.1 (login return path must start with /app) |
| Path traversal | Uploaded files saved under generated names; user paths never joined into file paths | Done 3 (tested with ../../etc/passwd as a file name; DuckDB refuses paths outside the folder) |
| Command injection | No shell commands built from user input | Planned all |
| Hashing vs encryption, salting | Passwords hashed with Argon2id (salted automatically); session tokens SHA-256 hashed | Done 1.1 |
| Encryption in transit / at rest | TLS in transit; MFA secrets encrypted at rest (Fernet); managed database encryption; pseudonymised analyst names and IPs on ingest | Done 1.2 (MFA secrets); Done 3 (analyst names become keyed pseudonyms, emails and IPv4 addresses removed from notes); TLS Planned 12 |
| Audit logs | Append-only (database trigger), hash-chained log of logins, sign-ups and admin actions; chain verification page | Done 1.1; Done 3 (upload received, imported, removed); decisions Planned 7; Done 4 (Log Lens file added and removed); Done 5 (every rule change, standards change and requested run, with whether the rules became weaker than the baseline) |
| Log and monitor suspicious activity | Failed logins, lockouts and unknown-email attempts logged and shown to admins | Done 1.1 (basic) |
| Webhook signature verification | N/A: no incoming webhooks planned | N/A |
| Default credentials | No default accounts; the first admin is created by a one-time script with a strong password | Done 1.1 |
| Dependency vulnerabilities | npm audit and pip-audit in CI on every push; Dependabot weekly | Done 1.2 (both clean) |
| Clean production logs | Structured JSON logs without passwords, tokens or bodies | Done 1.1 |
| Data privacy (GDPR / DPDP Act 2023) | Data minimisation, pseudonymisation, export and delete for own account | Done 3 (pseudonymisation and redaction on ingest; every upload deletable with all its records); account export and deletion Planned 12 |
| Magic links, passkeys, SSO | Not in the core scope; considered for the future roadmap | N/A (future) |
| Penetration test | OWASP ZAP scan and a manual checklist of every item above | Planned 12 |

## 3. Testing tools from the file

| Tool | Use | Status |
| --- | --- | --- |
| autocannon | 100 users at once for 10 seconds, against our own app only | Planned 12 (spot checks earlier) |
| lighthouse | Slow phone and slow network score for the website | Planned 1 onward |
| gitleaks | Scan the full Git history for leaked keys or passwords | Done 1.2 (CI on every push; runs on the Phase 4 demo pack too) |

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
| Authentication, authorisation, RBAC, row-level security, session management, token expiry and refresh | Done 1.1; RLS Done 2 |
| Input validation and data validation on the server, HTTP status codes, error handling | Done 1.1 |
| Structured logging, error tracking | Done 1.1 (JSON request logs with request IDs) |
| API versioning (/api/v1) | Done 1.1 |
| Database migrations (Alembic), indexing, normalisation, soft deletes | Done 1.1 (accounts); Done 2 (12 SOC tables, indexes on organisation and time, unique and CHECK constraints) |
| Race conditions, concurrency control, optimistic locking (version column), pessimistic locking (SELECT FOR UPDATE on review decisions), two users editing one finding | Done 1.2 (sign-ups, invitations and link codes locked with SELECT FOR UPDATE, MFA challenge locked); review locking Planned 7 |
| Pagination, selecting only needed columns, fixing N+1 queries | Done 1.1 (admin list); Done 2 (cases and alerts paginated server-side, joins instead of per-row queries) |
| Background jobs (analysis runs off the request path), progress shown to the user | Done 3 (imports run in the background with saved progress; interrupted imports marked failed); Done 5 (the checks run in the background after every import, removal, sample, rule change or request; one run at a time per organisation (advisory lock); a run left unfinished for 15 minutes shows as failed) |
| Idempotency keys | Done 3 (uploads) |
| Caching and cache invalidation (in-process first; Redis only if measurements show a need) | Planned 6 |
| Exponential backoff, retries, circuit breaker for threat feeds and the online AI model | Planned 8, 11 |
| Streaming AI responses token by token | Planned 11 |
| Server-Sent Events for analysis progress | Adapted 5: the website asks every 2 seconds only while a run is going (a run takes about a second); a long-lived connection per viewer would add load for no visible gain. Revisit if runs get long |
| Docker, reverse proxy (nginx), offline package | Planned 12 |
| CI/CD (GitHub Actions: tests, lint, gitleaks, audit on every push) | Done 1.2 |
| Branching strategy (main + one branch per phase), code review via pull requests | Done 2 (phase-2 branch, pull request, merge after CI is green; steps in docs/testing/phase-2.md) |
| Feature flags (APP_MODE online/offline is the first one) | Done 0 (mode), more Planned 11 |
| Staging environment (a second Render service) | Planned 12 |
| Graceful shutdown, stateless services | Planned 12 |
| Backups, disaster recovery (database dump and restore drill) | Planned 12 |
| Monitoring, uptime monitoring, alerting | Planned 12 |
| Load testing (autocannon, Locust), profiling, performance budgets | Planned 12 |
| Time zones (store UTC, show IST/local) | Done 0 (UTC in API); Done 3 (uploaded times without an offset read as UTC); Done 4 (Log Lens stores UTC and shows the viewer's zone or UTC by choice; filters always compare in UTC) |
| Cost monitoring (stay on free tiers, watch limits) | Planned 12 |
| Kubernetes, service discovery, saga, distributed transactions, dead letter queues, multi-region, leader election, read replicas, partitioning, gRPC, Terraform, Helm, blue-green and canary releases, chaos engineering | N/A for a single-service student SaaS on Render; discussed in the report as future scale-up |
| Message queues, pub/sub, event-driven architecture | Adapted: a PostgreSQL-backed job table instead of Kafka or RabbitMQ |
| Load balancing, CDN | Adapted: Render serves static files through its CDN; one instance is enough for the project |

## 5. Frontend performance and UX

| Item | Status |
| --- | --- |
| Self-hosted fonts, limited weights | Done 0 (Mona Sans bundled) |
| Skeleton loading screens | Done 1.1; Done 2 (every data view, shaped like its content) |
| Prevent duplicate API calls, debounce search | Done 1.1 (shared query cache, no 4xx retries); Done 2 (300 ms search debounce, previous page kept while the next loads) |
| Optimistic updates, undo toasts | Done 1.2; Done 3 (toasts pause on hover, show a countdown, swipe away) |
| Stale-while-revalidate data fetching | Done 1.1 (TanStack Query) |
| Split JavaScript by page, lazy-load below-the-fold content | Done 1.1 (each page loads its own code) |
| Virtualise long lists (alerts tables with thousands of rows) | Done 4 (Log Lens rows table renders only the visible rows and loads 200 at a time); Adapted 5 (findings and the evidence explorer are paged 25 at a time on the server, so the page never holds a long list) |
| Run independent requests in parallel | Done 2 (page sections fetch independently and in parallel) |
| Command menu (Ctrl+K), shortcut hints | Done 1.2 (Ctrl+K, Ctrl+B with hints) |
| View transitions | Done 1.2 (theme change reveal) |
| Tabular numbers in tables and figures | Adapted 2: not used, because Mona Sans draws a slashed zero in tabular mode; numbers are right-aligned instead |
| Balanced headlines | Done 0 |
| Images in WebP or AVIF, BlurHash placeholders | Planned 1 (landing images) |
| Gzip or Brotli compression, browser caching of static files | Planned 12 |
| Hit slop (large tap targets), safe-area insets | Done 1.1 (40 px minimum targets) |
| One-time code autofill | Done 1.2 |
| Amazon safe triangle (menus) | Planned 1 (navigation menus) |
| Interruptible animations | Done 2 (spring-based motion; dropdowns, steppers and drawers can be reversed mid-way) |
| Swipe-to-dismiss sheets, predictive back | Done 1.2 (mobile drawer swipes closed) |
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

Status: Done 0 and checked every phase. Colour scheme chosen 2026-12-04 (Light 1 / Dark 1). Phase 2: sections no
longer fade in on scroll (only data marks such as bars animate the first time they are seen); no pulsing dots
(spinners show activity); identity on charts is never colour alone (legends, labels, icons).

## 7. Animation rules

| Rule | Status |
| --- | --- |
| Entrances start at scale 0.97 and opacity 0, never scale 0; no purple gradients | Done 0 |
| Buttons scale to 0.97 while pressed (150 ms ease-out) | Done 0 |
| Wrong password: shake (0, -10, 10, -6, 6, -3, 0 px over 360 ms) and turn red | Done 1.1 |
| Steppers slide in the direction of travel | Done 1.2 (MFA setup, login code step); Done 2 (3-step sign-up, back goes the other way) |
| Accordions animate height with interpolate-size: allow-keywords | Done 1.1; Done 2 (field errors, password checklist and alerts open and close with height animation) |
| Animate transform, never top or left | Done 0 |
| Theme switch disables transitions while switching | Done 1.1 |
| Tooltips: delay only the first one | Done 1.2 |
| Flicks and drags hand off to a spring with the release velocity | Done 1.2 (drawer) |
| Carousels: growing resistance past the ends, then spring back | Planned if a carousel is used (landing page) |

## 8. Concurrency (item 7 of the file)

Two examiners opening the same finding: each finding has a version number; saving with an old version returns
409 Conflict with the latest data (optimistic locking). Final decisions (confirm or reject) take a row lock
(SELECT ... FOR UPDATE) so only one wins. Role checks apply on every write. Done 5 for rules (version column, 409 with
current values, row lock and one change at a time per organisation); findings review Planned 7.

## Added by builder

- Idle sessions end after 15 minutes without activity (SESSION_IDLE_MINUTES), enforced by the server, with a
  2-minute warning in the website; activity in any tab counts; "log out my other devices" in the logout dialog.
  OWASP suggests 15 to 30 minutes for most applications and 2 to 5 for high-value ones; 15 balances examiners
  reading long cases against unattended screens. Done 3
- Each import is one transaction and one dataset: it lands completely or not at all, and can be removed alone. Done 3

- Demo accounts are read-only, enforced on the server for every route (only logout may write); no usable
  password; no password-reset emails; MFA exempt because they can change nothing. Done 2
- Platform admins cannot read any organisation's SOC records (least privilege); they see only the demo answer
  key summary. Done 2
- Every dataset carries a provenance label (real security, real workflow, synthetic) shown next to its numbers.
  Done 2
- The simulator's answer key (planted weaknesses and decoys) is readable only by platform admins, so it cannot
  leak into what entities or supervisors see. Done 2
- Creating sample data is serialised per organisation (advisory lock), so a double click cannot create two. Done 2

- CSV formula injection when exporting findings to CSV (cells starting with =, +, -, @ are escaped). Done 5
  (findings export, tested); report exports Planned 10
- Upload row and column limits plus a memory cap on the file reader, so a hostile log file cannot exhaust memory.
  Done 3 (500,000 rows, 200 columns, 1 MB per JSON record, DuckDB limited to 512 MB and 2 threads); Done 4 (the same
  limits for Log Lens, 25 files per organisation, each value capped at 2,000 characters)
- Log Lens is private to the entity: a linked supervisor gets the same 404 as a stranger, because exploration files
  are not submitted evidence. Only files sent on to Submissions and imported become records. Done 4
- Insights are fixed, explainable rules over counts (not AI), each naming the numbers behind it. Silence is only
  reported when every event is counted, and spikes only against a baseline of at least five events. Done 4
- Dashboard colours follow the value, not its rank, so filtering never repaints a series. Done 4
- Demo data uses only fictional names and the IP documentation ranges (192.0.2.0/24, 198.51.100.0/24,
  203.0.113.0/24). Done 4
- Peer benchmarks shown to entities only as aggregates with a minimum group size, so no single peer can be
  identified. Planned 6
- The AI assistant answers only from retrieved, permission-filtered documents (no cross-organisation leakage),
  with prompt-injection defences on uploaded content. Planned 11
- Findings are evidence-based and repeatable: rule-based checks, the same records and rules always give the same
  findings; each keeps a fingerprint across runs, a snapshot of every record it rests on, and the rule it checked.
  Findings that are no longer found are withdrawn, never deleted. Done 5
- Missing evidence is never reported as a gap: when the export holding the evidence is missing or unreadable the
  finding is held back as "submission incomplete". Done 5
- Entities could loosen their own rules to make gaps disappear: every rule change is versioned and kept in a history
  supervisors can read, and rules weaker than the CyberSPECTRA baseline are flagged to both sides. Done 5
- The detectors are scored against the simulator's answer key (admin scorecard and
  `python -m app.scripts.evaluate_detectors`); the admin sees aggregate scores only. Done 5
