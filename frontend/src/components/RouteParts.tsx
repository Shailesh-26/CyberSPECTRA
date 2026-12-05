import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, Navigate, Outlet } from "react-router";

import { buttonClass } from "../lib/buttonClass";
import { homeFor } from "../lib/roles";
import { ME_KEY, useMe } from "../lib/session";
import { RouteProgress } from "./RouteProgress";
import { Logo } from "./SpectrumMark";
import { Toaster } from "./Toaster";

/** Logging out in one tab logs out every other open tab too. */
export function AuthSync() {
  const client = useQueryClient();
  useEffect(() => {
    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel("cs-auth");
      channel.onmessage = (event) => {
        if (event.data === "logout") client.setQueryData(ME_KEY, null);
      };
    } catch {
      // Not supported; the next request in that tab will get a 401 instead.
    }
    return () => channel?.close();
  }, [client]);
  return (
    <>
      <RouteProgress />
      <Outlet />
      <Toaster />
    </>
  );
}

export function AppIndex() {
  const { data: me, isPending } = useMe();
  if (isPending) return null;
  return <Navigate to={me ? homeFor(me) : "/login"} replace />;
}

export function NotFound() {
  return (
    <div className="mx-auto max-w-[640px] px-6 py-20">
      <Logo />
      <h1 className="mt-12 text-[28px] font-semibold" style={{ fontStretch: "118%" }}>
        This page does not exist
      </h1>
      <p className="mt-3 text-[15.5px] text-muted">Check the address, or go back to the start.</p>
      <Link to="/" className={`press mt-8 ${buttonClass("secondary")}`}>
        Go to the home page
      </Link>
    </div>
  );
}
