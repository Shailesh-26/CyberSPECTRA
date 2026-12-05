# Phase 2 test checklist (v0.3.0): SOC records schema, row-level security, seed simulator, demo, UI/UX overhaul

Mark each test Pass or Fail. Merge and tag only when every test passes.

## Setup (once)

| Step | Command or action |
| --- | --- |
| Branch | `git checkout -b phase-2` (this phase is the first one built on a branch, see section H) |
| Database user is not a superuser | pgAdmin, Query Tool on any database: `SELECT rolname, rolsuper FROM pg_roles WHERE rolname = 'cyberspectra';` must show `false`. If it shows `true`, run `ALTER ROLE cyberspectra NOSUPERUSER;` (superusers silently bypass row-level security) |
| Migrate | backend: `alembic upgrade head` (adds migration 0003) |
| Build the demo | backend: `python -m app.scripts.seed_demo` (about 10 to 20 seconds; prints the row count) |

## A. Automated

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 1 | Backend tests | backend: `pytest` | `81 passed` (no "skipped": if 3 are skipped, your database user is a superuser; fix it as above) | |
| 2 | Dependency audit | backend: `pip-audit -r requirements.txt`; frontend: `npm audit` | No known vulnerabilities | |
| 3 | Frontend quality | frontend: `npm run lint` and `npm run build` | No errors | |
| 4 | Postman | Import the collection again (Replace). Run only the Phase 2 folder | 16 requests, 27 passing checks | |
| 5 | Migration round trip | backend: `alembic downgrade 0002`, then `alembic upgrade head`, then `python -m app.scripts.seed_demo` | No errors; demo works again | |
| 6 | Same seed, same data | Run `python -m app.scripts.seed_demo --seed 7 --end 2026-11-30` twice | Same row count both times | |

## B. Landing page

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 7 | Rotating headline | Open the home page and wait | The headline changes about every 5 seconds, each word lifting in from a blur; the segment under it fills while a line is shown | |
| 8 | Headline control | Hover over the headline; then click the 5th segment | Rotation pauses while hovered; clicking jumps to that line | |
| 9 | No jumping | Watch the paragraph and buttons under the headline while it changes | They never move up or down | |
| 10 | Live demo section | Click Live demo in the header | Glides to two demo cards (Supervisor, Entity CISO) | |

## C. Forms

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 11 | Focus ring | Click into any field on the login page | A soft ring grows around the whole field; its icon turns the accent colour | |
| 12 | Wrong password | Wrong password, Log in | Error slides open, password field shakes and turns red | |
| 13 | Caps Lock | Turn Caps Lock on and type in a password field | "Caps Lock is on" appears beside the label | |
| 14 | Code boxes | Log in as your admin; type the 6 digits | One digit per box, the cursor moves on, underline appears; it logs in by itself after the last digit | |
| 15 | Paste a code | On the code step, paste a 6-digit code (Ctrl+V) | All six boxes fill and it submits | |
| 16 | Sign-up step 1 | /signup: type a name, email, and the password `abc` then `Correct-Horse-42` | Ticks appear on valid fields after you leave them; strength bar fills segment by segment; checklist ticks animate | |
| 17 | Sign-up stepper | Continue | Step 2 slides in from the right; the progress bar fills; step 1 gets a tick | |
| 18 | Sector dropdown | Click Sector; type "tel"; use arrow keys; Enter | Panel springs open with icons and descriptions; list filters; highlight slides between options; Enter chooses; Esc closes | |
| 19 | Size cards | Click a size card; then use arrow keys | Card highlights, the radio dot pops in; arrows move between cards | |
| 20 | Review and edit | Continue to step 3; click the pencil on Sector | Goes back to step 2 sliding from the left, values kept | |
| 21 | Create | Create workspace | Button shows a spinner, then a tick, then opens your workspace | |

## D. Your own workspace with sample data

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 22 | Empty state | Overview of the new workspace | "No SOC records yet" with quality and days choices | |
| 23 | Fill | Choose Struggling and 60, Fill with simulated records | Toast; dashboard appears with numbers counting up, labelled Synthetic | |
| 24 | Only once | Try again through Postman or a second tab | 409 "already has simulated records" | |
| 25 | Remove | Scroll to Datasets, Remove, confirm | Dashboard returns to the empty state | |

## E. Demo workspace (read-only)

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 26 | Demo as CISO | Log out; on /login click Entity CISO | Kaveri Cooperative Bank dashboard; banner "You are in the read-only demo" | |
| 27 | KPIs | Look at the four tiles | Numbers count up; the Alerts tile has a sparkline that draws itself | |
| 28 | Chart hover | Move along the Alerts per day chart | Other days dim; a card shows the day's counts by severity | |
| 29 | Indicator link | Click "Closed without the required escalation" | Records page with Indicator filter set; the count matches the overview | |
| 30 | Case timeline | Click any case row | Sheet slides in from the right; timeline line grows and steps appear one by one with the time between steps; Esc closes | |
| 31 | Missed escalation case | Filter Indicator = Escalation required, none recorded; open a case | Signal-coloured warning "Policy says escalate, none recorded" | |
| 32 | Filters in the address bar | Set two filters, copy the URL into a new tab | Same filtered view opens | |
| 33 | Search | Type "powershell" | Results update shortly after you stop typing; old rows dim instead of flashing | |
| 34 | Alerts tab | Switch to Alerts; click a case ID in the last column | That case's sheet opens | |
| 35 | Coverage | Assets and coverage | Summary tiles; per-asset day strips; silent days in the signal colour; "Never connected" dashed; retired asset greyed | |
| 36 | Read-only | Team page: try to invite someone | Refused with "The demo is read-only..." | |
| 37 | Demo as supervisor | Log out; click Supervisor | Six entities with sparklines; worst value in each column marked | |
| 38 | Sort | Change "Sort by" | Rows glide to their new order | |
| 39 | Drill in | Click Kaveri Cooperative Bank; switch Overview, Records, Coverage | Tab highlight slides; each view loads for that entity | |
| 40 | Answer key hidden | As the demo supervisor open http://localhost:8000/api/v1/admin/demo | 404 | |

## F. Loading skeletons

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 41 | Slow backend | Add `DEV_LATENCY_MS=1500` to backend/.env (the backend restarts) | | |
| 42 | Skeletons | Open Overview, Records, a case, Coverage, the supervisor overview | Grey shapes in the layout of the real content shimmer for about 1.5 s, then the content fades in; no blank screens | |
| 43 | Page bar | Open a page you have not opened since reloading | A thin bar runs along the top while the page's code loads | |
| 44 | Reset | Set `DEV_LATENCY_MS=0` again | Instant again | |

## G. Admin

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 45 | Answer key | As platform admin open Demo workspace | Counts per planted weakness, with the decoy marked "must not be flagged" | |
| 46 | Rebuild | Rebuild demo | Takes about 10 to 20 s; numbers refresh | |
| 47 | Admin sees no records | As admin, open http://localhost:8000/api/v1/organisations/(an entity id)/overview | 404 | |

## H. Branch, pull request, merge (new this phase)

| # | Step | Command |
| --- | --- | --- |
| 48 | Commit on the branch | `git add .` then `git status` (no .env, .venv, node_modules) then `git commit -m "Phase 2 (v0.3.0): SOC records schema, RLS, seed simulator, demo workspace, UI/UX overhaul"` |
| 49 | Push the branch | `git push -u origin phase-2` |
| 50 | Pull request | GitHub shows "Compare & pull request": open it, wait for the three green checks |
| 51 | Merge | Merge pull request, then locally: `git checkout main`, `git pull`, `git tag v0.3.0`, `git push origin v0.3.0` |
