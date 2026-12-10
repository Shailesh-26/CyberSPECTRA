# Phase 3 test checklist (v0.4.0): universal upload, idle timeout, logout makeover, clickable tiles, wider toasts

Mark each test Pass or Fail. Merge and tag only when every test passes.

## Setup (once)

| Step | Command or action |
| --- | --- |
| Branch | `git checkout main`, `git pull`, then `git checkout -b phase-3` |
| Remove the old Phase 0 file | `git rm frontend/src/App.tsx` (it is unused; extracting a zip cannot delete files) |
| Backend packages | backend, venv active: `pip install -r requirements-dev.txt` (adds DuckDB and python-multipart) |
| Migrate | `alembic upgrade head` (adds migration 0004: uploads table) |
| Optional settings | `backend/.env` may set `SESSION_IDLE_MINUTES`, `UPLOAD_MAX_MB`, `UPLOAD_MAX_ROWS` (see `.env.example`) |

## A. Automated

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 1 | Backend tests | `pytest` | `104 passed` | |
| 2 | Audits | `pip-audit -r requirements.txt`; frontend `npm audit` | No known vulnerabilities | |
| 3 | Frontend quality | `npm run lint`, `npm run build` | No errors | |
| 4 | Postman | Import the collection again (Replace). In Postman Settings, set the working directory to your CyberSPECTRA folder (the upload requests read `frontend/public/samples/cases.json`). Run the Phase 3 folder | 14 requests, 18 checks pass | |
| 5 | Same from the command line (optional) | From the CyberSPECTRA folder: `npx newman run docs/testing/CyberSPECTRA.postman_collection.json --folder "Phase 3" --working-dir .` | 0 failures | |
| 6 | Migration round trip | `alembic downgrade 0003`, `alembic upgrade head` | No errors | |

## B. Uploads (sign up a fresh entity first)

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 7 | Page | Sidebar, Submissions | Five-step strip with sample links, a dropzone, an empty uploads list | |
| 8 | Drag over | Drag any file over the dropzone (don't drop) | Border dashes start moving and turn the accent colour; the icon lifts | |
| 9 | Asset inventory | Download and upload `assets.csv` | Opens the upload: CSV, 18 rows; kind "Asset inventory"; semicolons were detected on their own | |
| 10 | Check step | Look at the columns | One card per column with a filled bar and its most common values | |
| 11 | Map step | Map the columns | Every field has a column with a match label; preview shows Crown jewel / High from "Tier 1 / Tier 2" | |
| 12 | Provenance | Try Import this file without choosing a source | Button stays disabled until one of the three cards is chosen | |
| 13 | Import | Choose Synthetic, Import this file | Progress ring, then "Imported" with counts | |
| 14 | Cases (JSON) | Upload `cases.json`, map, import | Severity read from `priority` (1 = Critical); 2 email/IP addresses removed (shown in the notes after import) | |
| 15 | Case events (JSON lines) | Upload `case_events.jsonl` | "When" maps to `sys_updated_on` (epoch seconds) and converts to dates in the preview | |
| 16 | Alerts (CSV) | Upload `alerts.csv`, look at Check | Three warnings: a value starting with "=", 76% empty IncidentId, 3 exact copies | |
| 17 | Problems in preview | Map step of alerts | Detected at: 2 rows unreadable; Severity: 1; the bad cells are red in the preview | |
| 18 | Result | Import alerts | 616 imported, 3 copies skipped, 3 rows skipped (listed with row numbers 7, 42, 62), 147 linked to cases | |
| 19 | Parquet | Upload `log_source_health.parquet` | Recognised as Parquet, imports 810 rows | |
| 20 | Overview from uploads | Overview | Window 1 Nov to 30 Nov, "Synthetic from 5 datasets", median triage about 13 min, 9 escalations skipped | |
| 21 | Manifest | Overview, Submission manifest | November: all five exports received | |
| 22 | Pseudonyms | Records, open a case | Analyst shows like A-3F9C, never a person's name | |
| 23 | Same file twice | Upload `cases.json` again | A note says it was imported before; importing ends "Every row was already imported" | |
| 24 | Remove | Open the alerts upload, Remove this upload, confirm | Back to the list; Records has no alerts any more | |
| 25 | Wrong files | Rename any .exe or .zip or .pdf to .csv and upload; then an empty file | A clear refusal message for each; nothing is stored | |
| 26 | Other tools' files | Export any CSV from Excel (Save as CSV) with a few columns and upload | It is read; you can map what fits or see why it does not | |
| 27 | Viewer cannot upload | Invite an executive viewer, log in as them, open Submissions | Upload list visible; dropzone replaced by a note | |
| 28 | Demo cannot upload | Log in to the demo as CISO, Submissions | Note: the demo is read-only | |

## C. Session and UI changes

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 29 | Clickable tiles | Overview, click each of the four tiles | Alerts tab; cases; late-triage cases; missed-escalation cases | |
| 30 | Spotlight | Move the pointer along a tile's edge | A soft accent ring follows the pointer around the border | |
| 31 | Admin tiles | As platform admin, Workspaces | Three tiles (Workspaces, Demo workspace, Audit chain), each opens its section | |
| 32 | Toasts | Trigger any toast (log in) | Wider, with an icon badge and a bar that empties; hovering pauses it; drag it right to dismiss | |
| 33 | Logout makeover | Click Log out | Account card with your initials, three facts, "Also log out my other devices" | |
| 34 | Log out everywhere | Log in on a second browser too; tick the box; Log out everywhere | The second browser is logged out at its next click | |
| 35 | Idle warning (quick) | Set `SESSION_IDLE_MINUTES=3` in backend/.env (backend restarts), reload, log in, do not touch anything | After 1 minute a "Still there?" dialog with a countdown ring; it turns red under 30 s | |
| 36 | Stay | Click Stay logged in | Dialog closes; you stay | |
| 37 | Timeout | Wait out the countdown | Logged out, back on the login page with a toast saying why | |
| 38 | Other tabs | Two tabs open; keep using one | The idle tab does not warn (activity counts for every tab) | |
| 39 | Reset | Set `SESSION_IDLE_MINUTES=15` again | | |

## D. Branch, pull request, merge

| # | Step | Command |
| --- | --- | --- |
| 40 | Commit | `git add .`, `git status` (no .env, .venv, node_modules, backend/storage), `git commit -m "Phase 3 (v0.4.0): universal upload, idle timeout, logout makeover, clickable tiles"` |
| 41 | Push | `git push -u origin phase-3` |
| 42 | Pull request | Open it on GitHub, wait for the three green checks |
| 43 | Merge and tag | Merge; then `git checkout main`, `git pull`, `git tag v0.4.0`, `git push origin v0.4.0` |
