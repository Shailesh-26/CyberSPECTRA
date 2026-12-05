import { Check, CircleAlert, FileWarning } from "lucide-react";
import { AnimatePresence, motion, useInView, useReducedMotion, useSpring, useTransform } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { DailyAlerts, Submission } from "../lib/api";
import { day, EXPORT_KIND, month, num } from "../lib/format";

/* ------------------------------------------------------------------ helpers */

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Counts up from zero the first time it scrolls into view, then springs to new values. */
export function AnimatedNumber({ value, format = num, className = "" }: { value: number; format?: (n: number) => string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true });
  const reduced = useReducedMotion();
  const spring = useSpring(reduced ? value : 0, { stiffness: 70, damping: 18 });
  useEffect(() => {
    if (seen || reduced) spring.set(value);
  }, [seen, value, spring, reduced]);
  const text = useTransform(spring, (v) => format(v));
  return <motion.span ref={ref} className={`${className}`}>{text}</motion.span>;
}

const SEV_KEYS = ["low", "medium", "high", "critical"] as const;
const SEV_LABEL = { low: "Low", medium: "Medium", high: "High", critical: "Critical" };
const SEV_VAR = { low: "var(--sev-1)", medium: "var(--sev-2)", high: "var(--sev-3)", critical: "var(--sev-4)" };

export function SeverityLegend() {
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-[12.5px] text-muted">
      {SEV_KEYS.map((k) => (
        <li key={k} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: SEV_VAR[k] }} aria-hidden />
          {SEV_LABEL[k]}
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ Alert volume (stacked bars) */

export function AlertVolumeChart({ daily, height = 220 }: { daily: DailyAlerts[]; height?: number }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { top: 10, right: 8, bottom: 26, left: 36 };
  const plotW = Math.max(0, width - pad.left - pad.right);
  const plotH = height - pad.top - pad.bottom;
  const totals = daily.map((d) => d.low + d.medium + d.high + d.critical);
  const max = Math.max(1, ...totals);
  const step = max > 200 ? 100 : max > 80 ? 40 : max > 40 ? 20 : 10;
  const top = Math.ceil(max / step) * step;
  const ticks = [0, top / 2, top];
  const slot = daily.length ? plotW / daily.length : 0;
  const barW = Math.max(1, slot - (slot > 6 ? 2 : 1));
  const y = (v: number) => pad.top + plotH - (v / top) * plotH;
  const labelEvery = Math.max(1, Math.ceil(daily.length / Math.max(2, Math.floor(plotW / 70))));
  const reduced = useReducedMotion();

  const onMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left - pad.left;
    const i = Math.floor(x / slot);
    setHover(i >= 0 && i < daily.length ? i : null);
  };

  const h = hover !== null ? daily[hover] : null;
  return (
    <div ref={box} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} className="block touch-none select-none" onPointerMove={onMove} onPointerLeave={() => setHover(null)}
          role="img" aria-label={`Alerts per day by severity, ${daily.length} days, peak ${max} alerts`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeDasharray={t === 0 ? undefined : "2 4"} />
              <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-faint text-[11px]">{num(t)}</text>
            </g>
          ))}
          <g className={reduced ? "" : "spectrum-reveal"}>
            {daily.map((d, i) => {
              let base = 0;
              const x = pad.left + i * slot + (slot - barW) / 2;
              return (
                <g key={d.day} opacity={hover === null || hover === i ? 1 : 0.45} style={{ transition: "opacity 150ms" }}>
                  {SEV_KEYS.map((k, si) => {
                    const v = d[k];
                    if (!v) return null;
                    const y0 = y(base);
                    base += v;
                    const y1 = y(base);
                    const gap = base < totals[i] && slot > 4 ? 1 : 0;
                    const isTop = SEV_KEYS.slice(si + 1).every((kk) => !d[kk]);
                    const hgt = Math.max(0.5, y0 - y1 - gap);
                    return <rect key={k} x={x} y={y1 + gap} width={barW} height={hgt} rx={isTop && barW > 5 ? 2 : 0} fill={SEV_VAR[k]} />;
                  })}
                </g>
              );
            })}
          </g>
          {daily.map((d, i) =>
            i % labelEvery === 0 ? (
              <text key={d.day} x={pad.left + i * slot + slot / 2} y={height - 8} textAnchor="middle" className="fill-faint text-[11px]">{day(d.day)}</text>
            ) : null,
          )}
          {hover !== null && <line x1={pad.left + hover * slot + slot / 2} x2={pad.left + hover * slot + slot / 2} y1={pad.top} y2={pad.top + plotH} stroke="var(--muted)" strokeOpacity={0.4} />}
        </svg>
      )}
      <AnimatePresence>
        {h && hover !== null && (
          <motion.div
            className="pointer-events-none absolute top-0 z-10 w-[168px] rounded-[10px] border border-line bg-surface px-3 py-2.5 text-[12.5px] shadow-xl shadow-black/10"
            style={{ left: Math.min(Math.max(0, pad.left + hover * slot + slot / 2 - 84), width - 170) }}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
          >
            <p className="font-medium">{new Date(h.day + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</p>
            <ul className="m-0 mt-1.5 list-none space-y-1 p-0">
              {[...SEV_KEYS].reverse().map((k) => (
                <li key={k} className="flex items-center gap-2 text-muted">
                  <span className="size-2 rounded-[2px]" style={{ background: SEV_VAR[k] }} aria-hidden />
                  <span className="flex-1">{SEV_LABEL[k]}</span>
                  <span className="text-text">{h[k]}</span>
                </li>
              ))}
            </ul>
            <p className="mt-1.5 flex justify-between border-t border-line pt-1.5 font-medium"><span>Total</span><span className="">{totals[hover]}</span></p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ Sparkline */

export function Sparkline({ values, width = 120, height = 32, className = "" }: { values: number[]; width?: number; height?: number; className?: string }) {
  const points = useMemo(() => {
    if (values.length < 2) return "";
    const max = Math.max(1, ...values);
    const min = Math.min(...values);
    const span = Math.max(1, max - min);
    return values.map((v, i) => `${(i / (values.length - 1)) * (width - 4) + 2},${height - 3 - ((v - min) / span) * (height - 6)}`).join(" ");
  }, [values, width, height]);
  if (!points) return null;
  const last = points.split(" ").pop()!.split(",");
  return (
    <svg width={width} height={height} className={`overflow-visible ${className}`} aria-hidden>
      <motion.polyline points={points} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
        initial={{ pathLength: 0 }} whileInView={{ pathLength: 1 }} viewport={{ once: true }} transition={{ duration: 1, ease: [0.2, 0.7, 0.1, 1] }} />
      <circle cx={last[0]} cy={last[1]} r={3} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} />
    </svg>
  );
}

/* ------------------------------------------------------------------ Share bar (dispositions) */

export function ShareBar({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <div>
      <div className="flex h-3 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ")}>
        {parts.map((p, i) => (
          <motion.span key={p.label} className="h-full first:rounded-l-full last:rounded-r-full" style={{ background: p.color }}
            initial={{ flexGrow: 0.0001 }} whileInView={{ flexGrow: p.value / total }} viewport={{ once: true }}
            transition={{ duration: 0.8, delay: i * 0.08, ease: [0.2, 0.7, 0.1, 1] }} />
        ))}
      </div>
      <ul className="m-0 mt-3 list-none space-y-1.5 p-0">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-2 text-[13.5px]">
            <span className="size-2.5 rounded-[3px]" style={{ background: p.color }} aria-hidden />
            <span className="flex-1 text-muted">{p.label}</span>
            <span className="">{num(p.value)}</span>
            <span className="w-10 text-right text-faint">{Math.round((p.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ Ranked bars (tactics) */

export function RankedBars({ items, limit = 7 }: { items: { label: string; value: number }[]; limit?: number }) {
  const shown = items.slice(0, limit);
  const max = Math.max(1, ...shown.map((i) => i.value));
  return (
    <ul className="m-0 list-none space-y-2.5 p-0">
      {shown.map((item, i) => (
        <li key={item.label} className="group">
          <div className="mb-1 flex justify-between gap-3 text-[13px]">
            <span className="truncate text-muted group-hover:text-text">{item.label}</span>
            <span className="">{num(item.value)}</span>
          </div>
          <div className="h-1.5 rounded-full bg-surface-2">
            <motion.div className="h-full origin-left rounded-full bg-accent" style={{ width: `${(item.value / max) * 100}%` }}
              initial={{ scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={{ once: true }}
              transition={{ duration: 0.7, delay: i * 0.05, ease: [0.2, 0.7, 0.1, 1] }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ Submission manifest */

const KINDS = ["alerts", "cases", "case_events", "asset_inventory", "log_source_health"];

export function SubmissionMatrix({ submissions }: { submissions: Submission[] }) {
  const months = [...new Set(submissions.map((s) => s.period))].sort();
  const at = (m: string, k: string) => submissions.find((s) => s.period === m && s.export_kind === k);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] border-separate border-spacing-1 text-[13px]">
        <thead>
          <tr>
            <th className="w-[38%] text-left font-normal text-muted"><span className="sr-only">Export</span></th>
            {months.map((m) => <th key={m} title={month(m)} className="px-1 text-center font-medium text-muted">{new Date(m + "T00:00:00").toLocaleDateString("en-IN", { month: "short" })}</th>)}
          </tr>
        </thead>
        <tbody>
          {KINDS.map((k) => (
            <tr key={k}>
              <th scope="row" className="pr-2 text-left font-normal text-muted">{EXPORT_KIND[k]}</th>
              {months.map((m, mi) => {
                const s = at(m, k);
                const state = s?.status ?? "missing";
                return (
                  <motion.td key={m} initial={{ opacity: 0, scale: 0.9 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }}
                    transition={{ delay: mi * 0.06 + KINDS.indexOf(k) * 0.03 }}
                    title={state === "received" ? `${num(s?.row_count)} rows received` : state === "missing" ? "Never arrived" : "Arrived but could not be read"}
                    className={`h-9 rounded-[7px] text-center ${state === "received" ? "bg-surface-2 text-muted" : "bg-signal text-[#1a1a1a]"}`}>
                    <span className="inline-flex items-center gap-1 text-[12px] font-medium">
                      {state === "received" ? <Check size={13} aria-hidden /> : state === "missing" ? <CircleAlert size={13} aria-hidden /> : <FileWarning size={13} aria-hidden />}
                      {state === "received" ? <span className="">{num(s?.row_count)}</span> : state === "missing" ? "Missing" : "Unreadable"}
                    </span>
                  </motion.td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ Coverage strip (one cell per day) */

export function DayStrip({ values, days, silentTone = "bg-signal" }: { values: (number | null)[]; days: string[]; silentTone?: string }) {
  const max = Math.max(1, ...values.map((v) => v ?? 0));
  return (
    <div className="flex h-6 items-end gap-[2px]" role="img" aria-label={`${values.filter((v) => v === 0).length} silent days out of ${values.length}`}>
      {values.map((v, i) => (
        <span
          key={days[i]}
          title={`${day(days[i])}: ${v === null ? "no source" : v === 0 ? "no events" : `${num(v)} events`}`}
          className={`flex-1 rounded-[2px] transition-[height] ${v === null ? "h-1 bg-line" : v === 0 ? `h-full ${silentTone}` : "bg-accent/70"}`}
          style={v ? { height: `${30 + (v / max) * 70}%` } : undefined}
        />
      ))}
    </div>
  );
}
