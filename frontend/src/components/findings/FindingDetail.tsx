import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft, ArrowUpFromLine, BookCheck, CircleCheck, CircleDashed, CircleDot, Database, FilePlus2, FolderOpen, Gauge, MessageSquareText,
  ShieldCheck, Stethoscope, Upload, UserCheck, type LucideIcon,
} from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Link } from "react-router";

import { api, type Evidence, type FindingDetail as Detail, type Provenance } from "../../lib/api";
import { buttonClass } from "../../lib/buttonClass";
import { CRITICALITY, dateTime, DISPOSITION, label, num } from "../../lib/format";
import { CaseDrawer } from "../records/CaseDrawer";
import { ProvenanceBadge } from "../records/ProvenanceBadge";
import { SeverityTag } from "../records/RecordsBrowser";
import { Skeleton } from "../ui";
import { DETECTOR, ago, duration, monthLabel } from "../../lib/findings";
import { PriorityBadge, StateTag } from "./parts";

const ACTION: Record<string, { icon: LucideIcon; text: string }> = {
  created: { icon: FilePlus2, text: "Case opened" },
  assigned: { icon: UserCheck, text: "Assigned" },
  triage_started: { icon: Stethoscope, text: "Triage started" },
  escalated: { icon: ArrowUpFromLine, text: "Escalated" },
  note: { icon: MessageSquareText, text: "Note" },
  contained: { icon: ShieldCheck, text: "Contained" },
  closed: { icon: CircleCheck, text: "Closed" },
};

const EXPECTED: Record<string, string> = { escalated: "Escalation", triage_started: "Triage" };

type Snap = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : null);
const minutesBetween = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 60000;

function Card({ title, icon: Icon, children, className = "" }: { title: string; icon?: LucideIcon; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-[18px] border border-line bg-surface p-5 sm:p-6 ${className}`}>
      <h3 className="mb-4 flex items-center gap-2 text-[15px] font-semibold">{Icon && <Icon size={16} className="text-accent" aria-hidden />}{title}</h3>
      {children}
    </section>
  );
}

/* ------------------------------------------------------------------ one case: facts and timeline with the missing step */

function CaseEvidence({ d, onOpenCase }: { d: Detail; onOpenCase: (id: string) => void }) {
  const caseItem = d.evidence.find((e) => e.record_kind === "case" && e.role === "subject");
  if (!caseItem) return null;
  const c = caseItem.snapshot as Snap;
  const events = d.evidence.filter((e) => e.record_kind === "case_event");
  const expected = d.evidence.find((e) => e.role === "expected");
  const alerts = d.evidence.filter((e) => e.record_kind === "alert");
  const detector = d.finding.detector;
  const late = detector === "late_triage" ? "triage_started" : detector === "late_escalation" ? "escalated" : null;

  type Step = { at: string; kind: "event"; e: Evidence } | { at: string; kind: "expected"; e: Evidence };
  const steps: Step[] = [
    ...events.map((e) => ({ at: str((e.snapshot as Snap).occurred_at)!, kind: "event" as const, e })),
    ...(expected ? [{ at: str((expected.snapshot as Snap).due_at)!, kind: "expected" as const, e: expected }] : []),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <Card title="The case" icon={FolderOpen}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
            <span className="font-medium text-text">{str(c.external_id)}</span>
            <SeverityTag value={Number(c.severity)} />
            <span>{c.status === "open" ? "Open" : DISPOSITION[str(c.disposition) ?? ""] ?? "Closed"}</span>
          </p>
          <p className="mt-1 text-[16px] font-medium">{str(c.title)}</p>
        </div>
        {caseItem.still_present ? (
          <button type="button" onClick={() => onOpenCase(caseItem.record_id!)} className={`${buttonClass("secondary")} min-h-9 px-3 text-[13.5px]`}>
            <FolderOpen size={15} aria-hidden /> Open the case record
          </button>
        ) : <span className="text-[13px] text-muted">The record has since been removed; this is what was checked.</span>}
      </div>
      <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-3">
        <Fact name="Asset">{str(c.asset) ?? "Not in the inventory"}{c.criticality ? <span className="block text-[12.5px] text-muted">{CRITICALITY[Number(c.criticality)]} criticality</span> : null}</Fact>
        <Fact name="Assigned analyst">{str(c.analyst) ?? "Unassigned"}{str(c.closed_by) && c.closed_by !== c.analyst ? <span className="block text-[12.5px] text-muted">closed by {str(c.closed_by)}</span> : null}</Fact>
        <Fact name="Opened">{dateTime(str(c.opened_at)!)}</Fact>
      </dl>

      <h4 className="mt-6 text-[14px] font-semibold">Timeline</h4>
      {steps.length === 0 ? (
        <p className="mt-2 rounded-[12px] border border-dashed border-line px-4 py-3 text-[13.5px] text-muted">No workflow events for this case.</p>
      ) : (
        <ol className="relative m-0 mt-3 list-none p-0">
          <span className="absolute top-2 bottom-2 left-[15px] w-px bg-line" aria-hidden />
          {steps.map((step, i) => {
            if (step.kind === "expected") {
              const snap = step.e.snapshot as Snap;
              return (
                <motion.li key={`x${i}`} className="relative flex gap-3.5 pb-4 last:pb-0" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + i * 0.05 }}>
                  <span className="relative z-[1] flex size-8 shrink-0 items-center justify-center rounded-full border-2 border-dashed border-fault bg-bg text-fault">
                    <CircleDashed size={15} aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1 rounded-[12px] border border-dashed border-fault/60 px-3 py-2">
                    <p className="text-[14px] font-medium">{EXPECTED[str(snap.action) ?? ""] ?? "A step"} expected here, none on record</p>
                    <p className="text-[12.5px] text-muted">Due by {dateTime(step.at)}</p>
                  </div>
                </motion.li>
              );
            }
            const snap = step.e.snapshot as Snap;
            const a = ACTION[str(snap.action) ?? ""] ?? { icon: CircleDot, text: label(str(snap.action) ?? "") };
            const isLate = late !== null && snap.action === late;
            return (
              <motion.li key={i} className="relative flex gap-3.5 pb-4 last:pb-0" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + i * 0.05 }}>
                <span className={`relative z-[1] flex size-8 shrink-0 items-center justify-center rounded-full border ${isLate ? "border-transparent bg-signal text-[#1a1a1a]" : "border-line bg-surface text-muted"}`}>
                  <a.icon size={15} aria-hidden />
                </span>
                <div className="min-w-0 flex-1 pt-1">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-[14px]">
                    <span className="font-medium">{a.text}</span>
                    {str(snap.analyst) && <span className="text-muted">by {str(snap.analyst)}</span>}
                    {isLate && d.facts.actual_minutes !== undefined && (
                      <span className="text-[12.5px] font-medium text-fault">{duration(d.facts.actual_minutes)}, limit {duration(d.facts.limit_minutes ?? 0)}</span>
                    )}
                  </p>
                  <p className="text-[12.5px] text-faint">{dateTime(step.at)}</p>
                  {str(snap.detail) && <p className="mt-0.5 text-[13px] text-muted">{str(snap.detail)}</p>}
                </div>
              </motion.li>
            );
          })}
        </ol>
      )}
      {d.facts.open && <p className="mt-3 text-[13px] text-muted">The case is still open with no triage record in the newest records submitted.</p>}

      {str(c.closure_note) && (
        <>
          <h4 className="mt-6 text-[14px] font-semibold">Closure note</h4>
          <blockquote className="m-0 mt-2 rounded-[12px] bg-surface-2 px-4 py-3 text-[14px] leading-relaxed">{str(c.closure_note)}</blockquote>
        </>
      )}
      {alerts.length > 0 && (
        <>
          <h4 className="mt-6 text-[14px] font-semibold">Alerts in the case</h4>
          <ul className="m-0 mt-2 list-none divide-y divide-line p-0">
            {alerts.map((a) => {
              const s = a.snapshot as Snap;
              return (
                <li key={a.position} className="flex items-start justify-between gap-3 py-2 text-[13.5px]">
                  <span className="min-w-0"><span className="block truncate">{str(s.rule_name)}</span><span className="text-[12.5px] text-muted">{str(s.external_id)}, {str(s.tactic)}</span></span>
                  <span className="shrink-0 text-[12.5px] text-muted">{dateTime(str(s.detected_at)!)}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Card>
  );
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return <div><dt className="text-[12.5px] text-muted">{name}</dt><dd className="m-0 mt-0.5 text-[14px]">{children}</dd></div>;
}

/* ------------------------------------------------------------------ groups of cases: bursts and reused notes */

function BurstStrip({ times }: { times: string[] }) {
  if (times.length < 2) return null;
  const t0 = new Date(times[0]).getTime();
  const span = Math.max(60_000, new Date(times[times.length - 1]).getTime() - t0);
  return (
    <figure className="m-0">
      <div className="relative h-12 rounded-[10px] bg-surface-2" role="img"
        aria-label={`${times.length} closures between ${dateTime(times[0])} and ${dateTime(times[times.length - 1])}`}>
        {times.map((t, i) => (
          <motion.span key={i} className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-signal"
            style={{ left: `calc(${((new Date(t).getTime() - t0) / span) * 92 + 4}%)` }}
            initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.05 + i * 0.03 }} />
        ))}
      </div>
      <figcaption className="mt-1.5 flex justify-between text-[12px] text-muted">
        <span>{dateTime(times[0])}</span><span>{duration(span / 60000) === "0 min" ? "under a minute" : duration(span / 60000)} later</span>
      </figcaption>
    </figure>
  );
}

function CaseTable({ items, onOpenCase }: { items: Evidence[]; onOpenCase: (id: string) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[620px] border-collapse text-[13.5px]">
        <thead className="border-b border-line text-[12.5px] text-muted">
          <tr><th className="py-2 pr-3 text-left font-medium">Case</th><th className="py-2 pr-3 text-left font-medium">Severity</th>
            <th className="py-2 pr-3 text-left font-medium">Closed</th><th className="py-2 pr-3 text-left font-medium">Outcome</th><th className="py-2 text-left font-medium">Triage</th></tr>
        </thead>
        <tbody>
          {items.map((e) => {
            const c = e.snapshot as Snap;
            return (
              <tr key={e.position} className="border-b border-line last:border-0">
                <td className="py-2 pr-3">
                  {e.still_present ? (
                    <button type="button" onClick={() => onOpenCase(e.record_id!)} className="text-left font-medium underline decoration-accent decoration-2 underline-offset-4 hover:text-accent">{str(c.external_id)}</button>
                  ) : <span className="font-medium">{str(c.external_id)}</span>}
                  <span className="block max-w-[280px] truncate text-[12.5px] text-muted" title={str(c.title) ?? ""}>{str(c.title)}</span>
                </td>
                <td className="py-2 pr-3"><SeverityTag value={Number(c.severity)} /></td>
                <td className="py-2 pr-3 whitespace-nowrap text-muted">{str(c.closed_at) ? dateTime(str(c.closed_at)!) : "Open"}</td>
                <td className="py-2 pr-3 whitespace-nowrap text-muted">{DISPOSITION[str(c.disposition) ?? ""] ?? "Open"}</td>
                <td className="py-2 whitespace-nowrap">{str(c.triaged_at) ? <span className="text-muted">{duration(minutesBetween(str(c.opened_at)!, str(c.triaged_at)!))}</span> : <span className="text-fault">None</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function GroupEvidence({ d, onOpenCase }: { d: Detail; onOpenCase: (id: string) => void }) {
  const cases = d.evidence.filter((e) => e.record_kind === "case");
  const f = d.facts;
  if (d.finding.detector === "bulk_closure") {
    const times = Array.isArray(f.closures) ? (f.closures as string[]) : [];
    return (
      <Card title={`${num(f.count ?? cases.length)} closures by ${f.analyst}`} icon={DETECTOR.bulk_closure.icon}>
        <BurstStrip times={times} />
        <dl className="mt-5 grid gap-x-6 gap-y-3 sm:grid-cols-3">
          <Fact name="Without triage">{num(f.untriaged ?? 0)} of {num(f.count ?? 0)}</Fact>
          <Fact name="Same closure note">{num(f.same_note ?? 0)} of {num(f.count ?? 0)}</Fact>
          <Fact name="Closed as">{Object.entries(f.dispositions ?? {}).map(([k, v]) => `${num(v)} ${(DISPOSITION[k] ?? k).toLowerCase()}`).join(", ")}</Fact>
        </dl>
        <h4 className="mt-6 mb-2 text-[14px] font-semibold">The cases</h4>
        <CaseTable items={cases} onOpenCase={onOpenCase} />
      </Card>
    );
  }
  const share = Number(f.share ?? 0);
  return (
    <Card title={`One note in ${Math.round(share)}% of ${f.analyst}'s closures`} icon={DETECTOR.note_reuse.icon}>
      <blockquote className="m-0 rounded-[12px] bg-surface-2 px-4 py-3 text-[15px] leading-relaxed">{f.note}</blockquote>
      <div className="mt-4" role="img" aria-label={`${f.count} of ${f.closures} closures use this note`}>
        <div className="flex h-3 overflow-hidden rounded-full bg-surface-2">
          <motion.span className="bg-signal" initial={{ width: 0 }} animate={{ width: `${share}%` }} transition={{ duration: 0.7, ease: [0.2, 0.7, 0.1, 1] }} />
        </div>
        <p className="mt-1.5 text-[12.5px] text-muted">{num(f.count ?? 0)} of {num(Number(f.closures ?? 0))} closures</p>
      </div>
      <h4 className="mt-6 mb-2 text-[14px] font-semibold">Cases with this note</h4>
      <CaseTable items={cases} onOpenCase={onOpenCase} />
    </Card>
  );
}

/* ------------------------------------------------------------------ the page */

export function FindingDetailView({ orgId, findingId, backTo, submissionsHref }: {
  orgId: string; findingId: string; backTo: string; submissionsHref?: string;
}) {
  const detail = useQuery({ queryKey: ["findings", orgId, "detail", findingId], queryFn: () => api.findings.get(orgId, findingId) });
  const [openCase, setOpenCase] = useState<string | null>(null);
  if (detail.isPending) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading finding">
        <Skeleton className="h-4 w-32" /><Skeleton className="h-8 w-2/3" /><Skeleton className="h-28 w-full rounded-[18px]" /><Skeleton className="h-72 w-full rounded-[18px]" />
      </div>
    );
  }
  if (detail.isError) return <p className="text-fault">{detail.error.message}</p>;
  const d = detail.data;
  const f = d.finding;
  const Icon = DETECTOR[f.detector].icon;
  const rule = d.evidence.find((e) => e.record_kind === "policy");
  const sources = [...new Map(d.evidence.filter((e) => e.record_kind === "case").map((e) => {
    const src = (e.snapshot as Snap).source as { dataset: string; provenance: Provenance; file: string | null } | null;
    return [src ? `${src.dataset}|${src.file}` : "", src] as const;
  })).values()].filter(Boolean) as { dataset: string; provenance: Provenance; file: string | null }[];
  const p = d.facts.priority;
  const held = d.facts.held_back;

  return (
    <div className="space-y-5">
      <Link to={backTo} className="inline-flex items-center gap-1.5 text-[13.5px] text-muted hover:text-text"><ArrowLeft size={15} aria-hidden /> All findings</Link>
      <motion.header className="flex flex-wrap items-start gap-4" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
        <PriorityBadge priority={f.priority} band={f.band} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-[13.5px] text-muted">
            <Icon size={15} aria-hidden /> {f.detector_label}
            <span className="text-faint">{monthLabel(f.period)}</span>
            <StateTag state={f.state} />
            {f.status === "withdrawn" && <span className="rounded-full border border-line px-2 py-0.5 text-[12px]">Withdrawn {f.withdrawn_at ? ago(f.withdrawn_at) : ""}</span>}
          </p>
          <h2 className="mt-1.5 text-[24px] leading-tight font-semibold" style={{ fontStretch: "112%" }}>{f.title}</h2>
          {f.organisation && <p className="mt-1 text-[14px] text-muted">{f.organisation.name}</p>}
        </div>
      </motion.header>

      {f.state === "submission_incomplete" && (
        <div className="hatch rounded-[14px] border border-line px-4 py-3.5 text-[14px]">
          <p className="font-medium">Held back, not called a gap</p>
          <p className="mt-0.5 text-muted">
            {f.detector === "export_missing" ? "This export is missing, so absences in this month cannot be told apart from absences in the file." :
              held ? `The case-events export for ${monthLabel(held.month)} ${held.status === "missing" ? "never arrived" : "could not be read"}. Once it is submitted the checks run again and this becomes a gap or disappears.` :
                "An export this check needs is missing."}
          </p>
          {d.relation === "member" && submissionsHref && (
            <Link to={submissionsHref} className="mt-1.5 inline-flex items-center gap-1.5 font-medium underline decoration-accent decoration-2 underline-offset-4"><Upload size={14} aria-hidden /> Go to Submissions</Link>
          )}
        </div>
      )}
      {f.status === "withdrawn" && (
        <p className="rounded-[14px] border border-line px-4 py-3 text-[14px] text-muted">The latest run no longer finds this: the records or the rules changed. It stays here so the history is complete.</p>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-[16px] border border-line bg-surface p-4">
          <p className="text-[12.5px] text-muted">What the rule requires</p>
          <p className="mt-1 text-[16px] font-medium">{d.facts.required}</p>
        </div>
        <div className={`rounded-[16px] p-4 ${f.state === "potential_gap" ? "bg-signal text-[#1a1a1a]" : "hatch border border-line"}`}>
          <p className={`text-[12.5px] ${f.state === "potential_gap" ? "opacity-80" : "text-muted"}`}>What the records show</p>
          <p className="mt-1 text-[16px] font-medium">{d.facts.recorded}</p>
        </div>
      </div>
      <p className="max-w-[78ch] text-[15px] leading-relaxed">{f.summary}</p>

      <div className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        <div className="space-y-5">
          {f.subject_kind === "case" && <CaseEvidence d={d} onOpenCase={setOpenCase} />}
          {f.subject_kind === "analyst" && <GroupEvidence d={d} onOpenCase={setOpenCase} />}
          {f.detector === "export_missing" && (
            <Card title="What this export is needed for" icon={Database}>
              <p className="text-[14.5px]">Without it, {d.facts.blocks} for {monthLabel(f.period)} cannot be completed.</p>
              <p className="mt-2 text-[13.5px] text-muted">Findings that depend on it are held back instead of being reported as gaps, so a missing file never looks like a failing SOC, or a passing one.</p>
            </Card>
          )}
        </div>
        <div className="space-y-5">
          {rule && (
            <Card title="The rule checked" icon={BookCheck}>
              <p className="text-[14.5px] font-medium">{rule.label}</p>
              <RuleFacts snap={rule.snapshot as Snap} />
            </Card>
          )}
          {p && (
            <Card title="Why this priority" icon={Gauge}>
              <Bar name="Impact" value={p.impact} note={`${p.severity ? `${["", "Low", "Medium", "High", "Critical"][p.severity]} severity` : "Severity unknown"}, ${p.criticality ? `${CRITICALITY[p.criticality].toLowerCase()} criticality` : "asset unknown"}`} />
              <Bar name="Urgency" value={p.urgency} note={p.overrun >= 4 ? "A required step is missing, or four times the limit or more" : `${p.overrun.toFixed(1)} times the limit`} />
              <p className="mt-3 text-[12.5px] text-muted">Priority = 70% impact + 30% urgency. High is 75 or more, medium 50 to 74.</p>
            </Card>
          )}
          {sources.length > 0 && (
            <Card title="Where the records came from" icon={Database}>
              <ul className="m-0 list-none space-y-2.5 p-0 text-[14px]">
                {sources.map((s) => (
                  <li key={`${s.dataset}${s.file}`}>
                    <span className="font-medium">{s.file ?? s.dataset}</span>
                    <span className="mt-1 flex items-center gap-2"><ProvenanceBadge provenance={s.provenance} />{s.file && <span className="text-[12.5px] text-muted">{s.dataset}</span>}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <section className="rounded-[18px] border border-line px-5 py-4 text-[13px] text-muted">
            <p>First found {dateTime(f.first_seen_at)}, last checked {dateTime(f.last_seen_at)}</p>
            {d.last_run && <p className="mt-1">Checks version {d.last_run.engine_version}</p>}
            <p className="mt-1 break-all text-faint" title="The same finding keeps this identifier across runs">Fingerprint {d.fingerprint.slice(0, 16)}</p>
          </section>
        </div>
      </div>
      <CaseDrawer orgId={orgId} caseId={openCase} onClose={() => setOpenCase(null)} />
    </div>
  );
}

function RuleFacts({ snap }: { snap: Snap }) {
  const sev = Number(snap.min_severity), crit = Number(snap.min_criticality);
  return (
    <dl className="mt-3 grid gap-y-2.5 text-[13.5px]">
      <Fact name="Applies to">{["", "Any severity", "Medium and above", "High and critical", "Critical"][sev]}{crit > 1 ? `, on assets of ${CRITICALITY[crit].toLowerCase()} criticality or above` : ", on any asset"}</Fact>
      <Fact name="Triage within">{duration(Number(snap.triage_within_minutes))} of opening</Fact>
      <Fact name="Escalation">{snap.requires_escalation ? `Within ${duration(Number(snap.escalate_within_minutes))} of triage` : "Not required by this rule"}</Fact>
      {str(snap.reference) && <Fact name="Reference">{str(snap.reference)}</Fact>}
      {snap.origin === "baseline" && <p className="text-[12.5px] text-muted">From the CyberSPECTRA baseline.</p>}
    </dl>
  );
}

function Bar({ name, value, note }: { name: string; value: number; note: string }) {
  return (
    <div className="mb-3 last:mb-0">
      <div className="flex items-baseline justify-between text-[13.5px]"><span className="font-medium">{name}</span><span className="text-muted">{Math.round(value * 100)}</span></div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-2">
        <motion.span className="block h-full rounded-full bg-accent" initial={{ width: 0 }} animate={{ width: `${Math.round(value * 100)}%` }} transition={{ duration: 0.6, ease: [0.2, 0.7, 0.1, 1] }} />
      </div>
      <p className="mt-1 text-[12.5px] text-muted">{note}</p>
    </div>
  );
}
