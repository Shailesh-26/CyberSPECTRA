# Phase 1.2 test checklist (v0.2.1): two-step login, reset, invitations, links, sessions, UI makeover

Mark each test Pass or Fail. Commit and push only when every test passes.
You need an authenticator app on your phone (Google Authenticator, Microsoft Authenticator or Authy).

## A. Automated

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 1 | Backend tests | backend: `pytest` | `62 passed` | |
| 2 | Dependency audit | backend: `pip-audit -r requirements.txt`; frontend: `npm audit` | No known vulnerabilities | |
| 3 | Frontend quality | frontend: `npm run lint` and `npm run build` | No errors | |
| 4 | Postman | Import the collection again (Replace), Run | 57 passing checks (sign-up is rate limited: wait 10 minutes between runs) | |
| 5 | CI on GitHub | After pushing, open the repo, Actions tab | All three jobs green (backend, frontend, secret scan) | |

## B. Landing page

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 6 | Signal background | Move the mouse over the top of the page | Lines near the pointer brighten and stretch; amber (light) or red (dark) flashes appear | |
| 7 | Live preview | Watch the panel on the right; move the mouse over it | Records slide in, findings appear, gap lines and the rupee value update; the panel tilts with the pointer | |
| 8 | Header | Scroll down a little | Header turns into a floating glass bar | |
| 9 | Smooth scroll | Click Capabilities, How it works, Modules, Who it is for | The page glides to each section; the active one is highlighted and the highlight slides | |
| 10 | Steps | Scroll slowly through How it works | The line fills and each step lights up as you pass it | |
| 11 | Findings demo | Open a finding, click Confirm, then Undo in the message | Decision changes, then reverts | |
| 12 | Planner demo | Drag the budget from left to right | Ticks and numbers update; fixes that do not pay for themselves stay unticked | |
| 13 | Audit demo | Click Quietly edit event 2, then Restore | Events from 2 onward turn red and shake; Restore fixes it | |
| 14 | Theme transition | Click the moon or sun icon | The new theme spreads out in a circle from the icon | |
| 15 | Footer | Scroll to the end; click Back to top | Rich footer with spectrum line; glides back to the top | |
| 16 | Mobile | F12, Ctrl+Shift+M, phone size; open the menu (three lines) | No sideways scrolling; menu slides open; links close it | |
| 17 | Reduced motion | Windows Settings, Accessibility, Visual effects, Animation effects Off; reload | Background still drawn but no longer moves; no tilting | |

## C. Two-step login (MFA)

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 18 | Admin forced to set up | Log in as your platform admin | Sent to "Turn on two-step login" before anything else | |
| 19 | Scan and confirm | Scan the QR with your app, I have scanned it, enter the 6-digit code | Recovery codes shown | |
| 20 | Save codes | Copy or Download the codes, tick the box, Finish | Lands in the admin workspace, message "Two-step login is on" | |
| 21 | Login now needs a code | Log out (confirm), log in again | After the password, the code screen slides in | |
| 22 | Wrong code | Enter 000000 | Field shakes, "That code is not correct." | |
| 23 | Recovery code | Log out, log in, "Lost your phone?", enter one saved code | Logged in; the same code fails next time | |
| 24 | Supervisor forced to set up | Create a supervisor as admin, log in as the lead examiner | Sent to two-step setup first | |
| 25 | Entity optional | As an entity user: Account and security, Turn on, then Turn off with password and code | Both work | |
| 26 | Supervisor cannot turn off | As lead examiner: Account and security | No Turn off button; required for your role | |

## D. Passwords and devices

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 27 | Forgot password | /login, Forgot your password?, enter your email | "If an account exists..." message | |
| 28 | Reset link | Copy the link printed in the backend terminal into the browser, set a new password | "Password changed"; old password no longer works | |
| 29 | Link works once | Open the same link again and try | "invalid or has expired" | |
| 30 | Change password | Account and security, wrong current password | Error on the current password field | |
| 31 | Devices | Log in on a second browser (or incognito); Account and security, Devices | Two devices; log out the other one; that browser is logged out on its next action | |

## E. Team and supervisor links

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 32 | Invite | Entity admin: Team, invite an email as Data steward | Link shown with Copy; appears under Pending | |
| 33 | Join | Open the link in an incognito window, set name and password | Joins and lands on the entity Overview | |
| 34 | Used once | Open the same link again | "Invitation not valid" | |
| 35 | Cancel | Create another invite, click the X | Removed; that link no longer works | |
| 36 | Role limits | Log in as the data steward, open Team | No invite form | |
| 37 | Link code | Lead examiner: Entities, Create link code | Code like CS-ABCD-EFGH with expiry and Copy | |
| 38 | Link entity | Entity admin: Overview, enter the code, Link | Supervisor listed under Supervisors; entity listed on the supervisor's Entities page | |
| 39 | Code works once | Another entity enters the same code | "This code is not valid or has expired." | |

## F. App shell

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 40 | Collapse sidebar | Click the panel icon (or Ctrl+B) | Sidebar shrinks to icons; hover shows tooltips; remembered after reload | |
| 41 | Command menu | Ctrl+K, type "acc", Enter | Opens Account and security | |
| 42 | Logout confirmation | Click Log out | Dialog asks first; "Stay logged in" keeps you in | |
| 43 | Mobile drawer | Phone size, open the menu, swipe it left | Drawer follows your finger and closes | |
| 44 | Toasts | Create an invite, change password, log out | Short messages slide in bottom right and disappear | |

## G. Git safety

| # | Test | How | Expected | Result |
| --- | --- | --- | --- | --- |
| 45 | No secrets staged | `git status` | `.env`, `.venv`, `node_modules` not listed | |
