import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { api } from "../../lib/api";

/** The findings summary, polled every 2 seconds while a run is going; everything showing findings refreshes after. */
export function useFindingsSummary(orgId: string) {
  const client = useQueryClient();
  const summary = useQuery({
    queryKey: ["findings-summary", orgId],
    queryFn: () => api.findings.summary(orgId),
    refetchInterval: (q) => (q.state.data?.last_run?.status === "running" ? 2000 : false),
  });
  // When a run finishes, everything that shows findings is refreshed.
  const wasRunning = useRef(false);
  const running = summary.data?.last_run?.status === "running";
  useEffect(() => {
    if (wasRunning.current && !running) {
      void client.invalidateQueries({ queryKey: ["findings", orgId] });
      void client.invalidateQueries({ queryKey: ["case", orgId] });
    }
    wasRunning.current = running;
  }, [running, orgId, client]);
  return summary;
}
