import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import { api } from "./api";
import { toast } from "./toast";

export const ME_KEY = ["me"] as const;

/** The logged-in user, or null. Cached and shared by every component. */
export function useMe() {
  return useQuery({ queryKey: ME_KEY, queryFn: api.me, staleTime: 60_000, retry: false });
}

export function useLogout() {
  const client = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: api.logout,
    onSettled: () => {
      client.setQueryData(ME_KEY, null);
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" });
      try {
        new BroadcastChannel("cs-auth").postMessage("logout");
      } catch {
        // BroadcastChannel is not available everywhere; the other tab will notice on its next request.
      }
      navigate("/login", { replace: true });
      toast("You are logged out.", "info");
    },
  });
}
