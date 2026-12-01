// The eight capability areas NCIIPC assesses (from the SIH 26157 problem statement).
// Each one becomes a band in the CyberSPECTRA spectrum.
export const CAPABILITIES = [
  { key: "detection", label: "Threat detection", color: "var(--color-band-1)" },
  { key: "investigation", label: "Investigation", color: "var(--color-band-2)" },
  { key: "escalation", label: "Escalation", color: "var(--color-band-3)" },
  { key: "response", label: "Incident response", color: "var(--color-band-4)" },
  { key: "operations", label: "Security operations", color: "var(--color-band-5)" },
  { key: "governance", label: "Governance", color: "var(--color-band-6)" },
  { key: "discipline", label: "Operational discipline", color: "var(--color-band-7)" },
  { key: "resilience", label: "Cyber resilience", color: "var(--color-band-8)" },
] as const;
