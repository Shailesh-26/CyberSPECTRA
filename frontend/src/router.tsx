import { createBrowserRouter } from "react-router";

import { AppIndex, AuthSync, NotFound } from "./components/RouteParts";

export const router = createBrowserRouter([
  {
    element: <AuthSync />,
    hydrateFallbackElement: <div className="min-h-dvh" aria-busy="true" />,
    children: [
      // Each page's code is downloaded only when that page is opened.
      { path: "/", lazy: async () => ({ Component: (await import("./pages/Landing")).Landing }) },
      { path: "/login", lazy: async () => ({ Component: (await import("./pages/Login")).Login }) },
      { path: "/signup", lazy: async () => ({ Component: (await import("./pages/Signup")).Signup }) },
      { path: "/system", lazy: async () => ({ Component: (await import("./pages/SystemCheck")).SystemCheck }) },
      { path: "/app", element: <AppIndex /> },
      { path: "/app/entity", lazy: async () => ({ Component: (await import("./pages/Workspaces")).EntityHome }) },
      { path: "/app/supervisor", lazy: async () => ({ Component: (await import("./pages/Workspaces")).SupervisorHome }) },
      { path: "/app/admin", lazy: async () => ({ Component: (await import("./pages/Admin")).AdminHome }) },
      { path: "/app/admin/audit", lazy: async () => ({ Component: (await import("./pages/Admin")).AdminAudit }) },
      { path: "/forgot-password", lazy: async () => ({ Component: (await import("./pages/PasswordPages")).ForgotPassword }) },
      { path: "/reset-password", lazy: async () => ({ Component: (await import("./pages/PasswordPages")).ResetPassword }) },
      { path: "/join", lazy: async () => ({ Component: (await import("./pages/Join")).Join }) },
      { path: "/setup-mfa", lazy: async () => ({ Component: (await import("./pages/SetupMfa")).SetupMfa }) },
      { path: "/app/account", lazy: async () => ({ Component: (await import("./pages/Account")).Account }) },
      { path: "/app/entity/team", lazy: async () => ({ Component: (await import("./pages/Team")).EntityTeam }) },
      { path: "/app/supervisor/team", lazy: async () => ({ Component: (await import("./pages/Team")).SupervisorTeam }) },
      { path: "/app/supervisor/entities", lazy: async () => ({ Component: (await import("./pages/Workspaces")).SupervisorEntities }) },
      { path: "/app/entity/submissions", lazy: async () => ({ Component: (await import("./pages/Submissions")).Submissions }) },
      { path: "/app/entity/submissions/:uploadId", lazy: async () => ({ Component: (await import("./pages/Submissions")).SubmissionDetail }) },
      { path: "/app/entity/lens", lazy: async () => ({ Component: (await import("./pages/LogLens")).LogLens }) },
      { path: "/app/entity/lens/:lensId", lazy: async () => ({ Component: (await import("./pages/LogLens")).LensExplorer }) },
      { path: "/app/entity/records", lazy: async () => ({ Component: (await import("./pages/Records")).EntityRecords }) },
      { path: "/app/entity/coverage", lazy: async () => ({ Component: (await import("./pages/Records")).EntityCoverage }) },
      { path: "/app/supervisor/entities/:orgId/:view?", lazy: async () => ({ Component: (await import("./pages/Records")).SupervisorEntity }) },
      { path: "/app/supervisor/entities/:orgId/findings/:findingId", lazy: async () => ({ Component: (await import("./pages/Records")).SupervisorEntity }) },
      { path: "/app/supervisor/evidence", lazy: async () => ({ Component: (await import("./pages/Findings")).SupervisorEvidence }) },
      { path: "/app/entity/findings", lazy: async () => ({ Component: (await import("./pages/Findings")).EntityFindings }) },
      { path: "/app/entity/findings/:findingId", lazy: async () => ({ Component: (await import("./pages/Findings")).EntityFinding }) },
      { path: "/app/entity/policies", lazy: async () => ({ Component: (await import("./pages/Findings")).EntityPolicies }) },
      { path: "/app/admin/demo", lazy: async () => ({ Component: (await import("./pages/Admin")).AdminDemo }) },
      { path: "/app/none", lazy: async () => ({ Component: (await import("./pages/Workspaces")).NoWorkspace }) },
      { path: "*", element: <NotFound /> },
    ],
  },
]);
