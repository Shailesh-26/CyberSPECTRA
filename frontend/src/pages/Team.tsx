import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, ShieldCheck, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState, type FormEvent } from "react";

import { AppShell } from "../components/AppShell";
import { RequireWorkspace } from "../components/RequireWorkspace";
import { Button, FormAlert, SelectField, Skeleton, TextField } from "../components/ui";
import { ApiError, api, type Me, type Role } from "../lib/api";
import { ROLE_LABEL } from "../lib/roles";
import { toast } from "../lib/toast";

const CAN_INVITE: Partial<Record<Role, Role[]>> = {
  entity_admin: ["entity_admin", "data_steward", "executive_viewer"],
  lead_examiner: ["lead_examiner", "examiner", "auditor"],
};

function TeamContent({ me, kind }: { me: Me; kind: "entity" | "supervisor" }) {
  const membership = me.memberships.find((m) => m.organisation.kind === kind)!;
  const orgId = membership.organisation.id;
  const roles = CAN_INVITE[membership.role];
  const client = useQueryClient();
  const members = useQuery({ queryKey: ["members", orgId], queryFn: () => api.org.members(orgId) });
  const invites = useQuery({ queryKey: ["invites", orgId], queryFn: () => api.org.invitations(orgId), enabled: Boolean(roles) });
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string>(roles?.[1] ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [link, setLink] = useState<string>();

  const invite = useMutation({
    mutationFn: () => api.org.invite(orgId, email, role as Role),
    onSuccess: (r) => { setLink(r.link); setEmail(""); setErrors({}); toast(`Invitation created for ${r.email}.`); client.invalidateQueries({ queryKey: ["invites", orgId] }); },
    onError: (e) => setErrors(e instanceof ApiError ? (Object.keys(e.fields).length ? e.fields : { form: e.message }) : { form: "Try again." }),
  });
  const cancel = useMutation({
    mutationFn: (id: string) => api.org.revokeInvitation(orgId, id),
    onSuccess: () => { toast("Invitation cancelled."); client.invalidateQueries({ queryKey: ["invites", orgId] }); },
  });

  return (
    <div className="grid max-w-[1100px] gap-10 xl:grid-cols-[1fr_380px]">
      <section aria-labelledby="members-h">
        <h2 id="members-h" className="text-[17px] font-semibold">Members of {membership.organisation.name}</h2>
        {members.isPending ? (
          <div className="mt-4 space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
        ) : (
          <ul className="mt-4 space-y-2">
            {(members.data ?? []).map((m, i) => (
              <motion.li key={m.user_id} initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.04 }}
                className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[13px] font-semibold">
                  {m.full_name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14.5px] font-medium">{m.full_name}{m.user_id === me.user.id && <span className="text-muted"> (you)</span>}</p>
                  <p className="truncate text-[13px] text-muted">{m.email}</p>
                </div>
                <span className="hidden text-[13px] text-muted sm:inline">{ROLE_LABEL[m.role]}</span>
                {m.mfa_enabled && <ShieldCheck size={16} className="text-ok" aria-label="Two-step login on" />}
              </motion.li>
            ))}
          </ul>
        )}
      </section>

      {roles ? (
        <section aria-labelledby="invite-h">
          <h2 id="invite-h" className="text-[17px] font-semibold">Invite someone</h2>
          <form noValidate className="mt-4 space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); setLink(undefined); invite.mutate(); }}>
            <FormAlert message={errors.form} />
            <TextField label="Email" type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} />
            <SelectField label="Role" placeholder="Choose a role" options={roles.map((r) => ({ value: r, label: ROLE_LABEL[r] }))} value={role} onChange={setRole} error={errors.role} />
            <Button type="submit" loading={invite.isPending} className="w-full">Create invitation</Button>
          </form>
          <AnimatePresence>
            {link && (
              <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="mt-4 rounded-xl border border-line bg-surface p-4">
                <p className="text-[13.5px] text-muted">Send this link to them. It works once, for 7 days.</p>
                <p className="mt-2 font-mono text-[12.5px] break-all">{link}</p>
                <Button variant="secondary" className="mt-3" onClick={() => navigator.clipboard.writeText(link).then(() => toast("Link copied."))}><Copy size={15} aria-hidden /> Copy link</Button>
              </motion.div>
            )}
          </AnimatePresence>
          <h3 className="mt-8 text-[15px] font-medium">Pending invitations</h3>
          {(invites.data ?? []).filter((i) => i.kind === "team").length === 0 ? (
            <p className="mt-2 text-[14px] text-muted">None waiting.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {(invites.data ?? []).filter((i) => i.kind === "team").map((i) => (
                <li key={i.id} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-[13.5px]">
                  <span className="min-w-0 flex-1 truncate">{i.email}, {ROLE_LABEL[i.role!].toLowerCase()}</span>
                  <button type="button" onClick={() => cancel.mutate(i.id)} className="text-muted hover:text-fault" aria-label={`Cancel invitation for ${i.email}`}><X size={16} aria-hidden /></button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <p className="text-[14.5px] text-muted">Only {kind === "entity" ? "entity admins" : "lead examiners"} can invite people.</p>
      )}
    </div>
  );
}

export function EntityTeam() {
  return <RequireWorkspace workspace="entity">{(me) => <AppShell me={me} workspace="entity" title="Team"><TeamContent me={me} kind="entity" /></AppShell>}</RequireWorkspace>;
}

export function SupervisorTeam() {
  return <RequireWorkspace workspace="supervisor">{(me) => <AppShell me={me} workspace="supervisor" title="Team"><TeamContent me={me} kind="supervisor" /></AppShell>}</RequireWorkspace>;
}
