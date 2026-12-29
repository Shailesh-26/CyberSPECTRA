import {
  ArrowUpFromLine, CircleDashed, Copy, FileWarning, Hourglass, Stamp, Stethoscope, type LucideIcon,
} from "lucide-react";

import type { Band, Detector } from "./api";

export const DETECTOR: Record<Detector, { label: string; icon: LucideIcon; plain: string }> = {
  missed_escalation: { label: "Missed escalation", icon: ArrowUpFromLine, plain: "Closed with no escalation a rule required" },
  late_escalation: { label: "Late escalation", icon: Hourglass, plain: "Escalated later than the rule allows" },
  late_triage: { label: "Late triage", icon: Stethoscope, plain: "Triage started late, or still waiting past the limit" },
  closed_without_triage: { label: "Closed without triage", icon: CircleDashed, plain: "Closed with no triage record at all" },
  bulk_closure: { label: "Bulk closure", icon: Stamp, plain: "One analyst closing many cases within minutes" },
  note_reuse: { label: "Reused closure note", icon: Copy, plain: "One note pasted into most of an analyst's closures" },
  export_missing: { label: "Export missing", icon: FileWarning, plain: "A monthly export that never arrived or could not be read" },
};
export const DETECTORS = Object.keys(DETECTOR) as Detector[];

export const BAND_LABEL: Record<Band, string> = { high: "High", medium: "Medium", low: "Low" };

export function monthLabel(iso: string | null): string {
  if (!iso) return "Whole period";
  return new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

export function duration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), rest = m % 60;
  if (h < 48) return rest ? `${h} h ${rest} min` : `${h} h`;
  const d = Math.floor(h / 24), hr = h % 24;
  return hr ? `${d} d ${hr} h` : `${d} d`;
}

export function ago(iso: string): string {
  const seconds = (Date.now() - new Date(iso).getTime()) / 1000;
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

