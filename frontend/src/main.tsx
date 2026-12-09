import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";

import "./styles/index.css";
import { router } from "./router";
import { ApiError } from "./lib/api";
import { ME_KEY } from "./lib/session";
import { applyTheme, initialTheme } from "./lib/theme";

// Set the theme before the first paint so there is no flash of the wrong colours.
applyTheme(initialTheme(), false);

// Any "log in to continue" answer means the session has ended (idle timeout, logged out elsewhere, expired):
// clear who is logged in, and the page guards send the person to the login page.
const sessionEnded = (error: unknown) => {
  if (error instanceof ApiError && error.status === 401) queryClient.setQueryData(ME_KEY, null);
};

const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: sessionEnded }),
  mutationCache: new MutationCache({ onError: sessionEnded }),
  defaultOptions: {
    // Identical requests are shared, not repeated; data is reused while fresh.
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      // Retry network hiccups, never 4xx answers (they will not change on retry).
      retry: (count, error) => !(error instanceof ApiError && (error.status ?? 500) < 500) && count < 2,
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <RouterProvider router={router} />
      </MotionConfig>
    </QueryClientProvider>
  </StrictMode>,
);
