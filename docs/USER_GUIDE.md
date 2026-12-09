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

## What works today (v0.4.0) and what comes next

| Area | Status |
| --- | --- |
| Accounts, roles, two-step login, password reset, devices, invitations, link codes, audit chain | Working |
| Idle timeout: warning at 13 minutes, logout at 15, in every tab and on the server | Working |
| SOC records with row-level security, demo workspace, seed simulator with answer key | Working |
| Entity dashboard, records browser with case timelines, coverage view, supervisor comparison | Working (raw indicators) |
| Upload any export: detect, quality report, map, preview, import, remove | Working (phase 3) |
| Log Lens: any log file turned into its own interactive dashboards | Phase 4 |
| Findings with evidence trail, three missing-evidence states | Phase 5 |
| Peer benchmarks, anomaly models, GUIDE triage model | Phase 6 |
| Examiner review (confirm or reject), risk ranking of entities | Phase 7 |
| FAIR Monte Carlo: findings to a rupee range | Phase 8 |
| Budget optimiser, what-if, return on security investment | Phase 9 |
| Framework mapping (NCIIPC, CERT-In, ISO 27001), PDF reports | Phase 10 |
| Local AI assistant with citations | Phase 11 |
| Offline package, public deployment, full security test, evaluation | Phase 12 |

Today the numbers are **raw indicators**: counted straight from the records, not yet reviewed findings. That is why it
can look like a records viewer for now: phases 2 and 3 build the evidence base everything else stands on.

## The 10-minute demo for your mentor

Have the backend and frontend running and the demo built (`python -m app.scripts.seed_demo`). Use the light theme on
a projector.

1. **Home page (1 min).** Let the headline rotate once. Say: "A supervisor only sees what entities claim. We read the
   SOC's own records and show where practice and policy disagree, and later what that could cost."
2. **Supervisor view (2 min).** Live demo, then Supervisor. Six fictional entities side by side. Sort by "Most
   escalations skipped": Kaveri Cooperative Bank and Narmada Power are at the top; Nilgiri Telecom and Godavari Metro
   at the bottom. Say: "The simulator made Kaveri and Narmada weak on purpose. The indicators find them without being
   told."
3. **One entity (2 min).** Click Kaveri. Overview: alerts per day (hover a day), escalations skipped, closure bursts,
   the submission manifest with a missing month. Click "Closed without the required escalation", open one case: the
   timeline shows triage and closure, no escalation, and the warning that the policy required one.
4. **Negative space (1 min).** Coverage tab: a critical server's log source going silent for days, and one expected
   source never connected. A retired server's silence is greyed out: expected, so not a gap.
5. **Your own data (3 min).** Log out, sign up a new entity, open Submissions, download `cases.json`, upload it. Show
   the quality report, the automatic column mapping (it maps an IT-ticket export onto the SOC schema, and reads
   "priority 1" as critical), the preview, then import. Mention that the analyst names became pseudonyms and an email
   and IP were removed from a note. Upload `alerts.csv`: two unreadable dates and copies are reported, not imported.
6. **Close (1 min).** "Next: Log Lens, then findings with evidence, review, and the rupee model." Show the roadmap in
   the mentor notes.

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
5. **Assets and coverage.** Expected log sources per critical asset against what arrived.
6. **Team.** Invite a data steward or executive viewer.
7. **Account.** Two-step login, password, devices.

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

## Why it is not a complaint tracker

A complaint or ticket system stores records people type in and moves them through statuses. CyberSPECTRA does not
create or manage tickets at all. It takes the records another system produced, checks them against policy and
against what should exist, measures the gaps, and (from phase 8) prices them and plans fixes. Today you see the
evidence layer; the judgement layers are built on top of it in phases 5 to 9.
