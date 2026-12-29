import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, RefreshCw } from "lucide-react";

import { ApiError, api, type Band, type DetectionRun, type FindingState } from "../../lib/api";
import { BAND_LABEL, ago } from "../../lib/findings";
import { toast } from "../../lib/toast";
import { Button } from "../ui";

/** The priority number in a small tile. High uses the signal colour (reserved for gaps); the rest stay neutral. */
export function PriorityBadge({ priority, band, size = "md" }: { priority: number; band: Band; size?: "sm" | "md" | "lg" }) {
  const box = size === "lg" ? "size-14 text-[22px] rounded-[14px]" : size === "sm" ? "size-8 text-[13px] rounded-[9px]" : "size-11 text-[16px] rounded-[12px]";
  const tone = band === "high" ? "bg-signal text-[#1a1a1a]" : band === "medium" ? "bg-surface-2 text-text" : "border border-line text-muted";
  return (
    <span className={`inline-flex shrink-0 flex-col items-center justify-center font-semibold leading-none ${box} ${tone}`}
      title={`Priority ${priority} of 100 (${BAND_LABEL[band].toLowerCase()})`}>
      <span style={{ fontStretch: "112%" }}>{priority}</span>
      {size === "lg" && <span className="mt-1 text-[10.5px] font-medium opacity-80">{BAND_LABEL[band]}</span>}
    </span>
  );
}

/** Potential gap or held back (submission incomplete): the two outcomes a finding can have. */
export function StateTag({ state }: { state: FindingState }) {
  if (state === "potential_gap") {
    return <span className="inline-flex items-center rounded-full bg-surface-2 px-2 py-0.5 text-[12px] font-medium text-text">Potential gap</span>;
  }
  return (
    <span className="hatch inline-flex items-center rounded-full border border-line px-2 py-0.5 text-[12px] font-medium text-text"
      title="The export that would hold the evidence is missing or unreadable, so this is not reported as a gap">
      Held back
    </span>
  );
}

const TRIGGER: Record<string, string> = {
  import: "after an import", removal: "after records were removed", sample: "after sample data was added", demo: "when the demo was built",
  policy: "after a rule changed", manual: "on request", evaluation: "for an evaluation",
};

/** When the checks last ran, why, and a button to run them again (polls while a run is going). */
export function RunStatus({ orgId, run, canRun }: { orgId: string; run: DetectionRun | null; canRun: boolean }) {
  const client = useQueryClient();
  const start = useMutation({
    mutationFn: () => api.findings.run(orgId),
    onSuccess: (r) => {
      toast(r.detail, "info");
      void client.invalidateQueries({ queryKey: ["findings-summary", orgId] });
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "The checks could not be started.", "fault"),
  });
  const running = run?.status === "running";
  return (
    <div className="flex flex-wrap items-center gap-3 text-[13.5px] text-muted">
      {running ? (
        <span className="inline-flex items-center gap-2 text-text"><LoaderCircle size={15} className="animate-spin text-accent" aria-hidden /> Checking the records now</span>
      ) : run ? (
        <span>
          {run.status === "failed" ? <span className="text-fault">{run.error ?? "The last run failed."}</span> : <>Checked {ago(run.finished_at ?? run.started_at)} {TRIGGER[run.trigger] ?? ""}</>}
          {run.as_of && run.status === "done" && <span className="text-faint">, records up to {new Date(run.as_of).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>}
        </span>
      ) : <span>Not checked yet</span>}
      {canRun && (
        <Button variant="secondary" className="min-h-9 px-3 text-[13.5px]" loading={start.isPending} disabled={running} onClick={() => start.mutate()}>
          <RefreshCw size={15} aria-hidden /> Run checks again
        </Button>
      )}
    </div>
  );
}
