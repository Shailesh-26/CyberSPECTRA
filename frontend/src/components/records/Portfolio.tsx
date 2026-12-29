import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import { motion } from "motion/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { api, type Portfolio } from "../../lib/api";
import { minutes, num, pct } from "../../lib/format";
import { labelOf, SECTORS } from "../../lib/roles";
import { Sparkline } from "../charts";
import { SelectField, Skeleton } from "../ui";

type Entity = Portfolio["entities"][number];
const SORTS: { value: string; label: string; key: (e: Entity) => number }[] = [
  { value: "findings", label: "Most high-priority findings", key: (e) => (e.findings ? e.findings.high * 10000 + e.findings.open_gaps : -1) },
  { value: "escalation", label: "Most escalations skipped", key: (e) => (e.indicators ? e.indicators.qualifying_without_escalation / Math.max(1, e.indicators.qualifying) : -1) },
  { value: "silent", label: "Most silent sources", key: (e) => (e.indicators ? e.indicators.silent_sources + e.indicators.unmonitored_expected : -1) },
  { value: "triage", label: "Slowest triage", key: (e) => e.indicators?.median_triage_minutes ?? -1 },
  { value: "volume", label: "Most alerts", key: (e) => e.indicators?.alerts ?? -1 },
];

function Cell({ value, raised, sub }: { value: string; raised?: boolean; sub?: string }) {
  return (
    <td className="px-3 py-3.5 text-right whitespace-nowrap">
      <span className={`inline-flex min-w-[2.5rem] justify-end rounded-[6px] px-1.5 py-0.5 ${raised ? "bg-signal font-medium text-[#1a1a1a]" : ""}`}>{value}</span>
      {sub && <span className="block text-[12px] text-faint">{sub}</span>}
    </td>
  );
}

export function PortfolioSkeleton() {
  return (
    <div className="overflow-hidden rounded-[18px] border border-line bg-surface" aria-busy="true" aria-label="Loading entities">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="flex items-center gap-4 border-b border-line px-5 py-4 last:border-0">
          <div className="flex-1 space-y-1.5"><Skeleton className="h-4 w-48" /><Skeleton className="h-3 w-32" /></div>
          <Skeleton className="h-6 w-24" />{[0, 1, 2, 3].map((j) => <Skeleton key={j} className="hidden h-4 w-14 md:block" />)}
        </div>
      ))}
    </div>
  );
}

/** A supervisor's entities side by side, with raw indicators. Ranking by reviewed findings comes in phase 7. */
export function PortfolioTable({ orgId }: { orgId: string }) {
  const portfolio = useQuery({ queryKey: ["portfolio", orgId], queryFn: () => api.records.portfolio(orgId) });
  const [sort, setSort] = useState("findings");
  const rows = useMemo(() => {
    const by = SORTS.find((s) => s.value === sort)!;
    return [...(portfolio.data?.entities ?? [])].sort((a, b) => by.key(b) - by.key(a));
  }, [portfolio.data, sort]);
  if (portfolio.isPending) return <PortfolioSkeleton />;
  if (portfolio.isError) return <p className="text-fault">{portfolio.error.message}</p>;
  if (!rows.length) return null;
  const worst = (pick: (e: Entity) => number) => Math.max(...rows.map((e) => (e.indicators ? pick(e) : 0)));

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13.5px] text-muted">Findings from each entity's checks, then raw indicators from its records. The highest value in each column is marked.</p>
        <SelectField compact label="Sort by" placeholder="Sort by" className="w-[230px]" options={SORTS} value={sort} onChange={setSort} />
      </div>
      <div className="overflow-x-auto rounded-[18px] border border-line bg-surface">
        <table className="w-full min-w-[1040px] border-collapse text-[14px]">
          <thead className="border-b border-line bg-surface-2/40 text-[12.5px] text-muted">
            <tr>
              <th className="px-4 py-2.5 text-left font-medium">Entity</th>
              <th className="px-3 py-2.5 text-right font-medium">High-priority findings</th>
              <th className="px-3 py-2.5 text-left font-medium">Alerts, last 30 days</th>
              <th className="px-3 py-2.5 text-right font-medium">Escalations skipped</th>
              <th className="px-3 py-2.5 text-right font-medium">Median triage</th>
              <th className="px-3 py-2.5 text-right font-medium">Silent or missing sources</th>
              <th className="px-3 py-2.5 text-right font-medium">Closure bursts</th>
              <th className="px-3 py-2.5 text-right font-medium">Exports missing</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {rows.map((e, i) => {
              const ind = e.indicators;
              return (
                <motion.tr key={e.organisation.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ layout: { type: "spring", duration: 0.5, bounce: 0.1 }, delay: i * 0.04 }}
                  className="group border-b border-line last:border-0 hover:bg-surface-2/50">
                  <td className="px-4 py-3.5">
                    <Link to={`/app/supervisor/entities/${e.organisation.id}`} className="font-medium hover:text-accent">{e.organisation.name}</Link>
                    <span className="block text-[12.5px] text-muted">{labelOf(SECTORS, e.organisation.sector)}</span>
                  </td>
                  {e.findings ? (
                    <td className="px-3 py-3.5 text-right whitespace-nowrap">
                      <Link to={`/app/supervisor/entities/${e.organisation.id}/findings`} className={`inline-flex min-w-[2.5rem] justify-end rounded-[6px] px-1.5 py-0.5 font-medium hover:underline ${e.findings.high > 0 && e.findings.high === Math.max(...rows.map((x) => x.findings?.high ?? 0)) ? "bg-signal text-[#1a1a1a]" : ""}`}>
                        {num(e.findings.high)}
                      </Link>
                      <span className="block text-[12px] text-faint">of {num(e.findings.open_gaps)} gaps{e.findings.held_back ? `, ${num(e.findings.held_back)} held` : ""}</span>
                    </td>
                  ) : <td className="px-3 py-3.5 text-right text-[13px] text-faint">None yet</td>}
                  <td className="px-3 py-3.5">{e.has_data ? <Sparkline values={e.last_30_days} width={110} height={26} /> : <span className="text-[13px] text-faint">No records yet</span>}</td>
                  {ind ? (
                    <>
                      <Cell value={pct(ind.qualifying_without_escalation, ind.qualifying)} sub={`${num(ind.qualifying_without_escalation)} of ${num(ind.qualifying)}`}
                        raised={ind.qualifying_without_escalation / Math.max(1, ind.qualifying) === worst((x) => x.indicators!.qualifying_without_escalation / Math.max(1, x.indicators!.qualifying))} />
                      <Cell value={minutes(ind.median_triage_minutes)} raised={(ind.median_triage_minutes ?? 0) === worst((x) => x.indicators!.median_triage_minutes ?? 0)} />
                      <Cell value={num(ind.silent_sources + ind.unmonitored_expected)} raised={ind.silent_sources + ind.unmonitored_expected === worst((x) => x.indicators!.silent_sources + x.indicators!.unmonitored_expected)} />
                      <Cell value={num(ind.closure_bursts)} raised={ind.closure_bursts > 0 && ind.closure_bursts === worst((x) => x.indicators!.closure_bursts)} />
                      <Cell value={num(ind.missing_exports + ind.failed_exports)} raised={ind.missing_exports + ind.failed_exports > 0 && ind.missing_exports + ind.failed_exports === worst((x) => x.indicators!.missing_exports + x.indicators!.failed_exports)} />
                    </>
                  ) : <td colSpan={5} className="px-3 py-3.5 text-right text-[13px] text-faint">Waiting for the first submission</td>}
                  <td className="pr-3">
                    <Link to={`/app/supervisor/entities/${e.organisation.id}`} aria-label={`Open ${e.organisation.name}`} className="inline-flex size-8 items-center justify-center rounded-lg text-faint group-hover:text-accent">
                      <ArrowUpRight size={17} aria-hidden />
                    </Link>
                  </td>
                </motion.tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
