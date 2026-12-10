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

Version **0.4.0**, Phase 3: universal upload. Any SOC export (CSV, TSV, JSON, JSON lines, Parquet, any column
names) is recognised from its content, profiled for data quality, mapped onto the standard SOC schema with suggested
column matches and a live preview, and imported in the background, with analyst names pseudonymised and email and IP
addresses removed from notes. Also new: a 15-minute idle timeout with a warning, a redesigned logout, clickable
dashboard tiles and wider toasts. See [PROJECT_STATE.md](PROJECT_STATE.md) for what is built and tested, and
**[docs/USER_GUIDE.md](docs/USER_GUIDE.md) for how to use it and a 10-minute demo script**.

## What you can do in v0.4.0

- **Try it without an account:** the Live demo section on the home page (or the login page) opens a read-only
  workspace as a supervisor or as a bank's CISO. Six fictional entities, 90 days of simulated records each.
- **Entity workspace:** sign up in three steps, fill the workspace with labelled synthetic records, see the
  dashboard (alerts per day, triage times, escalations skipped, dispositions, ATT&CK tactics, raw indicators,
  monthly submission manifest), browse and filter every alert and case, open a case's full timeline, and see
  which critical assets' log sources went silent or were never connected.
- **Submit real exports:** Submissions page; five sample files (one per export kind, in different formats) are
  offered for trying it. Each upload can be removed with every record it imported.
- **Supervisor workspace:** linked entities side by side with raw indicators, then any entity's dashboard,
  records and coverage.
- **Platform admin:** create supervisor workspaces, read the audit chain, see the simulator's answer key and
  rebuild the demo.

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

## Seed simulator

`python -m app.scripts.seed_demo [--seed 2026] [--days 90] [--end YYYY-MM-DD]`

Same seed and end date always give the same records. For each entity it generates assets (some retired), log
sources, the expected monitoring coverage registry, daily event counts, pseudonymous analysts on shifts,
escalation policies, alerts with MITRE ATT&CK tactics, cases grouped from alerts, every workflow step, and the
monthly submission manifest. A profile (strong, typical, weak) sets how often it plants known weaknesses
(missed escalations, late triage, backlog closed in a burst with one note, pasted notes, attacks closed as false
positives, silent or never-connected log sources, missing or unreadable exports) and decoys that must not be
flagged. The answer key is stored in `seed_scenarios` so later detectors can be scored for precision and recall.

## Branches

From Phase 2 each phase is built on its own branch (`phase-2`, `phase-3`, ...) and merged into `main` through a
pull request once the GitHub checks are green. Tags (`v0.3.0`) mark each finished phase on `main`.

## Team

Sri Shaileswara Rao Sulakay (23EG105B56, team lead), Rachana Reddy Kancharla (23EG105B49), Kavya Buri (23EG105B09).
Guide: Dr. Jhum Swain, Assistant Professor.
