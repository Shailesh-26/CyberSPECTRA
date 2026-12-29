import { Check, EyeOff } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";

import type { LensNumber, LensPanel, LensView } from "../../lib/api";
import { num } from "../../lib/format";
import { fmtDay, fmtTime, fmtWhen, WEEKDAYS } from "../../lib/lensTime";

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

const seriesColor = (name: string, i: number) => (name === "other" ? "var(--series-other)" : `var(--series-${(i % 5) + 1})`);

/* ------------------------------------------------------------------ timeline */

type Timeline = NonNullable<LensView["timeline"]>;

/** Events per period, stacked by severity or outcome when the file has one. Drag across to select a time range. */
export function LensTimeline({ timeline, onSelect, height = 230 }: {
  timeline: Timeline;
  onSelect: (from: string, to: string) => void;
  height?: number;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null);
  const reduced = useReducedMotion();
  const pad = { top: 10, right: 8, bottom: 28, left: 44 };
  const n = timeline.start.length;
  const plotW = Math.max(0, width - pad.left - pad.right);
  const plotH = height - pad.top - pad.bottom;
  const max = Math.max(1, ...timeline.total);
  const magnitude = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => max / s <= 4) ?? magnitude * 10;
  const top = Math.ceil(max / step) * step;
  const ticks = [0, top / 2, top];
  const slot = n ? plotW / n : 0;
  const barW = Math.max(1, slot - (slot > 5 ? 2 : slot > 2 ? 1 : 0));
  const y = (v: number) => pad.top + plotH - (v / top) * plotH;
  const series = timeline.series.length ? timeline.series : [{ name: "Events", values: timeline.total }];
  const split = timeline.series.length > 0;

  const indexAt = (clientX: number, rect: DOMRect) => Math.min(n - 1, Math.max(0, Math.floor((clientX - rect.left - pad.left) / slot)));
  const end = (i: number) => (i + 1 < n ? timeline.start[i + 1] : addBucket(timeline.start[i], timeline.bucket_seconds));

  // Day labels at midnight boundaries, thinned to fit.
  const labels: { i: number; text: string }[] = [];
  const dayMode = timeline.bucket_seconds >= 86400;
  let last = "";
  timeline.start.forEach((s, i) => {
    const d = fmtDay(s);
    if (d !== last) {
      labels.push({ i, text: d });
      last = d;
    }
  });
  const every = Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor(plotW / 64))));
  const shown = labels.filter((_, k) => k % every === 0);

  const sel = drag ? [Math.min(drag.a, drag.b), Math.max(drag.a, drag.b)] : null;
  const h = hover !== null ? hover : null;

  return (
    <div ref={box} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} className="block cursor-crosshair touch-none select-none" role="img"
          aria-label={`Events per ${timeline.bucket}, ${n} periods, highest ${num(max)}. Drag across the chart to select a time range.`}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const i = indexAt(e.clientX, e.currentTarget.getBoundingClientRect()); setDrag({ a: i, b: i }); }}
          onPointerMove={(e) => {
            const i = indexAt(e.clientX, e.currentTarget.getBoundingClientRect());
            setHover(i);
            if (drag) setDrag({ ...drag, b: i });
          }}
          onPointerUp={() => {
            if (sel) onSelect(timeline.start[sel[0]], end(sel[1]));
            setDrag(null);
          }}
          onPointerLeave={() => { if (!drag) setHover(null); }}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeDasharray={t === 0 ? undefined : "2 4"} />
              <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-faint text-[11px]">{num(t)}</text>
            </g>
          ))}
          <g className={reduced ? "" : "spectrum-reveal"}>
            {timeline.start.map((s, i) => {
              let base = 0;
              const x = pad.left + i * slot + (slot - barW) / 2;
              const dim = (sel && (i < sel[0] || i > sel[1])) || (!sel && hover !== null && hover !== i);
              return (
                <g key={s} opacity={dim ? 0.4 : 1} style={{ transition: "opacity 120ms" }}>
                  {series.map((sr, si) => {
                    const v = sr.values[i];
                    if (!v) return null;
                    const y0 = y(base);
                    base += v;
                    const y1 = y(base);
                    const gap = si > 0 && barW > 3 ? 1 : 0;
                    return <rect key={sr.name} x={x} y={y1} width={barW} height={Math.max(0.6, y0 - y1 - gap)} rx={barW > 6 && base === timeline.total[i] ? 2 : 0}
                      fill={split ? seriesColor(sr.name, si) : "var(--accent)"} />;
                  })}
                </g>
              );
            })}
          </g>
          {sel && (
            <rect x={pad.left + sel[0] * slot} y={pad.top} width={(sel[1] - sel[0] + 1) * slot} height={plotH}
              fill="var(--accent)" fillOpacity={0.08} stroke="var(--accent)" strokeOpacity={0.5} />
          )}
          {shown.map((l) => (
            <text key={l.i} x={pad.left + l.i * slot + (dayMode ? slot / 2 : 0)} y={height - 9} textAnchor={dayMode ? "middle" : "start"} className="fill-faint text-[11px]">{l.text}</text>
          ))}
        </svg>
      )}
      <AnimatePresence>
        {h !== null && width > 0 && (
          <motion.div className="pointer-events-none absolute top-0 z-30 w-[200px] rounded-[10px] border border-line bg-surface px-3 py-2.5 text-[12.5px] shadow-xl shadow-black/10"
            style={{ left: Math.min(Math.max(0, pad.left + h * slot + slot / 2 - 100), width - 202) }}
            initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
            <p className="font-medium">{sel && sel[0] !== sel[1] ? `${fmtWhen(timeline.start[sel[0]])} to ${fmtWhen(end(sel[1]))}` :
              dayMode ? fmtDay(timeline.start[h]) : `${fmtWhen(timeline.start[h])} to ${fmtTime(end(h))}`}</p>
            {split && (
              <ul className="m-0 mt-1.5 list-none space-y-1 p-0">
                {series.map((sr, si) => sr.values.some(Boolean) && (
                  <li key={sr.name} className="flex items-center gap-2 text-muted">
                    <span className="size-2 rounded-[2px]" style={{ background: seriesColor(sr.name, si) }} aria-hidden />
                    <span className="flex-1 truncate">{sr.name}</span>
                    <span className="text-text">{num(sel ? sr.values.slice(sel[0], sel[1] + 1).reduce((a, b) => a + b, 0) : sr.values[h])}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className={`flex justify-between font-medium ${split ? "mt-1.5 border-t border-line pt-1.5" : "mt-1"}`}>
              <span>Events</span><span>{num(sel ? timeline.total.slice(sel[0], sel[1] + 1).reduce((a, b) => a + b, 0) : timeline.total[h])}</span>
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function addBucket(iso: string, seconds: number) {
  const d = new Date(iso + "Z");
  return new Date(d.getTime() + seconds * 1000).toISOString().slice(0, 19);
}

export function TimelineLegend({ timeline }: { timeline: Timeline }) {
  if (!timeline.series.length) return null;
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-[12.5px] text-muted" aria-label={`Colours show ${timeline.split_name}`}>
      {timeline.series.map((s, i) => s.values.some(Boolean) && (
        <li key={s.name} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: seriesColor(s.name, i) }} aria-hidden />{s.name}
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ ranked values */

const shown = (v: string | null) => (v === null ? "(empty)" : v);

/** Top values of one column. Click a value to keep only it; the eye button hides it instead. */
export function RankedValues({ panel, onInclude, onExclude }: {
  panel: LensPanel;
  onInclude: (value: string | null) => void;
  onExclude: (value: string | null) => void;
}) {
  const max = Math.max(1, ...panel.values.map((v) => v.count));
  const selected = new Set(panel.selected.map((v) => (v === null ? "\u0000" : v)));
  if (!panel.values.length) return <p className="py-4 text-[13.5px] text-muted">No values match the current filters.</p>;
  return (
    <ul className="m-0 list-none space-y-0.5 p-0">
      {panel.values.map((v) => {
        const isSel = selected.has(v.value === null ? "\u0000" : (v.value as string));
        const share = panel.rows ? v.count / panel.rows : 0;
        return (
          <li key={shown(v.value)} className="group relative">
            <button type="button" onClick={() => onInclude(v.value)}
              className={`relative flex w-full items-center gap-3 overflow-hidden rounded-[8px] px-2.5 py-1.5 text-left text-[13.5px] transition-colors hover:bg-surface-2 ${isSel ? "bg-accent/[0.07]" : ""}`}
              aria-pressed={isSel} title={`${shown(v.value)}: ${num(v.count)} events. Click to show only this value.`}>
              <motion.span className={`absolute inset-y-1 left-0 rounded-r-[4px] ${isSel ? "bg-accent/25" : "bg-accent/[0.11]"}`}
                initial={false} animate={{ width: `${(v.count / max) * 100}%` }} transition={{ type: "spring", stiffness: 160, damping: 24 }} aria-hidden />
              <span className="relative flex min-w-0 flex-1 items-center gap-1.5">
                {isSel && <Check size={13} strokeWidth={2.6} className="shrink-0 text-accent" aria-hidden />}
                <span className={`truncate ${v.value === null ? "text-faint italic" : ""}`}>{shown(v.value)}</span>
              </span>
              <span className="relative shrink-0 text-[12.5px] text-muted">{num(v.count)}<span className="ml-1.5 inline-block w-9 text-right text-faint">{share >= 0.01 ? `${Math.round(share * 100)}%` : "<1%"}</span></span>
              <span className="w-6 shrink-0" aria-hidden />
            </button>
            <button type="button" onClick={() => onExclude(v.value)} aria-label={`Hide ${shown(v.value)}`}
              title="Hide this value"
              className="absolute top-1/2 right-1 flex size-6 -translate-y-1/2 items-center justify-center rounded-[6px] text-faint opacity-0 transition-opacity group-hover:opacity-100 hover:bg-surface hover:text-text focus-visible:opacity-100">
              <EyeOff size={13} aria-hidden />
            </button>
          </li>
        );
      })}
      {panel.more && <li className="px-2.5 pt-1 text-[12px] text-faint">{num(panel.distinct)} different values in all; the top 10 are shown.</li>}
    </ul>
  );
}

/* ------------------------------------------------------------------ histogram */

const compact = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${Math.round(n / 1e3)}k`;
  return Number.isInteger(n) ? num(n) : n.toFixed(2);
};

export function Histogram({ data, onRange, height = 120 }: { data: LensNumber; onRange: (min: number, max: number) => void; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.bins.map((b) => b.count));
  const hb = hover !== null ? data.bins[hover] : null;
  return (
    <div>
      <div className="flex items-end gap-[2px]" style={{ height }} onPointerLeave={() => setHover(null)}>
        {data.bins.map((b, i) => (
          <button key={i} type="button" onPointerEnter={() => setHover(i)} onFocus={() => setHover(i)} onClick={() => onRange(b.from, b.to)}
            aria-label={`${compact(b.from)} to ${compact(b.to)}: ${num(b.count)} events. Click to keep only this range.`}
            className="flex h-full flex-1 items-end rounded-[3px] hover:bg-surface-2">
            <span className={`block w-full rounded-t-[3px] ${hover === i ? "bg-accent" : "bg-accent/55"}`} style={{ height: `${b.count ? Math.max(3, (b.count / max) * 100) : 0}%` }} />
          </button>
        ))}
      </div>
      <p className="mt-2 flex justify-between text-[12px] text-faint">
        <span>{compact(data.min)}</span>
        <span className="text-muted">{hb ? `${compact(hb.from)} to ${compact(hb.to)}: ${num(hb.count)}` : `median ${compact(data.median)}, mean ${compact(data.mean)}`}</span>
        <span>{compact(data.max)}</span>
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ hour of week */

/** Events by weekday and hour, in the viewer's zone. Darker cells are busier. */
export function HourGrid({ grid }: { grid: number[][] }) {
  const [hover, setHover] = useState<[number, number] | null>(null);
  const max = Math.max(1, ...grid.flat());
  const step = (v: number) => (v === 0 ? 0 : Math.min(8, 1 + Math.floor((v / max) * 7.999)));
  const total = grid.flat().reduce((a, b) => a + b, 0);
  return (
    <div onPointerLeave={() => setHover(null)}>
      <div className="grid gap-[2px]" style={{ gridTemplateColumns: "34px repeat(24, minmax(0, 1fr))" }} role="img"
        aria-label={`Events by weekday and hour, ${num(total)} in all`}>
        {grid.map((row, d) => (
          <div key={d} className="contents">
            <span className="pr-1.5 text-right text-[11px] leading-[18px] text-faint">{WEEKDAYS[d]}</span>
            {row.map((v, h) => {
              const s = step(v);
              return (
                <span key={h} onPointerEnter={() => setHover([d, h])}
                  className={`h-[18px] rounded-[3px] ${hover && hover[0] === d && hover[1] === h ? "outline-2 outline-text" : ""}`}
                  style={{ background: s ? `var(--heat-${s})` : "var(--surface-2)" }} />
              );
            })}
          </div>
        ))}
        <span />
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} className="pt-1 text-center text-[10.5px] text-faint">{h % 6 === 0 ? `${String(h).padStart(2, "0")}` : ""}</span>
        ))}
      </div>
      <p className="mt-1.5 h-5 text-[12.5px] text-muted">
        {hover ? `${WEEKDAYS[hover[0]]} ${String(hover[1]).padStart(2, "0")}:00 to ${String((hover[1] + 1) % 24).padStart(2, "0")}:00: ${num(grid[hover[0]][hover[1]])} events` : "Point at a cell to see its count."}
      </p>
    </div>
  );
}
