import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, Download, FilterX, ListChecks, ShieldAlert, TriangleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { api, type FindingQuery, type FindingRow, type FindingsSummary, type MatrixRow } from "../../lib/api";
import { buttonClass } from "../../lib/buttonClass";
import { num } from "../../lib/format";
import { Segmented, SelectField, Skeleton } from "../ui";
import { BAND_LABEL, DETECTOR, DETECTORS, monthLabel } from "../../lib/findings";
import { useDebounced } from "../../lib/useDebounced";
import { Pager, SearchBox } from "../records/RecordsBrowser";
import { PriorityBadge, RunStatus, StateTag } from "./parts";
import { useFindingsSummary } from "./useFindingsSummary";

const PAGE = 25;

/* ------------------------------------------------------------------ one row of the list */

export function FindingList({ items, loading, fetching, hrefFor, showOrg = false, empty }: {
  items?: FindingRow[]; loading: boolean; fetching: boolean; hrefFor: (f: FindingRow) => string; showOrg?: boolean; empty: React.ReactNode;
}) {
  if (loading) {
    return (
      <ul className="m-0 list-none divide-y divide-line p-0" aria-busy="true" aria-label="Loading findings">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="flex gap-4 px-4 py-4 sm:px-5">
            <Skeleton className="size-11 rounded-[12px]" />
            <div className="flex-1 space-y-2"><Skeleton className="h-4" style={{ width: `${45 + (i * 11) % 30}%` }} /><Skeleton className="h-3.5 w-[85%]" /><Skeleton className="h-3 w-40" /></div>
          </li>
        ))}
      </ul>
    );
  }
  if (!items?.length) return <div className="px-5 py-12 text-center text-[14.5px] text-muted">{empty}</div>;
  return (
    <ul className={`m-0 list-none divide-y divide-line p-0 transition-opacity duration-200 ${fetching ? "opacity-60" : ""}`}>
      {items.map((f, i) => {
        const Icon = DETECTOR[f.detector].icon;
        return (
          <motion.li key={f.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 12) * 0.015 }}>
            <Link to={hrefFor(f)} className="group flex gap-4 px-4 py-4 hover:bg-surface-2/50 focus-visible:bg-surface-2/50 sm:px-5">
              <PriorityBadge priority={f.priority} band={f.band} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span className="text-[15px] font-semibold group-hover:underline group-hover:decoration-accent group-hover:decoration-2 group-hover:underline-offset-4">{f.title}</span>
                  {f.state === "submission_incomplete" && <StateTag state={f.state} />}
                  {f.status === "withdrawn" && <span className="rounded-full border border-line px-2 py-0.5 text-[12px] text-muted">Withdrawn</span>}
                </p>
                <p className="mt-1 line-clamp-2 text-[13.5px] leading-snug text-muted">{f.summary}</p>
                <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-faint">
                  {showOrg && f.organisation && <span className="font-medium text-text">{f.organisation.name}</span>}
                  <span className="inline-flex items-center gap-1.5"><Icon size={13} aria-hidden /> {f.detector_label}</span>
                  <span>{monthLabel(f.period)}</span>
                  {f.subject_kind !== "case" && <span>{f.subject_label}</span>}
                </p>
              </div>
              <ArrowRight size={17} className="mt-1 shrink-0 text-faint opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
            </Link>
          </motion.li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------------------------ rule-by-month grid (the three outcomes) */

const ROW_DETECTORS: Record<string, string[]> = {
  escalation: ["missed_escalation", "late_escalation"],
  triage: ["late_triage"],
  "workflow:triage_before_close": ["closed_without_triage"],
  "workflow:bulk": ["bulk_closure"],
  export: ["export_missing"],
};

function detectorsFor(row: MatrixRow): string[] {
  return ROW_DETECTORS[row.key] ?? ROW_DETECTORS[row.kind] ?? [];
}

type Outcome = "gap" | "held" | "clear" | "none" | "unknown";

function outcomeOf(row: MatrixRow, month: string, exportsOk: boolean): { outcome: Outcome; text: string; title: string } {
  const cell = row.cells[month];
  if (row.kind === "export") {
    const status = cell?.status ?? "missing";
    if (status === "received") return { outcome: "clear", text: "Received", title: "The export arrived and could be read" };
    return { outcome: "held", text: status === "missing" ? "Missing" : "Unreadable", title: status === "missing" ? "Never arrived" : "Arrived but could not be read" };
  }
  if (!cell || (cell.checked ?? 0) === 0) {
    if (cell?.unknown) return { outcome: "unknown", text: `${cell.unknown} unknown`, title: `${cell.unknown} cases could not be checked: their asset is not in the inventory` };
    return exportsOk ? { outcome: "none", text: "Nothing due", title: "No evidence expected: the exports arrived and no case needed this check" }
      : { outcome: "held", text: "Held", title: "Submission incomplete: an export this check needs is missing" };
  }
  const gaps = cell.gaps ?? 0, held = cell.held ?? 0, checked = cell.checked ?? 0;
  if (gaps) return { outcome: "gap", text: `${gaps} of ${checked}`, title: `${gaps} potential gaps among ${checked} cases checked${held ? `, ${held} held back` : ""}` };
  if (held) return { outcome: "held", text: `${held} held`, title: `${held} of ${checked} held back: the case-events export for this month is missing` };
  return { outcome: "clear", text: `${checked} clear`, title: `All ${checked} cases checked met the rule` };
}

const OUTCOME_CLASS: Record<Outcome, string> = {
  gap: "bg-signal text-[#1a1a1a] font-semibold",
  held: "hatch border border-line text-text",
  clear: "bg-surface-2 text-muted",
  none: "border border-dashed border-line text-faint",
  unknown: "border border-line text-muted",
};

export function CheckMatrix({ summary, onPick }: { summary: FindingsSummary; onPick: (detectors: string[], month: string) => void }) {
  const months = summary.months;
  if (!summary.matrix.length || !months.length) return <p className="px-5 py-10 text-center text-muted">The checks have not run on any records yet.</p>;
  const exportRows = summary.matrix.filter((r) => r.kind === "export");
  const caseExportsOk = (m: string) => ["cases", "case_events"].every((k) => exportRows.find((r) => r.key === `export:${k}`)?.cells[m]?.status === "received");
  const groups: { title: string; rows: MatrixRow[] }[] = [
    { title: "Escalation rules", rows: summary.matrix.filter((r) => r.kind === "escalation") },
    { title: "Triage rules", rows: summary.matrix.filter((r) => r.kind === "triage") },
    { title: "Workflow standards", rows: summary.matrix.filter((r) => r.kind === "workflow") },
    { title: "Monthly exports", rows: exportRows },
  ].filter((g) => g.rows.length);
  return (
    <div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 px-5 pt-5 text-[12.5px] text-muted">
        <Legend cls={OUTCOME_CLASS.gap} text="Potential gap: the records needed arrived and show the rule was not met" />
        <Legend cls={OUTCOME_CLASS.held} text="Submission incomplete: an export is missing, so absences are held back" />
        <Legend cls={OUTCOME_CLASS.none} text="No evidence expected: nothing needed this check" />
        <Legend cls={OUTCOME_CLASS.clear} text="Clear" />
      </div>
      <div className="overflow-x-auto px-3 pb-4 sm:px-5">
        <table className="mt-3 w-full min-w-[640px] border-separate border-spacing-1 text-[13px]">
          <thead>
            <tr>
              <th className="w-[42%] text-left font-normal"><span className="sr-only">Rule</span></th>
              {months.map((m) => <th key={m} className="px-1 text-center font-medium text-muted">{monthLabel(m)}</th>)}
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.title}>
              <tr><th colSpan={months.length + 1} className="pt-4 pb-1 text-left text-[12.5px] font-semibold text-text">{g.title}</th></tr>
              {g.rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className="pr-3 text-left font-normal">
                    <span className="block text-[13.5px] leading-snug text-text">{row.label}</span>
                    <span className="block text-[12px] leading-snug text-faint">{row.detail}</span>
                  </th>
                  {months.map((m) => {
                    const o = outcomeOf(row, m, caseExportsOk(m));
                    const clickable = o.outcome === "gap" || (o.outcome === "held" && row.kind !== "export") || (row.kind === "export" && o.outcome === "held");
                    const body = <span className="inline-flex items-center gap-1">{o.outcome === "clear" && <Check size={13} aria-hidden />}{o.text}</span>;
                    return (
                      <td key={m} className="p-0">
                        {clickable ? (
                          <button type="button" title={o.title} onClick={() => onPick(detectorsFor(row), m)}
                            className={`h-10 w-full rounded-[8px] px-2 text-center text-[12.5px] transition-transform active:scale-[0.97] hover:brightness-95 ${OUTCOME_CLASS[o.outcome]}`}>
                            {body}<span className="sr-only">. Show these findings</span>
                          </button>
                        ) : (
                          <span title={o.title} className={`flex h-10 items-center justify-center rounded-[8px] px-2 text-[12.5px] ${OUTCOME_CLASS[o.outcome]}`}>{body}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}

function Legend({ cls, text }: { cls: string; text: string }) {
  return <span className="inline-flex items-center gap-2"><span className={`inline-block h-3.5 w-5 rounded-[4px] ${cls}`} aria-hidden />{text}</span>;
}

/* ------------------------------------------------------------------ the whole view for one organisation */

function Tile({ label, value, note, active, onClick, tone = "plain" }: {
  label: string; value: number; note: React.ReactNode; active: boolean; onClick: () => void; tone?: "signal" | "hatch" | "plain";
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={`rounded-[16px] border p-4 text-left transition-[border-color,transform] active:scale-[0.99] ${active ? "border-accent" : "border-line hover:border-muted"} bg-surface`}>
      <span className="flex items-center gap-2 text-[13px] text-muted">
        <span className={`inline-block size-2.5 rounded-[3px] ${tone === "signal" ? "bg-signal" : tone === "hatch" ? "hatch border border-line" : "bg-surface-2"}`} aria-hidden />
        {label}
      </span>
      <span className="mt-2 block text-[28px] leading-none font-semibold" style={{ fontStretch: "112%" }}>{num(value)}</span>
      <span className="mt-2 block text-[12.5px] text-muted">{note}</span>
    </button>
  );
}


export function FindingsView({ orgId, base, policiesHref }: { orgId: string; base: string; policiesHref: string }) {
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "grid" ? "grid" : "list";
  const [text, setText] = useState(params.get("q") ?? "");
  const q = useDebounced(text);
  const offset = Number(params.get("offset") ?? 0) || 0;
  const summary = useFindingsSummary(orgId);

  const update = (changes: Record<string, string | null>, keepOffset = false) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [k, v] of Object.entries(changes)) {
        next.delete(k);
        if (k === "detector" && v) v.split(",").forEach((d) => next.append("detector", d));
        else if (v) next.set(k, v);
      }
      if (!keepOffset) next.delete("offset");
      return next;
    }, { replace: true });
  };
  useEffect(() => {
    if ((params.get("q") ?? "") !== q) update({ q: q || null });
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const detectors = params.getAll("detector");
  const query: FindingQuery = {
    limit: PAGE, offset, detector: detectors.length ? detectors : undefined, state: params.get("state") ?? undefined,
    band: params.get("band") ?? undefined, period: params.get("period") ?? undefined, q: q || undefined,
    status: params.get("status") ?? undefined, sort: params.get("sort") ?? undefined,
  };
  const list = useQuery({ queryKey: ["findings", orgId, query], queryFn: () => api.findings.list(orgId, query), placeholderData: keepPreviousData, enabled: view === "list" });
  const filtered = useMemo(() => ["detector", "state", "band", "period", "q", "status"].some((k) => params.get(k)), [params]);

  if (summary.isPending) return <FindingsSkeleton />;
  if (summary.isError) return <p className="text-fault">{summary.error.message}</p>;
  const s = summary.data;
  const total = s.open_gaps + s.held_back;
  const nothingYet = !s.last_finished && total === 0;
  const state = params.get("state");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <RunStatus orgId={orgId} run={s.last_run} canRun={s.can_run} />
        <a href={api.findings.exportUrl(orgId, query)} className={`${buttonClass("ghost")} min-h-9 px-3 text-[13.5px]`} download>
          <Download size={15} aria-hidden /> Export as CSV
        </a>
      </div>

      {s.weaker.length > 0 && (
        <div className="flex gap-3 rounded-[14px] border border-line bg-surface px-4 py-3.5 text-[13.5px]">
          <TriangleAlert size={18} className="mt-0.5 shrink-0 text-fault" aria-hidden />
          <div>
            <p className="font-medium">{s.relation === "supervisor" ? "This entity's rules" : "Your rules"} ask less than the CyberSPECTRA baseline</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted">{s.weaker.map((w) => <li key={w}>{w}</li>)}</ul>
            <Link to={policiesHref} className="mt-1.5 inline-block font-medium underline decoration-accent decoration-2 underline-offset-4">See the rules and their history</Link>
          </div>
        </div>
      )}
      {s.rules_source === "baseline" && (
        <p className="text-[13.5px] text-muted">
          No rules are set for this workspace, so the records are checked against the CyberSPECTRA baseline. <Link to={policiesHref} className="font-medium text-text underline decoration-accent decoration-2 underline-offset-4">See the rules</Link>
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <Tile label="Potential gaps" value={s.open_gaps} tone="signal" active={state === "potential_gap"}
          onClick={() => update({ state: state === "potential_gap" ? null : "potential_gap", view: null, status: null })}
          note={<>{num(s.bands.high)} high, {num(s.bands.medium)} medium, {num(s.bands.low)} low priority</>} />
        <Tile label="Held back" value={s.held_back} tone="hatch" active={state === "submission_incomplete"}
          onClick={() => update({ state: state === "submission_incomplete" ? null : "submission_incomplete", view: null, status: null })}
          note="An export is missing, so these are not called gaps yet" />
        <Tile label="Withdrawn" value={s.withdrawn} active={params.get("status") === "withdrawn"}
          onClick={() => update({ status: params.get("status") === "withdrawn" ? null : "withdrawn", state: null, view: null })}
          note="No longer found after the records or rules changed" />
      </div>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Checks">
        {DETECTORS.map((d) => {
          const count = s.by_detector[d].potential_gap + s.by_detector[d].submission_incomplete;
          const on = detectors.length === 1 && detectors[0] === d;
          const Icon = DETECTOR[d].icon;
          return (
            <button key={d} type="button" aria-pressed={on} title={DETECTOR[d].plain}
              onClick={() => update({ detector: on ? null : d, view: null })}
              className={`inline-flex h-9 items-center gap-2 rounded-full border px-3 text-[13px] transition-colors ${on ? "border-accent bg-accent text-accent-ink" : "border-line bg-surface hover:border-muted"} ${count === 0 && !on ? "text-faint" : ""}`}>
              <Icon size={14} aria-hidden /> {DETECTOR[d].label} <span className={on ? "" : "text-muted"}>{num(count)}</span>
            </button>
          );
        })}
      </div>

      <div className="overflow-hidden rounded-[18px] border border-line bg-surface">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3 sm:px-5">
          <Segmented size="sm" label="View" value={view} onChange={(v) => update({ view: v === "grid" ? "grid" : null }, true)}
            options={[{ value: "list" as const, label: "Findings" }, { value: "grid" as const, label: "By rule and month" }]} />
          {view === "list" && (
            <>
              <SearchBox value={text} onChange={setText} placeholder="Search findings, cases or analysts" />
              <SelectField compact label="Priority" placeholder="Any priority" className="w-[150px]" value={params.get("band") ?? ""} onChange={(v) => update({ band: v || null })}
                options={[{ value: "", label: "Any priority" }, ...(["high", "medium", "low"] as const).map((b) => ({ value: b, label: `${BAND_LABEL[b]} priority` }))]} />
              <SelectField compact label="Month" placeholder="Any month" className="w-[170px]" value={params.get("period") ?? ""} onChange={(v) => update({ period: v || null })}
                options={[{ value: "", label: "Any month" }, ...s.months.map((m) => ({ value: m, label: monthLabel(m) }))]} />
              <SelectField compact label="Sort" placeholder="Highest priority first" className="w-[200px]" value={params.get("sort") ?? ""} onChange={(v) => update({ sort: v || null })}
                options={[{ value: "", label: "Highest priority first" }, { value: "period", label: "Latest month first" }, { value: "newest", label: "Newest found first" }]} />
              <AnimatePresence>
                {filtered && (
                  <motion.button type="button" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}
                    onClick={() => { setText(""); setParams(new URLSearchParams(), { replace: true }); }}
                    className="inline-flex h-10 items-center gap-1.5 rounded-[11px] px-3 text-[13.5px] text-muted hover:bg-surface-2 hover:text-text">
                    <FilterX size={15} aria-hidden /> Clear filters
                  </motion.button>
                )}
              </AnimatePresence>
            </>
          )}
        </div>
        {view === "grid" ? (
          <CheckMatrix summary={s} onPick={(ds, m) => update({ view: null, detector: ds.join(","), period: m, state: null, status: null })} />
        ) : (
          <FindingList items={list.data?.items} loading={list.isPending} fetching={list.isFetching && !list.isPending}
            hrefFor={(f) => `${base}/${f.id}`}
            empty={nothingYet ? (
              <span className="inline-flex flex-col items-center gap-2"><ListChecks size={22} className="text-faint" aria-hidden />
                No records have been checked yet. Findings appear here after the first export is imported.</span>
            ) : filtered ? "No findings match these filters." : (
              <span className="inline-flex flex-col items-center gap-2"><ShieldAlert size={22} className="text-ok" aria-hidden />
                No gaps found: every check passed on the records submitted.</span>
            )} />
        )}
      </div>
      {view === "list" && list.data && list.data.total > 0 && (
        <Pager total={list.data.total} offset={offset} fetching={list.isFetching} onChange={(o) => update({ offset: String(Math.max(0, o)) }, true)} />
      )}
    </div>
  );
}

export function FindingsSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading findings">
      <Skeleton className="h-9 w-72" />
      <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[104px] rounded-[16px]" />)}</div>
      <div className="flex gap-2">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-9 w-36 rounded-full" />)}</div>
      <Skeleton className="h-[420px] rounded-[18px]" />
    </div>
  );
}
