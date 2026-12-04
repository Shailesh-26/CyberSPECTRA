# Phase 1.1 test checklist (v0.2.0): accounts, roles, landing page, themes

Mark each test Pass or Fail. Commit and push only when every test passes.
Before testing, finish the setup steps in the Phase 1.1 message (new packages, test database, migrations, admin).

## A. Automated

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 1 | Backend tests | backend terminal: `pytest` | `37 passed` (one warning is fine) | |
| 2 | Frontend quality | frontend terminal: `npm run lint` then `npm run build` | No errors | |
| 3 | Postman collection | Import `docs/testing/CyberSPECTRA.postman_collection.json` again (replace), Run collection | 33 passing checks. Sign-up is rate limited, so wait 10 minutes before running it a third time | |

## B. Landing page and themes

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 4 | Landing page | Open http://localhost:5173 | Headline, buttons, the spectrum reveals left to right, two amber lines appear | |
| 5 | Spectrum interaction | Hover each band; then press Tab to move through them | The band grows, its name turns bold, the text below changes | |
| 6 | Theme toggle | Click the moon icon (top right) | Switches to dark (#222222 with green) instantly, no colour smear | |
| 7 | Theme is remembered | Reload the page | The same theme stays | |
| 8 | Section links | Click How it works, Modules, Who it is for | The page jumps to each section | |
| 9 | Mobile layout | F12, Ctrl+Shift+M, pick a phone | Nothing overflows; header shows logo, theme icon, Log in | |
| 10 | Button press | Click and hold any button | It shrinks slightly while pressed | |

## C. Sign-up

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 11 | Empty form | /signup, click Create workspace with nothing filled | Red message on every field and a summary at the top | |
| 12 | Weak password | Fill everything, password `password123` | Password field says it is too common | |
| 13 | Spaces and emoji | Name `  Asha   Verma 😀 ` (extra spaces) | Account created; your name shows as "Asha Verma 😀" | |
| 14 | Successful sign-up | Fill the form correctly | You land on Overview with your organisation details | |
| 15 | Duplicate email | Log out, sign up again with the same email in CAPITALS | "An account with this email already exists" | |
| 16 | Double click | Fill the form, double-click Create workspace quickly | Only one workspace is created (button disables while working) | |

## D. Login, logout and sessions

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 17 | Wrong password | /login with a wrong password | Field shakes, turns red, "Email or password is incorrect." | |
| 18 | Unknown email | /login with an email that does not exist | Exactly the same message as test 17 | |
| 19 | Lockout | Wrong password 5 times, then the right one | "Too many attempts..." even with the right password | |
| 20 | Lockout ends | Wait 15 minutes (or skip), log in again | Works | |
| 21 | Logout | Log in, click Log out (sidebar bottom) | Back on the login page | |
| 22 | Two tabs | Log in, open the app in a second tab, log out in tab 1 | Tab 2 goes to the login page on its next action | |
| 23 | Protected pages | Logged out, open http://localhost:5173/app/entity | Redirected to /login | |
| 24 | Cookie safety | Logged in, F12, Application, Cookies, localhost | `cs_session` has HttpOnly ticked; nothing in Local Storage except `cs-theme` | |
| 25 | Console check | F12, Console, type `document.cookie` | Shows `cs_csrf` only, never `cs_session` | |

## E. Roles and admin

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 26 | Admin login | Log in as the admin you created | You land on Workspaces with Audit log in the sidebar | |
| 27 | Create supervisor | Fill the supervisor form | Green confirmation; it appears in All workspaces | |
| 28 | Supervisor login | Log out, log in as that lead examiner | Supervisor Overview, role "lead examiner" | |
| 29 | Entity blocked from admin | Log in as an entity user, open /app/admin | Sent back to the entity Overview | |
| 30 | IDOR by URL | As an entity user open http://localhost:8000/api/v1/organisations/00000000-0000-4000-8000-000000000000 | `{"detail":"Not found."}` | |
| 31 | Audit chain | As admin, open Audit log | "Intact. N events checked." and your logins listed | |
| 32 | Audit is append-only | pgAdmin, cyberspectra database, Query Tool: `DELETE FROM audit_events;` | Error: audit_events is append-only | |

## F. Git safety

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 33 | No secrets staged | At the root: `git status` | `.env`, `.venv`, `node_modules`, `thoughts.md` not listed | |
