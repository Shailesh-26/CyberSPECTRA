import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Building2, CircleCheck, CircleX, FlaskConical, ScrollText } from "lucide-react";
import { Link } from "react-router";
import { useState, type FormEvent } from "react";

import { AppShell } from "../components/AppShell";
import { RequireWorkspace } from "../components/RequireWorkspace";
import { Button, FormAlert, PasswordField, Skeleton, TextField } from "../components/ui";
import { ApiError, api } from "../lib/api";
import { toast } from "../lib/toast";

const PAGE = 10;
const EMPTY = { organisation_name: "", lead_full_name: "", lead_email: "", lead_password: "" };

function CreateSupervisor() {
  const client = useQueryClient();
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string>();
  const [done, setDone] = useState<string>();

  const create = useMutation({
    mutationFn: () => api.admin.createSupervisor(form),
    onSuccess: (org) => {
      setDone(`${org.name} was created. Its lead examiner can now log in.`);
      setForm(EMPTY);
      client.invalidateQueries({ queryKey: ["admin"] });
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        setAlert(Object.keys(err.fields).length ? "Some fields need attention." : err.message);
      }
    },
  });

  const set = (key: keyof typeof EMPTY) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setDone(undefined);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setAlert(undefined);
    setErrors({});
    create.mutate();
  };

  return (
    <section aria-labelledby="create-h" className="max-w-[560px]">
      <h2 id="create-h" className="text-[18px] font-semibold">
        Create a supervisor workspace
      </h2>
      <p className="mt-1.5 text-[14.5px] text-muted">
        For a regulator or supervisory body. The lead examiner gets an account with the password you set here.
      </p>
      <form onSubmit={submit} noValidate className="mt-6 space-y-5">
        <FormAlert message={alert} />
        {done && (
          <p role="status" className="enter rounded-lg bg-ok-soft px-3.5 py-3 text-[14px] text-ok">
            {done}
          </p>
        )}
        <TextField
          label="Supervisor name"
          maxLength={120}
          value={form.organisation_name}
          onChange={(e) => set("organisation_name")(e.target.value)}
          error={errors.organisation_name}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="Lead examiner's name"
            maxLength={80}
            value={form.lead_full_name}
            onChange={(e) => set("lead_full_name")(e.target.value)}
            error={errors.lead_full_name}
          />
          <TextField
            label="Lead examiner's email"
            type="email"
            maxLength={254}
            value={form.lead_email}
            onChange={(e) => set("lead_email")(e.target.value)}
            error={errors.lead_email}
          />
        </div>
        <PasswordField
          label="Initial password"
          autoComplete="new-password"
          maxLength={128}
          value={form.lead_password}
          onChange={(e) => set("lead_password")(e.target.value)}
          error={errors.lead_password}
          hint="Share it privately. At first login they must set up two-step login before anything else."
        />
        <Button type="submit" loading={create.isPending}>
          Create supervisor workspace
        </Button>
      </form>
    </section>
  );
}

function OrganisationList() {
  const [offset, setOffset] = useState(0);
  const { data, isPending, isError } = useQuery({
    queryKey: ["admin", "organisations", offset],
    queryFn: () => api.admin.organisations(offset, PAGE),
    placeholderData: (previous) => previous,
  });

  return (
    <section id="workspaces" aria-labelledby="orgs-h" className="mt-14 scroll-mt-24 border-t border-line pt-8">
      <h2 id="orgs-h" className="text-[18px] font-semibold">
        All workspaces
      </h2>
      {isPending ? (
        <div className="mt-5 space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : isError ? (
        <p className="mt-4 text-[14.5px] text-fault">The workspace list could not be loaded. Refresh to try again.</p>
      ) : data.items.length === 0 ? (
        <p className="mt-4 text-[14.5px] text-muted">No workspaces yet. Create the first supervisor workspace above.</p>
      ) : (
        <>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-[14.5px]">
              <thead>
                <tr className="border-b border-line text-[13px] text-muted">
                  <th className="py-2 pr-4 font-medium">Name</th>
                  <th className="py-2 pr-4 font-medium">Type</th>
                  <th className="py-2 font-medium">Created</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((org) => (
                  <tr key={org.id} className="border-b border-line">
                    <td className="max-w-[320px] truncate py-2.5 pr-4" title={org.name}>
                      {org.name}
                    </td>
                    <td className="py-2.5 pr-4 capitalize">{org.kind}</td>
                    <td className="py-2.5 text-muted">{new Date(org.created_at).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center gap-3 text-[14px]">
            <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
              Previous
            </Button>
            <Button variant="secondary" disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)}>
              Next
            </Button>
            <span className="text-muted">
              {offset + 1} to {Math.min(offset + PAGE, data.total)} of {data.total}
            </span>
          </div>
        </>
      )}
    </section>
  );
}

export function AdminHome() {
  return (
    <RequireWorkspace workspace="admin">
      {(me) => (
        <AppShell me={me} workspace="admin" title="Workspaces">
          <AdminTiles />
          <CreateSupervisor />
          <OrganisationList />
        </AppShell>
      )}
    </RequireWorkspace>
  );
}

export function AdminAudit() {
  return (
    <RequireWorkspace workspace="admin">
      {(me) => (
        <AppShell me={me} workspace="admin" title="Audit log">
          <AuditContent />
        </AppShell>
      )}
    </RequireWorkspace>
  );
}

// Rendered only after the admin check, so its requests never run for other users.
function AuditContent() {
  const verify = useQuery({ queryKey: ["admin", "verify"], queryFn: api.admin.verifyAudit });
  const events = useQuery({ queryKey: ["admin", "audit"], queryFn: api.admin.audit });
  return (
    <>
          <section aria-labelledby="chain-h" className="max-w-[900px]">
            <h2 id="chain-h" className="text-[18px] font-semibold">
              Chain integrity
            </h2>
            <p className="mt-1.5 text-[14.5px] text-muted">
              Every event stores the fingerprint of the one before it. Changing or deleting any event breaks the chain.
            </p>
            <div className="mt-4" aria-live="polite">
              {verify.isPending ? (
                <Skeleton className="h-6 w-72" />
              ) : verify.data?.ok ? (
                <p className="inline-flex items-center gap-2 text-[15px] text-ok">
                  <CircleCheck size={18} aria-hidden /> Intact. {verify.data.checked} events checked.
                </p>
              ) : (
                <p className="inline-flex items-center gap-2 text-[15px] text-fault">
                  <CircleX size={18} aria-hidden />
                  {verify.data ? `Broken at event ${verify.data.first_broken_id}.` : "The check could not run."}
                </p>
              )}
            </div>
          </section>
          <section aria-labelledby="events-h" className="mt-12 max-w-[900px] border-t border-line pt-8">
            <h2 id="events-h" className="text-[18px] font-semibold">
              Latest events
            </h2>
            {events.isPending ? (
              <div className="mt-5 space-y-2">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-9 w-full" />
                ))}
              </div>
            ) : (
              <div className="mt-5 overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-left text-[14px]">
                  <thead>
                    <tr className="border-b border-line text-[13px] text-muted">
                      <th className="py-2 pr-4 font-medium">When</th>
                      <th className="py-2 pr-4 font-medium">Event</th>
                      <th className="py-2 font-medium">IP address</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(events.data ?? []).map((event) => (
                      <tr key={event.id} className="border-b border-line">
                        <td className="py-2.5 pr-4 whitespace-nowrap text-muted">
                          {new Date(event.occurred_at).toLocaleString()}
                        </td>
                        <td className="py-2.5 pr-4">{event.action}</td>
                        <td className="py-2.5 text-muted">{event.ip ?? "None"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
    </>
  );
}

export function AdminDemo() {
  return (
    <RequireWorkspace workspace="admin">
      {(me) => (
        <AppShell me={me} workspace="admin" title="Demo workspace">
          <DemoContent />
        </AppShell>
      )}
    </RequireWorkspace>
  );
}

const KIND_TEXT: Record<string, string> = {
  missed_escalation: "Case closed without the required escalation",
  late_triage: "Triage started after the policy limit",
  bulk_closure: "Backlog closed in a burst with one note",
  templated_note: "Closure note pasted into most cases",
  mis_disposition: "Strong attack signs closed as false positive",
  silent_log_source: "Expected log source went silent",
  unmonitored_asset: "Expected log source never connected",
  missing_export: "Monthly export never arrived",
  failed_export: "Monthly export arrived unreadable",
  decommissioned_silence: "Retired asset stopped sending (decoy)",
};

// Rendered only after the admin check, so its requests never run for other users.
function DemoContent() {
  const client = useQueryClient();
  const info = useQuery({ queryKey: ["admin", "demo"], queryFn: api.admin.demo });
  const [seed, setSeed] = useState("2026");
  const [error, setError] = useState<string>();
  const reset = useMutation({
    mutationFn: () => api.admin.resetDemo(Number(seed) || 0, 90),
    onSuccess: (data) => {
      client.setQueryData(["admin", "demo"], data);
      client.invalidateQueries({ queryKey: ["demo-status"] });
      client.invalidateQueries({ queryKey: ["admin", "scorecard"] });
      toast("Demo workspace rebuilt.");
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "The rebuild failed."),
  });
  const max = Math.max(1, ...(info.data?.scenarios.map((s) => s.count) ?? [1]));
  return (
    <div className="max-w-[900px]">
      <h2 className="text-[18px] font-semibold">Simulated records and their answer key</h2>
      <p className="mt-1.5 max-w-[68ch] text-[14.5px] leading-relaxed text-muted">
        The seed simulator plants known weaknesses (and decoys that must not be flagged) in six fictional entities. This answer
        key is visible only here. Every detector is scored against it for precision and recall (below).
      </p>
      {info.isPending ? (
        <div className="mt-6 space-y-2">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
      ) : info.data && (
        <>
          <dl className="mt-6 grid gap-4 sm:grid-cols-3">
            {[["Status", info.data.ready ? "Ready" : "Not built"], ["Records", info.data.rows.toLocaleString("en-IN")], ["Records up to", info.data.period_end ?? "None"]].map(([k, v]) => (
              <div key={k} className="rounded-[14px] border border-line bg-surface p-4"><dt className="text-[13px] text-muted">{k}</dt><dd className="m-0 mt-1 text-[20px] font-semibold">{v}</dd></div>
            ))}
          </dl>
          <ul className="mt-6 space-y-2.5">
            {info.data.scenarios.map((s) => (
              <li key={`${s.kind}-${s.should_flag}`} className="grid items-center gap-3 sm:grid-cols-[1fr_200px_60px]">
                <span className="text-[14px]">{KIND_TEXT[s.kind] ?? s.kind}{!s.should_flag && <span className="ml-2 text-[12.5px] text-muted">must not be flagged</span>}</span>
                <span className="h-2 rounded-full bg-surface-2"><span className={`block h-full rounded-full ${s.should_flag ? "bg-accent" : "bg-muted"}`} style={{ width: `${(s.count / max) * 100}%` }} /></span>
                <span className="text-right text-[14px]">{s.count}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <Scorecard />
      <section className="mt-10 border-t border-line pt-8">
        <h3 className="text-[16px] font-semibold">Rebuild</h3>
        <p className="mt-1.5 text-[14px] text-muted">Deletes the demo records and generates them again up to today, then runs every check. Accounts and links stay. Takes about 20 to 30 seconds.</p>
        <form className="mt-4 flex items-end gap-2" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); setError(undefined); reset.mutate(); }}>
          <TextField label="Seed" inputMode="numeric" maxLength={9} value={seed} onChange={(e) => setSeed(e.target.value.replace(/\D/g, ""))} className="w-40" />
          <Button type="submit" loading={reset.isPending} className="h-[46px]">Rebuild demo</Button>
        </form>
        <div className="mt-3 max-w-[480px]"><FormAlert message={error} /></div>
      </section>
    </div>
  );
}


function AdminTile({ to, icon: Icon, label, value, note, hint }: { to: string; icon: typeof Building2; label: string; value: string; note: string; hint: string }) {
  const track = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
  };
  const className = "spotlight group relative block rounded-[18px] border border-line bg-surface p-5 transition-[transform,box-shadow] duration-300 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-black/5";
  const body = (
    <>
      <p className="flex items-center gap-2 text-[13px] text-muted">
        <Icon size={16} className="text-accent" aria-hidden /><span className="flex-1">{label}</span>
        <span className="flex items-center gap-1 text-[12px] opacity-0 transition-opacity group-hover:opacity-100">{hint} <ArrowUpRight size={14} aria-hidden /></span>
      </p>
      <p className="mt-3 text-[26px] leading-none font-semibold" style={{ fontStretch: "112%" }}>{value}</p>
      <p className="mt-2 text-[13px] text-muted">{note}</p>
    </>
  );
  // A link to a section on this page scrolls there smoothly; any other link opens that page.
  return to.startsWith("#")
    ? <a href={to} onPointerMove={track} className={className}>{body}</a>
    : <Link to={to} onPointerMove={track} className={className}>{body}</Link>;
}

// Rendered only after the admin check, so its requests never run for other users.
function AdminTiles() {
  const orgs = useQuery({ queryKey: ["admin", "orgs", 0], queryFn: () => api.admin.organisations(0, 10) });
  const demo = useQuery({ queryKey: ["admin", "demo"], queryFn: api.admin.demo });
  const chain = useQuery({ queryKey: ["admin", "verify"], queryFn: api.admin.verifyAudit });
  const wait = (q: { isPending: boolean }, text: string) => (q.isPending ? "…" : text);
  return (
    <div className="mb-10 grid max-w-[900px] gap-4 sm:grid-cols-3">
      <AdminTile to="#workspaces" icon={Building2} label="Workspaces" hint="See list" value={wait(orgs, String(orgs.data?.total ?? 0))} note="Supervisor and entity organisations" />
      <AdminTile to="/app/admin/demo" icon={FlaskConical} label="Demo workspace" hint="Open" value={wait(demo, demo.data?.ready ? "Ready" : "Not built")}
        note={demo.data?.ready ? `${demo.data.rows.toLocaleString("en-IN")} simulated records` : "Build it with the seed script"} />
      <AdminTile to="/app/admin/audit" icon={ScrollText} label="Audit chain" hint="Open" value={wait(chain, chain.data?.ok ? "Intact" : "Broken")}
        note={chain.data ? `${chain.data.checked.toLocaleString("en-IN")} entries checked` : "Checking every entry"} />
    </div>
  );
}

/** Precision and recall of every check against the answer key. Aggregate counts only: no organisation's records. */
function Scorecard() {
  const card = useQuery({ queryKey: ["admin", "scorecard"], queryFn: api.admin.scorecard });
  const pct = (v: number | null) => (v === null ? "n/a" : v.toFixed(3));
  return (
    <section className="mt-10 border-t border-line pt-8">
      <h3 className="text-[16px] font-semibold">Detector scorecard</h3>
      <p className="mt-1.5 max-w-[70ch] text-[14px] text-muted">
        How the checks did on the demo records. Precision: of what a check flagged, how much was planted. Recall: of what was
        planted, how much was flagged. Held back cases sit in months whose evidence export is missing; they count in neither.
      </p>
      {card.isPending ? <Skeleton className="mt-4 h-48 w-full" /> : card.isError ? <p className="mt-4 text-fault">{card.error.message}</p> : !card.data.ready ? (
        <p className="mt-4 text-[14px] text-muted">Build the demo first; the scorecard is ready once the checks have run.</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-[14px] border border-line bg-surface">
          <table className="w-full min-w-[720px] border-collapse text-[14px]">
            <thead className="border-b border-line bg-surface-2/40 text-[12.5px] text-muted">
              <tr>{["Check", "Planted", "Flagged", "Correct", "Held back", "Precision", "Recall"].map((h, i) => <th key={h} className={`px-3 py-2.5 font-medium ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {card.data.scores.map((s) => {
                const below = (v: number | null) => v !== null && v < card.data.target;
                return (
                  <tr key={s.detector} className="border-b border-line align-top last:border-0">
                    <td className="px-3 py-2.5"><span className="font-medium">{s.label}</span><span className="block max-w-[340px] text-[12.5px] text-muted">{s.note}</span></td>
                    <td className="px-3 py-2.5 text-right">{s.planted}</td>
                    <td className="px-3 py-2.5 text-right">{s.flagged}</td>
                    <td className="px-3 py-2.5 text-right">{s.true_positive}</td>
                    <td className="px-3 py-2.5 text-right">{s.held_back}</td>
                    <td className={`px-3 py-2.5 text-right font-medium ${below(s.precision) ? "text-fault" : ""}`}>{pct(s.precision)}</td>
                    <td className={`px-3 py-2.5 text-right font-medium ${below(s.recall) ? "text-fault" : ""}`}>{pct(s.recall)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="border-t border-line px-3 py-2.5 text-[12.5px] text-muted">
            Target {card.data.target} for both. The simulator plants weaknesses by the same definitions the checks use, so this shows the checks apply the rules exactly; comparison with human examiners is planned for phase 12.
          </p>
        </div>
      )}
    </section>
  );
}
