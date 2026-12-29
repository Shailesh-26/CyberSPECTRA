import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { motion } from "motion/react";
import { Link, NavLink, useParams } from "react-router";

import { AppShell } from "../components/AppShell";
import { RequireWorkspace } from "../components/RequireWorkspace";
import { FindingDetailView } from "../components/findings/FindingDetail";
import { FindingsView } from "../components/findings/FindingsView";
import { PolicyRegister } from "../components/policies/PolicyRegister";
import { CoverageView } from "../components/records/Coverage";
import { OrgOverview } from "../components/records/Overview";
import { RecordsBrowser } from "../components/records/RecordsBrowser";
import { Skeleton } from "../components/ui";
import { api, type Me } from "../lib/api";
import { labelOf, SECTORS, SIZE_BANDS } from "../lib/roles";

const entityOf = (me: Me) => me.memberships.find((m) => m.organisation.kind === "entity")!;

function Intro({ title, text }: { title: string; text: string }) {
  return (
    <div className="mb-6 max-w-[70ch]">
      <h2 className="text-[24px] leading-tight font-semibold" style={{ fontStretch: "115%" }}>{title}</h2>
      <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{text}</p>
    </div>
  );
}

export function EntityRecords() {
  return (
    <RequireWorkspace workspace="entity">
      {(me) => (
        <AppShell me={me} workspace="entity" title="Records">
          <div className="max-w-[1240px]">
            <Intro title="Alerts and cases" text="Every record in your workspace. Filters stay in the address bar, so a filtered view can be bookmarked or shared with your team. Open a case to see its full timeline." />
            <RecordsBrowser orgId={entityOf(me).organisation.id} />
          </div>
        </AppShell>
      )}
    </RequireWorkspace>
  );
}

export function EntityCoverage() {
  return (
    <RequireWorkspace workspace="entity">
      {(me) => (
        <AppShell me={me} workspace="entity" title="Assets and coverage">
          <div className="max-w-[1240px]">
            <Intro title="Expected monitoring coverage" text="Which log sources each high-criticality asset should send, and what actually arrived. Silence from a retired asset is expected and is not counted as a gap." />
            <CoverageView orgId={entityOf(me).organisation.id} />
          </div>
        </AppShell>
      )}
    </RequireWorkspace>
  );
}

const TABS = [
  { to: "", label: "Overview" },
  { to: "/findings", label: "Findings" },
  { to: "/records", label: "Records" },
  { to: "/coverage", label: "Coverage" },
  { to: "/policies", label: "Rules" },
];

/** A supervisor looking at one linked entity: the same views the entity sees, read-only. */
export function SupervisorEntity() {
  const { orgId = "", view = "", findingId } = useParams();
  return (
    <RequireWorkspace workspace="supervisor">
      {(me) => <SupervisorEntityBody me={me} orgId={orgId} view={findingId ? "findings" : view} findingId={findingId} />}
    </RequireWorkspace>
  );
}

function SupervisorEntityBody({ me, orgId, view, findingId }: { me: Me; orgId: string; view: string; findingId?: string }) {
  const overview = useQuery({ queryKey: ["overview", orgId], queryFn: () => api.records.overview(orgId) });
  const base = `/app/supervisor/entities/${orgId}`;
  const org = overview.data?.organisation;
  return (
    <AppShell me={me} workspace="supervisor" title={org?.name ?? "Entity"}>
      <div className="max-w-[1240px]">
        <Link to="/app/supervisor" className="inline-flex items-center gap-1.5 text-[13.5px] text-muted hover:text-text"><ArrowLeft size={15} aria-hidden /> All entities</Link>
        <div className="mt-3 mb-5 flex flex-wrap items-end justify-between gap-3">
          {org ? (
            <div>
              <h2 className="text-[26px] leading-tight font-semibold" style={{ fontStretch: "115%" }}>{org.name}</h2>
              <p className="mt-1 text-[14px] text-muted">{labelOf(SECTORS, org.sector)}, {labelOf(SIZE_BANDS, org.size_band).toLowerCase()}</p>
            </div>
          ) : overview.isError ? <p className="text-fault">{overview.error.message}</p> : <div className="space-y-2"><Skeleton className="h-7 w-64" /><Skeleton className="h-4 w-48" /></div>}
          <nav aria-label="Entity views" className="flex max-w-full gap-1 overflow-x-auto rounded-[12px] border border-line bg-surface p-1">
            {TABS.map((t) => (
              <NavLink key={t.label} to={`${base}${t.to}`} end={t.to !== "/findings"} className={({ isActive }) => `relative rounded-[8px] px-4 py-2 text-[14px] font-medium ${isActive ? "text-text" : "text-muted hover:text-text"}`}>
                {({ isActive }) => (<>{isActive && <motion.span layoutId="entity-tab" className="absolute inset-0 rounded-[8px] bg-surface-2" transition={{ type: "spring", duration: 0.35, bounce: 0.15 }} />}<span className="relative">{t.label}</span></>)}
              </NavLink>
            ))}
          </nav>
        </div>
        {findingId ? <FindingDetailView orgId={orgId} findingId={findingId} backTo={`${base}/findings`} />
          : view === "findings" ? <FindingsView orgId={orgId} base={`${base}/findings`} policiesHref={`${base}/policies`} />
          : view === "policies" ? <PolicyRegister orgId={orgId} />
          : view === "records" ? <RecordsBrowser orgId={orgId} /> : view === "coverage" ? <CoverageView orgId={orgId} /> : <OrgOverview orgId={orgId} base={base} heading={false} />}
      </div>
    </AppShell>
  );
}
