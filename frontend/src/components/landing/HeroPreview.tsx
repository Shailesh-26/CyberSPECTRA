import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import { useEffect, useRef, useState, type PointerEvent } from "react";

import { CAPABILITIES, bandColor } from "../../lib/capabilities";

// Sample records for the illustration. `band` = which capability a flag belongs to.
const RECORDS = [
  { id: "CASE-20417", severity: "Critical", closed: "1m 32s", flag: "Closed without escalation", band: 2 },
  { id: "CASE-20418", severity: "High", closed: "3h 10m" },
  { id: "CASE-20421", severity: "Critical", closed: "58s", flag: "No investigation notes", band: 1 },
  { id: "CASE-20425", severity: "Medium", closed: "6h 02m" },
  { id: "CASE-20430", severity: "High", closed: "2m 05s", flag: "Notes copied from CASE-20417", band: 6 },
  { id: "CASE-20433", severity: "Low", closed: "1d 4h" },
  { id: "SRV-DB-07", severity: "Critical", closed: "Silent", flag: "No events for 21 days", band: 0 },
  { id: "CASE-20440", severity: "High", closed: "4h 45m" },
] as const;

const SEVERITY_TONE: Record<string, string> = {
  Critical: "bg-fault-soft text-fault",
  High: "bg-surface-2 text-text",
  Medium: "bg-surface-2 text-muted",
  Low: "bg-surface-2 text-faint",
};

function Money({ value }: { value: number }) {
  const spring = useSpring(value, { stiffness: 90, damping: 20 });
  useEffect(() => spring.set(value), [spring, value]);
  const text = useTransform(spring, (v) => `₹${Math.round(v)} lakh`);
  return <motion.span>{text}</motion.span>;
}

/** A tilting, layered preview of the product working on sample data. */
export function HeroPreview() {
  const reduced = useReducedMotion();
  const [step, setStep] = useState(reduced ? RECORDS.length : 1);
  const box = useRef<HTMLDivElement>(null);
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const rotateX = useSpring(rx, { stiffness: 120, damping: 18 });
  const rotateY = useSpring(ry, { stiffness: 120, damping: 18 });

  useEffect(() => {
    if (reduced) return;
    const timer = setInterval(() => setStep((s) => (s >= RECORDS.length + 3 ? 1 : s + 1)), 1400);
    return () => clearInterval(timer);
  }, [reduced]);

  const seen = RECORDS.slice(0, Math.min(step, RECORDS.length));
  const rows = seen.slice(-5).reverse();
  const flags = seen.filter((r) => "flag" in r);
  const p50 = 24 + flags.length * 6;

  const onMove = (event: PointerEvent) => {
    if (reduced || !box.current) return;
    const rect = box.current.getBoundingClientRect();
    ry.set(((event.clientX - rect.left) / rect.width - 0.5) * 12);
    rx.set(-((event.clientY - rect.top) / rect.height - 0.5) * 10);
  };
  const onLeave = () => {
    rx.set(0);
    ry.set(0);
  };

  return (
    <div ref={box} className="relative [perspective:1400px]" onPointerMove={onMove} onPointerLeave={onLeave}>
      <motion.div
        style={{ rotateX, rotateY, transformStyle: "preserve-3d" }}
        className="glass relative rounded-[22px] p-4 shadow-2xl shadow-black/10 sm:p-5"
        aria-label="Illustration of CyberSPECTRA analysing sample records"
        role="img"
      >
        <div className="flex items-center justify-between gap-3" style={{ transform: "translateZ(18px)" }}>
          <div>
            <p className="text-[12.5px] text-faint">Sample data</p>
            <p className="text-[15px] font-semibold">Example Bank, November submission</p>
          </div>
          <div className="text-right text-[12.5px] text-muted">
            <p>
              Records <span className="font-medium text-text">{(1180 + step * 13).toLocaleString("en-IN")}</span>
            </p>
            <p>
              Findings <span className="font-medium text-text">{flags.length}</span>
            </p>
          </div>
        </div>

        <ul className="mt-4 space-y-1.5" style={{ transform: "translateZ(28px)" }}>
          <AnimatePresence initial={false} mode="popLayout">
            {rows.map((row) => (
              <motion.li
                key={row.id}
                layout
                initial={{ opacity: 0, scale: 0.97, y: -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ type: "spring", duration: 0.45, bounce: 0.1 }}
                className="flex items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2 text-[13px]"
              >
                <span className="w-[86px] shrink-0 font-medium">{row.id}</span>
                <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11.5px] font-medium ${SEVERITY_TONE[row.severity]}`}>
                  {row.severity}
                </span>
                <span className="hidden shrink-0 text-muted sm:inline">Closed {row.closed}</span>
                {"flag" in row ? (
                  <span className="ml-auto flex min-w-0 items-center gap-1.5 text-text">
                    <span className="size-2 shrink-0 rounded-full bg-signal" aria-hidden />
                    <span className="truncate">{row.flag}</span>
                  </span>
                ) : (
                  <span className="ml-auto text-faint">No issue</span>
                )}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>

        <div className="mt-4 grid gap-4 sm:grid-cols-[1.1fr_1fr]" style={{ transform: "translateZ(40px)" }}>
          <div className="rounded-xl border border-line bg-surface p-3">
            <p className="text-[12.5px] text-muted">Capability spectrum</p>
            <div className="relative mt-2 grid h-12 grid-cols-8 overflow-hidden rounded-md">
              {CAPABILITIES.map((c, i) => (
                <span key={c.key} style={{ background: bandColor(i) }} />
              ))}
              {flags.map((f) => (
                <motion.span
                  key={f.id}
                  className="absolute inset-y-0 w-[3px] bg-signal"
                  style={{ left: `${((f.band + 0.55) / 8) * 100}%` }}
                  initial={{ opacity: 0, scaleY: 0.97 }}
                  animate={{ opacity: 1, scaleY: 1 }}
                />
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-line bg-surface p-3">
            <p className="text-[12.5px] text-muted">Likely annual loss (P50)</p>
            <p className="mt-1 text-[22px] font-semibold tracking-tight" style={{ fontStretch: "110%" }}>
              <Money value={p50} />
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
              <motion.div
                className="h-full origin-left rounded-full bg-accent"
                animate={{ scaleX: Math.min(1, p50 / 60) }}
                transition={{ type: "spring", stiffness: 90, damping: 20 }}
              />
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
