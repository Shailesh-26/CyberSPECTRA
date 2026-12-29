import { useQuery } from "@tanstack/react-query";
import { Archive, CircleCheck, Radio, Unplug } from "lucide-react";
import { motion } from "motion/react";
import { useSearchParams } from "react-router";

import { api, type Coverage } from "../../lib/api";
import { CRITICALITY, day, label, SOURCE_TYPE } from "../../lib/format";
import { DayStrip } from "../charts";
import { Segmented, Skeleton } from "../ui";

const STATE = {
  reporting: { icon: CircleCheck, text: "Reporting", tone: "text-muted" },
  silent: { icon: Radio, text: "Went silent", tone: "text-text font-medium" },
  never_connected: { icon: Unplug, text: "Never connected", tone: "text-text font-medium" },
  retired: { icon: Archive, text: "Asset retired", tone: "text-faint" },
} as const;

function CoverageSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading coverage">
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="rounded-[16px] border border-line bg-surface p-5">
          <Skeleton className="h-5 w-48" /><Skeleton className="mt-2 h-3.5 w-64" />
          <div className="mt-4 flex gap-[2px]">{Array.from({ length: 30 }, (_, j) => <Skeleton key={j} className="h-6 flex-1" />)}</div>
        </div>
      ))}
    </div>
  );
}

/** Expected Monitoring Coverage Registry: for each critical asset, the log sources it should feed and what arrived. */
const PHRASE = { reporting: "is reporting", silent: "went silent", never_connected: "never connected", retired: "belongs to a retired asset" } as const;
type Show = "gaps" | "all" | keyof typeof STATE;
const SHOWS: Show[] = ["gaps", "all", "reporting", "silent", "never_connected", "retired"];

export function CoverageView({ orgId }: { orgId: string }) {
  const coverage = useQuery({ queryKey: ["coverage", orgId], queryFn: () => api.records.coverage(orgId) });
  // Kept in the address, so a tile click can be shared and the back button undoes it.
  const [params, setParams] = useSearchParams();
  const raw = params.get("show") as Show | null;
  const filter: Show = raw && SHOWS.includes(raw) ? raw : "gaps";
  const setFilter = (next: Show) => {
    const p = new URLSearchParams(params);
    if (next === "gaps") p.delete("show");
    else p.set("show", next);
    setParams(p, { replace: true });
  };
  if (coverage.isPending) return <CoverageSkeleton />;
  if (coverage.isError) return <p className="text-fault">{coverage.error.message}</p>;
  const data: Coverage = coverage.data;
  if (!data.assets.length) return <p className="text-[15px] text-muted">No coverage registry yet. It arrives with the first dataset.</p>;

  const sources = data.assets.flatMap((a) => a.sources);
  const count = (s: keyof typeof STATE) => sources.filter((x) => x.state === s).length;
  const state = filter in STATE ? (filter as keyof typeof STATE) : null;
  const assets = filter === "all" ? data.assets
    : state ? data.assets.filter((a) => a.sources.some((s) => s.state === state))
    : data.assets.filter((a) => a.sources.some((s) => s.state === "silent" || s.state === "never_connected"));

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-4">
        {(Object.keys(STATE) as (keyof typeof STATE)[]).map((k, i) => {
          const S = STATE[k];
          const raised = (k === "silent" || k === "never_connected") && count(k) > 0;
          const pressed = filter === k;
          return (
            <motion.button key={k} type="button" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
              onClick={() => setFilter(pressed ? "gaps" : k)} aria-pressed={pressed}
              onPointerMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
                e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
              }}
              className={`group spotlight relative rounded-[16px] border p-4 text-left transition-[border-color,transform] active:scale-[0.98] ${raised ? "border-transparent bg-signal text-[#1a1a1a]" : "border-line bg-surface hover:border-accent/50"} ${pressed ? "ring-2 ring-accent ring-offset-2 ring-offset-bg" : ""}`}>
              <p className="flex items-center gap-2 text-[13px]"><S.icon size={15} aria-hidden /> {S.text}</p>
              <p className="mt-2 text-[26px] font-semibold">{count(k)}</p>
              <p className={`mt-1 text-[12px] transition-opacity ${pressed ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"} ${raised ? "text-[#1a1a1a]/75" : "text-muted"}`}>
                {pressed ? "Showing these. Click again to go back" : "Show the assets with these"}
              </p>
            </motion.button>
          );
        })}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13.5px] text-muted">Last {data.days.length} days, {day(data.days[0])} to {day(data.days[data.days.length - 1])}. Each cell is one day; a full-height signal cell is a day with no events.</p>
        <Segmented size="sm" label="Show" value={state ? ("" as Show) : filter} onChange={(v) => setFilter(v)}
          options={[{ value: "gaps" as Show, label: "Assets with gaps" }, { value: "all" as Show, label: "All critical assets" }]} />
      </div>

      <ul className="m-0 mt-4 list-none space-y-3 p-0">
        {state && (
          <li className="flex items-center justify-between gap-3 rounded-[12px] bg-surface-2 px-4 py-2.5 text-[13.5px]">
            <span>Showing assets with a source that <span className="font-medium">{PHRASE[state]}</span>. Those sources are highlighted.</span>
            <button type="button" onClick={() => setFilter("gaps")} className="font-medium text-accent hover:underline">Back to gaps</button>
          </li>
        )}
        {assets.length === 0 && <li className="rounded-[16px] border border-dashed border-line px-5 py-8 text-center text-muted">{state ? "No asset has a source in this state." : "No gaps. Every expected source reported."}</li>}
        {assets.map((a, i) => (
          <motion.li key={a.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.04 }}
            className={`rounded-[16px] border border-line bg-surface p-5 ${a.status === "decommissioned" ? "opacity-70" : ""}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-[15.5px] font-semibold">{a.name}</h3>
              <p className="text-[13px] text-muted">
                {label(a.asset_type)}, {CRITICALITY[a.criticality].toLowerCase()} criticality{a.owner_team ? `, ${a.owner_team} team` : ""}
                {a.decommissioned_on && `, retired ${day(a.decommissioned_on)}`}
              </p>
            </div>
            <ul className="m-0 mt-3 list-none space-y-3 p-0">
              {a.sources.map((s) => {
                const S = STATE[s.state];
                return (
                  <li key={s.source_type} className={`grid items-center gap-x-4 gap-y-1.5 transition-opacity sm:grid-cols-[200px_1fr_150px] ${state && s.state !== state ? "opacity-40" : ""}`}>
                    <span className="text-[14px]">{SOURCE_TYPE[s.source_type] ?? label(s.source_type)}<span className="block text-[12px] text-faint">expected {s.expected_frequency}</span></span>
                    {s.state === "never_connected" ? (
                      <span className="flex h-6 items-center rounded-[6px] border border-dashed border-signal px-2 text-[12px] text-muted">Nothing ever received from this source</span>
                    ) : (
                      <DayStrip values={s.daily} days={data.days} silentTone={s.state === "retired" ? "bg-line" : "bg-signal"} />
                    )}
                    <span className={`flex items-center gap-1.5 text-[13px] ${S.tone}`}><S.icon size={14} aria-hidden /> {S.text}</span>
                  </li>
                );
              })}
            </ul>
          </motion.li>
        ))}
      </ul>
    </div>
  );
}
