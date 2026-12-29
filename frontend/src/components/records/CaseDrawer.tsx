import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpFromLine, CircleAlert, CircleCheck, CircleDot, FilePlus2, ListChecks, MessageSquareText, ShieldCheck, Stethoscope, UserCheck, X, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router";

import { api, type CaseDetail } from "../../lib/api";
import { between, CRITICALITY, dateTime, DISPOSITION, label, minutes } from "../../lib/format";
import { Skeleton } from "../ui";
import { SeverityTag } from "./RecordsBrowser";

// Swipe to close only on touch screens; with a mouse, dragging would fight text selection.
const COARSE = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

const ACTION: Record<string, { icon: LucideIcon; text: string }> = {
  created: { icon: FilePlus2, text: "Case opened" },
  assigned: { icon: UserCheck, text: "Assigned" },
  triage_started: { icon: Stethoscope, text: "Triage started" },
  escalated: { icon: ArrowUpFromLine, text: "Escalated" },
  note: { icon: MessageSquareText, text: "Note" },
  contained: { icon: ShieldCheck, text: "Contained" },
  closed: { icon: CircleCheck, text: "Closed" },
};

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[12.5px] text-muted">{name}</dt>
      <dd className="m-0 mt-0.5 text-[14px]">{children}</dd>
    </div>
  );
}

function Body({ d, orgId }: { d: CaseDetail; orgId: string }) {
  const c = d.case;
  const { pathname } = useLocation();
  const findingHref = (id: string) => pathname.startsWith("/app/supervisor") ? `/app/supervisor/entities/${orgId}/findings/${id}` : `/app/entity/findings/${id}`;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
        <span className="font-medium text-text">{c.external_id}</span>
        <SeverityTag value={c.severity} />
        <span>{c.status === "open" ? "Open" : DISPOSITION[c.disposition!]}</span>
      </div>
      <h2 id="case-title" className="mt-2 text-[21px] leading-snug font-semibold" style={{ fontStretch: "108%" }}>{c.title}</h2>

      <AnimatePresence>
        {d.findings.length > 0 && (
          <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="mt-4 rounded-[12px] bg-signal px-3.5 py-3 text-[13.5px] text-[#1a1a1a]">
            <p className="flex items-center gap-2 font-medium"><ListChecks size={16} aria-hidden /> {d.findings.length === 1 ? "A finding names this case" : `${d.findings.length} findings name this case`}</p>
            <ul className="m-0 mt-1.5 list-none space-y-1 p-0">
              {d.findings.map((f) => (
                <li key={f.id}>
                  <Link to={findingHref(f.id)} className="inline-flex items-center gap-1.5 underline decoration-2 underline-offset-4 hover:opacity-80">
                    {f.detector_label}{f.state === "submission_incomplete" ? " (held back)" : ""}: {f.title} <ArrowRight size={14} aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </motion.div>
        )}
        {d.findings.length === 0 && c.status === "closed" && !c.triaged_at && (
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-3 flex items-start gap-2.5 rounded-[12px] bg-surface-2 px-3.5 py-3 text-[13.5px]">
            <CircleAlert size={17} className="mt-px shrink-0 text-fault" aria-hidden />
            Closed without any triage recorded.
          </motion.p>
        )}
      </AnimatePresence>

      <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 rounded-[14px] border border-line p-4">
        <Fact name="Asset">{c.asset_name ?? "Unknown"}<span className="block text-[12.5px] text-muted">{label(d.asset_type ?? "")}, {CRITICALITY[c.asset_criticality ?? 1]?.toLowerCase()} criticality</span></Fact>
        <Fact name="Analyst">{c.analyst ?? "Unassigned"}</Fact>
        <Fact name="Time to triage">{c.triaged_at ? minutes(between(c.opened_at, c.triaged_at)) : "None recorded"}</Fact>
        <Fact name="Time to close">{c.closed_at ? minutes(between(c.opened_at, c.closed_at)) : "Still open"}</Fact>
        <Fact name="Policy">{d.policy ?? "No escalation policy applies"}</Fact>
        <Fact name="Alerts in case">{c.alert_count}</Fact>
      </dl>

      <h3 className="mt-7 text-[14.5px] font-semibold">Timeline</h3>
      {d.events.length === 0 ? (
        <p className="mt-3 rounded-[12px] border border-dashed border-line px-4 py-4 text-[13.5px] text-muted">
          No workflow events for this case. Its month's case-events export is missing, so this is a submission gap, not proof that nothing happened.
        </p>
      ) : (
        <ol className="relative m-0 mt-4 list-none p-0">
          <motion.span className="absolute top-2 bottom-2 left-[15px] w-px origin-top bg-line" initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 0.6, ease: [0.2, 0.7, 0.1, 1] }} aria-hidden />
          {d.events.map((e, i) => {
            const a = ACTION[e.action] ?? { icon: CircleDot, text: label(e.action) };
            const gap = i > 0 ? between(d.events[i - 1].occurred_at, e.occurred_at) : null;
            return (
              <motion.li key={i} className="relative flex gap-3.5 pb-4 last:pb-0" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + i * 0.06 }}>
                <span className={`relative z-[1] flex size-8 shrink-0 items-center justify-center rounded-full border ${e.action === "escalated" || e.action === "closed" ? "border-accent bg-accent text-accent-ink" : "border-line bg-surface text-muted"}`}>
                  <a.icon size={15} strokeWidth={2} aria-hidden />
                </span>
                <div className="min-w-0 flex-1 pt-1">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-[14px]">
                    <span className="font-medium">{a.text}</span>
                    {e.analyst && <span className="text-muted">by {e.analyst}</span>}
                    {gap !== null && gap > 0.5 && <span className="ml-auto text-[12px] text-faint">+{minutes(gap)}</span>}
                  </p>
                  <p className="text-[12.5px] text-faint">{dateTime(e.occurred_at)}</p>
                  {e.detail && <p className="mt-1 text-[13.5px] leading-snug text-muted">{e.detail}</p>}
                </div>
              </motion.li>
            );
          })}
        </ol>
      )}

      {d.closure_note && (
        <>
          <h3 className="mt-7 text-[14.5px] font-semibold">Closure note</h3>
          <blockquote className="m-0 mt-2 rounded-[12px] bg-surface-2 px-4 py-3 text-[14px] leading-relaxed">{d.closure_note}</blockquote>
        </>
      )}

      <h3 className="mt-7 text-[14.5px] font-semibold">Alerts</h3>
      <ul className="m-0 mt-2 list-none divide-y divide-line p-0">
        {d.alerts.map((a) => (
          <li key={a.id} className="flex items-start justify-between gap-3 py-2.5 text-[13.5px]">
            <span className="min-w-0">
              <span className="block truncate">{a.rule_name}</span>
              <span className="text-[12.5px] text-muted">{a.detector}, {a.tactic}</span>
            </span>
            <span className="shrink-0 text-right text-[12.5px] text-muted">{dateTime(a.detected_at)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Side sheet with one case: facts, the full workflow timeline with time between steps, the note and its alerts. */
export function CaseDrawer({ orgId, caseId, onClose }: { orgId: string; caseId: string | null; onClose: () => void }) {
  const detail = useQuery({ queryKey: ["case", orgId, caseId], queryFn: () => api.records.case(orgId, caseId!), enabled: Boolean(caseId) });
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!caseId) return;
    const previous = document.activeElement as HTMLElement | null;
    requestAnimationFrame(() => panel.current?.focus());
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); previous?.focus?.(); };
  }, [caseId, onClose]);

  return createPortal(
    <AnimatePresence>
      {caseId && (
        <div className="fixed inset-0 z-[60]">
          <motion.button type="button" aria-label="Close case" className="absolute inset-0 bg-black/35 backdrop-blur-[2px]" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.div ref={panel} role="dialog" aria-modal="true" aria-labelledby="case-title" tabIndex={-1}
            className="absolute inset-y-0 right-0 flex w-full max-w-[560px] flex-col border-l border-line bg-bg shadow-2xl outline-none"
            initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }} transition={{ type: "spring", duration: 0.45, bounce: 0 }}
            drag={COARSE ? "x" : false} dragConstraints={{ left: 0, right: 0 }} dragElastic={{ left: 0, right: 0.6 }}
            onDragEnd={(_, info) => { if (info.offset.x > 120 || info.velocity.x > 600) onClose(); }}>
            <div className="flex items-center justify-between border-b border-line px-5 py-3">
              <span className="text-[13px] text-muted">Case details</span>
              <button type="button" onClick={onClose} aria-label="Close" className="inline-flex size-9 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-text"><X size={18} aria-hidden /></button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-7">
              {detail.isPending ? (
                <div className="space-y-3" aria-busy="true" aria-label="Loading case">
                  <Skeleton className="h-4 w-40" /><Skeleton className="h-7 w-full" /><Skeleton className="h-28 w-full" />
                  {[0, 1, 2, 3, 4].map((i) => <div key={i} className="flex gap-3"><Skeleton className="size-8 rounded-full" /><div className="flex-1 space-y-1.5"><Skeleton className="h-4 w-40" /><Skeleton className="h-3 w-24" /></div></div>)}
                </div>
              ) : detail.isError ? <p className="text-fault">{detail.error.message}</p> : <Body d={detail.data} orgId={orgId} />}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
