import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Link2, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState, type FormEvent } from "react";
import { Navigate } from "react-router";

import { AppShell } from "../components/AppShell";
import { CapabilitySpectrum } from "../components/CapabilitySpectrum";
import { Dialog } from "../components/Dialog";
import { OrgOverview } from "../components/records/Overview";
import { PortfolioTable } from "../components/records/Portfolio";
import { ProvenanceBadge } from "../components/records/ProvenanceBadge";
import { RequireWorkspace } from "../components/RequireWorkspace";
import { Logo } from "../components/SpectrumMark";
import { Button, FormAlert, Skeleton, TextField } from "../components/ui";
import { ApiError, api, type Me } from "../lib/api";
import { toast } from "../lib/toast";
import { ROLE_LABEL, SECTORS, SIZE_BANDS, homeFor, labelOf } from "../lib/roles";
import { useLogout, useMe } from "../lib/session";

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="m-0 mt-0.5 text-[15px]">{value}</dd>
    </div>
  );
}


function SupervisorLinkCard({ me }: { me: Me }) {
  const membership = me.memberships.find((m) => m.organisation.kind === "entity")!;
  const orgId = membership.organisation.id;
  const client = useQueryClient();
  const links = useQuery({ queryKey: ["links", orgId], queryFn: () => api.org.links(orgId) });
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  const link = useMutation({
    mutationFn: () => api.org.link(orgId, code),
    onSuccess: (r) => { toast(`Linked to ${r.organisation.name}.`); setCode(""); client.invalidateQueries({ queryKey: ["links", orgId] }); },
    onError: (e) => setError(e instanceof ApiError ? e.message : "Try again."),
  });
  const isAdmin = membership.role === "entity_admin" && !me.user.is_demo;
  return (
    <section className="mt-12 border-t border-line pt-8" aria-labelledby="sup-h">
      <h3 id="sup-h" className="text-[15px] font-medium">Supervisors</h3>
      {links.isPending ? <Skeleton className="mt-4 h-12 w-full max-w-[480px]" /> : (
        <ul className="mt-3 space-y-2">
          {(links.data ?? []).length === 0 && <li className="text-[14.5px] text-muted">Not linked to a supervisor yet.</li>}
          {(links.data ?? []).map((l) => (
            <li key={l.organisation.id} className="flex max-w-[480px] items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
              <Link2 size={18} className="text-accent" aria-hidden />
              <span className="flex-1 text-[14.5px] font-medium">{l.organisation.name}</span>
              <span className="text-[13px] text-muted">since {new Date(l.linked_at).toLocaleDateString()}</span>
            </li>
          ))}
        </ul>
      )}
      {isAdmin && (
        <form noValidate className="mt-5 flex max-w-[480px] items-end gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); setError(undefined); if (!code.trim()) return setError("Enter the code your supervisor gave you."); link.mutate(); }}>
          <TextField label="Link code from your supervisor" placeholder="CS-ABCD-EFGH" maxLength={20} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className="flex-1" invalid={Boolean(error)} />
          <Button type="submit" loading={link.isPending}>Link</Button>
        </form>
      )}
      <div className="max-w-[480px]"><AnimatePresence>{error && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-3"><FormAlert message={error} /></motion.div>}</AnimatePresence></div>
    </section>
  );
}

export function EntityHome() {
  return (
    <RequireWorkspace workspace="entity">
      {(me) => {
        const membership = me.memberships.find((m) => m.organisation.kind === "entity")!;
        const org = membership.organisation;
        const canManage = !me.user.is_demo && (membership.role === "entity_admin" || membership.role === "data_steward");
        return (
          <AppShell me={me} workspace="entity" title="Overview">
            <div className="max-w-[1240px]">
              <OrgOverview orgId={org.id} base="/app/entity" canManage={canManage} />

              <section className="mt-12 border-t border-line pt-8" aria-labelledby="spectrum-h">
                <h3 id="spectrum-h" className="mb-1 text-[15px] font-medium">Capability spectrum</h3>
                <p className="mb-4 text-[14px] text-muted">Fills in when reviewed findings arrive (phase 5). Each dark line will be a confirmed gap.</p>
                <CapabilitySpectrum absorptionLines={[]} height="h-14 sm:h-16" />
              </section>

              <section className="mt-12 border-t border-line pt-8" aria-labelledby="org-h">
                <h3 id="org-h" className="text-[15px] font-medium">Organisation</h3>
                <dl className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                  <Detail label="Name" value={org.name} />
                  <Detail label="Sector" value={labelOf(SECTORS, org.sector)} />
                  <Detail label="Size" value={labelOf(SIZE_BANDS, org.size_band)} />
                  <Detail label="Your role" value={ROLE_LABEL[membership.role]} />
                </dl>
              </section>

              <SupervisorLinkCard me={me} />
              <DatasetsCard orgId={org.id} canDelete={!me.user.is_demo && membership.role === "entity_admin"} />
            </div>
          </AppShell>
        );
      }}
    </RequireWorkspace>
  );
}

function DatasetsCard({ orgId, canDelete }: { orgId: string; canDelete: boolean }) {
  const client = useQueryClient();
  const datasets = useQuery({ queryKey: ["datasets", orgId], queryFn: () => api.records.datasets(orgId) });
  const [confirm, setConfirm] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api.records.deleteDataset(orgId, id),
    onSuccess: () => { setConfirm(null); toast("Dataset removed with every record in it."); client.invalidateQueries({ predicate: (q) => q.queryKey.includes(orgId) }); },
  });
  if (!datasets.data?.length) return null;
  return (
    <section className="mt-12 border-t border-line pt-8" aria-labelledby="data-h">
      <h3 id="data-h" className="text-[15px] font-medium">Datasets</h3>
      <ul className="mt-4 space-y-2">
        {datasets.data.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-3 rounded-[14px] border border-line bg-surface px-4 py-3">
            <ProvenanceBadge provenance={d.provenance} />
            <span className="flex-1 text-[14.5px] font-medium">{d.name}</span>
            <span className="text-[13px] text-muted">{Object.values(d.row_counts).reduce((a, b) => a + b, 0).toLocaleString("en-IN")} rows</span>
            {canDelete && <Button variant="ghost" onClick={() => setConfirm(d.id)}><Trash2 size={15} aria-hidden /> Remove</Button>}
          </li>
        ))}
      </ul>
      <Dialog open={confirm !== null} onClose={() => setConfirm(null)} title="Remove this dataset?">
        <p className="text-[15px] leading-relaxed text-muted">Every alert, case, event and coverage record in it is deleted. This cannot be undone.</p>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirm(null)}>Keep it</Button>
          <Button loading={remove.isPending} onClick={() => confirm && remove.mutate(confirm)} className="!bg-fault !text-white hover:opacity-90"><Trash2 size={15} aria-hidden /> Remove dataset</Button>
        </div>
      </Dialog>
    </section>
  );
}

export function SupervisorHome() {
  return (
    <RequireWorkspace workspace="supervisor">
      {(me) => {
        const membership = me.memberships.find((m) => m.organisation.kind === "supervisor")!;
        return (
          <AppShell me={me} workspace="supervisor" title="Overview">
            <div className="max-w-[1240px]">
              <h2 className="text-[26px] leading-tight font-semibold" style={{ fontStretch: "115%" }}>{membership.organisation.name}</h2>
              <p className="mt-2 mb-7 max-w-[70ch] text-[15.5px] leading-relaxed text-muted">
                Signed in as {ROLE_LABEL[membership.role].toLowerCase()}. Your linked entities side by side. Open one to see its
                dashboard, records and coverage. Ranking by reviewed findings follows in phase 7.
              </p>
              <PortfolioTable orgId={membership.organisation.id} />
              <EmptyPortfolio orgId={membership.organisation.id} />
            </div>
          </AppShell>
        );
      }}
    </RequireWorkspace>
  );
}

function EmptyPortfolio({ orgId }: { orgId: string }) {
  const portfolio = useQuery({ queryKey: ["portfolio", orgId], queryFn: () => api.records.portfolio(orgId) });
  if (!portfolio.data || portfolio.data.entities.length) return null;
  return (
    <section className="rounded-[18px] border border-dashed border-line px-6 py-10" aria-labelledby="empty-h">
      <h3 id="empty-h" className="text-[17px] font-semibold">No entities linked yet</h3>
      <p className="mt-2 max-w-[58ch] text-[15px] leading-relaxed text-muted">
        Open Entities in the sidebar to create a link code for an entity. Once linked, its records appear here.
      </p>
    </section>
  );
}


function EntitiesContent({ me }: { me: Me }) {
  const membership = me.memberships.find((m) => m.organisation.kind === "supervisor")!;
  const orgId = membership.organisation.id;
  const links = useQuery({ queryKey: ["links", orgId], queryFn: () => api.org.links(orgId) });
  const [code, setCode] = useState<{ code: string; expires_at: string }>();
  const create = useMutation({ mutationFn: () => api.org.linkCode(orgId), onSuccess: (r) => { setCode(r); toast("Link code created."); } });
  const lead = membership.role === "lead_examiner" && !me.user.is_demo;
  return (
    <div className="grid max-w-[1100px] gap-10 xl:grid-cols-[1fr_360px]">
      <section aria-labelledby="ent-h">
        <h2 id="ent-h" className="text-[17px] font-semibold">Entities you supervise</h2>
        {links.isPending ? <div className="mt-4 space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-16 w-full" />)}</div> : (links.data ?? []).length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-line px-5 py-8">
            <p className="text-[15px] font-medium">No entities linked yet</p>
            <p className="mt-1.5 text-[14px] text-muted">Create a link code and give it to the entity&apos;s admin. They enter it on their overview page.</p>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse text-left text-[14.5px]">
              <thead><tr className="border-b border-line text-[13px] text-muted"><th className="py-2 pr-4 font-medium">Entity</th><th className="py-2 pr-4 font-medium">Sector</th><th className="py-2 pr-4 font-medium">Size</th><th className="py-2 font-medium">Linked</th></tr></thead>
              <tbody>
                {(links.data ?? []).map((l) => (
                  <tr key={l.organisation.id} className="border-b border-line">
                    <td className="py-3 pr-4 font-medium">{l.organisation.name}</td>
                    <td className="py-3 pr-4 text-muted">{labelOf(SECTORS, l.organisation.sector)}</td>
                    <td className="py-3 pr-4 text-muted">{labelOf(SIZE_BANDS, l.organisation.size_band)}</td>
                    <td className="py-3 text-muted">{new Date(l.linked_at).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section aria-labelledby="code-h">
        <h2 id="code-h" className="text-[17px] font-semibold">Link an entity</h2>
        <p className="mt-1.5 text-[14px] leading-relaxed text-muted">Each code works once and expires after 7 days.</p>
        {lead ? <Button className="mt-4" loading={create.isPending} onClick={() => create.mutate()}>Create link code</Button> : <p className="mt-4 text-[14px] text-muted">Only a lead examiner can create link codes.</p>}
        <AnimatePresence>
          {code && (
            <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} className="mt-4 rounded-xl border border-line bg-surface p-5">
              <p className="font-mono text-[26px] font-semibold tracking-wider">{code.code}</p>
              <p className="mt-1 text-[13px] text-muted">Expires {new Date(code.expires_at).toLocaleString()}</p>
              <Button variant="secondary" className="mt-3" onClick={() => navigator.clipboard.writeText(code.code).then(() => toast("Code copied."))}><Copy size={15} aria-hidden /> Copy code</Button>
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
}

export function SupervisorEntities() {
  return <RequireWorkspace workspace="supervisor">{(me) => <AppShell me={me} workspace="supervisor" title="Entities"><EntitiesContent me={me} /></AppShell>}</RequireWorkspace>;
}

export function NoWorkspace() {
  const { data: me, isPending } = useMe();
  const logout = useLogout();
  if (isPending) return null;
  if (!me) return <Navigate to="/login" replace />;
  if (me.user.is_platform_admin || me.memberships.length) return <Navigate to={homeFor(me)} replace />;
  return (
    <div className="mx-auto max-w-[560px] px-6 py-24">
      <Logo />
      <h1 className="mt-10 text-[24px] font-semibold">Your account is not part of a workspace</h1>
      <p className="mt-3 text-[15.5px] leading-relaxed text-muted">
        Ask your organisation&apos;s administrator to add you, or create a new entity workspace with a different email.
      </p>
      <Button variant="secondary" className="mt-8" onClick={() => logout.mutate()} loading={logout.isPending}>
        Log out
      </Button>
    </div>
  );
}
