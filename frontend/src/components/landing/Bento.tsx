import { Check, ChevronDown, FileJson, FileSpreadsheet, FileText, Link2, Link2Off, RotateCcw, Wifi, WifiOff } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { toast } from "../../lib/toast";

function Tile({ title, text, className = "", children }: { title: string; text: string; className?: string; children: ReactNode }) {
  return (
    <motion.article
      whileHover={{ y: -3 }}
      transition={{ type: "spring", duration: 0.3, bounce: 0.2 }}
      className={`flex flex-col rounded-[20px] border border-line bg-surface p-5 sm:p-6 ${className}`}
    >
      <h3 className="text-[18px] font-semibold" style={{ fontStretch: "110%" }}>
        {title}
      </h3>
      <p className="mt-1.5 max-w-[52ch] text-[14.5px] leading-relaxed text-muted">{text}</p>
      <div className="mt-5 flex-1">{children}</div>
    </motion.article>
  );
}

// ---------------------------------------------------------------- findings with confirm and undo

const FINDINGS = [
  {
    title: "Critical alerts closed without escalation",
    capability: "Escalation",
    evidence: ["14 critical cases closed by tier 1", "Policy IR-04 requires escalation within 30 minutes", "No linked escalation records"],
    innocent: "Escalations may have been made by phone and not recorded.",
  },
  {
    title: "Investigation notes copied across cases",
    capability: "Operational discipline",
    evidence: ["37 notes with 98% text similarity", "Spread over 6 unrelated alert types", "Same analyst, same night shift"],
    innocent: "A standard template may be approved for low-risk alert types.",
  },
  {
    title: "Database server silent for 21 days",
    capability: "Threat detection",
    evidence: ["SRV-DB-07 is marked critical in the asset register", "Expected source: endpoint agent, daily", "Last event 21 days before the period ended"],
    innocent: "The server may have been decommissioned without updating the register.",
  },
];

type Decision = "open" | "confirmed" | "rejected";

function FindingsDemo() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const [decisions, setDecisions] = useState<Decision[]>(FINDINGS.map(() => "open"));
  const decide = (index: number, decision: Decision) => {
    const previous = decisions[index];
    setDecisions((d) => d.map((x, i) => (i === index ? decision : x)));
    toast(`Finding ${decision}.`, "ok", {
      label: "Undo",
      run: () => setDecisions((d) => d.map((x, i) => (i === index ? previous : x))),
    });
  };
  return (
    <ul className="space-y-2">
      {FINDINGS.map((finding, index) => {
        const open = openIndex === index;
        const decision = decisions[index];
        return (
          <li key={finding.title} className="overflow-hidden rounded-xl border border-line bg-bg">
            <button
              type="button"
              onClick={() => setOpenIndex(open ? null : index)}
              aria-expanded={open}
              className="flex w-full items-center gap-3 px-3.5 py-3 text-left"
            >
              <span className={`size-2 shrink-0 rounded-full ${decision === "open" ? "bg-signal" : decision === "confirmed" ? "bg-fault" : "bg-faint"}`} aria-hidden />
              <span className="flex-1 text-[14.5px] font-medium">{finding.title}</span>
              <span className="hidden text-[12.5px] text-muted sm:inline">
                {decision === "open" ? finding.capability : decision === "confirmed" ? "Confirmed" : "Rejected"}
              </span>
              <ChevronDown size={16} className={`shrink-0 text-muted transition-transform duration-200 ${open ? "rotate-180" : ""}`} aria-hidden />
            </button>
            <AnimatePresence initial={false}>
              {open && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ type: "spring", duration: 0.35, bounce: 0 }}
                >
                  <div className="border-t border-line px-3.5 pt-3 pb-3.5">
                    <p className="text-[12.5px] text-muted">Evidence</p>
                    <ul className="mt-1 space-y-1 text-[13.5px]">
                      {finding.evidence.map((e) => (
                        <li key={e} className="flex gap-2">
                          <Check size={14} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                          {e}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-3 text-[12.5px] text-muted">Possible innocent explanation</p>
                    <p className="mt-1 text-[13.5px]">{finding.innocent}</p>
                    <div className="mt-3 flex gap-2">
                      <button type="button" onClick={() => decide(index, "confirmed")} disabled={decision !== "open"}
                        className="rounded-lg bg-accent px-3 py-1.5 text-[13.5px] font-medium text-accent-ink disabled:opacity-50">
                        Confirm
                      </button>
                      <button type="button" onClick={() => decide(index, "rejected")} disabled={decision !== "open"}
                        className="rounded-lg border border-line px-3 py-1.5 text-[13.5px] disabled:opacity-50">
                        Reject
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------- budget optimiser

const FIXES = [
  { name: "Escalation automation for critical alerts", cost: 8, cut: 9.5 },
  { name: "Agents on 12 unmonitored servers", cost: 6, cut: 7.2 },
  { name: "MFA on all privileged accounts", cost: 4, cut: 6.1 },
  { name: "Investigation-notes training", cost: 3, cut: 2.4 },
  { name: "Patch backlog sprint", cost: 12, cut: 8.8 },
  { name: "Segment the payment network", cost: 18, cut: 11.0 },
];
const BASE_P50 = 42;

/**
 * Exact best set for the budget: every combination of the six fixes is checked.
 * The goal is the most net benefit (loss removed minus cost), so a fix that costs more than it saves is never
 * bought just because money is left over.
 */
function bestSet(budget: number) {
  let best = { mask: 0, cut: 0, cost: 0 };
  for (let mask = 0; mask < 1 << FIXES.length; mask++) {
    let cost = 0;
    let cut = 0;
    FIXES.forEach((f, i) => {
      if (mask & (1 << i)) {
        cost += f.cost;
        cut += f.cut;
      }
    });
    const net = cut - cost;
    const bestNet = best.cut - best.cost;
    if (cost <= budget && (net > bestNet + 1e-9 || (Math.abs(net - bestNet) < 1e-9 && cost < best.cost))) best = { mask, cut, cost };
  }
  return best;
}

function PlannerDemo() {
  const [budget, setBudget] = useState(15);
  const best = useMemo(() => bestSet(budget), [budget]);
  const after = BASE_P50 - best.cut;
  const rosi = best.cost ? ((best.cut - best.cost) / best.cost) * 100 : 0;
  return (
    <div>
      <label className="flex items-baseline justify-between text-[13.5px]">
        <span className="text-muted">Budget</span>
        <span className="text-[18px] font-semibold">&#8377;{budget} lakh</span>
      </label>
      <input
        type="range"
        min={3}
        max={45}
        value={budget}
        onChange={(e) => setBudget(Number(e.target.value))}
        className="mt-2 w-full accent-[var(--accent)]"
        aria-label="Budget in lakh rupees"
      />
      <ul className="mt-4 space-y-1.5">
        {FIXES.map((fix, i) => {
          const on = Boolean(best.mask & (1 << i));
          return (
            <motion.li key={fix.name} layout className={`flex items-center gap-2.5 text-[13.5px] transition-colors ${on ? "text-text" : "text-faint"}`}>
              <span className={`flex size-4 shrink-0 items-center justify-center rounded border transition-colors ${on ? "border-accent bg-accent text-accent-ink" : "border-line"}`}>
                {on && <Check size={11} strokeWidth={3} aria-hidden />}
              </span>
              <span className="flex-1">{fix.name}</span>
              <span className="text-muted">&#8377;{fix.cost}L</span>
            </motion.li>
          );
        })}
      </ul>
      <div className="mt-5 grid grid-cols-2 gap-3 border-t border-line pt-4 text-[13px]">
        <div>
          <p className="text-muted">Likely loss after fixes</p>
          <p className="text-[17px] font-semibold">&#8377;{after.toFixed(1)} lakh</p>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
            <motion.div className="h-full origin-left rounded-full bg-accent" animate={{ scaleX: after / BASE_P50 }} transition={{ type: "spring", stiffness: 120, damping: 20 }} />
          </div>
        </div>
        <div>
          <p className="text-muted">Return on spend (ROSI)</p>
          <p className="text-[17px] font-semibold">{best.cost ? `${rosi.toFixed(0)}%` : "No fixes yet"}</p>
          <p className="mt-1 text-faint">
            {budget - best.cost > 0 && best.cost > 0
              ? `\u20b9${budget - best.cost} lakh left: no other fix pays for itself`
              : `From \u20b9${BASE_P50} lakh before`}
          </p>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- tamper-evident audit chain

const EVENTS = ["Login, examiner", "Upload, November alerts", "Finding confirmed", "Report released"];

function fnv(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}

function chain(events: string[]) {
  let prev = "00000000";
  return events.map((e) => (prev = fnv(prev + e)));
}

function AuditDemo() {
  const original = useMemo(() => chain(EVENTS), []);
  const [events, setEvents] = useState(EVENTS);
  const now = chain(events);
  const brokenAt = now.findIndex((h, i) => h !== original[i]);
  return (
    <div>
      <ol className="grid list-none gap-2 p-0 sm:grid-cols-4">
        {events.map((event, i) => {
          const broken = brokenAt !== -1 && i >= brokenAt;
          return (
            <motion.li
              key={i}
              animate={broken ? { x: [0, -6, 6, -3, 3, 0] } : { x: 0 }}
              transition={{ duration: 0.36 }}
              className={`rounded-xl border p-3 transition-colors ${broken ? "border-fault bg-fault-soft" : "border-line bg-bg"}`}
            >
              <p className="text-[12px] text-muted">Event {i + 1}</p>
              <p className="mt-0.5 text-[13.5px] font-medium">{event}</p>
              <p className={`mt-2 font-mono text-[12px] ${broken ? "text-fault" : "text-faint"}`}>{now[i]}</p>
            </motion.li>
          );
        })}
      </ol>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {brokenAt === -1 ? (
          <>
            <button type="button" onClick={() => setEvents((e) => e.map((x, i) => (i === 1 ? "Upload, October alerts" : x)))}
              className="rounded-lg border border-line px-3 py-1.5 text-[13.5px] hover:border-muted">
              Quietly edit event 2
            </button>
            <span className="inline-flex items-center gap-1.5 text-[13.5px] text-ok"><Link2 size={15} aria-hidden /> Chain intact</span>
          </>
        ) : (
          <>
            <button type="button" onClick={() => setEvents(EVENTS)} className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-[13.5px] hover:border-muted">
              <RotateCcw size={14} aria-hidden /> Restore
            </button>
            <span className="inline-flex items-center gap-1.5 text-[13.5px] text-fault"><Link2Off size={15} aria-hidden /> Broken from event {brokenAt + 1}: the edit is detected</span>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- online / offline switch

function ModeDemo() {
  const [online, setOnline] = useState(true);
  const rows = [
    { label: "Detectors and statistics", on: "Run locally", off: "Run locally" },
    { label: "AI assistant", on: "Larger online model", off: "Local model on this machine" },
    { label: "Vulnerability feeds", on: "Live updates", off: "Last imported copy" },
  ];
  return (
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={online}
        onClick={() => setOnline((v) => !v)}
        className="flex items-center gap-3 rounded-full border border-line bg-bg p-1 pr-4"
      >
        <span className="relative flex h-8 w-14 items-center rounded-full bg-surface-2">
          <motion.span
            className="absolute flex size-7 items-center justify-center rounded-full bg-accent text-accent-ink"
            animate={{ x: online ? 26 : 2 }}
            transition={{ type: "spring", duration: 0.35, bounce: 0.25 }}
          >
            {online ? <Wifi size={14} aria-hidden /> : <WifiOff size={14} aria-hidden />}
          </motion.span>
        </span>
        <span className="text-[14px] font-medium">{online ? "Online mode" : "Offline mode"}</span>
      </button>
      <ul className="mt-4 space-y-2 text-[13.5px]">
        {rows.map((row) => (
          <li key={row.label} className="flex justify-between gap-3 border-b border-line pb-2 last:border-0">
            <span className="text-muted">{row.label}</span>
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={String(online)} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16 }} className="text-right">
                {online ? row.on : row.off}
              </motion.span>
            </AnimatePresence>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------- Log Lens

const FILES = [
  { name: "alerts_nov.csv", icon: FileSpreadsheet, format: "CSV, 48,210 rows", fields: ["timestamp", "IP address", "severity", "host", "rule name"], bars: [4, 7, 5, 9, 12, 6, 3, 8, 11, 7] },
  { name: "cases_export.json", icon: FileJson, format: "JSON lines, 3,904 records", fields: ["timestamp", "case ID", "analyst", "status", "free text"], bars: [2, 3, 6, 5, 4, 8, 9, 6, 4, 2] },
  { name: "firewall.log", icon: FileText, format: "Syslog, 211,377 lines", fields: ["timestamp", "IP address", "port", "action", "protocol"], bars: [9, 8, 10, 12, 11, 7, 6, 9, 10, 12] },
];

function LogLensDemo() {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setIndex((i) => (i + 1) % FILES.length), 2800);
    return () => clearInterval(timer);
  }, []);
  const file = FILES[index];
  const max = Math.max(...file.bars);
  return (
    <AnimatePresence mode="wait">
      <motion.div key={file.name} initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ duration: 0.22 }}>
        <div className="flex items-center gap-3">
          <file.icon size={22} className="text-accent" aria-hidden />
          <div>
            <p className="text-[14px] font-medium">{file.name}</p>
            <p className="text-[12.5px] text-muted">Detected: {file.format}</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {file.fields.map((f, i) => (
            <motion.span key={f} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 * i }} className="rounded-md border border-line bg-bg px-2 py-0.5 text-[12.5px]">
              {f}
            </motion.span>
          ))}
        </div>
        <div className="mt-4 flex h-16 items-end gap-1" aria-hidden>
          {file.bars.map((b, i) => (
            <motion.span key={i} className="flex-1 origin-bottom rounded-sm bg-accent/70" initial={{ scaleY: 0.05 }} animate={{ scaleY: b / max }} transition={{ type: "spring", stiffness: 140, damping: 18, delay: 0.03 * i }} style={{ height: "100%" }} />
          ))}
        </div>
        <p className="mt-2 text-[12.5px] text-faint">Events per hour, drawn automatically from the detected timestamp field</p>
      </motion.div>
    </AnimatePresence>
  );
}

export function Bento() {
  return (
    <div className="mt-12 grid gap-4 lg:grid-cols-6">
      <Tile className="lg:col-span-4" title="Supervisory analytics" text="Open a finding to see its evidence and a possible innocent explanation, then confirm or reject it. Try it: every decision can be undone.">
        <FindingsDemo />
      </Tile>
      <Tile className="lg:col-span-2" title="Investment planner" text="Drag the budget. The set of fixes with the best return is recalculated exactly. Fixes that cost more than they save are left out.">
        <PlannerDemo />
      </Tile>
      <Tile className="lg:col-span-4" title="Tamper-evident audit trail" text="Every event carries the fingerprint of the one before it. Change any past event and the chain shows exactly where.">
        <AuditDemo />
      </Tile>
      <Tile className="lg:col-span-2" title="Online or offline" text="One switch moves every feature to the local machine for air-gapped review.">
        <ModeDemo />
      </Tile>
      <Tile className="lg:col-span-6" title="Log Lens" text="Upload any log or export. CyberSPECTRA recognises the format, works out what each field holds and draws the first charts for you.">
        <LogLensDemo />
      </Tile>
    </div>
  );
}
