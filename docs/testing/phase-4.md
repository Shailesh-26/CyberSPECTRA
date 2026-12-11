# Phase 4 test checklist (v0.5.0): Log Lens, demo dataset pack, clickable coverage tiles

Mark each test Pass or Fail. Merge and tag only when every test passes.

## Setup (once)

Phase 3 must be merged into `main` first (pull request #8). Then:

| Step | Command or action |
| --- | --- |
| Start from main | `git checkout main`, then `git pull` |
| New branch | `git checkout -b phase-4` |
| Files | Extract the zip and replace into the CyberSPECTRA folder |
| Backend | In `backend`, venv active: `pip install -r requirements-dev.txt` (nothing new, but harmless), then `alembic upgrade head` (adds migration 0005: Log Lens table) |
| Rebuild the demo | `python -m app.scripts.seed_demo` (the demo CISO now also gets four Log Lens files; takes about 30 s) |
| Frontend | In `frontend`: `npm install`, then `npm run dev` |

## A. Automated

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 1 | Backend tests | `pytest` | `142 passed` | |
| 2 | Audits | `pip-audit -r requirements.txt`; in `frontend`: `npm audit` | No known vulnerabilities | |
| 3 | Frontend quality | `npm run lint`, `npm run build` | No errors, no warnings | |
| 4 | Postman | Import the collection again (Replace). Working directory must still be your CyberSPECTRA folder (Settings, General). Run the Phase 4 folder | 14 requests (one repeats while the file is read), 17 checks pass | |
| 5 | Same from the command line (optional) | From the CyberSPECTRA folder: `npx newman run docs/testing/CyberSPECTRA.postman_collection.json --folder "Phase 4" --working-dir .` | 0 failures | |
| 6 | Migration round trip | `alembic downgrade 0004`, then `alembic upgrade head` | No errors | |
| 7 | Demo pack rebuild (optional) | `python -m app.scripts.make_demo_pack` | Lists 18 files under `demo/datasets`; `git status` shows no changes (same files every time) | |

## B. Demo dataset pack in Submissions (sign up a fresh entity)

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 8 | Five tools, no manual mapping | On Submissions upload, in order, from `demo/datasets/1-submissions`: `asset_register.tsv`, `servicenow_incidents.csv`, `soar_case_history.json`, `sentinel_alerts.jsonl`, `collector_health.parquet`. For each: Map, choose Synthetic, Import | Each kind is guessed correctly, every required field already has a column, and every import ends "Imported" with 0 rows skipped as invalid | |
| 9 | ServiceNow priorities | In the Map preview of `servicenow_incidents.csv` | "1 - Critical" shows as Critical, "4 - Planning" as Low | |
| 10 | Overview | Open Overview | About 1,095 alerts and 266 cases for November; missed escalations above zero (the bank is simulated as a weak SOC) | |

## C. Log Lens basics

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 11 | Sidebar | Entity workspace sidebar | "Log Lens" sits under Assets and coverage, without a phase label | |
| 12 | Demo files | Landing page, Explore the demo as the CISO, open Log Lens | Four files ready (web, syslog, Windows events, Zeek); no drop zone; a note says the demo is read-only | |
| 13 | Add a file | In your own workspace, drop `demo/datasets/2-log-lens/web_access.log` | Upload progress, then the file opens; "Reading the file" for a moment, then dashboards | |
| 14 | All nine formats | Add the other eight files in `2-log-lens` | Each is named correctly on its card: Syslog, Common Event Format (CEF), Zeek log, Key=value log, Plain text lines, JSON lines, JSON, Parquet | |
| 15 | Refused files | Try each file in `demo/datasets/3-refused` | The .xlsx, the renamed PDF and the .xml are refused with a clear reason; `meeting_notes.txt` is accepted (and Submissions refuses it) | |
| 16 | Columns | In any file, press Columns | A table of every column with its kind (date and time, IP address, category...) and meaning (Source address, Outcome...) | |

## D. Exploring `web_access.log`

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 17 | Insights | Open the file | Three cards: a spike, "A quiet stretch" from 27 Nov 01:38 to 04:57 (3 h 19 min), and failures (17%) | |
| 18 | Zoom into the silence | Press Zoom in on the quiet stretch | A time chip appears; the timeline shows events, a long empty gap, then events again | |
| 19 | Timeline hover | Clear all, point at bars | A tooltip with the period, counts per status colour and the total | |
| 20 | Drag to zoom | Drag across a few bars | A shaded band while dragging; on release a time chip appears and everything narrows | |
| 21 | Click a value | In the status panel click 401 | Chip "status is 401"; the count rolls down to about 1,957; client_ip now shows 203.0.113.45 first (67%) | |
| 22 | Colours stay put | With 401 selected, look at the timeline legend and bars | 401 keeps the same colour it had before filtering | |
| 23 | Hide a value | Hover the 200 row in status, press the eye icon | Dashed chip "status is not 200"; 200 disappears from the counts | |
| 24 | Remove chips | Press x on a chip, then Clear all | Each filter goes away; Clear all resets to 17,829 | |
| 25 | Search | Type `zgrab` in the search box | After a moment exactly 420 events (the scanner) | |
| 26 | Number range | Clear all, click the tallest bar on the bytes chart | A bytes range chip; rows narrow to that size range | |
| 27 | Busy hours | Point at cells in Busy hours | The line under the grid shows the weekday, hour and count | |
| 28 | Rows | Scroll the Matching rows table to the bottom repeatedly | More rows keep loading; scrolling stays smooth | |
| 29 | Row details | Click a row | A dialog with every field of that row | |
| 30 | Time zone | Switch Local to UTC | The silence now reads 26 Nov 20:08 to 23:27; the counts do not change | |
| 31 | Shareable view | Apply a filter, copy the address bar into a new tab | The same filters open; the Back button removes the last filter | |

## E. The planted incident across files

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 32 | Jump server | `linux_auth_syslog.log` | Insight: 203.0.113.45 accounts for about a third of events; search `Accepted password` shows the login as deploy | |
| 33 | Beacon | `zeek_conn.log` | Insights name 10.20.5.31 and 198.51.100.200; click 4444 in the id.resp_p panel: about 36 connections in every 3 hours, day and night, and the busy-hours grid is evenly filled from Thursday on (a program, not a person) | |
| 34 | Domain controller | `windows_security_events.jsonl` | Spike on 30 Nov around 02:00; click 4720 in event.code: helpdesk_tmp created by svc_backup | |
| 35 | Cloud trail | `cloudtrail.json` | Search `StopLogging`: one event from 203.0.113.45 | |

## F. Actions and access

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 36 | Send to Submissions | Add `demo/datasets/1-submissions/servicenow_incidents.csv` to Log Lens, press Send to Submissions | Toast, then the Submissions workbench opens with kind Cases | |
| 37 | Raw logs stay | Open `web_access.log` | No Send to Submissions button (only tables can become records) | |
| 38 | Hold to remove | Press and hold Hold to remove, let go halfway; then hold until full | Letting go early empties the bar and nothing happens; a full hold removes the file and returns to the list | |
| 39 | Supervisor cannot see it | Explore the demo as the lead examiner, open the Kaveri Cooperative Bank entity; then paste `/app/entity/lens` into the address bar | No Log Lens for supervisors; the address shows no entity data | |
| 40 | Hostile content | Make a text file with the line `<img src=x onerror=alert(1)> test` and add it | Shown as plain text in the rows table; no alert box ever appears | |

## G. Clickable coverage tiles

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 41 | Tile click | Assets and coverage, click Went silent | The tile gets a ring, "Showing these", the list shows only those assets with other sources faded, and the address ends `?show=silent` | |
| 42 | Back | Click the same tile again, or Back to gaps | Returns to Assets with gaps | |
| 43 | Other tiles | Click Reporting, Never connected, Asset retired | Each shows matching assets, or "No asset has a source in this state" | |

## H. Looks

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 44 | Dark mode | Toggle the theme on a Log Lens file | Readable; insight cards with problems use the red signal colour; busy-hour cells get brighter when busier | |
| 45 | Phone width | Browser dev tools, 390 px wide | Filter bar, insights and panels stack into one column; nothing overflows | |
| 46 | Reduced motion | Turn on reduced motion in your OS | The counter changes without rolling; no other motion breaks | |

## Merge

1. `git add -A`
2. `git commit -m "Phase 4 (v0.5.0): Log Lens, demo dataset pack, clickable coverage tiles"`
3. `git push -u origin phase-4`
4. On GitHub open the pull request, wait for the three checks, then Merge pull request, Confirm merge.
5. Back on your computer: `git checkout main`, `git pull`, `git tag v0.5.0`, `git push origin v0.5.0`
6. Optional tidy-up: `git branch -d phase-4` (deletes your local copy of the merged branch; GitHub offers a Delete branch button after merging)
