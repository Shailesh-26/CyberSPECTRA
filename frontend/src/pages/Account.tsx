import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Laptop, ShieldCheck, ShieldOff } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";

import { AppShell } from "../components/AppShell";
import { Dialog } from "../components/Dialog";
import { RequireWorkspace } from "../components/RequireWorkspace";
import { Button, FormAlert, PasswordField, Skeleton, TextField } from "../components/ui";
import { ApiError, api, type Me } from "../lib/api";
import { type Workspace } from "../lib/roles";
import { ME_KEY } from "../lib/session";
import { toast } from "../lib/toast";

function workspaceOf(me: Me): Workspace {
  if (me.user.is_platform_admin) return "admin";
  return me.memberships[0]?.organisation.kind ?? "entity";
}

function Section({ title, text, children }: { title: string; text?: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-6 border-t border-line py-9 first:border-0 first:pt-0 lg:grid-cols-[280px_1fr]">
      <div>
        <h2 className="text-[17px] font-semibold">{title}</h2>
        {text && <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{text}</p>}
      </div>
      <div className="max-w-[560px]">{children}</div>
    </section>
  );
}

function PasswordChange() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const change = useMutation({
    mutationFn: () => api.changePassword(current, next),
    onSuccess: (r) => { toast(r.detail); setCurrent(""); setNext(""); setErrors({}); },
    onError: (e) => setErrors(e instanceof ApiError ? (Object.keys(e.fields).length ? e.fields : { form: e.message }) : { form: "Try again." }),
  });
  return (
    <form noValidate className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (next.length < 10) return setErrors({ new_password: "Use at least 10 characters." }); change.mutate(); }}>
      <FormAlert message={errors.form} />
      <PasswordField label="Current password" autoComplete="current-password" maxLength={128} value={current} onChange={(e) => setCurrent(e.target.value)} error={errors.current_password} />
      <PasswordField label="New password" autoComplete="new-password" maxLength={128} value={next} onChange={(e) => setNext(e.target.value)} error={errors.new_password} hint="Other devices are logged out when you change it." />
      <Button type="submit" loading={change.isPending}>Change password</Button>
    </form>
  );
}

function TwoStep({ me }: { me: Me }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const [dialog, setDialog] = useState<"off" | "codes" | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  const [codes, setCodes] = useState<string[]>([]);
  const close = () => { setDialog(null); setPassword(""); setCode(""); setError(undefined); setCodes([]); };
  const disable = useMutation({
    mutationFn: () => api.mfa.disable(password, code),
    onSuccess: async (r) => { toast(r.detail); close(); await client.invalidateQueries({ queryKey: ME_KEY }); },
    onError: (e) => setError(e instanceof ApiError ? Object.values(e.fields)[0] ?? e.message : "Try again."),
  });
  const regenerate = useMutation({
    mutationFn: () => api.mfa.newRecoveryCodes(password),
    onSuccess: (r) => setCodes(r.recovery_codes),
    onError: (e) => setError(e instanceof ApiError ? Object.values(e.fields)[0] ?? e.message : "Try again."),
  });

  return (
    <>
      <div className="flex items-start gap-3 rounded-xl border border-line bg-surface p-4">
        {me.user.mfa_enabled ? <ShieldCheck className="mt-0.5 text-ok" size={20} aria-hidden /> : <ShieldOff className="mt-0.5 text-muted" size={20} aria-hidden />}
        <div className="flex-1">
          <p className="text-[15px] font-medium">{me.user.mfa_enabled ? "On, with an authenticator app" : "Off"}</p>
          <p className="mt-0.5 text-[13.5px] text-muted">
            {me.user.mfa_required ? "Required for your role." : "Optional for your role, and strongly recommended."}
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {me.user.mfa_enabled ? (
          <>
            <Button variant="secondary" onClick={() => setDialog("codes")}>New recovery codes</Button>
            {!me.user.mfa_required && <Button variant="secondary" onClick={() => setDialog("off")}>Turn off</Button>}
          </>
        ) : (
          <Button onClick={() => navigate("/setup-mfa")}>Turn on two-step login</Button>
        )}
      </div>

      <Dialog open={dialog === "off"} onClose={close} title="Turn off two-step login?">
        <form noValidate className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); setError(undefined); disable.mutate(); }}>
          <FormAlert message={error} />
          <PasswordField label="Password" autoComplete="current-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
          <TextField label="Code from the app" autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={close}>Keep it on</Button>
            <Button type="submit" loading={disable.isPending}>Turn off</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={dialog === "codes"} onClose={close} title="New recovery codes">
        {codes.length ? (
          <>
            <p className="text-[14.5px] text-muted">Your old codes no longer work. Save these now.</p>
            <ol className="mt-3 grid list-none grid-cols-2 gap-2 rounded-xl border border-line bg-bg p-4 font-mono text-[14px]">
              {codes.map((c) => <li key={c}>{c}</li>)}
            </ol>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => navigator.clipboard.writeText(codes.join("\n")).then(() => toast("Codes copied."))}>Copy</Button>
              <Button onClick={close}>Done</Button>
            </div>
          </>
        ) : (
          <form noValidate className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); setError(undefined); regenerate.mutate(); }}>
            <p className="text-[14.5px] text-muted">This replaces all your current recovery codes.</p>
            <FormAlert message={error} />
            <PasswordField label="Password" autoComplete="current-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={close}>Cancel</Button>
              <Button type="submit" loading={regenerate.isPending}>Create new codes</Button>
            </div>
          </form>
        )}
      </Dialog>
    </>
  );
}

function describeDevice(agent: string | null) {
  if (!agent) return "Unknown device";
  const browser = /Edg\//.test(agent) ? "Edge" : /Chrome\//.test(agent) ? "Chrome" : /Firefox\//.test(agent) ? "Firefox" : /Safari\//.test(agent) ? "Safari" : "Browser";
  const os = /Windows/.test(agent) ? "Windows" : /Android/.test(agent) ? "Android" : /iPhone|iPad/.test(agent) ? "iOS" : /Mac OS/.test(agent) ? "macOS" : /Linux/.test(agent) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

function Sessions() {
  const client = useQueryClient();
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: api.sessions.list });
  const revoke = useMutation({
    mutationFn: api.sessions.revoke,
    onMutate: async (id: string) => {
      // Optimistic: remove the row at once, put it back if the server says no.
      const before = client.getQueryData(["sessions"]);
      client.setQueryData(["sessions"], (old: typeof sessions.data) => old?.filter((s) => s.id !== id));
      return { before };
    },
    onError: (_e, _id, ctx) => { client.setQueryData(["sessions"], ctx?.before); toast("That device could not be logged out.", "fault"); },
    onSuccess: () => toast("Device logged out."),
  });
  const others = useMutation({
    mutationFn: api.sessions.revokeOthers,
    onSuccess: (r) => { toast(r.detail); client.invalidateQueries({ queryKey: ["sessions"] }); },
  });
  if (sessions.isPending) return <div className="space-y-2"><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div>;
  const list = sessions.data ?? [];
  return (
    <>
      <ul className="space-y-2">
        {list.map((s) => (
          <li key={s.id} className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
            <Laptop size={20} className="shrink-0 text-muted" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14.5px] font-medium">{describeDevice(s.user_agent)} {s.current && <span className="ml-1 rounded bg-ok-soft px-1.5 py-0.5 text-[11.5px] text-ok">This device</span>}</p>
              <p className="truncate text-[13px] text-muted">IP {s.ip ?? "unknown"}, last active {new Date(s.last_seen_at).toLocaleString()}</p>
            </div>
            {!s.current && <Button variant="ghost" onClick={() => revoke.mutate(s.id)}>Log out</Button>}
          </li>
        ))}
      </ul>
      {list.length > 1 && <Button variant="secondary" className="mt-4" loading={others.isPending} onClick={() => others.mutate()}>Log out all other devices</Button>}
    </>
  );
}

export function Account() {
  return (
    <RequireWorkspace workspace="any">
      {(me) => (
        <AppShell me={me} workspace={workspaceOf(me)} title="Account and security">
          <div className="max-w-[1000px]">
            <Section title="Profile" text="Your name and email are used for logins and invitations.">
              <dl className="grid gap-4 sm:grid-cols-2">
                <div><dt className="text-[13px] text-muted">Name</dt><dd className="m-0 mt-0.5 text-[15px]">{me.user.full_name}</dd></div>
                <div><dt className="text-[13px] text-muted">Email</dt><dd className="m-0 mt-0.5 text-[15px] break-all">{me.user.email}</dd></div>
              </dl>
            </Section>
            <Section title="Password"><PasswordChange /></Section>
            <Section title="Two-step login" text="A code from an authenticator app is needed after your password."><TwoStep me={me} /></Section>
            <Section title="Devices" text="Places where you are logged in right now."><Sessions /></Section>
          </div>
        </AppShell>
      )}
    </RequireWorkspace>
  );
}
