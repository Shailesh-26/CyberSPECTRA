import { useQuery } from "@tanstack/react-query";
import { Archive, CircleCheck, Radio, Unplug } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";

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
export function CoverageView({ orgId }: { orgId: string }) {
  const coverage = useQuery({ queryKey: ["coverage", orgId], queryFn: () => api.records.coverage(orgId) });
  const [filter, setFilter] = useState<"gaps" | "all">("gaps");
  if (coverage.isPending) return <CoverageSkeleton />;
  if (coverage.isError) return <p className="text-fault">{coverage.error.message}</p>;
  const data: Coverage = coverage.data;
  if (!data.assets.length) return <p className="text-[15px] text-muted">No coverage registry yet. It arrives with the first dataset.</p>;

  const sources = data.assets.flatMap((a) => a.sources);
  const count = (s: keyof typeof STATE) => sources.filter((x) => x.state === s).length;
  const assets = filter === "all" ? data.assets : data.assets.filter((a) => a.sources.some((s) => s.state === "silent" || s.state === "never_connected"));

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-4">
        {(Object.keys(STATE) as (keyof typeof STATE)[]).map((k, i) => {
          const S = STATE[k];
          const raised = (k === "silent" || k === "never_connected") && count(k) > 0;
          return (
            <motion.div key={k} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
              className={`rounded-[16px] border p-4 ${raised ? "border-transparent bg-signal text-[#1a1a1a]" : "border-line bg-surface"}`}>
              <p className="flex items-center gap-2 text-[13px]"><S.icon size={15} aria-hidden /> {S.text}</p>
              <p className="mt-2 text-[26px] font-semibold">{count(k)}</p>
            </motion.div>
          );
        })}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13.5px] text-muted">Last {data.days.length} days, {day(data.days[0])} to {day(data.days[data.days.length - 1])}. Each cell is one day; a full-height signal cell is a day with no events.</p>
        <Segmented size="sm" label="Show" value={filter} onChange={setFilter} options={[{ value: "gaps", label: "Assets with gaps" }, { value: "all", label: "All critical assets" }]} />
      </div>

      <ul className="m-0 mt-4 list-none space-y-3 p-0">
        {assets.length === 0 && <li className="rounded-[16px] border border-dashed border-line px-5 py-8 text-center text-muted">No gaps. Every expected source reported.</li>}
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
                  <li key={s.source_type} className="grid items-center gap-x-4 gap-y-1.5 sm:grid-cols-[200px_1fr_150px]">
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
