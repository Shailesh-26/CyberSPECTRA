import { CircleCheck, CircleX, LoaderCircle } from "lucide-react";

export type CheckState = "checking" | "ok" | "fault";

const STYLES: Record<CheckState, string> = {
  checking: "bg-surface-2 text-muted",
  ok: "bg-ok-soft text-ok",
  fault: "bg-fault-soft text-fault",
};

export function StatusPill({ state, label }: { state: CheckState; label: string }) {
  const Icon = state === "ok" ? CircleCheck : state === "fault" ? CircleX : LoaderCircle;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-medium whitespace-nowrap ${STYLES[state]}`}
    >
      <Icon size={15} strokeWidth={2.2} className={state === "checking" ? "animate-spin" : undefined} aria-hidden />
      {label}
    </span>
  );
}
