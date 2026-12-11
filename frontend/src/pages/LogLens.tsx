import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, ArrowRight, CalendarRange, CircleAlert, Clock, Columns3, Crosshair, FileText, LoaderCircle, Radio,
  Search, Send, ShieldAlert, TrendingUp, X, type LucideIcon,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { AppShell } from "../components/AppShell";
import { Dialog } from "../components/Dialog";
import { Dropzone } from "../components/Dropzone";
import { HoldButton } from "../components/HoldButton";
import { Histogram, HourGrid, LensTimeline, RankedValues, TimelineLegend } from "../components/lens/charts";
import { Panel } from "../components/records/Overview";
import { RequireWorkspace } from "../components/RequireWorkspace";
import { RollingNumber } from "../components/RollingNumber";
import { Button, Segmented, Skeleton } from "../components/ui";
import {
  ApiError, api, type LensColumn, type LensDataset, type LensFilters, type LensInsight, type LensRole, type LensSummary, type Me,
} from "../lib/api";
import { dateTime, fileSize, num } from "../lib/format";
import { addSeconds, duration, fmtDay, fmtWhen, fromUtc, toUtc, zoneLabel } from "../lib/lensTime";
import { toast } from "../lib/toast";

const entityOf = (me: Me) => me.memberships.find((m) => m.organisation.kind === "entity")!;
const canEdit = (me: Me) => !me.user.is_demo && ["entity_admin", "data_steward"].includes(entityOf(me).role);

const ROLE_LABEL: Record<LensRole, string> = {
  time: "Time", severity: "Severity", outcome: "Outcome", event: "Event type", source_ip: "Source address",
  destination_ip: "Destination address", user: "User", host: "Host", port: "Port", bytes: "Bytes", message: "Message",
};
const KIND_LABEL: Record<string, string> = {
  time: "Date and time", number: "Number", ip: "IP address", category: "Category", text: "Free text", id: "Identifier", empty: "Empty",
};

/* ================================================================== list page */

export function LogLens() {
  return (
    <RequireWorkspace workspace="entity">
      {(me) => (
        <AppShell me={me} workspace="entity" title="Log Lens">
          <LensHome me={me} />
        </AppShell>
      )}
    </RequireWorkspace>
  );
}

function LensHome({ me }: { me: Me }) {
  const orgId = entityOf(me).organisation.id;
  const client = useQueryClient();
  const navigate = useNavigate();
  const list = useQuery({ queryKey: ["lens", orgId], queryFn: () => api.lens.list(orgId),
    refetchInterval: (q) => (q.state.data?.some((d) => d.status === "processing") ? 1200 : false) });
  return (
    <div className="max-w-[1100px]">
      <div className="mb-6 max-w-[72ch]">
        <h2 className="text-[24px] leading-tight font-semibold" style={{ fontStretch: "115%" }}>Explore any log file</h2>
        <p className="mt-1.5 text-[15px] leading-relaxed text-muted">
          Drop in a web server log, syslog, firewall CEF, Zeek, Windows events, a cloud audit trail or any CSV, JSON or Parquet export.
          Log Lens works out what each column is and builds dashboards for that file: a timeline, the values that matter, quiet periods
          and concentrations. Click anything to filter everything else. Files here stay private to your organisation and are not
          official records until you send them on to Submissions.
        </p>
      </div>

      {canEdit(me) ? (
        <Dropzone<LensSummary>
          send={(f, onProgress) => api.lens.add(orgId, f, onProgress)}
          onDone={(d) => { client.invalidateQueries({ queryKey: ["lens", orgId] }); navigate(`/app/entity/lens/${d.id}`); }}
          title="Drop a log file here, or choose one"
          hint="Text logs, CSV, JSON, JSON lines or Parquet, up to 50 MB and 500,000 rows"
          accept=".log,.txt,.csv,.tsv,.json,.jsonl,.ndjson,.parquet,.cef,.syslog"
          readingText="Saving the file"
          label="Choose a log file, or drop it here"
        />
      ) : (
        <p className="rounded-[16px] border border-dashed border-line px-5 py-6 text-[14.5px] text-muted">
          {me.user.is_demo ? "The demo is read-only, so adding files is switched off. Four demo logs are ready to explore below." :
            "Only your entity admin or data steward can add files. You can explore every file below."}
        </p>
      )}
      <p className="mt-3 text-[13px] text-faint">Demo files to try: the demo/datasets/2-log-lens folder in the project. Nine formats, one week, one incident planted across them.</p>

      <section className="mt-10" aria-labelledby="lens-files">
        <h3 id="lens-files" className="mb-3 text-[16px] font-semibold">Files</h3>
        {list.isPending ? (
          <div className="grid gap-3 sm:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[104px] rounded-[16px]" />)}</div>
        ) : !list.data?.length ? (
          <p className="text-[14.5px] text-muted">No files yet.</p>
        ) : (
          <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
            {list.data.map((d, i) => (
              <motion.li key={d.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.04 }}>
                <Link to={`/app/entity/lens/${d.id}`}
                  className="group spotlight relative block h-full rounded-[16px] border border-line bg-surface p-4 transition-colors hover:border-accent/50"
                  onPointerMove={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
                    e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
                  }}>
                  <div className="flex items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-surface-2 text-accent"><FileText size={19} aria-hidden /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-semibold">{d.name}</p>
                      <p className="mt-0.5 text-[13px] text-muted">{d.format_label}, {fileSize(d.size_bytes)}{d.status === "ready" ? `, ${num(d.row_count)} rows` : ""}</p>
                    </div>
                    <ArrowRight size={16} className="mt-1 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-accent" aria-hidden />
                  </div>
                  <p className="mt-3 text-[13px] text-muted">
                    {d.status === "processing" ? <span className="inline-flex items-center gap-1.5"><LoaderCircle size={13} className="animate-spin" aria-hidden /> Reading the file</span>
                      : d.status === "failed" ? <span className="inline-flex items-center gap-1.5 text-fault"><CircleAlert size={13} aria-hidden /> {d.error}</span>
                      : d.time_range?.[0] ? `${fmtDay(d.time_range[0])} to ${fmtDay(d.time_range[1] ?? d.time_range[0])}, added ${dateTime(d.created_at)}`
                      : `No time column, added ${dateTime(d.created_at)}`}
                  </p>
                </Link>
              </motion.li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/* ================================================================== explorer */

export function LensExplorer() {
  const { lensId = "" } = useParams();
  return (
    <RequireWorkspace workspace="entity">
      {(me) => (
        <AppShell me={me} workspace="entity" title="Log Lens">
          <Explorer me={me} lensId={lensId} />
        </AppShell>
      )}
    </RequireWorkspace>
  );
}

function readFilters(raw: string | null): LensFilters {
  if (!raw) return {};
  try {
    const f = JSON.parse(raw);
    return typeof f === "object" && f ? f : {};
  } catch {
    return {};
  }
}

function useZone() {
  const [mode, setMode] = useState<"local" | "utc">(() => {
    try {
      return localStorage.getItem("cs-lens-zone") === "utc" ? "utc" : "local";
    } catch {
      return "local";
    }
  });
  const change = (m: "local" | "utc") => {
    setMode(m);
    try {
      localStorage.setItem("cs-lens-zone", m);
    } catch {
      /* storage unavailable */
    }
  };
  return { mode, setMode: change, tz: mode === "utc" ? 0 : -new Date().getTimezoneOffset() };
}

function Explorer({ me, lensId }: { me: Me; lensId: string }) {
  const orgId = entityOf(me).organisation.id;
  const navigate = useNavigate();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => readFilters(params.get("f")), [params]);
  const fKey = JSON.stringify(filters);
  const zone = useZone();
  const [columnsOpen, setColumnsOpen] = useState(false);

  const dataset = useQuery({ queryKey: ["lens", orgId, lensId], queryFn: () => api.lens.get(orgId, lensId),
    refetchInterval: (q) => (q.state.data?.status === "processing" ? 1000 : false) });
  const ready = dataset.data?.status === "ready";
  const view = useQuery({ queryKey: ["lens-view", orgId, lensId, fKey, zone.tz], queryFn: () => api.lens.view(orgId, lensId, filters, zone.tz),
    enabled: ready, placeholderData: keepPreviousData });

  const setFilters = (next: LensFilters) => {
    const clean: LensFilters = {};
    if (next.time) clean.time = next.time;
    if (next.values?.length) clean.values = next.values;
    if (next.ranges?.length) clean.ranges = next.ranges;
    if (next.q) clean.q = next.q;
    const p = new URLSearchParams(params);
    if (Object.keys(clean).length) p.set("f", JSON.stringify(clean));
    else p.delete("f");
    setParams(p, { replace: false });
  };
  const toggleValue = (col: string, value: string | null, exclude = false) => {
    const values = [...(filters.values ?? [])];
    const i = values.findIndex((v) => v.col === col && !!v.exclude === exclude);
    if (i === -1) values.push({ col, values: [value], ...(exclude ? { exclude: true } : {}) });
    else {
      const has = values[i].values.includes(value);
      const nextVals = has ? values[i].values.filter((x) => x !== value) : [...values[i].values, value];
      if (nextVals.length) values[i] = { ...values[i], values: nextVals.slice(0, 50) };
      else values.splice(i, 1);
    }
    setFilters({ ...filters, values });
  };
  const setTime = (fromLocal: string, toLocal: string) => setFilters({ ...filters, time: [toUtc(fromLocal, zone.tz), toUtc(toLocal, zone.tz)] });

  const send = useMutation({
    mutationFn: () => api.lens.send(orgId, lensId),
    onSuccess: (r) => { toast("Sent to Submissions. Check the mapping, then import.", "ok"); navigate(`/app/entity/submissions/${r.upload_id}`); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "Could not send the file.", "fault"),
  });
  const remove = useMutation({
    mutationFn: () => api.lens.remove(orgId, lensId),
    onSuccess: () => { client.invalidateQueries({ queryKey: ["lens", orgId] }); toast("File removed from Log Lens.", "ok"); navigate("/app/entity/lens"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "Could not remove the file.", "fault"),
  });

  if (dataset.isPending) return <ExplorerSkeleton />;
  if (dataset.isError) return <p className="text-fault">{dataset.error.message}</p>;
  const d = dataset.data;
  const columns = new Map(d.profile.columns?.map((c) => [c.key, c]) ?? []);
  const colName = (k: string) => columns.get(k)?.name ?? k;

  return (
    <div className="max-w-[1240px]">
      <Link to="/app/entity/lens" className="mb-4 inline-flex items-center gap-1.5 text-[13.5px] text-muted hover:text-accent"><ArrowLeft size={15} aria-hidden /> All files</Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="truncate text-[24px] leading-tight font-semibold" style={{ fontStretch: "112%" }}>{d.name}</h2>
          <p className="mt-1 text-[14px] text-muted">
            {d.format_label}, {fileSize(d.size_bytes)}{ready && `, ${num(d.row_count)} rows, ${d.profile.columns.length} columns`}
            {ready && d.profile.time_range?.[0] && ` from ${fmtWhen(fromUtc(d.profile.time_range[0] + "Z", zone.tz))} to ${fmtWhen(fromUtc((d.profile.time_range[1] ?? d.profile.time_range[0]) + "Z", zone.tz))}`}
          </p>
        </div>
        {ready && (
          <div className="flex flex-wrap items-center gap-2">
            <Segmented size="sm" label="Times shown in" value={zone.mode} onChange={zone.setMode}
              options={[{ value: "local", label: `Local (${zoneLabel(-new Date().getTimezoneOffset())})` }, { value: "utc", label: "UTC" }]} />
            <Button variant="secondary" onClick={() => setColumnsOpen(true)}><Columns3 size={15} aria-hidden /> Columns</Button>
            {canEdit(me) && d.can_send && <Button variant="secondary" loading={send.isPending} onClick={() => send.mutate()}><Send size={15} aria-hidden /> Send to Submissions</Button>}
            {canEdit(me) && <HoldButton onConfirm={() => remove.mutate()} />}
          </div>
        )}
      </div>

      {d.status === "processing" && (
        <div className="mt-8 flex items-center gap-3 rounded-[16px] border border-line bg-surface px-5 py-6 text-[15px]">
          <LoaderCircle className="animate-spin text-accent" size={20} aria-hidden /> Reading the file, working out its columns and building the dashboards.
        </div>
      )}
      {d.status === "failed" && (
        <div className="mt-8 flex items-start gap-3 rounded-[16px] bg-fault-soft px-5 py-5 text-[15px] text-fault" role="alert">
          <CircleAlert size={19} className="mt-0.5 shrink-0" aria-hidden />
          <div><p className="font-medium">This file could not be read.</p><p className="mt-1">{d.error}</p></div>
        </div>
      )}

      {ready && (
        <>
          <FilterBar d={d} filters={filters} setFilters={setFilters} colName={colName} tz={zone.tz}
            matched={view.data?.matched} total={d.row_count} loading={view.isFetching} toggleValue={toggleValue} />

          {view.isPending ? <ExplorerSkeleton bare /> : view.isError ? <p className="mt-6 text-fault">{view.error.message}</p> : (
            <div className={`transition-opacity duration-200 ${view.isFetching ? "opacity-70" : ""}`}>
              {view.data.insights.length > 0 && (
                <ul className="m-0 mt-5 grid list-none gap-3 p-0 md:grid-cols-2" aria-label="What stands out">
                  {view.data.insights.map((ins, i) => (
                    <InsightCard key={`${ins.kind}-${i}`} insight={ins} index={i}
                      onApply={() => applyInsight(ins, filters, setFilters, zone.tz, view.data!.timeline?.bucket_seconds ?? 3600)} />
                  ))}
                </ul>
              )}

              {view.data.timeline ? (
                <Panel className="mt-5" title={`Events per ${view.data.timeline.bucket}`}
                  note={`${zoneLabel(view.data.timeline.tz_minutes)}. Drag across the bars to zoom into a time range.${view.data.timeline.split_name ? ` Colours show ${view.data.timeline.split_name}.` : ""}`}
                  action={<TimelineLegend timeline={view.data.timeline} />}>
                  <LensTimeline timeline={view.data.timeline} onSelect={setTime} />
                </Panel>
              ) : (
                <p className="mt-5 rounded-[16px] border border-dashed border-line px-5 py-4 text-[14px] text-muted">This file has no column with readable times, so there is no timeline.</p>
              )}

              {view.data.panels.length > 0 && (
                <div className="mt-5 grid gap-5 lg:grid-cols-2">
                  {view.data.panels.map((p) => (
                    <Panel key={p.key} title={p.name} note={`${p.role ? `${ROLE_LABEL[p.role]}, ` : ""}${num(p.distinct)} different value${p.distinct === 1 ? "" : "s"}`}>
                      <RankedValues panel={p} onInclude={(v) => toggleValue(p.key, v)} onExclude={(v) => toggleValue(p.key, v, true)} />
                    </Panel>
                  ))}
                </div>
              )}

              {(view.data.heatmap || view.data.numbers.length > 0) && (
                <div className="mt-5 grid gap-5 lg:grid-cols-2">
                  {view.data.heatmap && (
                    <Panel title="Busy hours" note={`Events by weekday and hour, ${zoneLabel(zone.tz)}.`}><HourGrid grid={view.data.heatmap} /></Panel>
                  )}
                  {view.data.numbers.map((n) => (
                    <Panel key={n.key} title={n.name} note={`${n.role ? `${ROLE_LABEL[n.role]}, ` : ""}${num(n.count)} values. Click a bar to keep that range.`}>
                      <Histogram data={n} onRange={(min, max) => setFilters({ ...filters, ranges: [...(filters.ranges ?? []).filter((r) => r.col !== n.key), { col: n.key, min, max }] })} />
                    </Panel>
                  ))}
                </div>
              )}

              <RowsTable orgId={orgId} d={d} filters={filters} fKey={fKey} tz={zone.tz} matched={view.data.matched} />
              {d.profile.issues.length > 0 && <QualityNotes issues={d.profile.issues} />}
            </div>
          )}
          <ColumnsDialog open={columnsOpen} onClose={() => setColumnsOpen(false)} columns={d.profile.columns} />
        </>
      )}
    </div>
  );
}

function applyInsight(ins: LensInsight, filters: LensFilters, setFilters: (f: LensFilters) => void, tz: number, bucket: number) {
  if (ins.kind === "silence") {
    // Widen the window to an hour or so either side, so the quiet stretch shows between the events around it.
    const pad = Math.max(3600, Math.round(ins.seconds / 4));
    setFilters({ ...filters, time: [toUtc(addSeconds(ins.from, -pad), tz), toUtc(addSeconds(ins.to, pad), tz)] });
  } else if (ins.kind === "peak") {
    setFilters({ ...filters, time: [toUtc(ins.at, tz), toUtc(addSeconds(ins.at, bucket), tz)] });
  } else if (ins.kind === "concentration") {
    setFilters({ ...filters, values: [...(filters.values ?? []).filter((v) => v.col !== ins.key), { col: ins.key, values: [ins.value] }] });
  } else if (ins.kind === "failure") {
    setFilters({ ...filters, values: [...(filters.values ?? []).filter((v) => v.col !== ins.key), { col: ins.key, values: ins.values.slice(0, 50) }] });
  }
}

/* ------------------------------------------------------------------ insight card */

const INSIGHT: Record<LensInsight["kind"], { icon: LucideIcon; title: string; action?: string }> = {
  silence: { icon: Radio, title: "A quiet stretch", action: "Zoom in" },
  peak: { icon: TrendingUp, title: "A spike", action: "Zoom in" },
  concentration: { icon: Crosshair, title: "One value dominates", action: "Filter to it" },
  failure: { icon: ShieldAlert, title: "Failures", action: "Show them" },
  quality: { icon: CircleAlert, title: "Data quality" },
};

function insightText(ins: LensInsight): string {
  switch (ins.kind) {
    case "silence":
      return `No events at all from ${fmtWhen(ins.from)} to ${fmtWhen(ins.to)} (${duration(ins.seconds)}), when the usual gap is ${duration(ins.usual_seconds)}. A source that stops sending can hide activity.`;
    case "peak":
      return `${num(ins.count)} events in the ${ins.bucket} from ${fmtWhen(ins.at)}, ${ins.ratio} times the typical ${ins.bucket}.`;
    case "concentration":
      return `${ins.value} accounts for ${Math.round((ins.count / ins.rows) * 100)}% of matching events in ${ins.column} (${num(ins.count)} of ${num(ins.rows)}).`;
    case "failure":
      return `${Math.round((ins.count / ins.rows) * 100)}% of matching events have a failure-type ${ins.column} (${num(ins.count)} of ${num(ins.rows)}): ${ins.values.slice(0, 4).join(", ")}.`;
    default:
      return ins.text;
  }
}

function InsightCard({ insight, index, onApply }: { insight: LensInsight; index: number; onApply: () => void }) {
  const meta = INSIGHT[insight.kind];
  const strong = insight.kind === "silence" || insight.kind === "failure";
  return (
    <motion.li initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.05 }}
      className={`flex items-start gap-3 rounded-[16px] border p-4 ${strong ? "border-signal/70 bg-signal/[0.08]" : "border-line bg-surface"}`}>
      <span className={`flex size-9 shrink-0 items-center justify-center rounded-[10px] ${strong ? "bg-signal text-[#1a1a1a]" : "bg-surface-2 text-accent"}`}>
        <meta.icon size={17} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold">{meta.title}</p>
        <p className="mt-0.5 text-[13.5px] leading-relaxed text-muted">{insightText(insight)}</p>
        {meta.action && (
          <button type="button" onClick={onApply} className="mt-2 inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:underline">
            {meta.action} <ArrowRight size={13} aria-hidden />
          </button>
        )}
      </div>
    </motion.li>
  );
}

/* ------------------------------------------------------------------ filter bar */

function FilterBar({ d, filters, setFilters, colName, tz, matched, total, loading, toggleValue }: {
  d: LensDataset; filters: LensFilters; setFilters: (f: LensFilters) => void; colName: (k: string) => string; tz: number;
  matched?: number; total: number; loading: boolean; toggleValue: (col: string, v: string | null, exclude?: boolean) => void;
}) {
  const [text, setText] = useState(filters.q ?? "");
  const latest = useRef(filters);
  useEffect(() => { latest.current = filters; }, [filters]);
  useEffect(() => {
    const t = setTimeout(() => {
      const q = text.trim().slice(0, 200);
      if ((latest.current.q ?? "") !== q) setFilters({ ...latest.current, q: q || undefined });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  const active = (filters.values?.length ?? 0) + (filters.ranges?.length ?? 0) + (filters.time ? 1 : 0) + (filters.q ? 1 : 0);

  return (
    <div className="sticky top-0 z-20 -mx-1 mt-6 rounded-[18px] border border-line bg-surface/95 px-4 py-3.5 backdrop-blur supports-[backdrop-filter]:bg-surface/85">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex items-baseline gap-1.5 text-[14px] text-muted" aria-live="polite">
          <RollingNumber value={matched ?? total} height={26} className="text-[22px] font-semibold text-text" />
          <span>of {num(total)} events</span>
          {loading && <LoaderCircle size={14} className="animate-spin self-center text-faint" aria-label="Updating" />}
        </p>
        <label className="relative ml-auto min-w-[220px] flex-1 sm:max-w-[340px]">
          <span className="sr-only">Search every text column</span>
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" aria-hidden />
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder="Search, for example an IP or a user"
            className="h-10 w-full rounded-[12px] border border-line bg-bg pr-3 pl-9 text-[14px] outline-none placeholder:text-faint focus:border-accent" />
        </label>
      </div>
      {active > 0 && (
        <ul className="m-0 mt-3 flex list-none flex-wrap items-center gap-2 p-0" aria-label="Active filters">
          <AnimatePresence initial={false}>
            {filters.time && (
              <Chip key="time" icon={CalendarRange} onRemove={() => setFilters({ ...filters, time: undefined })}>
                {fmtWhen(fromUtc(filters.time[0], tz))} to {fmtWhen(fromUtc(filters.time[1], tz))}
              </Chip>
            )}
            {filters.values?.flatMap((f) => f.values.map((v) => (
              <Chip key={`${f.col}-${f.exclude ? "x" : "i"}-${v}`} onRemove={() => toggleValue(f.col, v, !!f.exclude)} exclude={!!f.exclude}>
                <span className="text-muted">{colName(f.col)}</span> {f.exclude ? "is not" : "is"} <span className="font-medium">{v ?? "(empty)"}</span>
              </Chip>
            )))}
            {filters.ranges?.map((r) => (
              <Chip key={`r-${r.col}`} onRemove={() => setFilters({ ...filters, ranges: filters.ranges?.filter((x) => x.col !== r.col) })}>
                <span className="text-muted">{colName(r.col)}</span> {num(r.min)} to {num(r.max)}
              </Chip>
            ))}
            {filters.q && (
              <Chip key="q" icon={Search} onRemove={() => { setText(""); setFilters({ ...filters, q: undefined }); }}>
                contains <span className="font-medium">{filters.q}</span>
              </Chip>
            )}
          </AnimatePresence>
          <li><button type="button" onClick={() => { setText(""); setFilters({}); }} className="px-1 text-[13px] text-muted hover:text-accent">Clear all</button></li>
        </ul>
      )}
      {d.profile.truncated && <p className="mt-2 text-[12.5px] text-faint">Only the first 500,000 rows were loaded.</p>}
    </div>
  );
}

function Chip({ children, onRemove, icon: Icon, exclude = false }: { children: React.ReactNode; onRemove: () => void; icon?: LucideIcon; exclude?: boolean }) {
  return (
    <motion.li layout initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.92 }} transition={{ duration: 0.15 }}
      className={`inline-flex max-w-full items-center gap-1.5 rounded-[10px] border py-1 pr-1 pl-2.5 text-[13px] ${exclude ? "border-line border-dashed bg-bg" : "border-accent/40 bg-accent/[0.07]"}`}>
      {Icon && <Icon size={13} className="shrink-0 text-muted" aria-hidden />}
      <span className="truncate">{children}</span>
      <button type="button" onClick={onRemove} aria-label="Remove this filter" className="flex size-6 shrink-0 items-center justify-center rounded-[7px] text-muted hover:bg-surface-2 hover:text-text">
        <X size={13} aria-hidden />
      </button>
    </motion.li>
  );
}

/* ------------------------------------------------------------------ rows table (virtualised) */

const ROW_H = 36;
const VIEW_H = 520;
const WIDTH: Record<string, number> = { time: 172, number: 110, ip: 140, category: 160, id: 200, text: 380, empty: 100 };

function RowsTable({ orgId, d, filters, fKey, tz, matched }: { orgId: string; d: LensDataset; filters: LensFilters; fKey: string; tz: number; matched: number }) {
  const [scroll, setScroll] = useState(0);
  const [open, setOpen] = useState<(string | number | null)[] | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const pages = useInfiniteQuery({
    queryKey: ["lens-rows", orgId, d.id, fKey, tz],
    queryFn: ({ pageParam }) => api.lens.rows(orgId, d.id, filters, tz, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.rows.length === 200 ? last.offset + 200 : undefined),
  });
  useEffect(() => { box.current?.scrollTo({ top: 0 }); }, [fKey]);
  const keys = pages.data?.pages[0]?.keys ?? [];
  const rows = useMemo(() => pages.data?.pages.flatMap((p) => p.rows) ?? [], [pages.data]);
  // The parser's own line number repeats the row number, so it is left out of the table.
  const cols: LensColumn[] = keys.map((k) => d.profile.columns.find((c) => c.key === k)!)
    .filter((c) => c && !(c.name === "line" && c.kind === "id"));
  const timeIndex = cols.findIndex((c) => c.key === d.profile.time_key);
  const ordered = timeIndex > 0 ? [cols[timeIndex], ...cols.filter((_, i) => i !== timeIndex)] : cols;
  const width = ordered.reduce((a, c) => a + (WIDTH[c.kind] ?? 160), 64);
  const first = Math.max(0, Math.floor(scroll / ROW_H) - 8);
  const last = Math.min(rows.length, Math.ceil((scroll + VIEW_H) / ROW_H) + 8);

  useEffect(() => {
    if (last >= rows.length - 20 && pages.hasNextPage && !pages.isFetchingNextPage) pages.fetchNextPage();
  }, [last, rows.length, pages]);

  const cell = (c: LensColumn, row: (string | number | null)[]) => {
    const v = row[keys.indexOf(c.key) + 1];
    if (v === null || v === undefined) return <span className="text-faint">–</span>;
    if (c.kind === "time" && typeof v === "string") return fmtWhen(v, true);
    if (typeof v === "number") return num(v);
    return String(v);
  };

  return (
    <Panel className="mt-5" title="Matching rows" note={`${num(matched)} rows, newest first. Scroll to load more; click a row to see every field.`}>
      {pages.isPending ? <Skeleton className="h-[200px] w-full" /> : (
        <div ref={box} onScroll={(e) => setScroll(e.currentTarget.scrollTop)} className="relative overflow-auto rounded-[12px] border border-line" style={{ height: Math.min(VIEW_H, rows.length * ROW_H + ROW_H + 2) || ROW_H * 3 }}>
          <div style={{ width, minWidth: "100%" }}>
            <div className="sticky top-0 z-10 flex border-b border-line bg-surface-2 text-[12.5px] font-medium text-muted" style={{ height: ROW_H }}>
              <span className="flex w-16 shrink-0 items-center px-3 text-faint">Row</span>
              {ordered.map((c) => <span key={c.key} className="flex shrink-0 items-center truncate px-3" style={{ width: WIDTH[c.kind] ?? 160 }} title={c.name}>{c.name}</span>)}
            </div>
            <div className="relative" style={{ height: rows.length * ROW_H }}>
              {rows.slice(first, last).map((row, i) => {
                const index = first + i;
                return (
                  <button key={String(row[0])} type="button" onClick={() => setOpen(row)}
                    className="absolute left-0 flex w-full border-b border-line/60 text-left text-[13px] hover:bg-surface-2/60 focus-visible:bg-surface-2"
                    style={{ top: index * ROW_H, height: ROW_H }}>
                    <span className="flex w-16 shrink-0 items-center px-3 text-[12px] text-faint">{num(Number(row[0]))}</span>
                    {ordered.map((c) => (
                      <span key={c.key} className={`flex shrink-0 items-center truncate px-3 ${c.kind === "number" ? "justify-end" : ""}`} style={{ width: WIDTH[c.kind] ?? 160 }}>
                        <span className="truncate">{cell(c, row)}</span>
                      </span>
                    ))}
                  </button>
                );
              })}
            </div>
            {rows.length === 0 && <p className="px-4 py-6 text-[14px] text-muted">No rows match the current filters.</p>}
          </div>
        </div>
      )}
      <Dialog open={open !== null} onClose={() => setOpen(null)} title={open ? `Row ${num(Number(open[0]))}` : "Row"} width="max-w-[640px]">
        {open && (
          <dl className="m-0 max-h-[60vh] space-y-0 overflow-auto">
            {ordered.map((c) => (
              <div key={c.key} className="grid grid-cols-[180px_1fr] gap-3 border-b border-line py-2 text-[13.5px] last:border-0">
                <dt className="truncate text-muted" title={c.name}>{c.name}{c.role && <span className="block text-[11.5px] text-faint">{ROLE_LABEL[c.role]}</span>}</dt>
                <dd className="m-0 break-words whitespace-pre-wrap">{cell(c, open)}</dd>
              </div>
            ))}
          </dl>
        )}
      </Dialog>
    </Panel>
  );
}

/* ------------------------------------------------------------------ columns, quality, skeleton */

function ColumnsDialog({ open, onClose, columns }: { open: boolean; onClose: () => void; columns: LensColumn[] }) {
  return (
    <Dialog open={open} onClose={onClose} title="What Log Lens found in each column" width="max-w-[760px]">
      <p className="-mt-1 mb-3 text-[13.5px] text-muted">Kinds come from the values themselves; meanings from the name and the kind together. They decide which charts you see.</p>
      <div className="max-h-[60vh] overflow-auto rounded-[12px] border border-line">
        <table className="w-full text-left text-[13px]">
          <thead className="sticky top-0 bg-surface-2 text-muted">
            <tr><th className="px-3 py-2 font-medium">Column</th><th className="px-3 py-2 font-medium">Kind</th><th className="px-3 py-2 font-medium">Meaning</th>
              <th className="px-3 py-2 text-right font-medium">Filled</th><th className="px-3 py-2 text-right font-medium">Different values</th></tr>
          </thead>
          <tbody>
            {columns.map((c) => (
              <tr key={c.key} className="border-t border-line">
                <td className="max-w-[240px] truncate px-3 py-2 font-medium" title={c.name}>{c.name}</td>
                <td className="px-3 py-2 text-muted">{KIND_LABEL[c.kind]}</td>
                <td className="px-3 py-2">{c.role ? ROLE_LABEL[c.role] : <span className="text-faint">–</span>}</td>
                <td className="px-3 py-2 text-right text-muted">{num(c.non_empty)}</td>
                <td className="px-3 py-2 text-right text-muted">{num(c.distinct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Dialog>
  );
}

function QualityNotes({ issues }: { issues: { level: string; message: string }[] }) {
  return (
    <Panel className="mt-5" title="Notes on this file" note="What Log Lens noticed while reading it.">
      <ul className="m-0 list-none space-y-2 p-0">
        {issues.map((i) => (
          <li key={i.message} className="flex items-start gap-2 text-[13.5px]">
            {i.level === "warning" ? <CircleAlert size={15} className="mt-0.5 shrink-0 text-fault" aria-hidden /> : <Clock size={15} className="mt-0.5 shrink-0 text-faint" aria-hidden />}
            <span>{i.message}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function ExplorerSkeleton({ bare = false }: { bare?: boolean }) {
  return (
    <div className="mt-6 space-y-5" aria-busy="true" aria-label="Loading">
      {!bare && <Skeleton className="h-8 w-80" />}
      <div className="grid gap-3 md:grid-cols-2"><Skeleton className="h-[96px] rounded-[16px]" /><Skeleton className="h-[96px] rounded-[16px]" /></div>
      <Skeleton className="h-[280px] rounded-[18px]" />
      <div className="grid gap-5 lg:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[260px] rounded-[18px]" />)}</div>
    </div>
  );
}

