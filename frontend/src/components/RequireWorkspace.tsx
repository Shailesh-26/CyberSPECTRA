import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";

import type { Me } from "../lib/api";
import { canUse, homeFor, type Workspace } from "../lib/roles";
import { useMe } from "../lib/session";
import { Skeleton } from "./ui";

/**
 * Shows the page only to logged-in users who may use this workspace.
 * This is a convenience for the user; the real protection is on the server, which checks every request.
 */
export function RequireWorkspace({ workspace, children }: { workspace: Workspace; children: (me: Me) => ReactNode }) {
  const { data: me, isPending, isError } = useMe();
  const location = useLocation();

  if (isPending) {
    return (
      <div className="mx-auto max-w-[900px] space-y-4 px-6 py-16" aria-label="Loading">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (isError) return <Navigate to="/system" replace />;
  if (!me) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!canUse(me, workspace)) return <Navigate to={homeFor(me)} replace />;
  return <>{children(me)}</>;
}
