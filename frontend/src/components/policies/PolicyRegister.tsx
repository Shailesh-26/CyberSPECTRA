import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookCheck, History, PencilLine, Plus, RotateCcw, Save, ShieldOff, TriangleAlert, Workflow } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";

import { ApiError, api, type Policies, type PolicyChange, type Rule, type RuleInput, type WorkflowStandards } from "../../lib/api";
import { CRITICALITY, dateTime, SEVERITY } from "../../lib/format";
import { toast } from "../../lib/toast";
import { Dialog } from "../Dialog";
import { Button, FormAlert, SelectField, Skeleton, TextField } from "../ui";
import { duration } from "../../lib/findings";

const SEVERITY_OPTIONS = [1, 2, 3, 4].map((v) => ({ value: String(v), label: v === 1 ? "Any severity" : v === 4 ? "Critical only" : `${SEVERITY[v]} and above` }));
const CRITICALITY_OPTIONS = [1, 2, 3, 4].map((v) => ({ value: String(v), label: v === 1 ? "Any asset" : v === 4 ? "Crown jewels only" : `${CRITICALITY[v]} criticality and above` }));

function useRefresh(orgId: string) {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: ["policies", orgId] });
    void client.invalidateQueries({ queryKey: ["findings-summary", orgId] });
    void client.invalidateQueries({ queryKey: ["findings", orgId] });
  };
}

function conflictMessage(e: unknown, fallback: string) {
  if (e instanceof ApiError && e.status === 409) return e.message;
  return e instanceof ApiError ? e.message : fallback;
}

/* ------------------------------------------------------------------ rule form */

function RuleDialog({ orgId, rule, open, onClose }: { orgId: string; rule: Rule | null; open: boolean; onClose: () => void }) {
  const refresh = useRefresh(orgId);
  const blank: RuleInput = { name: "", reference: "", min_severity: 3, min_criticality: 3, triage_within_minutes: 30, requires_escalation: true, escalate_within_minutes: 60 };
  const [form, setForm] = useState<RuleInput>(rule ? { ...rule } : blank);
  const [error, setError] = useState<string>();
  const [fields, setFields] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => {
      const body = { ...form, reference: form.reference?.trim() || null, escalate_within_minutes: form.requires_escalation ? form.escalate_within_minutes : null };
      return rule ? api.policies.update(orgId, rule.id!, body, rule.version) : api.policies.create(orgId, body);
    },
    onSuccess: () => {
      toast(rule ? "Rule saved. The checks are running again." : "Rule added. The checks are running again.");
      refresh();
      onClose();
    },
    onError: (e) => {
      const f = e instanceof ApiError ? e.fields : {};
      setFields(f);
      setError(f["request"] ?? conflictMessage(e, "The rule could not be saved."));
      if (e instanceof ApiError && e.status === 409) refresh();
    },
  });
  const set = <K extends keyof RuleInput>(k: K, v: RuleInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const num = (v: string) => Math.max(0, Math.round(Number(v) || 0));
  return (
    <Dialog open={open} onClose={onClose} title={rule ? "Change this rule" : "Add a rule"} width="max-w-[560px]">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setError(undefined); save.mutate(); }}>
        <FormAlert message={error} />
        <TextField label="Rule" placeholder="Critical cases on payment systems are escalated" maxLength={120} value={form.name}
          onChange={(e) => set("name", e.target.value)} error={fields["name"]} data-autofocus />
        <TextField label="Reference (optional)" hint="Where the rule is written down, for example a runbook section" maxLength={160}
          value={form.reference ?? ""} onChange={(e) => set("reference", e.target.value)} error={fields["reference"]} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Case severity" placeholder="Choose a severity" options={SEVERITY_OPTIONS} value={String(form.min_severity)} onChange={(v) => set("min_severity", Number(v))} />
          <SelectField label="Asset criticality" placeholder="Choose a criticality" options={CRITICALITY_OPTIONS} value={String(form.min_criticality)} onChange={(v) => set("min_criticality", Number(v))} />
        </div>
        <TextField label="Triage within (minutes of opening)" inputMode="numeric" value={String(form.triage_within_minutes)}
          onChange={(e) => set("triage_within_minutes", num(e.target.value))} error={fields["triage_within_minutes"]} hint="1 to 1,440 minutes" />
        <label className="flex items-start gap-3 rounded-[12px] border border-line px-3.5 py-3">
          <input type="checkbox" className="mt-1 size-4 accent-[var(--accent)]" checked={form.requires_escalation}
            onChange={(e) => set("requires_escalation", e.target.checked)} />
          <span>
            <span className="block text-[14px] font-medium">These cases must be escalated</span>
            <span className="block text-[13px] text-muted">A closed case with no escalation becomes a finding.</span>
          </span>
        </label>
        {form.requires_escalation && (
          <TextField label="Escalate within (minutes of triage)" inputMode="numeric" value={String(form.escalate_within_minutes ?? "")}
            onChange={(e) => set("escalate_within_minutes", num(e.target.value))} error={fields["escalate_within_minutes"]} hint="1 to 10,080 minutes" />
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={save.isPending}><Save size={16} aria-hidden /> {rule ? "Save rule" : "Add rule"}</Button>
        </div>
      </form>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ workflow standards */

function WorkflowForm({ orgId, value, baseline, canEdit }: { orgId: string; value: WorkflowStandards; baseline: WorkflowStandards; canEdit: boolean }) {
  const refresh = useRefresh(orgId);
  const [form, setForm] = useState(value);
  const [error, setError] = useState<string>();
  const changed = (["require_triage_before_close", "bulk_max_closures", "bulk_window_minutes", "note_reuse_max_share", "note_reuse_min_closures"] as const)
    .some((k) => form[k] !== value[k]);
  const save = useMutation({
    mutationFn: () => api.policies.workflow(orgId, { ...form, version: value.version }),
    onSuccess: (w) => { setForm(w); toast("Workflow standards saved. The checks are running again."); refresh(); },
    onError: (e) => { setError(conflictMessage(e, "The standards could not be saved.")); if (e instanceof ApiError && e.status === 409) refresh(); },
  });
  const n = (v: string) => Math.max(0, Math.round(Number(v) || 0));
  const differs = (k: keyof WorkflowStandards) => form[k] !== baseline[k] ? <span className="text-[12px] text-faint"> (baseline {String(baseline[k])})</span> : null;
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setError(undefined); save.mutate(); }}>
      <FormAlert message={error} />
      <label className={`flex items-start gap-3 rounded-[12px] border border-line px-3.5 py-3 ${canEdit ? "" : "opacity-80"}`}>
        <input type="checkbox" className="mt-1 size-4 accent-[var(--accent)]" disabled={!canEdit} checked={form.require_triage_before_close}
          onChange={(e) => setForm({ ...form, require_triage_before_close: e.target.checked })} />
        <span>
          <span className="block text-[14px] font-medium">Every case is triaged before it is closed</span>
          <span className="block text-[13px] text-muted">Closed cases with no triage record become findings.</span>
        </span>
      </label>
      <fieldset className="grid gap-4 rounded-[12px] border border-line px-3.5 py-3 sm:grid-cols-2" disabled={!canEdit}>
        <legend className="px-1 text-[14px] font-medium">Closure bursts</legend>
        <TextField label="Closures by one analyst" inputMode="numeric" value={String(form.bulk_max_closures)} onChange={(e) => setForm({ ...form, bulk_max_closures: n(e.target.value) })} hint="3 to 100" />
        <TextField label="Within minutes" inputMode="numeric" value={String(form.bulk_window_minutes)} onChange={(e) => setForm({ ...form, bulk_window_minutes: n(e.target.value) })} hint="1 to 120" />
        <p className="text-[12.5px] text-muted sm:col-span-2">{form.bulk_max_closures} or more closures within {form.bulk_window_minutes} minutes is flagged{differs("bulk_max_closures")}</p>
      </fieldset>
      <fieldset className="grid gap-4 rounded-[12px] border border-line px-3.5 py-3 sm:grid-cols-2" disabled={!canEdit}>
        <legend className="px-1 text-[14px] font-medium">Reused closure notes</legend>
        <TextField label="Share of closures (%)" inputMode="numeric" value={String(form.note_reuse_max_share)} onChange={(e) => setForm({ ...form, note_reuse_max_share: n(e.target.value) })} hint="10 to 100" />
        <TextField label="From this many closures" inputMode="numeric" value={String(form.note_reuse_min_closures)} onChange={(e) => setForm({ ...form, note_reuse_min_closures: n(e.target.value) })} hint="5 to 1,000" />
        <p className="text-[12.5px] text-muted sm:col-span-2">One note in more than {form.note_reuse_max_share}% of an analyst's closures is flagged, once they have {form.note_reuse_min_closures} closures{differs("note_reuse_max_share")}</p>
      </fieldset>
      {canEdit && (
        <div className="flex justify-end gap-2">
          {changed && <Button type="button" variant="ghost" onClick={() => setForm(value)}>Undo changes</Button>}
          <Button type="submit" disabled={!changed} loading={save.isPending}><Save size={16} aria-hidden /> Save standards</Button>
        </div>
      )}
    </form>
  );
}

/* ------------------------------------------------------------------ history */

const ACTION_TEXT: Record<string, string> = {
  created: "added a rule", updated: "changed", deactivated: "stopped checking a rule", reactivated: "started checking a rule again",
  adopted_baseline: "started the rules from the CyberSPECTRA baseline",
};
const FIELD_TEXT: Record<string, string> = {
  name: "name", reference: "reference", min_severity: "severity", min_criticality: "criticality", triage_within_minutes: "triage minutes",
  requires_escalation: "escalation required", escalate_within_minutes: "escalation minutes", is_active: "checked",
  require_triage_before_close: "triage before closure", bulk_max_closures: "burst closures", bulk_window_minutes: "burst minutes",
  note_reuse_max_share: "note share", note_reuse_min_closures: "note minimum",
};

function changeText(h: PolicyChange): string {
  if (h.action === "adopted_baseline") return "";
  const before = h.before ?? {}, after = h.after ?? {};
  const keys = Object.keys(after).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]) && k in FIELD_TEXT && (h.action !== "created"));
  const name = typeof after.name === "string" ? `\u201c${after.name}\u201d` : h.subject === "workflow" ? "workflow standards" : "";
  if (h.action === "created" || h.action === "deactivated" || h.action === "reactivated") return name;
  return `${name}: ${keys.map((k) => `${FIELD_TEXT[k]} ${String(before[k] ?? "none")} to ${String(after[k] ?? "none")}`).join(", ")}`;
}

/* ------------------------------------------------------------------ the register */

export function PolicyRegister({ orgId }: { orgId: string }) {
  const policies = useQuery({ queryKey: ["policies", orgId], queryFn: () => api.policies.get(orgId) });
  if (policies.isPending) {
    return <div className="space-y-4" aria-busy="true" aria-label="Loading rules"><Skeleton className="h-24 rounded-[18px]" /><Skeleton className="h-64 rounded-[18px]" /><Skeleton className="h-64 rounded-[18px]" /></div>;
  }
  if (policies.isError) return <p className="text-fault">{policies.error.message}</p>;
  return <Register orgId={orgId} p={policies.data} />;
}

function Register({ orgId, p }: { orgId: string; p: Policies }) {
  const refresh = useRefresh(orgId);
  const [editing, setEditing] = useState<Rule | null | "new">(null);
  const adopt = useMutation({
    mutationFn: () => api.policies.adoptBaseline(orgId),
    onSuccess: () => { toast("Your rules now start from the baseline. Change them to match your runbook."); refresh(); },
    onError: (e) => toast(conflictMessage(e, "The baseline could not be copied."), "fault"),
  });
  const toggle = useMutation({
    mutationFn: (r: Rule) => api.policies.setActive(orgId, r.id!, !r.is_active, r.version),
    onSuccess: (r) => { toast(r.is_active ? "The rule is checked again." : "The rule is no longer checked. Its findings are withdrawn."); refresh(); },
    onError: (e) => { toast(conflictMessage(e, "The rule could not be changed."), "fault"); refresh(); },
  });
  const own = p.source === "own";
  const canAdd = p.can_edit && own && p.rules.length < p.max_rules;
  return (
    <div className="space-y-5">
      {p.weaker.length > 0 && (
        <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="flex gap-3 rounded-[14px] border border-fault/40 bg-fault-soft px-4 py-3.5 text-[14px]">
          <TriangleAlert size={18} className="mt-0.5 shrink-0 text-fault" aria-hidden />
          <div>
            <p className="font-medium">These rules ask less than the CyberSPECTRA baseline</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted">{p.weaker.map((w) => <li key={w}>{w}</li>)}</ul>
            {p.relation === "supervisor" && <p className="mt-1.5 text-muted">Supervisors see this and every change below, so loosening a rule never goes unnoticed.</p>}
          </div>
        </motion.div>
      )}

      <section className="rounded-[18px] border border-line bg-surface">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h3 className="flex items-center gap-2 text-[15.5px] font-semibold"><BookCheck size={17} className="text-accent" aria-hidden /> Escalation and triage rules</h3>
            <p className="mt-0.5 max-w-[70ch] text-[13.5px] text-muted">
              {own ? "The rules your SOC says it follows. Each case is checked against the strictest rule that covers it."
                : "No rules are set, so cases are checked against the CyberSPECTRA baseline shown here."}
            </p>
          </div>
          {p.can_edit && !own && <Button loading={adopt.isPending} onClick={() => adopt.mutate()}><Plus size={16} aria-hidden /> Start from the baseline</Button>}
          {canAdd && <Button variant="secondary" onClick={() => setEditing("new")}><Plus size={16} aria-hidden /> Add a rule</Button>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-[14px]">
            <thead className="border-b border-line bg-surface-2/40 text-[12.5px] text-muted">
              <tr><th className="px-5 py-2.5 text-left font-medium">Rule</th><th className="px-3 py-2.5 text-left font-medium">Covers</th>
                <th className="px-3 py-2.5 text-left font-medium">Triage</th><th className="px-3 py-2.5 text-left font-medium">Escalation</th>
                <th className="px-3 py-2.5 text-left font-medium">Status</th>{p.can_edit && own && <th className="px-3 py-2.5"><span className="sr-only">Actions</span></th>}</tr>
            </thead>
            <tbody>
              {p.rules.map((r) => (
                <tr key={r.key} className={`border-b border-line last:border-0 ${r.is_active ? "" : "text-muted"}`}>
                  <td className="px-5 py-3 align-top">
                    <span className="block font-medium">{r.name}</span>
                    <span className="block text-[12.5px] text-muted">{r.reference ?? (r.origin === "baseline" ? "CyberSPECTRA baseline" : "No reference")}
                      {r.updated_by && <>, changed by {r.updated_by}</>}</span>
                  </td>
                  <td className="max-w-[260px] px-3 py-3 align-top text-[13.5px]">{r.scope.charAt(0).toUpperCase() + r.scope.slice(1)}</td>
                  <td className="px-3 py-3 align-top whitespace-nowrap">{duration(r.triage_within_minutes)}</td>
                  <td className="px-3 py-3 align-top whitespace-nowrap">{r.requires_escalation ? `Within ${duration(r.escalate_within_minutes ?? 0)}` : <span className="text-muted">Not required</span>}</td>
                  <td className="px-3 py-3 align-top">{r.is_active ? <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[12px] font-medium">Checked</span> : <span className="rounded-full border border-line px-2 py-0.5 text-[12px]">Not checked</span>}</td>
                  {p.can_edit && own && (
                    <td className="px-3 py-3 align-top whitespace-nowrap text-right">
                      <Button variant="ghost" className="min-h-8 px-2.5 text-[13px]" onClick={() => setEditing(r)} aria-label={`Change ${r.name}`}><PencilLine size={15} aria-hidden /> Change</Button>
                      <Button variant="ghost" className="min-h-8 px-2.5 text-[13px]" loading={toggle.isPending && toggle.variables?.id === r.id} onClick={() => toggle.mutate(r)}
                        aria-label={r.is_active ? `Stop checking ${r.name}` : `Check ${r.name} again`}>
                        {r.is_active ? <><ShieldOff size={15} aria-hidden /> Stop checking</> : <><RotateCcw size={15} aria-hidden /> Check again</>}
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-[1.1fr_1fr]">
        <section className="rounded-[18px] border border-line bg-surface p-5">
          <h3 className="mb-1 flex items-center gap-2 text-[15.5px] font-semibold"><Workflow size={17} className="text-accent" aria-hidden /> Workflow standards</h3>
          <p className="mb-4 text-[13.5px] text-muted">{p.workflow.stored ? "Set for this workspace." : "The CyberSPECTRA baseline values are in use."}</p>
          <WorkflowForm key={p.workflow.version} orgId={orgId} value={p.workflow} baseline={p.baseline_workflow} canEdit={p.can_edit} />
        </section>
        <section className="rounded-[18px] border border-line bg-surface p-5">
          <h3 className="mb-4 flex items-center gap-2 text-[15.5px] font-semibold"><History size={17} className="text-accent" aria-hidden /> Change history</h3>
          {p.history.length === 0 ? <p className="text-[14px] text-muted">No changes yet.</p> : (
            <ol className="m-0 list-none space-y-3 p-0">
              {p.history.map((h) => (
                <li key={h.id} className="text-[13.5px]">
                  <p><span className="font-medium">{h.changed_by ?? "Someone"}</span> {ACTION_TEXT[h.action] ?? h.action} {changeText(h)}</p>
                  <p className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                    {dateTime(h.changed_at)}
                    {h.weaker_than_baseline && <span className="rounded-full border border-fault/50 px-2 py-0.5 text-[11.5px] font-medium text-fault">Weaker than baseline after this</span>}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
      {editing !== null && <RuleDialog orgId={orgId} rule={editing === "new" ? null : editing} open onClose={() => setEditing(null)} />}
    </div>
  );
}
