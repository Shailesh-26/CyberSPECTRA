# Phase 5 test checklist (v0.6.0): findings with evidence, rules, evidence explorer

Mark each test Pass or Fail. Merge and tag only when every test passes.

## Setup (once)

Phase 4 must be merged into `main` and tagged first (it is still only on the `phase-4` branch on GitHub). On GitHub:
Pull requests, New pull request, base `main`, compare `phase-4`, Create, wait for the checks, Merge, Confirm. Then:

| Step | Command or action |
| --- | --- |
| Tag Phase 4 | `git checkout main`, `git pull`, `git tag v0.5.0`, `git push origin v0.5.0` |
| New branch | `git checkout -b phase-5` |
| Files | Extract the zip and replace into the CyberSPECTRA folder |
| Tidy two copied files | `git rm "docs/CONSTRAINTS (1).md" "docs/PROJECT_STATE (1).md"` (Windows made these when files were copied twice; the real ones are `docs/CONSTRAINTS.md` and `PROJECT_STATE.md`, both in the zip) |
| Backend | In `backend`, venv active: `pip install -r requirements-dev.txt` (nothing new), then `alembic upgrade head` (adds migration 0006: findings, evidence, runs, rules history) |
| Rebuild the demo | `python -m app.scripts.seed_demo` (now also runs every check; takes about 30 s) |
| Frontend | In `frontend`: `npm install`, then `npm run dev` |

## A. Automated

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 1 | Backend tests | `pytest` | `160 passed` (about 2 to 3 minutes) | |
| 2 | Audits | `pip-audit -r requirements.txt`; in `frontend`: `npm audit` | No known vulnerabilities | |
| 3 | Frontend quality | `npm run lint`, `npm run build` | No errors, no warnings | |
| 4 | Postman | Import the collection again (Replace). Run the Phase 5 folder | 29 requests (three of them repeat while the checks run in the background), 45 checks pass | |
| 5 | Same from the command line (optional) | From the CyberSPECTRA folder: `npx newman run docs/testing/CyberSPECTRA.postman_collection.json --folder "Phase 5" --working-dir .` | 0 failures. Running every folder several times within 10 minutes trips the sign-up limit (5 per 10 minutes, on purpose): restart the backend to reset it | |
| 6 | Migration round trip | `alembic downgrade 0005`, then `alembic upgrade head`, then rebuild the demo | No errors | |
| 7 | Detector evaluation | In `backend`: `python -m app.scripts.evaluate_detectors` (about 40 s; changes nothing in the database) | A table where every precision is 1.000 and recall is 1.000, except bulk_closure recall (small simulated sweeps are not bursts) and n/a rows; the closure_sweep_any row shows recall 1.000 | |

## B. Supervisor (Explore the demo, Supervisor)

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 8 | Overview ranks by findings | Overview | A new first column "High-priority findings"; sorted by it, Narmada Power Distribution and Kaveri Cooperative Bank are among the top three (the weak entities); the strong ones (Nilgiri Telecom, Godavari Metro Rail) are at the bottom | |
| 9 | Evidence explorer | Sidebar, Evidence explorer | Six entity cards (high priority, gaps, held back, last checked) and a list of findings from every entity, highest priority first, each naming its entity | |
| 10 | Filter by entity | Click the Kaveri card | The card gets a ring and the list shows only Kaveri; click again to undo | |
| 11 | Filters | Outcome Held back, then Check Missed escalation, then Priority High | The list narrows each time; Clear filters resets it | |
| 12 | Open a finding | Click any finding | The entity page opens on that finding (tabs at the top: Overview, Findings, Records, Coverage, Rules) | |
| 13 | Entity tabs | Click Findings, then Rules | Findings: the same view the entity sees. Rules: read-only, no edit buttons | |

## C. Entity (Explore the demo, Entity CISO)

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 14 | Overview panel | Overview | A Findings panel on top: high priority, potential gaps, held back, the top checks as chips, "Checked ... when the demo was built" | |
| 15 | Findings page | Sidebar, Findings | Three tiles (Potential gaps, Held back, Withdrawn 0), chips for the seven checks with counts, a list sorted by priority | |
| 16 | Tiles and chips | Click Held back, then click it again; click the Late triage chip | The list filters and the address bar changes; clicking again removes the filter | |
| 17 | Search | Type a case number from the list, for example `CS-00`, then `A-` | Matching findings only; analyst names find bursts and reused notes | |
| 18 | Missed escalation | Open a "closed without escalation" finding that is not held back | "What the rule requires" next to "What the records show" (orange); the timeline has a dashed red step "Escalation expected here, none on record" with its due time; The rule checked, Why this priority, Where the records came from | |
| 19 | Open the case | On that finding press Open the case record | The case drawer opens with an orange box "A finding names this case" linking back | |
| 20 | Late triage | Open a "triaged late" finding | The Triage started step is highlighted with the delay and the limit in red | |
| 21 | Bulk closure | Click the Bulk closure chip, open one | A strip of dots squeezed into minutes, counts without triage and with the same note, and the case table (case numbers open the case) | |
| 22 | Reused note | Click the Reused closure note chip, open it | The note in a quote, a bar with the share, and the cases with that note | |
| 23 | Held back | Click the Held back tile, open one | A hatched banner "Held back, not called a gap" naming the missing November case-events export, and a Go to Submissions link | |
| 24 | Export missing | Click the Export missing chip, open it | Says the case-events export for that month never arrived and what it is needed for | |
| 25 | By rule and month | Back on Findings, press By rule and month | Rows for each rule, the workflow standards and the five exports; one column per month; orange cells "N of M", a hatched November for escalation (and the Missing case events cell), grey "clear" cells; the legend explains each | |
| 26 | Cell to list | Click an orange cell | The list opens filtered to that check and month | |
| 27 | CSV | Press Export as CSV | A file `findings-kaveri-cooperative-bank-<date>.csv` opens in Excel with the same findings | |
| 28 | No run button in the demo | Look next to "Checked ..." | No Run checks again button (the demo is read-only) | |

## D. The three outcomes, step by step (sign up a fresh entity)

Upload the five files in `demo/datasets/1-submissions` one at a time on Submissions (Map, Synthetic, Import) and look
at Findings after each. The numbers are exact: these files never change.

| # | Test | After uploading | Expected on Findings | Result |
| --- | --- | --- | --- | --- |
| 29 | Rules | Before any upload, open Rules | "No rules are set, so cases are checked against the CyberSPECTRA baseline", two baseline rules | |
| 30 | Inventory only | `asset_register.tsv` | 4 held back, all Export missing (no cases, events, alerts or log health for November yet) | |
| 31 | Cases, no event log | `servicenow_incidents.csv` | 0 potential gaps. Held back: 138 missed escalations, 234 closed without triage, 6 late triage, 2 bulk closures, 3 exports missing. Open one: it explains the case-events export is missing | |
| 32 | The event log arrives | `soar_case_history.json` | Potential gaps: 34 missed escalations, 11 late escalations, 29 late triage, 2 bulk closures (44 high, 31 medium, 1 low). Withdrawn: 350 (the event log shows those steps did happen). Same finding numbers kept, now no longer held | |
| 33 | Alerts | `sentinel_alerts.jsonl` | Gaps unchanged; Export missing down to 1 (log source health) | |
| 34 | Last export | `collector_health.parquet` | No Export missing left; the By rule and month view shows every export Received | |
| 35 | Run checks again | Press Run checks again | "Checking the records now", then "Checked just now on request"; numbers unchanged | |
| 36 | Remove an upload (do this last, after section E) | Submissions, open `soar_case_history.json`, Remove this upload | The 34 missed escalations and 2 bulk closures go back to held back, and Export missing (case events) returns. Late triage and late escalation stay: their times were copied onto the cases when the event log was imported | |

## E. Rules (same fresh entity)

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 37 | Start from the baseline | Rules, Start from the baseline | Two rules with Change and Stop checking buttons; the history shows the change by your name | |
| 38 | Validation | Add a rule: leave the name empty; then tick escalation and clear its minutes; then type 2000 in triage minutes | A clear message each time; nothing saved | |
| 39 | Add a rule | Add "Crown jewels are triaged within 10 minutes": medium and above, crown jewels only, 10 minutes, no escalation | Added; the checks run; late triage goes from 29 to 66 | |
| 40 | Weaker than baseline | Stop checking "High and critical cases on high-criticality assets are escalated to tier 2" | Missed escalations drop to 0 and move to Withdrawn; a red box lists how the rules ask less than the baseline; the history entry is marked "Weaker than baseline after this" | |
| 41 | Supervisors see it | Link this entity to a supervisor (Tour 4 of the first-time tour), open it as the lead examiner | Evidence explorer card says "Weaker rules"; the entity's Rules tab shows the same box and history | |
| 42 | Undo | Check the rule again | The same missed escalation findings come back (open again, not new copies) | |
| 43 | Two tabs | Open Rules in two tabs. Change a rule in tab 1. In tab 2, change the same rule | Tab 2 says someone else changed it and shows the current values; nothing is overwritten | |
| 44 | Workflow standards | Set closures by one analyst to 4, save; then 20, save; then back to 8 | At 4: saved, not marked weaker (stricter), still 2 bursts (each just widens). At 20: marked "Weaker than baseline after this"; bulk closures drop to 0 and their 22 cases appear as Closed without triage instead. At 8: back to 2 bursts | |

## F. Access and safety

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 45 | Data steward | Invite a data steward, log in as them | Can see Findings and Rules and press Run checks again; Rules has no edit buttons | |
| 46 | Executive viewer | Invite an executive viewer, log in | Can read Findings and Rules; no Run checks again, no edits | |
| 47 | Another organisation | As the fresh entity, paste a demo finding address `/app/supervisor/entities/<id>/findings/<id>` or call `/api/v1/organisations/<demo org id>/findings` | Not found; nothing from another organisation | |
| 48 | Admin scorecard | Log in as the platform admin, Demo workspace | A Detector scorecard table under the answer key, precision and recall per check, none in red (all at or above 0.85) | |
| 49 | Admin sees no findings | As the admin, call `/api/v1/organisations/<a demo entity id>/findings` | Not found: admins see only aggregate scores | |
| 50 | Formula in an export | Upload a cases CSV whose case ID is `=1+1` with a critical, high-criticality, unescalated closed case; export findings as CSV and open in Excel | The cell shows `'=1+1` as text; Excel runs nothing | |

## G. Looks

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 51 | Dark mode | Toggle the theme on Findings and a finding page | Readable; high priority and gaps use the red signal colour; held back stays hatched | |
| 52 | Phone width | Dev tools, 390 px wide | Tiles and cards stack; By rule and month scrolls sideways; nothing overflows | |
| 53 | Reduced motion | Turn on reduced motion in your OS | No broken layout; bars appear without growing | |

## Merge

1. `git add -A`
2. `git commit -m "Phase 5 (v0.6.0): findings with evidence, rules register, evidence explorer"`
3. `git push -u origin phase-5`
4. On GitHub open the pull request, wait for the checks, then Merge pull request, Confirm merge.
5. Back on your computer: `git checkout main`, `git pull`, `git tag v0.6.0`, `git push origin v0.6.0`
6. Optional tidy-up: `git branch -d phase-4 phase-5`
