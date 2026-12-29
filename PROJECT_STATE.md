# PROJECT_STATE - CyberSPECTRA

Last updated: 2026-12-17. Phase 5 (v0.6.0) delivered (status: AWAITING OWNER TEST). Phase 4 (v0.5.0) confirmed by owner 2026-12-15; on GitHub it is still only on the phase-4 branch (owner to merge and tag v0.5.0 before Phase 5).

Working agreement: phase by phase; each phase ships as a zip with a test checklist and Git commands; nothing new is built until the owner says the current phase passed. Planning items (workflow, modules, roles, colour scheme) are agreed before Phase 1.

## Identity
- Name: CyberSPECTRA = Cyber + SPECTRA (Supervisory Platform for Evidence-based Cyber Threat and Risk Analytics)
- Title: AI-Integrated SOC Supervisory Analytics and Cyber Risk Optimization System
- Sources: SIH 2026 problem statements 26157 (SAT-SA, NCIIPC) and 26105 (cyber risk quantification, AICTE)
- Team: Sri Shaileswara Rao Sulakay , Rachana Reddy Kancharla, Kavya Buri
- Guide: Dr. Jhum Swain, Assistant Professor
- Timeline: December 2026 to end of March 2027 (review dates tentative); paper target late March / April

## Core idea
Module A (supervisory analytics) finds execution gaps and negative space in SOC alert and case records, with
evidence for every finding and human confirm/reject. Module B (risk quantification) uses confirmed findings to
lower measured control effectiveness inside a FAIR Monte Carlo model, giving a rupee range (P10/P50/P90), then
recommends investments under a budget. The traceable link from evidence to rupees is the research contribution.

## Stack (decided 2026-12-01)
- Frontend: React 19 + Vite 8 + TypeScript 6 + Tailwind v4 + React Router 8 + TanStack Query 5 + Motion, lucide-react icons, Mona Sans (bundled)
- Backend: Python 3.14 (owner's machine, verified working) + FastAPI + SQLAlchemy 2 + Alembic + Pydantic settings + psycopg 3 + argon2-cffi
- Database: PostgreSQL 19 (owner installed; service postgresql-x64-19) ; pgvector in the RAG phase ; DuckDB for large log analytics
- AI/ML (later phases): scikit-learn, sentence-transformers, NumPy Monte Carlo, PuLP/OR-Tools, Ollama local LLM
- Testing: pytest, Postman collection, ESLint, tsc ; later Playwright, Locust, OWASP ZAP
- Deployment: Render only (owner's choice) + local offline package (Docker, final phase)
- Not used on purpose: Kafka (no live streaming needed), MongoDB (data is relational; JSONB covers flexible fields)

## Decisions
- Separate `frontend/` and `backend/` folders; Vite proxies `/api` to `http://localhost:8000`
- APP_MODE setting: `online` or `offline` (offline = no internet calls). Shown on the system check page
- Two workspace types planned: Supervisor (many entities) and Entity (one organisation, CISO view)
- Demo = both a live website (after everything works) and a local demo
- Seed simulator for demo data plus importers for real datasets (GUIDE, WitFoo Precinct6, BPI 2013/2014)
- Log Lens: a module where any log file can be uploaded, understood and turned into dashboards
- Design: one typeface (Mona Sans) in two widths; no emojis (lucide icons only); no all-caps labels; sentence
  case copy; anti AI-slop and animation rules in docs/CONSTRAINTS.md
- Colour scheme: Light 1 (#F0EDE5 + #004643, amber #F9BC60 marks gaps) and Dark 1 (#222222 + #89E900, red #FB3640),
  chosen 2026-12-04, may change. All tokens live in frontend/src/styles/index.css
- Capability spectrum visual (eight bands = eight NCIIPC capabilities, dark lines = missing evidence): proposed,
  awaiting owner approval

## Decisions agreed 2026-12-04
Roles and access
- Entities see preliminary self-check findings; only supervisor-confirmed findings are official
- Entities sign up themselves; supervisor workspaces are created only by the platform admin
- Peer benchmarks for entities: anonymous aggregates only, cohorts matched on sector, size band and reporting
  period, minimum cohort size 5, never identities or raw data of other organisations
- MFA mandatory for supervisors and admins, optional for others
- Log Lens usable without a supervisor link (free entry point)
- Keep it simple to use: role-based navigation shows only what that role needs

Module A refinements (owner's proposals, adopted)
- Missing evidence is a first-class outcome with three states:
  1. Submission incomplete (export missing or failed to parse) -> ask the data steward to fix
  2. No evidence expected (export complete, nothing met the policy criteria)
  3. Potential execution gap (export complete, qualifying cases exist, linked records absent) -> examiner queue
  Requires a submission manifest (which exports are expected per period) and policy rules (e.g. escalation criteria)
- Expected Monitoring Coverage Registry per organisation: critical assets, expected log sources/tools per asset,
  expected frequency, asset status (active/decommissioned). Negative space = expected vs received
- Log Lens: recognise CSV, JSON, JSONL, Parquet and exported event-log formats; suggest mappings to the standard
  SOC schema; show missing fields, invalid timestamps, duplicates; exploratory visuals for that dataset

What AI is responsible for
- Triage-grade prediction trained on Microsoft GUIDE (TP / BP / FP); used to flag closures whose recorded
  disposition strongly disagrees with the model (possible mis-disposition)
- Anomaly detection on operational patterns (closure times, escalation rates, workloads)
- Text similarity for templated or copy-pasted investigation notes, where notes exist
- Local RAG assistant: retrieves policies and frameworks, explains findings with citations
- AI does NOT make final decisions (examiners do) and does NOT produce rupee figures (Monte Carlo does)

Data provenance (three separate categories, always labelled, never mixed without saying which source supports a claim)
- Real cybersecurity benchmarks: Microsoft GUIDE, WitFoo Precinct6 (start with the 2M version; labels come from
  the vendor's correlation engine, not independent analysts)
- Real non-security workflow benchmarks: BPI Challenge 2013 / 2014 (IT service management, not SOC data)
- Controlled synthetic scenarios: the seed simulator
- Every dataset, submission and finding stores its provenance category

Demo data
- Seed simulator built in Phase 2; the hosted site and the offline package both ship a demo workspace with
  sample data and one-click demo accounts (read-only, reset regularly), whatever the mode

Design direction (owner's request, prototypes shown 2026-12-04, awaiting verdict)
- Dark: #222222 + #89E900 with #FB3640 as third (option 2 adds cyan #22D3EE)
- Light: #F0EDE5 + #004643 with amber #F9BC60 (option 2: coral #E16162)
- App will have both themes with a toggle
- Owner wants smooth, immersive motion; follows the animation rules in docs/CONSTRAINTS.md

## Phase 1.1 implementation notes
- Sessions: opaque random token in HttpOnly cookie cs_session (SameSite=Lax, Secure in production), SHA-256 hash in
  auth_sessions; 12 h lifetime; revoked on logout. No JWT.
- CSRF: double-submit cookie cs_csrf + X-CSRF-Token header on POST/PUT/PATCH/DELETE, plus Origin allow-list check
- Rate limits (in-memory, single instance): sign-up 5 per 10 min per IP; login 20 per min per IP and 10 per 15 min per email
- Lockout: 5 wrong passwords -> 15 min lock (settings LOCKOUT_THRESHOLD / LOCKOUT_MINUTES)
- Audit log: audit_events, SHA-256 hash chain (advisory lock serialises writers), DB trigger blocks UPDATE/DELETE;
  GET /api/v1/admin/audit/verify
- Admin: created only with `python -m app.scripts.create_admin`; admin endpoints answer 404 to everyone else
- Website calls GET /api/v1/auth/session (200 with me or null) to avoid console 401s; /auth/me still answers 401
- Pages are lazy-loaded per route; theme saved in localStorage key cs-theme; logout broadcast to other tabs
- Deployment note for Phase 12: serve the built website from the same origin as the API (cookies are SameSite)

## Phase 1.2 implementation notes
- MFA: TOTP (RFC 6238) in app/core/totp.py, 30 s steps, +-1 step drift, replay blocked via users.mfa_last_step;
  secret encrypted with Fernet (key from SECRET_KEY); 8 recovery codes (10 chars, SHA-256 hashed, single use)
- Login with MFA: password step returns {status: "mfa_required"} and sets cs_mfa cookie (5 min, path /api/v1/auth);
  POST /auth/mfa/verify creates the session; 5 attempts per challenge
- Mandatory MFA for platform admins and anyone in a supervisor organisation: until set up, every route except
  /auth/session, /auth/me, /auth/logout and /auth/mfa/* answers 403; the website redirects to /setup-mfa
- Password reset: /auth/password/forgot (same answer for any email, 5/15 min per IP, 3/h per email), link
  APP_URL/reset-password#token=..., /auth/password/reset revokes every session; /auth/password/change keeps current
- Email: SMTP if SMTP_HOST is set; otherwise development prints emails in the backend terminal; production never logs tokens
- Invitations: team invites (7 days, single use, row-locked on accept, roles limited by inviter: entity_admin ->
  entity roles, lead_examiner -> supervisor roles); link codes CS-XXXX-XXXX (lead examiner creates, entity admin
  redeems, 10 attempts/hour/user) -> supervision_links
- Devices: /auth/sessions list, DELETE one, revoke-others
- CI: .github/workflows/ci.yml (backend tests on PostgreSQL 17 service, pip-audit, frontend lint/build, npm audit,
  gitleaks over full history); Dependabot weekly
- UI: SignalField canvas background (landing hero, auth pages, CTA), live HeroPreview with 3D tilt, glass floating
  header with scroll spy, smooth anchor scrolling, scroll-linked steps, interactive bento demos (findings with undo,
  exact budget optimiser maximising net benefit, tamper-evident chain, online/offline switch, Log Lens), rich footer,
  circular theme reveal (View Transitions API), collapsible sidebar (Ctrl+B, remembered), swipe-to-close drawer,
  user menu, logout confirmation dialog, Ctrl+K command menu, toasts, tooltips (only the first one waits)
- Design styles chosen: minimalism base + bento grid + glass (sparingly) + spatial depth; not neumorphism or maximalism

## Phase 2 implementation notes
- Owner feedback on 1.2 (all addressed in Phase 2): UI felt bland, forms static and the dropdown poor, wanted a
  rotating headline, more premium motion, visible skeletons for a slow backend, README and mentor notes updated
- Schema (migration 0003): datasets (provenance real_security / real_workflow / synthetic), submissions (monthly
  manifest: received / missing / failed_parse), assets (criticality 1-4, active / decommissioned), log_sources,
  coverage_expectations (Expected Monitoring Coverage Registry), log_source_days, analysts (pseudonymous handles),
  escalation_policies, cases, alerts (MITRE tactic + technique), case_events (workflow log), seed_scenarios
  (answer key). CHECK constraints on severities, statuses, counts, periods, closed >= opened
- Row-level security: ENABLE + FORCE on all 12 tables; policy organisation_id = ANY(cs_visible_org_ids()), which reads
  the transaction-local setting cs.org_ids; app/db/scoping.py re-applies it at the start of every transaction
  (SQLAlchemy after_begin), so it cannot leak through pooled connections. No bypass switch exists. Superusers
  bypass RLS, so the app must connect as a normal user; CI now creates one. 3 tests prove default-deny, cross-org
  read denial and cross-org write denial
- Access (app/services/access.py): members read their organisation; supervisor members read linked entities;
  platform admins read no SOC records (only the answer-key summary); anything else 404
- Seed simulator (app/seed/simulator.py, loader.py, scripts/seed_demo.py): deterministic (seeded RNG, seeded UUIDs);
  profiles strong / typical / weak; plants missed_escalation, late_triage, bulk_closure, templated_note,
  mis_disposition, silent_log_source, unmonitored_asset, missing_export, failed_export, and the decoy
  decommissioned_silence (should_flag false). A missing case-events export really removes that month's events
- Demo workspace: "Demo Sectoral Supervisor" + 6 fictional entities (Kaveri Cooperative Bank weak, Deccan Grid
  typical, Nilgiri Telecom strong, Sahyadri Payments typical, Narmada Power Distribution weak, Godavari Metro Rail
  strong), 90 days, about 96,000 rows, built in about 10 to 15 s. Demo accounts lead.examiner@ and ciso@
  demo.cyberspectra.local: no usable password, one-click POST /auth/demo, read-only for every route (deps.py), MFA
  exempt, no reset emails. Admin page shows the answer key and rebuilds the demo
- Records API: /organisations/{id}/overview, cases (filters severity, status, disposition, escalated, flag =
  missed_escalation / late_triage / no_triage, search, sort, limit <= 100), cases/{case_id} (timeline, alerts,
  policy), alerts, coverage, submissions, datasets, datasets/sample (entity admin or data steward, once per
  workspace, advisory lock), DELETE datasets/{id} (entity admin), /portfolio (supervisor)
- Raw indicators (not findings): escalations skipped, late triage, closed without triage, silent and never-connected
  expected sources, closure bursts (8+ closures by one analyst in 10 minutes), identical-note share, missing or
  unreadable exports. Case flags use exactly the same definitions (tested)
- UI/UX: new form kit (focus ring, icons, valid ticks, animated errors, Caps Lock warning, password strength with
  checklist, custom searchable dropdown with full keyboard support, choice cards, segmented control, 6-box code
  input with paste and auto-submit, button spinner then tick), 3-step sign-up with direction-aware slides and
  review/edit, rotating landing headline (8 lines, word-by-word blur entrance, pause on hover, clickable progress
  segments, no layout jump), live demo section, route progress bar, page entrance motion, count-up KPIs, stacked
  alert chart with hover breakdown, sparklines, case drawer with animated timeline (swipe to close on touch),
  coverage day strips, supervisor table that re-sorts with motion, skeletons shaped like the content on every
  data view, DEV_LATENCY_MS to see them
- Charts: severity is a one-hue sequential ramp (--sev-1..4, light low to dark critical; dark mode dim to bright);
  legends always shown; signal colour reserved for gaps
- Design styles in use: minimalism base, bento grid (KPI tiles and dashboard panels), glass (floating header and auth panels;
  data panels stay solid for legibility), spatial depth (hero tilt, drawer, layered panels)

## Phase 3 implementation notes
- Owner feedback after Phase 2 (2026-12-08): unsure how to use the app and what it demonstrates (answered with
  docs/USER_GUIDE.md and a Claude doc with the same guide); tiles on every home page should open their section;
  wider toasts; logout dialog makeover; idle timeout with warning; reactbits.dev as inspiration; worried it feels
  like a complaint tracker; asked why not use a general AI; asked about branch protection; asked the role hierarchy
- Upload pipeline (app/ingest/): files.py (streamed save with size limit, random stored names, content sniffing,
  refuses executables/archives/PDF/Office/images/binary/XML, converts UTF-16 and Windows-1252 to UTF-8),
  engine.py (DuckDB 2.0.1 sandboxed: allowed_directories = the organisation's upload folder, external access off,
  extension autoload/install off, configuration locked; temp files inside the upload area; profile = rows, columns,
  types, empties, distinct, top values, min/max, formula-like cells, exact copies, malformed CSV lines),
  schema.py (standard SOC schema for 5 export kinds with synonyms; converters for dates (ISO, day-first, epoch s/ms,
  no future, not before 2000), severity (words, P1-P5, 1-4, 0-10, 0-100; a column named priority reads 1 as
  critical), criticality (words, tiers), disposition, status, workflow action, source type; email and IPv4
  redaction), mapping.py (column suggestions by name and by whether values convert; export-kind guess; mapping
  checks), importer.py (background task, one transaction per import, one dataset per import, progress via a
  separate session, duplicates skipped by ID or by (source, day) / (case, time, action), analyst pseudonyms
  HMAC(SECRET_KEY, org, name) -> A-XXXX, alerts keep case_ref and are linked when cases arrive, case times filled
  from the event log, inventory upserts assets and fills the coverage registry from an "expected sources" column)
- API: GET /upload-schema; /organisations/{id}/uploads (list, POST multipart with optional Idempotency-Key, GET one,
  POST preview, POST import (202, row-locked), DELETE (removes file and the dataset it created)). Only entity admin
  or data steward of that entity may upload; others 403/404; demo read-only. Rate limit 30 uploads/hour/org.
  Interrupted imports become 'failed' after 15 minutes
- Migration 0004: uploads table (RLS forced), alerts.case_ref, analysts.tier/shift nullable (unknown stays unknown)
- Manifest: months combine every dataset; an inventory covers later months until a newer one arrives; inventory
  uploads do not stretch the overview window
- Idle timeout: server revokes a session idle for SESSION_IDLE_MINUTES (default 15; last_seen refreshed every 30 s
  of use); GET /auth/heartbeat; /auth/session returns idle_timeout_minutes. Website IdleGuard: activity in any tab
  (BroadcastChannel + localStorage) resets it, heartbeat at most once a minute while active, warning dialog with a
  countdown ring 2 minutes before, logout with a toast. Any 401 clears the session in the website
- UI: Submissions page (sample strip, marching-ants dropzone with real upload progress via XMLHttpRequest, history),
  upload workbench (Check, Map with live debounced preview and match labels, Import with progress ring, results,
  problems table, remove), clickable dashboard tiles with a spotlight border, admin summary tiles, toasts 460 px with
  countdown bar, pause on hover and swipe to dismiss, logout dialog with account card, facts and "log out my other
  devices", dialogs now nearly solid
- Sample exports (frontend/public/samples, from app/scripts/make_samples.py): assets.csv (semicolons, tiers),
  cases.json (ticket-system style, priority 1-4, an email and an IP planted in a note), case_events.jsonl (epoch
  seconds), alerts.csv (day-first dates, mixed severity labels, 3 copies, 2 bad dates, 1 empty severity, one '=' cell),
  log_source_health.parquet
- New docs: docs/USER_GUIDE.md (purpose, why not a general AI, role hierarchy, status, 10-minute demo, journeys,
  what to look for); the same guide as a Claude doc: https://claude.ai/artifact/5WiohuAzprBArMF5iznB1e
- frontend/src/App.tsx removed by the owner in Phase 3 (git rm)

## Seminar (Dec 2026)
- Abstract seminar deck (16 slides, owner's final copy), Word document and speaking scripts done 2026-12-15
- Deck checked against SIH26157 and SIH26105: core matches. Points to answer verbally (in the scripts' question bank):
  offline/air-gapped vs Render demo; raw logs only in Log Lens; periodic vs continuous risk; framework mapping to add
  NIST CSF, CIS, RBI CSF, SEBI CSCRF in Phase 10; validation against manual review; sample prioritisation in Phase 7
- Literature survey: 15 papers, 4 IEEE (Access, TIFS, S&P, Cyber Security conf.)

## Phase 4 implementation notes
- Log Lens (backend app/lens/, routes app/api/routes/lens.py, migration 0005 table lens_datasets with RLS FORCE):
  - Accepts everything Submissions does plus raw text logs: Apache/Nginx access, RFC 5424 and BSD syslog (priority
    decoded), CEF (escaped pipes, values with spaces), Zeek TSV (#fields), key=value, plain lines (time and level
    picked out); JSON wrapped in an object ({"Records": [...]}) is unwrapped; nested JSON flattened to 4 levels.
    XML, Office files, archives and programs are still refused
  - Columns stored as c0..cN (original names only as labels); terminal escape codes and control characters removed;
    values cut at 2,000 characters; 200 columns and 500,000 rows at most; 25 files per organisation; 30 an hour
  - Kinds from values (time incl. day-first, epoch and Apache formats; number; IP; category; free text; identifier);
    meanings from a scored name match per role (strong beats weak; generic names like host.name use the parent);
    parser formats map known fields directly. Date-only columns get day buckets and no hour grid
  - Typed Parquet copy built in a background task; DuckDB sandbox as in Phase 3, TimeZone UTC
  - Dashboard API: structured filters (values include/exclude, number ranges, time range, text search) validated
    against the profile and bound as parameters; each panel counted without its own filter (cross-filtering);
    timeline split by severity or outcome with series fixed from the whole file (colours follow values); viewer
    time zone offset (tz minutes) shifts what is shown, never what is filtered
  - Insights are rules, not AI: busiest period (3x the median), longest silence measured between consecutive
    events (30 min and 60x the median gap), one value over 25% of source address/user/host, failure-type outcome
    share over 5%, rows without a readable time
  - Private to the entity's members (a linked supervisor gets 404); viewing for every member, adding/removing/sending
    for entity admin and data steward; demo read-only; a CSV/JSON/Parquet file can be sent to Submissions (same
    register() path as a normal upload); raw logs cannot
  - Demo: seed_demo builds four Log Lens files for the demo CISO from the demo pack
- Frontend: pages/LogLens.tsx (list, explorer with sticky filter bar, chips, insights, timeline with drag-to-zoom,
  ranked values with include/hide, histograms, hour grid, virtualised rows table with infinite loading and a row
  dialog, columns dialog, quality notes, local/UTC switch, filters in the URL); components/Dropzone.tsx shared with
  Submissions; RollingNumber and HoldButton modelled on reactbits.dev Counter and HoldButton (written from scratch,
  no glow or wave; React Bits licence is MIT + Commons Clause); series colours validated with the dataviz checker
- Coverage tiles are buttons that filter the list (?show=silent etc.), with a ring, a hint, and faded other sources
- Demo dataset pack (demo/datasets, app/scripts/make_demo_pack.py): five November exports in five tool styles
  (TSV CMDB, ServiceNow CSV, SOAR JSON, Sentinel JSON lines, Parquet collector health), nine log formats with one
  planted incident, four files that must be refused or behave differently. Documentation IP ranges only
- Submissions: ticket-style priorities ("1 - Critical", "P2 - High"), more Sentinel/Splunk column synonyms, more
  workflow action words ("Investigation started", "Note added")
- Not changed: .gitleaks.toml (the builder may not edit the secret-scan allowlist); CI scans the demo pack on the PR

## Phase 5 implementation notes
- Owner asked (2026-12-17): start Phase 5, every feature apt, new ideas welcome, no rush
- Detection engine (app/detect/engine.py, ENGINE_VERSION 5.0), rule-based and deterministic. Checks: missed_escalation
  (closed, a rule requires escalation, none in the case row or event log), late_escalation (measured from triage
  start), late_triage (strictest applicable limit; also open cases still waiting past it, measured to the newest
  record, not the wall clock), closed_without_triage, bulk_closure (sliding window per closing analyst, default 8 in
  10 minutes; swept cases are reported inside the burst, not again one by one), note_reuse (normalised notes; share
  judged on closures whose closer is certain; default more than 50% from 20 closures), export_missing
- Three outcomes: potential_gap; submission_incomplete (the case-events export for any month the case spans is
  missing or unreadable, or the closer is only the assignee in such a month: held back with the reason);
  no evidence expected (a rule-by-month cell with nothing to check). Closer = the closing event's analyst, else the
  assignee (uncertain when that month's event log is missing)
- Priority 0-100 = 70% impact (0.5 x severity weight + 0.5 x severity x criticality weights) + 30% urgency (0.5 at the
  limit to 1.0 at 4x; a missing step counts as 4x). High 75+, medium 50-74. Explained on every finding
- Storage (migration 0006): findings (fingerprint = sha256(detector|subject kind|subject id), unique per organisation;
  status open/withdrawn; facts JSON; evidence_hash so unchanged evidence is not rewritten), finding_evidence (snapshot
  of each record: subject case, events, alerts, the rule, the expected missing step), detection_runs (trigger, status,
  as_of, summary with counts and the rule-by-month matrix), policy_changes, workflow_standards. RLS forced on all.
  escalation_policies gains requires_escalation, is_active, origin, version, updated_at/by; dataset_id nullable
  (an edited rule detaches from its dataset). pg_trgm added for typo-tolerant search (optional)
- Runs: after import (same background task, after commit), upload removal, sample data, dataset deletion, rule change,
  demo seeding (in the same transaction), or on request (entity admin, data steward, lead examiner, examiner;
  12 per hour; 409 while running). Advisory lock per organisation. Stale running runs (15 min) show as failed
- Policy register (app/detect/policies.py, routes/policies.py): CyberSPECTRA baseline B-1 (high+ on high-criticality
  assets: triage 30 min, escalate within 60 min of triage) and B-2 (critical: triage 15 min). No stored rules =
  baseline. Entity admin only: adopt baseline, add (max 20), change, stop checking, check again, workflow standards;
  version check (409 with current values), audit log + policy_changes with weaker_than_baseline. weaker_than_baseline()
  compares every severity x criticality cell with the baseline and writes plain sentences
- Simulator: the escalation limit now comes from the rule that requires escalation (was the triage rule's 120 min,
  which produced escalations up to 96 min after triage); the critical-triage rule no longer requires escalation.
  Random sequence unchanged. frontend/public/samples were generated earlier and keep escalations up to 96 min, so
  importing them shows late escalations (kept on purpose as a demonstration)
- API: /organisations/{id}/findings (filters detector, state, band, period, q, status, sort; paged), /findings/summary,
  /findings/{id}, /findings/export.csv (formula-safe, BOM, 20/hour), /detection/run, /supervision/summary,
  /supervision/findings, /policies (+ adopt-baseline, create, update, deactivate, reactivate), /workflow-standards,
  /admin/demo/scorecard (aggregates only). Case detail lists its findings; portfolio carries finding counts
- Scoring (app/detect/scoring.py, scripts/evaluate_detectors.py): precision and recall per detector against
  seed_scenarios; held-back targets excluded from both. 15 simulated organisations (docs/evaluation/phase-5.md):
  every scored detector precision 1.000 and recall 1.000, except bulk_closure recall 0.754 (planted sweeps smaller
  than the standard, all found as closed without triage or held back; closure_sweep_any recall 1.000). Caveat: the
  simulator and the checks share definitions; comparison with examiners is phase 12
- Frontend: Findings page (tiles, check chips, list, filters in the URL, CSV, rule-by-month grid with the three
  outcomes, run status with polling), finding page (rule vs records, case timeline with the expected step, burst
  strip, reused-note share, rule checked, priority explanation, sources, fingerprint), Rules page (register, dialog,
  workflow standards, history, weaker warning), Evidence explorer (entity cards, cross-entity queue), supervisor
  entity tabs Findings and Rules, overview Findings panel, portfolio High-priority findings column (default sort),
  case drawer lists its findings, admin scorecard. Helpers moved to lib/findings.ts, lib/useDebounced.ts
- Docs: docs/testing/phase-5.md (53 tests), docs/evaluation/phase-5.md, USER_GUIDE.md updated (checks, outcomes,
  priority, new demo script), README, CONSTRAINTS.md

## Phase plan
| Phase | Version | Scope | Status |
| --- | --- | --- | --- |
| 0 | v0.1 | Foundation: tools, folders, FastAPI health check, PostgreSQL connection, React system check page, Git | Done (owner confirmed 2026-12-04) |
| 1.1 | v0.2.0 | Accounts, sessions, CSRF, rate limits, lockout, roles, admin, audit chain, landing page, themes | Done (owner confirmed 2026-12-04) |
| 1.2 | v0.2.1 | MFA, password reset, invitations, supervisor link codes, device list, CSP, CI (tests, gitleaks, audits), UI makeover | Done (owner confirmed 2026-12-04) |
| 2 | v0.3.0 | SOC records schema, RLS, seed simulator with answer key, demo workspace, dashboards, records browser, coverage view, UI/UX overhaul, branch workflow | Done (owner confirmed 2026-12-08) |
| 3 | v0.4.0 | Universal upload (detection, quality report, mapping, preview, background import), idle timeout, logout makeover, clickable tiles | Done (owner confirmed 2026-12-10) |
| 4 | v0.5.0 | Log Lens auto dashboards, demo dataset pack, clickable coverage tiles | Done (owner confirmed 2026-12-15) |
| 5 | v0.6.0 | Detectors with evidence, three missing-evidence outcomes, policy register, evidence explorer, scorecard | Delivered, awaiting owner test |
| 6 | v0.7 | Negative space, peer benchmarking, anomaly ML | Planned |
| 7 | v0.8 | Human review, audit trail, entity risk ranking | Planned |
| 8 | v0.9 | Risk engine: assets, FAIR Monte Carlo, evidence to rupees | Planned |
| 9 | v0.10 | Budget optimiser, what-if simulator, ROSI | Planned |
| 10 | v0.11 | Framework mapping and PDF reports | Planned |
| 11 | v0.12 | RAG assistant | Planned |
| 12 | v1.0 | Offline package, deployment, full test pass, evaluation experiments | Planned |

## Security constraints checklist
Full register: docs/CONSTRAINTS.md (every item from the owner's constraints file, mapped to a phase or marked N/A).
Already in place from Phase 0:
- [x] Secrets only in `backend/.env`, which Git ignores; `.env.example` holds placeholders
- [x] CORS limited to listed origins (default `http://localhost:5173`)
- [x] Security headers on every response (nosniff, frame deny, no-referrer, COOP, permissions policy; HSTS in production)
- [x] API docs hidden when ENVIRONMENT=production
- [x] Health endpoint never returns connection strings or database errors
- [x] Database connection timeout (3 s) so a dead database cannot hang the API
- [x] Buttons scale to 0.97 when pressed; entrances never start from scale 0; motion respects reduced-motion

## Structure
```
CyberSPECTRA/
  backend/
    app/
      main.py                 FastAPI app, middleware, routers
      core/config.py          settings from .env (APP_MODE, DATABASE_URL, CORS_ORIGINS)
      core/security_headers.py
      db/session.py           SQLAlchemy engine and connection check
      api/routes/health.py    GET /api/health
      models/soc.py           SOC records tables (RLS protected)
      db/scoping.py           row-level security scope per transaction
      seed/                   simulator and loader; scripts/seed_demo.py
      services/access.py, services/records.py, api/routes/records.py, api/routes/demo.py
      ingest/                 upload pipeline (files, engine, schema, mapping, importer); api/routes/uploads.py
    storage/uploads/          uploaded files (ignored by Git)
    tests/                    160 tests (health, auth, access, mfa, passwords and sessions, invitations, records, uploads)
    requirements.txt, requirements-dev.txt, .env.example, pytest.ini
  frontend/
    src/
      main.tsx, App.tsx
      pages/SystemCheck.tsx
      components/CapabilitySpectrum.tsx, SpectrumMark.tsx, StatusPill.tsx
      lib/api.ts, lib/capabilities.ts
      styles/index.css        design tokens
  docs/CONSTRAINTS.md         constraints register
  docs/testing/               test checklists and the Postman collection
  PROJECT_STATE.md, README.md
```

## Known notes
- Bugs found by tests in 1.2: email-name password rule blocked short names (now only for names of 4+ characters);
  MFA setup could show a different secret than stored when called twice (now reuses the pending secret)
- gitleaks could not be downloaded in the builder's environment; it runs in CI on the first push
- Mona Sans draws a slashed zero with tabular numbers, so tabular-nums is not used (decided in Phase 2)
- The coverage page counts silence in the last 30 days; the overview indicator counts the whole period, so the two can differ
- pytest shows one StarletteDeprecationWarning about httpx in the test client. Harmless; tests still pass.

## Test log
| Phase | Test | Result |
| --- | --- | --- |
| 0 | Builder: backend pytest (9) | Pass |
| 0 | Builder: health against real PostgreSQL (connected, unreachable) | Pass |
| 0 | Builder: Postman collection via Newman (11 assertions) | Pass |
| 0 | Builder: frontend lint, typecheck, build, clean npm ci | Pass |
| 0 | Builder: page screenshots, desktop and mobile, all-pass and failure states | Pass |
| 0 | Owner: pytest 9 passed, npm install + dev OK, /api/health 200, pushed to GitHub with tag v0.1.0 | Pass |
| 0 | Owner: remaining checklist items | Pass (owner confirmed 2026-12-04) |
| 1.1 | Builder: pytest 37 tests (auth, CSRF, IDOR, mass assignment, lockout, rate limits, race, audit trigger) | Pass |
| 1.1 | Builder: race test repeated 5 times | Pass |
| 1.1 | Builder: Alembic upgrade, downgrade, upgrade | Pass |
| 1.1 | Builder: Postman via Newman, 19 requests, 33 assertions | Pass |
| 1.1 | Builder: browser end-to-end (sign-up, wrong password, relogin, admin, supervisor, guards), both themes, mobile | Pass |
| 1.1 | Owner: docs/testing/phase-1.1.md | Pass (owner confirmed; asked for a UI makeover, done in 1.2) |
| 1.2 | Builder: pytest 62 tests (MFA incl. RFC vectors and replay, reset, sessions, invitations, link codes, races) | Pass |
| 1.2 | Builder: invitation and sign-up race tests repeated 5 times | Pass |
| 1.2 | Builder: migration 0002 upgrade, downgrade, upgrade | Pass |
| 1.2 | Builder: Postman via Newman, 34 requests, 57 assertions | Pass |
| 1.2 | Builder: pip-audit and npm audit | No known vulnerabilities |
| 1.2 | Builder: browser end-to-end (landing demos, smooth scroll, theme reveal, invite and join, admin TOTP login, mandatory MFA setup, link code, reset), no console errors | Pass |
| 1.2 | Owner: docs/testing/phase-1.2.md (45 tests) | Pass (owner confirmed 2026-12-04) |
| 2 | Builder: pytest 81 tests (RLS default-deny, cross-org read and write, simulator determinism and answer key, demo read-only, IDOR on every records route, admin least privilege, input validation, indicator/flag agreement) | Pass |
| 2 | Builder: migration 0003 upgrade, downgrade, upgrade | Pass |
| 2 | Builder: Postman Phase 2 folder via Newman, 16 requests, 27 assertions | Pass |
| 2 | Builder: pip-audit and npm audit | No known vulnerabilities |
| 2 | Builder: browser end-to-end (landing, demo personas, dashboards, records, case drawer, coverage, supervisor drill-in, 3-step sign-up, sample data, admin code boxes, skeletons with 1.5 s latency), both themes, mobile, no console errors | Pass |
| 2 | Owner: docs/testing/phase-2.md (47 tests + merge steps) | Pass (owner confirmed 2026-12-08; merged via PR #7) |
| 3 | Builder: pytest 104 tests (every sample format end to end, pseudonyms and redaction, late case linking, no double import, removal, preview problems, 10 kinds of refused file, size limit, hostile file and column names, UTF-16 and cp1252, idempotency, role checks, conversions, idle timeout) | Pass |
| 3 | Builder: migration 0004 upgrade, downgrade, upgrade | Pass |
| 3 | Builder: Postman Phase 3 folder via Newman, 14 requests, 18 assertions | Pass |
| 3 | Builder: pip-audit and npm audit | No known vulnerabilities |
| 3 | Builder: browser end-to-end (sign-up, five sample uploads through Check, Map, Import; overview from uploads; tile click; logout dialog; idle warning in real time with a 3-minute limit and automatic logout), no console errors | Pass |
| 3 | Owner: docs/testing/phase-3.md (39 tests + merge steps) | Pass (owner confirmed 2026-12-10) |
| 4 | Builder: pytest 142 tests (nine log formats end to end, wrapped and nested JSON, UTC conversion, cross-filtering, exclusion, time/text/number filters, planted silence and beacon insights, date-only files, paging, bad and injected filters, refused files, hostile content, send to Submissions, removal of both stored copies, privacy from supervisors, roles, demo read-only, file limit, time zones; demo pack imports with suggested mappings only) | Pass |
| 4 | Builder: migration 0005 upgrade, downgrade, upgrade | Pass |
| 4 | Builder: Postman Phase 4 folder via Newman, 14 requests, 17 assertions | Pass |
| 4 | Builder: browser end-to-end (demo CISO files, insights, zoom into silence, value filter, drag zoom, search, row and column dialogs, dark mode, coverage tiles, phone width), no console errors | Pass |
| 4 | Owner: docs/testing/phase-4.md (46 tests + merge steps) | Pass (owner confirmed 2026-12-15) |
| 5 | Builder: pytest 160 tests (each rule at its limit, evidence and expected step, sliding-window bursts across bucket edges, note share threshold and normalisation, held back until the export arrives then reported, no evidence expected, idempotent reruns and withdrawals, weaker-than-baseline, answer-key score, access for members, supervisors, admins, roles, CSV formula safety, rule register versioning and validation, import triggers the checks, typo search) | Pass |
| 5 | Builder: migration 0006 upgrade, downgrade, upgrade | Pass |
| 5 | Builder: detector evaluation, 15 simulated organisations | Pass (see docs/evaluation/phase-5.md) |
| 5 | Builder: Postman Phase 5 folder via Newman, 29 requests, 45 assertions; whole collection 0 failures | Pass |
| 5 | Builder: browser walk-through (demo entity and supervisor: overview, findings, grid, every finding type, held back, case drawer, rules, explorer, entity tabs), light and dark, 390 px, no console errors | Pass |
| 5 | Owner: docs/testing/phase-5.md (53 tests + merge steps) | Pending |
