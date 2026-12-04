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
      { path: "/app/none", lazy: async () => ({ Component: (await import("./pages/Workspaces")).NoWorkspace }) },
      { path: "*", element: <NotFound /> },
    ],
  },
]);
