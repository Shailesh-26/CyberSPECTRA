import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, CircleX } from "lucide-react";
import { useState, type FormEvent } from "react";

import { AppShell } from "../components/AppShell";
import { RequireWorkspace } from "../components/RequireWorkspace";
import { Button, FormAlert, PasswordField, Skeleton, TextField } from "../components/ui";
import { ApiError, api } from "../lib/api";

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
    <section aria-labelledby="orgs-h" className="mt-14 border-t border-line pt-8">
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
