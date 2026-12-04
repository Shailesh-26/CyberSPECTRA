import { Navigate } from "react-router";

import { AppShell } from "../components/AppShell";
import { CapabilitySpectrum } from "../components/CapabilitySpectrum";
import { RequireWorkspace } from "../components/RequireWorkspace";
import { Logo } from "../components/SpectrumMark";
import { Button } from "../components/ui";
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

export function EntityHome() {
  return (
    <RequireWorkspace workspace="entity">
      {(me) => {
        const membership = me.memberships.find((m) => m.organisation.kind === "entity")!;
        const org = membership.organisation;
        return (
          <AppShell me={me} workspace="entity" title="Overview">
            <div className="max-w-[1000px]">
              <h2 className="text-[26px] leading-tight font-semibold" style={{ fontStretch: "115%" }}>
                Welcome, {me.user.full_name.split(" ")[0]}
              </h2>
              <p className="mt-2 max-w-[62ch] text-[15.5px] leading-relaxed text-muted">
                Your workspace for {org.name} is ready. The capability spectrum below fills in once your first SOC data
                export has been analysed.
              </p>

              <section className="mt-10" aria-labelledby="spectrum-h">
                <h3 id="spectrum-h" className="mb-4 text-[15px] font-medium">
                  Capability spectrum
                </h3>
                <CapabilitySpectrum absorptionLines={[]} height="h-16 sm:h-20" />
                <p className="mt-4 text-[14px] text-muted">No submissions analysed yet, so no gaps are shown.</p>
              </section>

              <section className="mt-12 border-t border-line pt-8" aria-labelledby="org-h">
                <h3 id="org-h" className="text-[15px] font-medium">
                  Organisation
                </h3>
                <dl className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                  <Detail label="Name" value={org.name} />
                  <Detail label="Sector" value={labelOf(SECTORS, org.sector)} />
                  <Detail label="Size" value={labelOf(SIZE_BANDS, org.size_band)} />
                  <Detail label="Your role" value={ROLE_LABEL[membership.role]} />
                </dl>
              </section>

              <section className="mt-12 border-t border-line pt-8" aria-labelledby="next-h">
                <h3 id="next-h" className="text-[15px] font-medium">
                  What comes next
                </h3>
                <ol className="mt-4 list-decimal space-y-3 pl-5 text-[15px] leading-relaxed text-muted marker:text-faint">
                  <li>Upload an alert or case export and map its fields (phase 3).</li>
                  <li>Explore the data in Log Lens (phase 4).</li>
                  <li>Review findings and record your critical assets and expected log sources (phases 5 and 6).</li>
                  <li>See your exposure in rupees and plan fixes for your budget (phases 8 and 9).</li>
                </ol>
              </section>
            </div>
          </AppShell>
        );
      }}
    </RequireWorkspace>
  );
}

export function SupervisorHome() {
  return (
    <RequireWorkspace workspace="supervisor">
      {(me) => {
        const membership = me.memberships.find((m) => m.organisation.kind === "supervisor")!;
        return (
          <AppShell me={me} workspace="supervisor" title="Overview">
            <div className="max-w-[1000px]">
              <h2 className="text-[26px] leading-tight font-semibold" style={{ fontStretch: "115%" }}>
                {membership.organisation.name}
              </h2>
              <p className="mt-2 max-w-[62ch] text-[15.5px] leading-relaxed text-muted">
                Signed in as {ROLE_LABEL[membership.role].toLowerCase()}. Entities you supervise will appear here, ranked by
                the evidence of weakness in their submissions.
              </p>

              <section className="mt-10 rounded-[12px] border border-dashed border-line px-6 py-10" aria-labelledby="empty-h">
                <h3 id="empty-h" className="text-[17px] font-semibold">
                  No entities linked yet
                </h3>
                <p className="mt-2 max-w-[58ch] text-[15px] leading-relaxed text-muted">
                  Inviting entities with a link code arrives in phase 1.2. Their findings, peer comparison and review queue
                  follow in phases 5 to 7.
                </p>
              </section>
            </div>
          </AppShell>
        );
      }}
    </RequireWorkspace>
  );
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
