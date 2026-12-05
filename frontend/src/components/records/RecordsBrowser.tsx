import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, FilterX, LoaderCircle, Search, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";

import { api, type AlertRow, type CaseRow } from "../../lib/api";
import { between, CRITICALITY, dateTime, DISPOSITION, minutes, num, SEVERITY } from "../../lib/format";
import { Segmented, SelectField, Skeleton } from "../ui";
import { CaseDrawer } from "./CaseDrawer";

const PAGE = 25;
const TACTICS = ["Initial Access", "Execution", "Persistence", "Privilege Escalation", "Defense Evasion", "Credential Access",
  "Discovery", "Lateral Movement", "Command and Control", "Exfiltration", "Impact", "Reconnaissance"];

export function SeverityTag({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px]">
      <span className="flex gap-[2px]" aria-hidden>
        {[1, 2, 3, 4].map((i) => <span key={i} className="h-3 w-1 rounded-[1px]" style={{ background: i <= value ? `var(--sev-${value})` : "var(--line)" }} />)}
      </span>
      {SEVERITY[value]}
    </span>
  );
}

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function RowsSkeleton({ cols }: { cols: number }) {
  return (
    <>
      {Array.from({ length: 8 }, (_, r) => (
        <tr key={r} className="border-b border-line">
          {Array.from({ length: cols }, (_, c) => (
            <td key={c} className="px-3 py-3.5"><Skeleton className="h-4" style={{ width: `${c === 1 ? 70 + ((r * 13) % 25) : 50 + ((r + c) * 17) % 40}%` }} /></td>
          ))}
        </tr>
      ))}
    </>
  );
}

function Pager({ total, offset, onChange, fetching }: { total: number; offset: number; onChange: (o: number) => void; fetching: boolean }) {
  const page = Math.floor(offset / PAGE) + 1;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  return (
    <div className="flex items-center justify-between gap-3 pt-4 text-[13.5px] text-muted">
      <span className="">
        {total ? <>{num(offset + 1)}–{num(Math.min(total, offset + PAGE))} of {num(total)}</> : "No matches"}
        {fetching && <LoaderCircle size={14} className="ml-2 inline-block animate-spin align-[-2px] text-accent" aria-label="Updating" />}
      </span>
      <div className="flex items-center gap-1">
        <button type="button" disabled={page <= 1} onClick={() => onChange(offset - PAGE)} aria-label="Previous page"
          className="inline-flex size-9 items-center justify-center rounded-lg border border-line bg-surface hover:border-muted disabled:opacity-40"><ChevronLeft size={17} aria-hidden /></button>
        <span className="px-2">Page {page} of {num(pages)}</span>
        <button type="button" disabled={page >= pages} onClick={() => onChange(offset + PAGE)} aria-label="Next page"
          className="inline-flex size-9 items-center justify-center rounded-lg border border-line bg-surface hover:border-muted disabled:opacity-40"><ChevronRight size={17} aria-hidden /></button>
      </div>
    </div>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="field-shell group relative flex h-10 min-w-[220px] flex-1 items-center rounded-[11px] border border-line bg-surface">
      <Search size={16} className="pointer-events-none absolute left-3 text-faint group-focus-within:text-accent" aria-hidden />
      <span className="sr-only">{placeholder}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={80} placeholder={placeholder}
        className="h-full w-full rounded-[11px] bg-transparent pr-9 pl-9 text-[14px] outline-none placeholder:text-faint" />
      {value && (
        <button type="button" onClick={() => onChange("")} aria-label="Clear search" className="absolute right-1.5 inline-flex size-7 items-center justify-center rounded-md text-muted hover:bg-surface-2">
          <X size={15} aria-hidden />
        </button>
      )}
    </label>
  );
}

const sevOptions = [
  { value: "", label: "Any severity" },
  { value: "4", label: "Critical" },
  { value: "3,4", label: "High and critical" },
  { value: "3", label: "High" },
  { value: "2", label: "Medium" },
  { value: "1", label: "Low" },
];

/** Cases and alerts with filters that live in the address bar, so a filtered view can be linked and shared. */
export function RecordsBrowser({ orgId }: { orgId: string }) {
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as "cases" | "alerts") || "cases";
  const severity = params.getAll("severity").join(",");
  const [text, setText] = useState(params.get("q") ?? "");
  const q = useDebounced(text);
  const offset = Number(params.get("offset") ?? 0) || 0;
  const [openCase, setOpenCase] = useState<string | null>(params.get("case"));

  const update = (changes: Record<string, string | null>, keepOffset = false) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [k, v] of Object.entries(changes)) {
        next.delete(k);
        if (k === "severity" && v) v.split(",").forEach((s) => next.append("severity", s));
        else if (v) next.set(k, v);
      }
      if (!keepOffset) next.delete("offset");
      return next;
    }, { replace: true });
  };

  useEffect(() => {
    if ((params.get("q") ?? "") !== q) update({ q: q || null });
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const sevList = severity ? severity.split(",").map(Number) : undefined;
  const caseQuery = { limit: PAGE, offset, severity: sevList, status: params.get("status") ?? undefined, disposition: params.get("disposition") ?? undefined,
    escalated: params.get("escalated") ?? undefined, flag: params.get("flag") ?? undefined, q: q || undefined, sort: params.get("sort") ?? undefined };
  const alertQuery = { limit: PAGE, offset, severity: sevList, tactic: params.get("tactic") ?? undefined, in_case: params.get("in_case") ?? undefined, q: q || undefined };

  const cases = useQuery({ queryKey: ["cases", orgId, caseQuery], queryFn: () => api.records.cases(orgId, caseQuery), enabled: tab === "cases", placeholderData: keepPreviousData });
  const alerts = useQuery({ queryKey: ["alerts", orgId, alertQuery], queryFn: () => api.records.alerts(orgId, alertQuery), enabled: tab === "alerts", placeholderData: keepPreviousData });

  const active = useMemo(() => ["severity", "status", "disposition", "escalated", "flag", "tactic", "in_case", "q"].some((k) => params.get(k)), [params]);
  const openCaseRow = (id: string) => { setOpenCase(id); update({ case: id }, true); };
  const closeCase = () => { setOpenCase(null); update({ case: null }, true); };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Record type" options={[{ value: "cases" as const, label: "Cases" }, { value: "alerts" as const, label: "Alerts" }]}
          value={tab} onChange={(v) => { setText(""); setParams(new URLSearchParams({ tab: v }), { replace: true }); }} />
        <SearchBox value={text} onChange={setText} placeholder={tab === "cases" ? "Search case ID or title" : "Search alert ID or rule"} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <SelectField compact label="Severity" placeholder="Any severity" className="w-[190px]" options={sevOptions} value={severity} onChange={(v) => update({ severity: v || null })} />
        {tab === "cases" ? (
          <>
            <SelectField compact label="Status" placeholder="Any status" className="w-[150px]" value={params.get("status") ?? ""} onChange={(v) => update({ status: v || null })}
              options={[{ value: "", label: "Any status" }, { value: "open", label: "Open" }, { value: "closed", label: "Closed" }]} />
            <SelectField compact label="Disposition" placeholder="Any disposition" className="w-[190px]" value={params.get("disposition") ?? ""} onChange={(v) => update({ disposition: v || null })}
              options={[{ value: "", label: "Any disposition" }, ...Object.entries(DISPOSITION).map(([value, label]) => ({ value, label }))]} />
            <SelectField compact label="Escalation" placeholder="Escalated or not" className="w-[180px]" value={params.get("escalated") ?? ""} onChange={(v) => update({ escalated: v || null })}
              options={[{ value: "", label: "Escalated or not" }, { value: "true", label: "Escalated" }, { value: "false", label: "Not escalated" }]} />
            <SelectField compact label="Indicator" placeholder="Any indicator" className="w-[250px]" value={params.get("flag") ?? ""} onChange={(v) => update({ flag: v || null })}
              options={[{ value: "", label: "Any indicator" }, { value: "missed_escalation", label: "Escalation required, none recorded" },
                { value: "late_triage", label: "Triage after the policy limit" }, { value: "no_triage", label: "Closed without triage" }]} />
            <SelectField compact label="Sort" placeholder="Newest first" className="w-[170px]" value={params.get("sort") ?? ""} onChange={(v) => update({ sort: v || null })}
              options={[{ value: "", label: "Newest first" }, { value: "opened_asc", label: "Oldest first" }, { value: "severity_desc", label: "Most severe first" }]} />
          </>
        ) : (
          <>
            <SelectField compact label="Tactic" placeholder="Any tactic" className="w-[200px]" value={params.get("tactic") ?? ""} onChange={(v) => update({ tactic: v || null })}
              options={[{ value: "", label: "Any tactic" }, ...TACTICS.map((t) => ({ value: t, label: t }))]} />
            <SelectField compact label="In a case" placeholder="In a case or not" className="w-[180px]" value={params.get("in_case") ?? ""} onChange={(v) => update({ in_case: v || null })}
              options={[{ value: "", label: "In a case or not" }, { value: "true", label: "In a case" }, { value: "false", label: "Not in a case" }]} />
          </>
        )}
        <AnimatePresence>
          {active && (
            <motion.button type="button" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}
              onClick={() => { setText(""); setParams(new URLSearchParams({ tab }), { replace: true }); }}
              className="inline-flex h-10 items-center gap-1.5 rounded-[11px] px-3 text-[13.5px] text-muted hover:bg-surface-2 hover:text-text">
              <FilterX size={15} aria-hidden /> Clear filters
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      <div className="mt-4 overflow-hidden rounded-[16px] border border-line bg-surface">
        <div className="overflow-x-auto">
          {tab === "cases" ? (
            <CasesTable rows={cases.data?.items} loading={cases.isPending} fetching={cases.isFetching} onOpen={openCaseRow} />
          ) : (
            <AlertsTable rows={alerts.data?.items} loading={alerts.isPending} fetching={alerts.isFetching} onOpen={openCaseRow} />
          )}
        </div>
      </div>
      {(tab === "cases" ? cases.data : alerts.data) && (
        <Pager total={(tab === "cases" ? cases.data : alerts.data)!.total} offset={offset} fetching={tab === "cases" ? cases.isFetching : alerts.isFetching}
          onChange={(o) => update({ offset: String(Math.max(0, o)) }, true)} />
      )}
      <CaseDrawer orgId={orgId} caseId={openCase} onClose={closeCase} />
    </div>
  );
}

const th = "px-3 py-2.5 text-left text-[12.5px] font-medium text-muted whitespace-nowrap";

function CasesTable({ rows, loading, fetching, onOpen }: { rows?: CaseRow[]; loading: boolean; fetching: boolean; onOpen: (id: string) => void }) {
  return (
    <table className="w-full min-w-[860px] border-collapse text-[14px]">
      <thead className="border-b border-line bg-surface-2/40">
        <tr><th className={th}>Case</th><th className={th}>Title</th><th className={th}>Severity</th><th className={th}>Asset</th><th className={th}>Triage</th><th className={th}>Escalated</th><th className={th}>Outcome</th></tr>
      </thead>
      <tbody className={`transition-opacity duration-200 ${fetching && !loading ? "opacity-60" : ""}`}>
        {loading ? <RowsSkeleton cols={7} /> : rows?.length === 0 ? (
          <tr><td colSpan={7} className="px-4 py-12 text-center text-muted">No cases match these filters.</td></tr>
        ) : rows?.map((c, i) => (
          <motion.tr key={c.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 12) * 0.015 }}
            onClick={() => onOpen(c.id)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen(c.id))}
            tabIndex={0} role="button" aria-label={`Open case ${c.external_id}`}
            className="cursor-pointer border-b border-line last:border-0 hover:bg-surface-2/60 focus-visible:bg-surface-2/60">
            <td className="px-3 py-3 font-medium whitespace-nowrap">{c.external_id}</td>
            <td className="max-w-[300px] truncate px-3 py-3" title={c.title}>{c.title}</td>
            <td className="px-3 py-3"><SeverityTag value={c.severity} /></td>
            <td className="px-3 py-3 whitespace-nowrap text-muted">{c.asset_name}{c.asset_criticality === 4 && <span className="ml-1.5 text-[12px] text-text">{CRITICALITY[4]}</span>}</td>
            <td className="px-3 py-3 whitespace-nowrap text-muted">{c.triaged_at ? minutes(between(c.opened_at, c.triaged_at)) : <span className="text-fault">None</span>}</td>
            <td className="px-3 py-3 whitespace-nowrap text-muted">{c.escalated_at ? "Yes" : "No"}</td>
            <td className="px-3 py-3 whitespace-nowrap">{c.status === "open" ? <span className="font-medium">Open</span> : <span className="text-muted">{DISPOSITION[c.disposition!]}</span>}</td>
          </motion.tr>
        ))}
      </tbody>
    </table>
  );
}

function AlertsTable({ rows, loading, fetching, onOpen }: { rows?: AlertRow[]; loading: boolean; fetching: boolean; onOpen: (id: string) => void }) {
  return (
    <table className="w-full min-w-[900px] border-collapse text-[14px]">
      <thead className="border-b border-line bg-surface-2/40">
        <tr><th className={th}>Alert</th><th className={th}>Detected</th><th className={th}>Rule</th><th className={th}>Tactic</th><th className={th}>Severity</th><th className={th}>Asset</th><th className={th}>Case</th></tr>
      </thead>
      <tbody className={`transition-opacity duration-200 ${fetching && !loading ? "opacity-60" : ""}`}>
        {loading ? <RowsSkeleton cols={7} /> : rows?.length === 0 ? (
          <tr><td colSpan={7} className="px-4 py-12 text-center text-muted">No alerts match these filters.</td></tr>
        ) : rows?.map((a, i) => (
          <motion.tr key={a.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 12) * 0.015 }} className="border-b border-line last:border-0 hover:bg-surface-2/60">
            <td className="px-3 py-3 font-medium whitespace-nowrap">{a.external_id}</td>
            <td className="px-3 py-3 whitespace-nowrap text-muted">{dateTime(a.detected_at)}</td>
            <td className="max-w-[260px] truncate px-3 py-3" title={`${a.rule_name} (${a.detector})`}>{a.rule_name}</td>
            <td className="px-3 py-3 whitespace-nowrap text-muted">{a.tactic}{a.technique && <span className="ml-1.5 text-faint">{a.technique}</span>}</td>
            <td className="px-3 py-3"><SeverityTag value={a.severity} /></td>
            <td className="px-3 py-3 whitespace-nowrap text-muted">{a.asset_name}</td>
            <td className="px-3 py-3 whitespace-nowrap">
              {a.case_id ? <button type="button" onClick={() => onOpen(a.case_id!)} className="font-medium text-text underline decoration-accent decoration-2 underline-offset-4 hover:text-accent">{a.case_external_id}</button> : <span className="text-faint">None</span>}
            </td>
          </motion.tr>
        ))}
      </tbody>
    </table>
  );
}
