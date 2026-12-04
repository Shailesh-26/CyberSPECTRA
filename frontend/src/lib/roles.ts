import type { Me, Role } from "./api";

export const ROLE_LABEL: Record<Role, string> = {
  lead_examiner: "Lead examiner",
  examiner: "Examiner",
  auditor: "Auditor",
  entity_admin: "CISO / entity admin",
  data_steward: "Data steward",
  executive_viewer: "Executive viewer",
};

export const SECTORS = [
  { value: "banking_finance_insurance", label: "Banking, financial services and insurance" },
  { value: "power_energy", label: "Power and energy" },
  { value: "telecom", label: "Telecom" },
  { value: "transport", label: "Transport" },
  { value: "government", label: "Government" },
  { value: "strategic_public_enterprises", label: "Strategic and public enterprises" },
  { value: "other", label: "Other" },
];

export const SIZE_BANDS = [
  { value: "small", label: "Under 250 employees" },
  { value: "medium", label: "250 to 999 employees" },
  { value: "large", label: "1,000 to 9,999 employees" },
  { value: "very_large", label: "10,000 or more employees" },
];

export const labelOf = (list: { value: string; label: string }[], value: string | null) =>
  list.find((item) => item.value === value)?.label ?? "Not set";

export type Workspace = "admin" | "supervisor" | "entity";

/** Where a user lands after logging in. */
export function homeFor(me: Me): string {
  if (me.user.is_platform_admin) return "/app/admin";
  const first = me.memberships[0];
  if (!first) return "/app/none";
  return first.organisation.kind === "supervisor" ? "/app/supervisor" : "/app/entity";
}

export function canUse(me: Me, workspace: Workspace): boolean {
  if (workspace === "admin") return me.user.is_platform_admin;
  return me.memberships.some((m) => m.organisation.kind === workspace);
}
