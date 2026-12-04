// The eight capability areas NCIIPC assesses (SIH 26157). Each one is a band in the spectrum.
// "example" lines are illustrations of the kind of signal CyberSPECTRA looks for, not real results.
export const CAPABILITIES = [
  {
    key: "detection",
    label: "Threat detection",
    checks: "Whether every critical asset produces the security events expected of it.",
    example: "A critical database server sent no security events for three weeks.",
  },
  {
    key: "investigation",
    label: "Investigation",
    checks: "Whether alerts were actually investigated, not just acknowledged.",
    example: "Critical alerts closed in under two minutes with no investigation notes.",
  },
  {
    key: "escalation",
    label: "Escalation",
    checks: "Whether cases that met the escalation policy were escalated.",
    example: "High-severity incidents closed without any escalation record.",
  },
  {
    key: "response",
    label: "Incident response",
    checks: "Whether incidents were contained and their root cause fixed.",
    example: "The same malware alert on one host every week, each closed as resolved.",
  },
  {
    key: "operations",
    label: "Security operations",
    checks: "Whether workload and coverage stay consistent across shifts and weeks.",
    example: "Alert volume falls sharply every weekend while staffing stays the same.",
  },
  {
    key: "governance",
    label: "Governance",
    checks: "Whether reported KPIs match what the operational records show.",
    example: "Reported SLA compliance that the case timestamps do not support.",
  },
  {
    key: "discipline",
    label: "Operational discipline",
    checks: "Whether investigation work is specific to each case.",
    example: "Investigation notes copied word for word across unrelated cases.",
  },
  {
    key: "resilience",
    label: "Cyber resilience",
    checks: "Whether fixed weaknesses stay fixed.",
    example: "A weakness marked as remediated that reappears in the next period.",
  },
] as const;

export const bandColor = (index: number) => `var(--band-${index + 1})`;
