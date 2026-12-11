# Demo dataset pack

Sample files for presenting CyberSPECTRA. Everything here is **generated and fictional**: the organisation
("Indus Ledger Bank"), its staff, hosts and events. Outside attacker addresses use the documentation ranges
192.0.2.0/24, 198.51.100.0/24 and 203.0.113.0/24, which belong to nobody on the internet.

Rebuild the pack at any time (same files every time):

```powershell
cd backend
python -m app.scripts.make_demo_pack
```

All times below are Indian Standard Time (UTC+05:30), which is how Log Lens shows them by default on an Indian computer.

## 1-submissions: one month of SOC exports (November 2026)

Upload these on **Submissions** in a fresh entity workspace, in this order. Each one looks like a different real tool's
export, so the mapping step has real work to do.

| File | Format | Looks like | What it becomes |
| --- | --- | --- | --- |
| `asset_register.tsv` | Tab-separated | A CMDB export with "Crown Jewel Tier" and "Monitoring" columns | Asset inventory and the expected-coverage registry |
| `servicenow_incidents.csv` | CSV, day-first dates | A ServiceNow security incident list; priority "1 - Critical" means critical | Cases |
| `soar_case_history.json` | JSON array | A SOAR platform's case history | Case events (triage, escalation and closure times) |
| `sentinel_alerts.jsonl` | JSON lines | Microsoft Sentinel alerts with `SystemAlertId`, `AlertSeverity`, `IncidentNumber` | Alerts, linked to their cases |
| `collector_health.parquet` | Parquet | A log collector's daily volume report | Log source health (shows sources going silent) |

The bank is simulated with the **weak** SOC profile, so the records hold many execution gaps (missed escalations,
late triage, sources that went silent). Phase 5 turns those into findings.

## 2-log-lens: one week of raw logs (24 to 30 November)

Add these in **Log Lens**. Nine formats, and one incident runs through several of them.

| File | Format | What to show |
| --- | --- | --- |
| `web_access.log` | Apache / Nginx access log | A **3 h 19 min silence** on 27 Nov 01:38 to 04:57. A **credential-stuffing burst** on 28 Nov 22:10 to 22:40: about 1,850 failed logins (status 401) from 203.0.113.45 and 198.51.100.23. A **scanner** on 25 Nov 14:32 (search "zgrab": exactly 420 requests from 192.0.2.77) |
| `linux_auth_syslog.log` | BSD syslog (sshd, sudo) | **Brute force** on the jump server from 203.0.113.45 on 28 Nov 21:15 to 22:05, then a **successful login as "deploy"** from the same address, then sudo running `curl` to 198.51.100.200 |
| `firewall_cef.log` | ArcSight CEF | Internal host 10.20.5.31 **calling out every 5 minutes** to 198.51.100.200 on port 4444 (beaconing) from 26 Nov. "Brute force threshold exceeded" alerts from 203.0.113.45 |
| `zeek_conn.log` | Zeek conn.log (tab-separated with #fields header) | The same **beacon** in network data, and one **480 MB upload** from 10.20.5.31 to 198.51.100.200 on 30 Nov 02:44 (filter bytes) |
| `windows_security_events.jsonl` | Nested JSON lines (Winlogbeat style) | A **password spray** against ILB-DC-01 from 10.20.5.31 on 30 Nov 02:00 to 02:35 (event 4625), then **svc_backup logs in** (4624), gets special privileges (4672), **creates "helpdesk_tmp"** (4720) and adds it to Administrators (4732) |
| `cloudtrail.json` | AWS CloudTrail (`{"Records": [...]}`) | Six failed console logins for d.shah from 203.0.113.45, then a success **without MFA**, then **StopLogging** (audit trail switched off) and a public bucket policy |
| `vpn_sessions.parquet` | Parquet | d.shah connecting **from NL, without MFA**, from 203.0.113.45 at the same time as the cloud login |
| `web_proxy_logfmt.log` | key=value | h.joshi **uploading 40 to 90 MB at a time** to a file-sharing site on 30 Nov 09:30 to 11:00 |
| `payments_app.log` | Plain application log lines | An **error storm** on 28 Nov 16:35 to 17:02: "connection pool exhausted" |

The story in one paragraph: an outside address (203.0.113.45) hammers the internet banking login and the jump server,
gets in as "deploy", pulls a script from 198.51.100.200, which becomes a command-and-control server that host
10.20.5.31 calls every five minutes. From there the attacker sprays passwords at the domain controller, takes over
svc_backup, creates an admin account, uses a stolen cloud login without MFA to switch off CloudTrail, and uploads
480 MB. Meanwhile the web server log went silent for over three hours, which is exactly the kind of "missing evidence"
CyberSPECTRA is built to notice.

## 3-refused: files the upload must refuse

| File | What happens |
| --- | --- |
| `quarterly_risk_register.xlsx` | Refused in both places: "looks like a ZIP archive or Office file (save the sheet as CSV first)" |
| `scan_results.csv` | A PDF renamed to .csv. Refused: the content is read, not the name |
| `windows_events.xml` | Refused: XML is not supported yet |
| `meeting_notes.txt` | Refused by Submissions (no columns), but **accepted by Log Lens** as plain text lines: the two pages have different jobs |
