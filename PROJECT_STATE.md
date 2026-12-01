# PROJECT_STATE - CyberSPECTRA

Last updated: 2026-12-01, Phase 0 delivered (status: AWAITING OWNER TEST). Next phase starts only after the owner confirms.

Working agreement: phase by phase; each phase ships as a zip with a test checklist and Git commands; nothing new is built until the owner says the current phase passed. Planning items (workflow, modules, roles, colour scheme) are agreed before Phase 1.

## Identity
- Name: CyberSPECTRA = Cyber + SPECTRA (Supervisory Platform for Evidence-based Cyber Threat and Risk Analytics)
- Title: AI-Integrated SOC Supervisory Analytics and Cyber Risk Optimization System
- Sources: SIH 2026 problem statements 26157 (SAT-SA, NCIIPC) and 26105 (cyber risk quantification, AICTE)
- Team: Sri Shaileswara Rao Sulakay (lead, builds the code), Rachana Reddy Kancharla, Kavya Buri
- Guide: Dr. Jhum Swain, Assistant Professor
- Timeline: December 2026 to end of March 2027 (review dates tentative); paper target late March / April

## Core idea
Module A (supervisory analytics) finds execution gaps and negative space in SOC alert and case records, with
evidence for every finding and human confirm/reject. Module B (risk quantification) uses confirmed findings to
lower measured control effectiveness inside a FAIR Monte Carlo model, giving a rupee range (P10/P50/P90), then
recommends investments under a budget. The traceable link from evidence to rupees is the research contribution.

## Stack (decided 2026-12-01)
- Frontend: React 19 + Vite 8 + TypeScript 6 + Tailwind v4, lucide-react icons, Mona Sans (bundled, works offline)
- Backend: Python 3.13 + FastAPI + SQLAlchemy 2 + Pydantic settings + psycopg 3
- Database: PostgreSQL 17 (local) ; pgvector in the RAG phase ; DuckDB for large log analytics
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
- Colour scheme: NOT decided. Phase 0 uses placeholder tokens (all in frontend/src/styles/index.css). Owner picks
  from screenshots (A instrument, B control room dark, C regulator green, D ink and crimson) or gives their own
- Capability spectrum visual (eight bands = eight NCIIPC capabilities, dark lines = missing evidence): proposed,
  awaiting owner approval

## Phase plan
| Phase | Version | Scope | Status |
| --- | --- | --- | --- |
| 0 | v0.1 | Foundation: tools, folders, FastAPI health check, PostgreSQL connection, React system check page, Git | Delivered, awaiting owner test |
| 1 | v0.2 | Login, organisations, roles, supervisor and entity workspaces, landing page | Planned (after workflow/roles agreed) |
| 2 | v0.3 | Database schema (Alembic) and seed simulator | Planned |
| 3 | v0.4 | Universal upload: format detection, field mapping, data quality report | Planned |
| 4 | v0.5 | Log Lens auto dashboards | Planned |
| 5 | v0.6 | Execution-gap detectors and evidence explorer | Planned |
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
    tests/test_health.py      9 tests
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
- Mona Sans draws a slashed zero with tabular numbers; review before using tabular-nums
- pytest shows one StarletteDeprecationWarning about httpx in the test client. Harmless; tests still pass.

## Test log
| Phase | Test | Result |
| --- | --- | --- |
| 0 | Builder: backend pytest (9) | Pass |
| 0 | Builder: health against real PostgreSQL (connected, unreachable) | Pass |
| 0 | Builder: Postman collection via Newman (11 assertions) | Pass |
| 0 | Builder: frontend lint, typecheck, build, clean npm ci | Pass |
| 0 | Builder: page screenshots, desktop and mobile, all-pass and failure states | Pass |
| 0 | Owner: full checklist in docs/testing/phase-0.md | Pending |
