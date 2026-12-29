# CyberSPECTRA

**AI-Integrated SOC Supervisory Analytics and Cyber Risk Optimization System**

Cyber + SPECTRA: **S**upervisory **P**latform for **E**vidence-based **C**yber **T**hreat and **R**isk **A**nalytics.

A major project (B.Tech, 4th year) built on two Smart India Hackathon 2026 problem statements:

- **SIH 26157** Supervisory Analytics Tool for SOC Assessment (NCIIPC)
- **SIH 26105** AI-Powered Continuous Cyber Risk Quantification and Investment Optimization (AICTE)

CyberSPECTRA reads a SOC's own alert and case records, finds where operations fall short (execution gaps and
missing evidence), lets a human examiner confirm the findings, and turns confirmed weaknesses into a rupee
range of financial exposure with budget-aware recommendations.

## Status

Version **0.6.0**, Phase 5: findings with evidence. CyberSPECTRA now checks every organisation's records against
its own escalation and triage rules and workflow standards, and keeps each result as a finding with the records
behind it: missed and late escalations, late triage, cases closed without triage, closure bursts, reused closure
notes and missing exports. When the export that would hold the evidence is missing, a finding is held back as
"submission incomplete" instead of being called a gap. Supervisors get an evidence explorer across every linked
entity, highest priority first. Each detector is scored against the simulator's answer key (precision and recall
1.000 on 15 simulated organisations; see `docs/evaluation/phase-5.md`).
See [PROJECT_STATE.md](PROJECT_STATE.md) for what is built and tested, and
**[docs/USER_GUIDE.md](docs/USER_GUIDE.md) for how to use it and a demo script**.

## What you can do in v0.6.0

- **Try it without an account:** the Live demo section on the home page (or the login page) opens a read-only
  workspace as a supervisor or as a bank's CISO. Six fictional entities, 90 days of simulated records each, with
  their findings ready.
- **Entity workspace:** sign up in three steps, fill the workspace with labelled synthetic records or submit your
  own exports, see the dashboard, browse every alert and case, and see which critical assets' log sources went
  silent or were never connected.
- **Findings (new):** every gap between the records and the rules, with priority, plain-language explanation, the
  rule checked, the case timeline with the missing step marked, closure bursts and reused notes, and where the
  records came from. A rule-by-month view shows the three outcomes: potential gap, submission incomplete, no
  evidence expected. Export to CSV.
- **Rules (new):** the escalation and triage rules and workflow standards the checks use. The entity admin edits
  them; every change is versioned, kept in a history supervisors can read, and flagged when the rules become weaker
  than the CyberSPECTRA baseline. Changing a rule runs the checks again.
- **Submit exports:** Submissions page; five sample files are offered for trying it. Importing a file runs the
  checks. Each upload can be removed with every record it imported.
- **Explore any log file:** Log Lens page; four demo logs are ready in the demo CISO's workspace, and nine more
  formats are in `demo/datasets/2-log-lens`.
- **Supervisor workspace:** an evidence explorer across every linked entity, entities ranked by high-priority
  findings, and each entity's findings, records, coverage and rules.
- **Platform admin:** create supervisor workspaces, read the audit chain, see the simulator's answer key with the
  detector scorecard, and rebuild the demo.

Every number shown next to data says where the data came from: **real security**, **real workflow** or
**synthetic**.

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, Vite, TypeScript, Tailwind CSS v4, lucide icons, Mona Sans (bundled) |
| Backend | Python, FastAPI, SQLAlchemy, Pydantic |
| Database | PostgreSQL (pgvector added in the RAG phase), DuckDB for large log files |
| Testing | pytest, Postman, ESLint, TypeScript |
| Deployment | Render (planned) and a local offline package |

## Run it locally (Windows, PowerShell)

Requirements: Python 3.12 or newer, Node.js 20.19+ or 22.12+, PostgreSQL (17 or newer), Git.

First time only (backend):

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
copy .env.example .env          # then edit .env: database passwords and SECRET_KEY
alembic upgrade head            # creates the tables
python -m app.scripts.create_admin   # creates the platform admin (no default accounts exist)
python -m app.scripts.seed_demo      # builds the demo workspace (about 15 seconds)
```

The database user in `DATABASE_URL` must **not** be a PostgreSQL superuser: superusers bypass row-level
security. Check in pgAdmin with `SELECT rolsuper FROM pg_roles WHERE rolname = 'cyberspectra';` (must be false).

Every time (two terminals):

```powershell
# terminal 1
cd backend
.\.venv\Scripts\Activate.ps1
uvicorn app.main:app --reload --reload-include .env

# terminal 2
cd frontend
npm run dev
```

Saving a backend file (or .env) restarts the API automatically; saving a frontend file updates the browser instantly.

Open http://localhost:5173. API docs: http://localhost:8000/api/docs. System status: http://localhost:5173/system

Continuous integration: every push to GitHub runs the backend tests, frontend lint and build, dependency audits
and a gitleaks secret scan (`.github/workflows/ci.yml`).

Tests: `pytest` (backend, needs TEST_DATABASE_URL), `npm run lint` and `npm run build` (frontend),
Postman collection and per-phase checklists in `docs/testing/`.

Useful settings in `backend/.env`: `DEMO_ENABLED` (one-click demo on or off), `DEV_LATENCY_MS` (development only:
slow data requests down to see the loading skeletons), `SESSION_IDLE_MINUTES` (default 15), `UPLOAD_DIR`,
`UPLOAD_MAX_MB` (default 50), `UPLOAD_MAX_ROWS` (default 500,000).

## Uploads

Files are stored under `backend/storage/uploads/<organisation>/` with random names (ignored by Git) and read with
DuckDB, locked down to that folder with no network or extensions. Regenerate the sample files with
`python -m app.scripts.make_samples`.

## Log Lens

Each file is read once into a typed Parquet copy next to the original (same folder, random names). Column kinds
(time, number, IP address, category, free text, identifier) come from the values; meanings (time, severity,
outcome, event type, source and destination address, user, host, port, bytes, message) from the name and kind
together. Filters are sent as structured data and checked against the file's own columns; values are never part of
the SQL. Insights are fixed rules over the counts, not AI. Times are stored in UTC and shown in the viewer's zone.

## Findings and detectors

`app/detect/` holds the checks (rule-based and deterministic: the same records and rules always give the same
findings). They run after every import, removal, sample dataset, rule change, demo rebuild, or on request.
A finding's fingerprint (check + what it is about) keeps it the same finding across runs; findings no longer found
are withdrawn, not deleted. Score the checks on fresh simulated organisations (everything is rolled back after):

```powershell
python -m app.scripts.evaluate_detectors --seeds 11 22 33 44 55
```

## Demo dataset pack

`demo/datasets` holds fictional exports and logs for presentations; see its README. Rebuild it with
`python -m app.scripts.make_demo_pack`.

## Seed simulator

`python -m app.scripts.seed_demo [--seed 2026] [--days 90] [--end YYYY-MM-DD]`

Same seed and end date always give the same records. For each entity it generates assets (some retired), log
sources, the expected monitoring coverage registry, daily event counts, pseudonymous analysts on shifts,
escalation policies, alerts with MITRE ATT&CK tactics, cases grouped from alerts, every workflow step, and the
monthly submission manifest. A profile (strong, typical, weak) sets how often it plants known weaknesses
(missed escalations, late triage, backlog closed in a burst with one note, pasted notes, attacks closed as false
positives, silent or never-connected log sources, missing or unreadable exports) and decoys that must not be
flagged. The answer key is stored in `seed_scenarios`, and the detectors are scored against it (admin demo page).

## Branches

From Phase 2 each phase is built on its own branch (`phase-2`, `phase-3`, ...) and merged into `main` through a
pull request once the GitHub checks are green. Tags (`v0.3.0`) mark each finished phase on `main`.

## Team

Sri Shaileswara Rao Sulakay (23EG105B56, team lead), Rachana Reddy Kancharla (23EG105B49), Kavya Buri (23EG105B09).
Guide: Dr. Jhum Swain, Assistant Professor.
