# CyberSPECTRA: how to use it, and the demo flow

Version 0.4.0 (Phase 3). Updated 8 December 2026.

## What CyberSPECTRA is for

A Security Operations Centre (SOC) watches an organisation's systems, raises alerts, investigates them as cases and
escalates the serious ones. Banks, power companies and telecom operators report to a supervisor (for critical
infrastructure in India, bodies such as NCIIPC or a sector regulator) that the SOC follows its procedures.

The problem: supervisors mostly see self-assessments and policy documents, not what the SOC actually did. A SOC can
say "critical cases are escalated within an hour" while the records show many never were.

CyberSPECTRA reads the SOC's own records (alerts, cases, the workflow log, the asset list, log-source health) and checks
them against what should have happened:

1. **Execution gaps.** The policy required an escalation; the records show none. A case was closed in seconds with a
   pasted note. A case with clear signs of an attack was closed as a false positive.
2. **Negative space.** A critical server should send logs every day; for nine days it sent nothing. An export that
   should have arrived never did. These gaps are invisible in the data that is there; you only see them by comparing
   it with what was expected.
3. **Cost and priority** (later phases). Confirmed gaps lower how effective each control really is. A FAIR Monte
   Carlo model turns that into a range of possible loss in rupees, and an optimiser picks the fixes that remove the
   most risk for a given budget.

Every number traces back to the exact records that produced it.

## Why not just ask ChatGPT, Gemini or Claude?

A general AI assistant is a good tool for explaining a concept or drafting a policy. It is the wrong tool for this job:

- **It cannot see the data.** A SOC produces hundreds of thousands of records a quarter, in several exports that must
  be joined. They do not fit in a chat, and a summary loses exactly the rare cases that matter.
- **Its answers are not evidence.** Ask twice, get two answers. A supervisor needs the same input to give the same
  result, with the rows that prove it, so the entity can check and challenge it. CyberSPECTRA's checks are
  deterministic SQL and statistics; its audit log is tamper-evident.
- **It does not know what is missing.** Negative space needs the expected-coverage registry and the submission
  manifest. A model reading the logs that exist cannot know which ones should exist.
- **The data cannot leave.** SOC records of critical infrastructure are confidential under the DPDP Act 2023, CERT-In
  directions and sector rules. CyberSPECTRA runs on the organisation's own server, can run fully offline, and
  pseudonymises analysts on the way in.
- **It does not do the supervision work.** Many entities, roles, link codes, anonymous peer benchmarks (minimum group
  of 5), human confirm/reject of every finding, tracking across reporting periods.
- **Numbers need maths, not prose.** The rupee range comes from a Monte Carlo simulation; the investment plan from an
  exact optimiser. A language model guessing a figure is not acceptable to an auditor.
- **It can be measured.** The seed simulator plants known weaknesses (and decoys), so every detector gets a precision
  and recall score. That is the evaluation for the paper.

AI still has a place inside CyberSPECTRA, under control: a triage model trained on Microsoft's GUIDE dataset to flag
doubtful closures, anomaly detection, text similarity for copied notes, and a local assistant that explains findings
with citations. AI points; examiners decide; the simulation produces the rupees.

## Roles and their hierarchy

```
Platform admin (runs the platform; sees no SOC records)
├── creates Supervisor workspaces
│     Lead examiner   - manages the supervisor team, creates link codes, confirms findings (phase 7)
│     Examiner        - reviews entities and findings
│     Auditor         - read-only, reviews the audit trail
│
└── Entities sign themselves up (bank, power company, ...)
      CISO / entity admin - owns the workspace, invites the team, uploads, links to a supervisor
      Data steward        - uploads and maps exports
      Executive viewer    - read-only dashboards
```

An entity and a supervisor are connected by a **link code**: the lead examiner creates it, the entity admin enters it.
After that the supervisor can read that entity's records and dashboards, never another entity's. Peer benchmarks show
only anonymous averages.

## What works today (v0.5.0) and what comes next

| Area | Status |
| --- | --- |
| Accounts, roles, two-step login, password reset, devices, invitations, link codes, audit chain | Working |
| Idle timeout: warning at 13 minutes, logout at 15, in every tab and on the server | Working |
| SOC records with row-level security, demo workspace, seed simulator with answer key | Working |
| Entity dashboard, records browser with case timelines, coverage view, supervisor comparison | Working (raw indicators) |
| Upload any export: detect, quality report, map, preview, import, remove | Working (phase 3) |
| Log Lens: any log file turned into its own interactive dashboards, with insights and cross-filtering | Working (phase 4) |
| Findings with evidence trail, three missing-evidence states | Phase 5 |
| Peer benchmarks, anomaly models, GUIDE triage model | Phase 6 |
| Examiner review (confirm or reject), risk ranking of entities | Phase 7 |
| FAIR Monte Carlo: findings to a rupee range | Phase 8 |
| Budget optimiser, what-if, return on security investment | Phase 9 |
| Framework mapping (NCIIPC, CERT-In, ISO 27001), PDF reports | Phase 10 |
| Local AI assistant with citations | Phase 11 |
| Offline package, public deployment, full security test, evaluation | Phase 12 |

Today the numbers are **raw indicators**: counted straight from the records, not yet reviewed findings. That is why it
can look like a records viewer for now: phases 2 to 4 build the evidence base everything else stands on.

## The 12-minute demo for your mentor

Have the backend and frontend running and the demo built (`python -m app.scripts.seed_demo`). Open the
`demo/datasets` folder in Explorer beside the browser. Use the light theme on a projector. The demo files are
described in `demo/datasets/README.md`.

1. **Home page (1 min).** Let the headline rotate once. Say: "A supervisor only sees what entities claim. We read the
   SOC's own records and show where practice and policy disagree, and later what that could cost."
2. **Supervisor view (2 min).** Explore the demo, then Supervisor. Six fictional entities side by side. Sort by "Most
   escalations skipped": Kaveri Cooperative Bank and Narmada Power are at the top. Say: "The simulator made Kaveri
   and Narmada weak on purpose. The indicators find them without being told."
3. **One entity (2 min).** Click Kaveri. Overview: alerts per day, escalations skipped, the submission manifest with a
   missing month. Open one case that skipped escalation: its timeline shows triage and closure, but no escalation.
   Coverage tab: click the "Went silent" tile. A critical server's log source stopped sending for days.
4. **Log Lens (4 min).** Log out, sign up a new entity, open Log Lens and drop `2-log-lens/web_access.log`.
   - Point at the insight "A quiet stretch: no events from 27 Nov 01:38 to 04:57". Press Zoom in: the gap is visible.
     Say: "Nobody asked it to look for this. Missing evidence is what we care about most."
   - Clear, click 401 in the status panel: the attacker address 203.0.113.45 jumps to the top. Drag across the spike
     on the timeline to zoom.
   - Drop `zeek_conn.log`, click 4444 in the port panel: the same number of connections in every 3 hours, day and night, from one internal host. A person does not work like that; a beacon does. Then
     `windows_security_events.jsonl`: the password spray, and event 4720, an admin account created at 02:40.
   - Say: "Nine different log formats, no setup, no column names typed in. And it all stays inside the organisation."
5. **Records from real-looking exports (2 min).** Open Submissions and upload the five files in `1-submissions`
   (Sentinel alerts, ServiceNow cases and so on). Each one maps itself; import them. Show the Overview filling up.
   Drop one file from `3-refused` (the PDF renamed to .csv): refused, because the content is read, not the name.
6. **Close (1 min).** "Next: findings with evidence, examiner review, and the rupee model." Show the roadmap in the
   mentor notes.

## Using it yourself: an entity's full journey

1. **Sign up** at /signup in three steps. You become the CISO / entity admin.
2. **Submissions.** Download the five sample files from the strip at the top and upload them in the order shown
   (asset inventory, cases, case events, alerts, log source health). Each upload has three steps:
   - **Check the file:** format, rows, columns, exact copies, quality warnings, and a card per column with its most
     common values.
   - **Map the columns:** the export kind is guessed; each standard field shows the chosen column and how sure the
     match is. Change any of them; the preview converts the first rows as you go and counts rows that would be
     skipped. Choose where the data comes from (real SOC, real workflow, synthetic).
   - **Import:** runs on the server with a progress ring. The result shows what was imported, copies skipped, rows
     skipped with row numbers and reasons, and alerts linked to cases. "Remove this upload" deletes the file and
     every record it brought in.
3. **Overview.** The four tiles open the matching records (click Escalations skipped). The chart, dispositions,
   tactics, raw indicators and the monthly manifest now come from your uploads.
4. **Records.** Filter, search, sort; open a case for its timeline. Filters stay in the address bar.
5. **Assets and coverage.** Expected log sources per critical asset against what arrived. Click a tile (Went silent,
   Never connected) to list only those assets.
6. **Log Lens.** Drop any log file: web server, syslog, firewall CEF, Zeek, Windows or cloud audit JSON, key=value,
   plain text, CSV or Parquet. You get:
   - **Insights:** quiet stretches, spikes, one value dominating, failure shares, each with a button that applies it.
   - **A timeline:** drag across it to zoom.
   - **Panels of top values:** click a value to keep it, or the eye to hide it.
   - **Busy hours, number histograms, and every matching row.**
   Filters live in the address bar, so a view can be shared. Times show in your local zone or UTC. A CSV or JSON
   export can be sent on to Submissions to become records; raw logs stay in Log Lens.
7. **Team.** Invite a data steward or executive viewer.
8. **Account.** Two-step login, password, devices.

Alternatively, "Fill with simulated records" on an empty overview creates a labelled synthetic dataset in one click.

## Supervisor and admin journeys

- **Platform admin:** created with `python -m app.scripts.create_admin`. Workspaces (create a supervisor and its lead
  examiner), Demo workspace (the simulator's answer key and a rebuild button), Audit log (verify the chain).
- **Lead examiner:** sets up two-step login on first login, creates a link code under Entities, gives it to an
  entity's CISO. Overview then lists that entity; open it for its dashboard, records and coverage.

## What to look for while testing

- Numbers that disagree between pages (the coverage page counts the last 30 days; the overview the whole period).
- A filter or link that opens the wrong records.
- Any page that shows another organisation's data (it must never happen).
- Anything that loads with a blank screen instead of a skeleton.
- Any wording that is unclear to someone who is not a security specialist.
- A file that should be accepted but is refused, or the reverse. Write down the file and the message.
- In Log Lens: a column given the wrong meaning (Columns button), an insight that is wrong, or a filter that does not
  change the counts.

## Why it is not a complaint tracker

A complaint or ticket system stores records people type in and moves them through statuses. CyberSPECTRA does not
create or manage tickets at all. It takes the records another system produced, checks them against policy and
against what should exist, measures the gaps, and (from phase 8) prices them and plans fixes. Today you see the
evidence layer; the judgement layers are built on top of it in phases 5 to 9.
