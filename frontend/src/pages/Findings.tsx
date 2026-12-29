import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Building2, FilterX, TriangleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router";

import { AppShell } from "../components/AppShell";
import { FindingDetailView } from "../components/findings/FindingDetail";
import { FindingList, FindingsView } from "../components/findings/FindingsView";
import { PolicyRegister } from "../components/policies/PolicyRegister";
import { Pager, SearchBox } from "../components/records/RecordsBrowser";
import { RequireWorkspace } from "../components/RequireWorkspace";
import { SelectField, Skeleton } from "../components/ui";
import { api, type FindingQuery, type Me } from "../lib/api";
import { BAND_LABEL, DETECTOR, DETECTORS, ago } from "../lib/findings";
import { num } from "../lib/format";
import { useDebounced } from "../lib/useDebounced";

const entityOf = (me: Me) => me.memberships.find((m) => m.organisation.kind === "entity")!;
const supervisorOf = (me: Me) => me.memberships.find((m) => m.organisation.kind === "supervisor")!;

function Intro({ title, text }: { title: string; text: string }) {
  return (
    <div className="mb-6 max-w-[74ch]">
      <h2 className="text-[24px] leading-tight font-semibold" style={{ fontStretch: "115%" }}>{title}</h2>
      <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{text}</p>
    </div>
  );
}

export function EntityFindings() {
  return (
    <RequireWorkspace workspace="entity">
      {(me) => (
        <AppShell me={me} workspace="entity" title="Findings">
          <div className="max-w-[1240px]">
            <Intro title="Findings" text="Where your records and your own rules disagree, each with the records behind it. These are a self-check before your supervisor looks: they become official only when an examiner confirms them (phase 7)." />
            <FindingsView orgId={entityOf(me).organisation.id} base="/app/entity/findings" policiesHref="/app/entity/policies" />
          </div>
        </AppShell>
      )}
    </RequireWorkspace>
  );
}

export function EntityFinding() {
  const { findingId = "" } = useParams();
  return (
    <RequireWorkspace workspace="entity">
      {(me) => (
        <AppShell me={me} workspace="entity" title="Finding">
          <div className="max-w-[1240px]">
            <FindingDetailView orgId={entityOf(me).organisation.id} findingId={findingId} backTo="/app/entity/findings" submissionsHref="/app/entity/submissions" />
          </div>
        </AppShell>
      )}
    </RequireWorkspace>
  );
}

export function EntityPolicies() {
  return (
    <RequireWorkspace workspace="entity">
      {(me) => (
        <AppShell me={me} workspace="entity" title="Rules">
          <div className="max-w-[1240px]">
            <Intro title="Rules" text="The escalation and triage rules and workflow standards your records are checked against. Changing a rule runs the checks again. Every change is kept in the history, which your supervisor can also read." />
            <PolicyRegister orgId={entityOf(me).organisation.id} />
          </div>
        </AppShell>
      )}
    </RequireWorkspace>
  );
}

/* ------------------------------------------------------------------ supervisor: every linked entity */

export function SupervisorEvidence() {
  return (
    <RequireWorkspace workspace="supervisor">
      {(me) => (
        <AppShell me={me} workspace="supervisor" title="Evidence explorer">
          <div className="max-w-[1240px]">
            <Intro title="Evidence explorer" text="Findings across every entity you supervise, highest priority first, so manual review starts where it matters most. Open one to see the rule, the records and what is missing." />
            <Explorer supId={supervisorOf(me).organisation.id} />
          </div>
        </AppShell>
      )}
    </RequireWorkspace>
  );
}

const PAGE = 25;

function Explorer({ supId }: { supId: string }) {
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get("q") ?? "");
  const q = useDebounced(text);
  const offset = Number(params.get("offset") ?? 0) || 0;
  const update = (changes: Record<string, string | null>, keepOffset = false) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [k, v] of Object.entries(changes)) { next.delete(k); if (v) next.set(k, v); }
      if (!keepOffset) next.delete("offset");
      return next;
    }, { replace: true });
  };
  useEffect(() => {
    if ((params.get("q") ?? "") !== q) update({ q: q || null });
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const summary = useQuery({ queryKey: ["supervision", supId], queryFn: () => api.findings.supervision(supId) });
  const query: FindingQuery = {
    limit: PAGE, offset, entity: params.get("entity") ?? undefined, detector: params.get("detector") ? [params.get("detector")!] : undefined,
    band: params.get("band") ?? undefined, state: params.get("state") ?? "potential_gap", q: q || undefined,
  };
  const queue = useQuery({ queryKey: ["supervision-queue", supId, query], queryFn: () => api.findings.queue(supId, query), placeholderData: keepPreviousData });
  const entity = params.get("entity");
  const filtered = ["entity", "detector", "band", "q"].some((k) => params.get(k)) || params.get("state") === "submission_incomplete";

  return (
    <div className="space-y-5">
      {summary.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[118px] rounded-[16px]" />)}</div>
      ) : summary.isError ? <p className="text-fault">{summary.error.message}</p> : summary.data.entities.length === 0 ? (
        <p className="rounded-[16px] border border-dashed border-line px-5 py-8 text-center text-muted">No entities are linked yet. Create a link code under Entities.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[...summary.data.entities].sort((a, b) => b.high - a.high || b.open_gaps - a.open_gaps).map((e, i) => {
            const on = entity === e.organisation.id;
            return (
              <motion.button key={e.organisation.id} type="button" aria-pressed={on} onClick={() => update({ entity: on ? null : e.organisation.id })}
                initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}
                className={`rounded-[16px] border bg-surface p-4 text-left transition-[border-color,transform] active:scale-[0.99] ${on ? "border-accent" : "border-line hover:border-muted"}`}>
                <span className="flex items-start justify-between gap-2">
                  <span className="flex items-center gap-2 font-medium"><Building2 size={16} className="text-accent" aria-hidden />{e.organisation.name}</span>
                  {e.weaker && <span title="Its rules ask less than the CyberSPECTRA baseline" className="inline-flex items-center gap-1 rounded-full border border-fault/50 px-2 py-0.5 text-[11.5px] font-medium text-fault"><TriangleAlert size={12} aria-hidden /> Weaker rules</span>}
                </span>
                <span className="mt-3 flex items-end gap-5">
                  <span><span className="block text-[26px] leading-none font-semibold" style={{ fontStretch: "112%" }}>{num(e.high)}</span><span className="text-[12.5px] text-muted">high priority</span></span>
                  <span><span className="block text-[18px] leading-none font-medium">{num(e.open_gaps)}</span><span className="text-[12.5px] text-muted">gaps</span></span>
                  <span><span className="block text-[18px] leading-none font-medium">{num(e.held_back)}</span><span className="text-[12.5px] text-muted">held back</span></span>
                </span>
                <span className="mt-2 block text-[12.5px] text-faint">{e.last_run?.finished_at ? `Checked ${ago(e.last_run.finished_at)}` : "Not checked yet"}</span>
              </motion.button>
            );
          })}
        </div>
      )}

      <div className="overflow-hidden rounded-[18px] border border-line bg-surface">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3 sm:px-5">
          <SearchBox value={text} onChange={setText} placeholder="Search findings, cases or analysts" />
          <SelectField compact label="Outcome" placeholder="Potential gaps" className="w-[170px]" value={params.get("state") ?? ""} onChange={(v) => update({ state: v || null })}
            options={[{ value: "", label: "Potential gaps" }, { value: "submission_incomplete", label: "Held back" }]} />
          <SelectField compact label="Check" placeholder="Every check" className="w-[210px]" value={params.get("detector") ?? ""} onChange={(v) => update({ detector: v || null })}
            options={[{ value: "", label: "Every check" }, ...DETECTORS.map((d) => ({ value: d, label: DETECTOR[d].label }))]} />
          <SelectField compact label="Priority" placeholder="Any priority" className="w-[150px]" value={params.get("band") ?? ""} onChange={(v) => update({ band: v || null })}
            options={[{ value: "", label: "Any priority" }, ...(["high", "medium", "low"] as const).map((b) => ({ value: b, label: `${BAND_LABEL[b]} priority` }))]} />
          <AnimatePresence>
            {filtered && (
              <motion.button type="button" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}
                onClick={() => { setText(""); setParams(new URLSearchParams(), { replace: true }); }}
                className="inline-flex h-10 items-center gap-1.5 rounded-[11px] px-3 text-[13.5px] text-muted hover:bg-surface-2 hover:text-text">
                <FilterX size={15} aria-hidden /> Clear filters
              </motion.button>
            )}
          </AnimatePresence>
        </div>
        {queue.isError ? <p className="px-5 py-8 text-fault">{queue.error.message}</p> : (
          <FindingList items={queue.data?.items} loading={queue.isPending} fetching={queue.isFetching && !queue.isPending} showOrg
            hrefFor={(f) => `/app/supervisor/entities/${f.organisation!.id}/findings/${f.id}`}
            empty={filtered ? "No findings match these filters." : "No open findings across your entities."} />
        )}
      </div>
      {queue.data && queue.data.total > 0 && (
        <Pager total={queue.data.total} offset={offset} fetching={queue.isFetching} onChange={(o) => update({ offset: String(Math.max(0, o)) }, true)} />
      )}
    </div>
  );
}
