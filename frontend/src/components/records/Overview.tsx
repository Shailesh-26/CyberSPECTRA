import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, BellRing, CalendarClock, Clock3, FileWarning, FolderKanban, Radio, ShieldAlert, Stamp, Timer, Unplug, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { Link } from "react-router";

import type { Overview } from "../../lib/api";
import { api } from "../../lib/api";
import { day, minutes, num, pct } from "../../lib/format";
import { AlertVolumeChart, AnimatedNumber, RankedBars, SeverityLegend, ShareBar, Sparkline, SubmissionMatrix } from "../charts";
import { DETECTOR, DETECTORS } from "../../lib/findings";
import { RunStatus } from "../findings/parts";
import { useFindingsSummary } from "../findings/useFindingsSummary";
import { Skeleton } from "../ui";
import { ProvenanceBadge } from "./ProvenanceBadge";
import { SampleData } from "./SampleData";

export function Panel({ title, note, children, className = "", action }: { title: string; note?: string; children: React.ReactNode; className?: string; action?: React.ReactNode }) {
  return (
    <motion.section
      className={`rounded-[18px] border border-line bg-surface p-5 sm:p-6 ${className}`}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.15, ease: [0.2, 0.7, 0.1, 1] }}
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[15.5px] font-semibold">{title}</h3>
          {note && <p className="mt-0.5 text-[13px] leading-snug text-muted">{note}</p>}
        </div>
        {action}
      </div>
      {children}
    </motion.section>
  );
}

function Kpi({ icon: Icon, label, value, format, note, children, index, to, hint }: {
  icon: LucideIcon; label: string; value: number; format?: (n: number) => string; note: React.ReactNode; children?: React.ReactNode;
  index: number; to: string; hint: string;
}) {
  // The border lights up where the pointer is (a spotlight), and the whole tile opens the matching records.
  const track = (e: React.PointerEvent<HTMLAnchorElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
  };
  return (
    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: index * 0.06, ease: [0.2, 0.7, 0.1, 1] }}>
      <Link
        to={to}
        onPointerMove={track}
        aria-label={`${label}: ${hint}`}
        className="spotlight group relative block h-full overflow-hidden rounded-[18px] border border-line bg-surface p-5 transition-[border-color,transform,box-shadow] duration-300 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-black/5 active:scale-[0.99]"
      >
        <div className="flex items-center gap-2 text-[13px] text-muted">
          <Icon size={16} strokeWidth={1.9} className="text-accent" aria-hidden />
          <span className="flex-1">{label}</span>
          <span className="flex items-center gap-1 text-[12px] opacity-0 transition-[opacity,transform] duration-300 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:opacity-100 -translate-x-1">
            {hint} <ArrowUpRight size={14} aria-hidden />
          </span>
        </div>
        <p className="mt-3 text-[30px] leading-none font-semibold tracking-tight" style={{ fontStretch: "112%" }}>
          <AnimatedNumber value={value} format={format} />
        </p>
        <div className="mt-2 text-[13px] leading-snug text-muted">{note}</div>
        {children}
      </Link>
    </motion.div>
  );
}

type Signal = { icon: LucideIcon; count: number; title: string; text: string; to?: string };

function Signals({ items }: { items: Signal[] }) {
  return (
    <ul className="m-0 list-none divide-y divide-line p-0">
      {items.map((s, i) => {
        const raised = s.count > 0;
        const body = (
          <>
            <span className={`flex size-9 shrink-0 items-center justify-center rounded-[10px] ${raised ? "bg-signal text-[#1a1a1a]" : "bg-surface-2 text-muted"}`}>
              <s.icon size={17} strokeWidth={1.9} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14.5px] font-medium">{s.title}</span>
              <span className="mt-0.5 block text-[13px] leading-snug text-muted">{s.text}</span>
            </span>
            <span className={`text-[20px] font-semibold ${raised ? "" : "text-faint"}`}>{num(s.count)}</span>
            {s.to && <ArrowUpRight size={16} className="text-faint transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-accent" aria-hidden />}
          </>
        );
        return (
          <motion.li key={s.title} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 + i * 0.05 }}>
            {s.to ? (
              <Link to={s.to} className="group -mx-2 flex items-center gap-3.5 rounded-[12px] px-2 py-3 hover:bg-surface-2/60">{body}</Link>
            ) : (
              <div className="flex items-center gap-3.5 py-3">{body}</div>
            )}
          </motion.li>
        );
      })}
    </ul>
  );
}

export function OverviewSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading the overview">
      <div className="space-y-2"><Skeleton className="h-7 w-72 max-w-full" /><Skeleton className="h-4 w-96 max-w-full" /></div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-[18px] border border-line bg-surface p-5">
            <Skeleton className="h-4 w-28" /><Skeleton className="mt-4 h-8 w-24" /><Skeleton className="mt-3 h-3.5 w-40" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <div className="rounded-[18px] border border-line bg-surface p-6">
          <Skeleton className="h-4 w-40" />
          <div className="mt-6 flex h-[200px] items-end gap-1">
            {Array.from({ length: 40 }, (_, i) => <Skeleton key={i} className="flex-1" style={{ height: `${30 + ((i * 37) % 60)}%` }} />)}
          </div>
        </div>
        <div className="rounded-[18px] border border-line bg-surface p-6 space-y-3">
          <Skeleton className="h-4 w-32" /><Skeleton className="h-3 w-full" />
          {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-5 w-full" />)}
        </div>
      </div>
    </div>
  );
}

/** The dashboard for one organisation. `base` is where record links point (entity or supervisor view). */
export function OrgOverview({ orgId, base, canManage = false, heading = true }: { orgId: string; base: string; canManage?: boolean; heading?: boolean }) {
  const overview = useQuery({ queryKey: ["overview", orgId], queryFn: () => api.records.overview(orgId) });
  if (overview.isPending) return <OverviewSkeleton />;
  if (overview.isError) return <p className="text-[15px] text-fault">{overview.error.message}</p>;
  const o = overview.data;
  if (!o.has_data) return <SampleData orgId={orgId} canManage={canManage} />;
  return <OverviewBody o={o} base={base} heading={heading} />;
}

function OverviewBody({ o, base, heading }: { o: Overview; base: string; heading: boolean }) {
  const i = o.indicators;
  const last30 = o.daily.slice(-30).map((d) => d.low + d.medium + d.high + d.critical);
  const signals: Signal[] = [
    { icon: ShieldAlert, count: i.qualifying_without_escalation, title: "Closed without the required escalation",
      text: `High or critical cases on high-criticality assets with no escalation recorded (${pct(i.qualifying_without_escalation, i.qualifying)} of ${num(i.qualifying)}).`,
      to: `${base}/records?flag=missed_escalation` },
    { icon: Timer, count: i.late_triage, title: "Triage started after the policy limit",
      text: "Critical cases not picked up within 15 minutes, or high ones on critical assets within 30.", to: `${base}/records?flag=late_triage` },
    { icon: Radio, count: i.silent_sources, title: "Expected log sources that went silent",
      text: "Sources in the coverage registry with 3 or more days without events (retired assets excluded).", to: `${base}/coverage` },
    { icon: Unplug, count: i.unmonitored_expected, title: "Expected log sources never connected",
      text: "The registry says these should feed the SOC; nothing was ever received.", to: `${base}/coverage` },
    { icon: Stamp, count: i.closure_bursts, title: "Bursts of closures",
      text: `Ten-minute windows where one analyst closed 8 or more cases. ${i.closed_without_triage} closed cases have no triage recorded.`,
      to: `${base}/records?flag=no_triage` },
    { icon: FileWarning, count: i.missing_exports + i.failed_exports, title: "Exports missing or unreadable",
      text: "Months where an expected export never arrived or could not be read: findings there are 'submission incomplete'." },
  ];
  return (
    <div className="space-y-5">
      {heading && (
        <motion.div className="flex flex-wrap items-end justify-between gap-4" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <div>
            <h2 className="text-[26px] leading-tight font-semibold" style={{ fontStretch: "115%" }}>{o.organisation.name}</h2>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-muted">
              <CalendarClock size={15} aria-hidden /> {day(o.window_start!)} to {day(o.window_end!)}
              {[...new Set(o.datasets.map((d) => d.provenance))].map((p) => <ProvenanceBadge key={p} provenance={p} />)}
              {o.datasets.length > 1 && <span className="text-[13px] text-faint">from {o.datasets.length} datasets</span>}
            </p>
          </div>
        </motion.div>
      )}

      <FindingsPanel orgId={o.organisation.id} base={base} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi index={0} icon={BellRing} label="Alerts" value={i.alerts} to={`${base}/records?tab=alerts`} hint="Browse alerts" note={`${num(Math.round(i.alerts / Math.max(1, o.daily.length)))} a day on average`}>
          <Sparkline values={last30} className="absolute right-4 bottom-5 opacity-80" width={96} height={28} />
        </Kpi>
        <Kpi index={1} icon={FolderKanban} label="Cases" value={i.cases} to={`${base}/records`} hint="Browse cases" note={<><span className="font-medium text-text">{num(i.open_cases)}</span> still open</>} />
        <Kpi index={2} icon={Clock3} label="Median time to triage" value={i.median_triage_minutes ?? 0} format={(n) => minutes(n)}
          to={`${base}/records?flag=late_triage`} hint="See late ones"
          note={<>1 in 10 waited over <span className="font-medium text-text">{minutes(i.p90_triage_minutes)}</span></>} />
        <Kpi index={3} icon={ShieldAlert} label="Escalations skipped" value={i.qualifying_without_escalation}
          to={`${base}/records?flag=missed_escalation`} hint="See them"
          note={<>of <span className="font-medium text-text">{num(i.qualifying)}</span> cases that needed one</>} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Panel title="Alerts per day" note="Stacked by severity. Hover a day for the breakdown." action={<SeverityLegend />}>
          <AlertVolumeChart daily={o.daily} height={300} />
        </Panel>
        <Panel title="How cases were closed" note="Disposition recorded by the analyst">
          <ShareBar parts={[
            { label: "True positive", value: i.dispositions.true_positive, color: "var(--sev-4)" },
            { label: "Benign positive", value: i.dispositions.benign_positive, color: "var(--sev-2)" },
            { label: "False positive", value: i.dispositions.false_positive, color: "var(--sev-1)" },
          ]} />
          <h4 className="mt-6 mb-3 text-[13.5px] font-medium">Top ATT&amp;CK tactics in alerts</h4>
          <RankedBars items={o.tactics.map((t) => ({ label: t.tactic, value: t.count }))} limit={5} />
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
        <Panel title="Raw indicators" note="Counted straight from the records with fixed thresholds, before any rule is applied. Findings apply the rules and keep the evidence.">
          <Signals items={signals} />
        </Panel>
        <Panel title="Submission manifest" note="Which monthly exports arrived. Hover a cell for details.">
          <SubmissionMatrix submissions={o.submissions} />
          <p className="mt-4 text-[13px] leading-relaxed text-muted">
            Identical closure notes: the analyst who reuses one note most did so in <span className="font-medium text-text">{Math.round(i.top_identical_note_share)}%</span> of their closures.
          </p>
        </Panel>
      </div>
    </div>
  );
}

/** The checks' results in one strip: what to look at first, and the way into the findings. */
function FindingsPanel({ orgId, base }: { orgId: string; base: string }) {
  const summary = useFindingsSummary(orgId);
  if (summary.isPending) return <Skeleton className="h-[132px] rounded-[18px]" />;
  if (summary.isError) return null;
  const s = summary.data;
  const top = DETECTORS.map((d) => ({ d, n: s.by_detector[d].potential_gap })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 4);
  return (
    <motion.section className="rounded-[18px] border border-line bg-surface p-5 sm:p-6" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[15.5px] font-semibold">Findings</h3>
          <p className="mt-0.5 text-[13px] text-muted">The records checked against {s.rules_source === "own" ? "the organisation's own rules" : "the CyberSPECTRA baseline"}, each finding with its evidence.</p>
        </div>
        <RunStatus orgId={orgId} run={s.last_run} canRun={false} />
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-x-10 gap-y-4">
        <Link to={`${base}/findings?state=potential_gap&band=high`} className="group">
          <span className="flex items-baseline gap-2">
            <span className={`rounded-[8px] px-2 text-[30px] leading-tight font-semibold ${s.bands.high ? "bg-signal text-[#1a1a1a]" : ""}`} style={{ fontStretch: "112%" }}>{num(s.bands.high)}</span>
            <span className="text-[13.5px] text-muted group-hover:text-text">high priority</span>
          </span>
        </Link>
        <Link to={`${base}/findings?state=potential_gap`} className="text-[13.5px] text-muted hover:text-text"><span className="block text-[22px] leading-tight font-semibold text-text">{num(s.open_gaps)}</span>potential gaps</Link>
        <Link to={`${base}/findings?state=submission_incomplete`} className="text-[13.5px] text-muted hover:text-text"><span className="block text-[22px] leading-tight font-semibold text-text">{num(s.held_back)}</span>held back</Link>
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {top.map(({ d, n }) => {
            const Icon = DETECTOR[d].icon;
            return (
              <li key={d}>
                <Link to={`${base}/findings?detector=${d}`} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-[13px] hover:border-muted">
                  <Icon size={14} aria-hidden /> {DETECTOR[d].label} <span className="text-muted">{num(n)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
        <Link to={`${base}/findings`} className="ml-auto inline-flex items-center gap-1.5 text-[14px] font-medium underline decoration-accent decoration-2 underline-offset-4">
          Open findings <ArrowUpRight size={15} aria-hidden />
        </Link>
      </div>
    </motion.section>
  );
}
