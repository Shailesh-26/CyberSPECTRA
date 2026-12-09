import { useQueryClient } from "@tanstack/react-query";
import { Check, Clock3, KeyRound, LogOut, MonitorSmartphone, ShieldCheck } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { api, idleTimeoutMinutes, type Me } from "../lib/api";
import { ME_KEY, useLogout } from "../lib/session";
import { toast } from "../lib/toast";
import { Dialog } from "./Dialog";
import { Button } from "./ui";

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
}

function Fact({ icon: Icon, children, index }: { icon: typeof KeyRound; children: ReactNode; index: number }) {
  return (
    <motion.li className="flex items-start gap-3 text-[14px] leading-snug text-muted" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}
      transition={{ delay: 0.08 + index * 0.05 }}>
      <span className="flex size-7 shrink-0 items-center justify-center rounded-[8px] bg-surface-2 text-text"><Icon size={15} aria-hidden /></span>
      <span className="pt-1">{children}</span>
    </motion.li>
  );
}

/** "Log out?" with who you are, what happens next, and the option to end every other device's session too. */
export function LogoutDialog({ open, onClose, me, subtitle, roleLabel }: { open: boolean; onClose: () => void; me: Me; subtitle: string; roleLabel: string }) {
  const logout = useLogout();
  const [everywhere, setEverywhere] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const confirm = async () => {
    setBusy(true);
    try {
      if (everywhere && !me.user.is_demo) await api.sessions.revokeOthers();
    } catch {
      /* logging out here still matters even if the other devices could not be reached */
    }
    setBusy(false);
    setDone(true);
    setTimeout(() => logout.mutate(), 380);
  };

  return (
    <Dialog
      open={open}
      onClose={() => !busy && !done && onClose()}
      title="Log out of CyberSPECTRA?"
      width="max-w-[480px]"
      header={
        <div className="mb-5 flex items-center gap-3.5 rounded-[14px] border border-line bg-surface/70 p-3">
          <span className="relative flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-[15px] font-semibold text-accent-ink">
            {initials(me.user.full_name)}
            <span className="absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full border-2 border-surface bg-ok" aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-medium">{me.user.full_name}</span>
            <span className="block truncate text-[13px] text-muted">{me.user.email}</span>
            <span className="block truncate text-[12.5px] text-faint">{roleLabel}{subtitle ? `, ${subtitle}` : ""}</span>
          </span>
        </div>
      }
    >
      <ul className="m-0 mt-1 list-none space-y-2.5 p-0">
        {me.user.is_demo ? (
          <Fact icon={ShieldCheck} index={0}>The demo stays open to everyone; nothing you looked at was changed.</Fact>
        ) : (
          <Fact icon={KeyRound} index={0}>You will need your password{me.user.mfa_enabled ? " and your authenticator code" : ""} to come back.</Fact>
        )}
        <Fact icon={MonitorSmartphone} index={1}>Other tabs of CyberSPECTRA in this browser are logged out too.</Fact>
        <Fact icon={Clock3} index={2}>Staying idle for {idleTimeoutMinutes()} minutes logs you out by itself anyway.</Fact>
      </ul>
      {!me.user.is_demo && (
        <label className="mt-5 flex cursor-pointer items-center gap-3 rounded-[12px] border border-line px-3.5 py-3 text-[14px] transition-colors hover:border-muted/60 has-[:checked]:border-accent has-[:checked]:bg-accent/[0.06]">
          <input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} className="sr-only" />
          <span className={`flex size-5 shrink-0 items-center justify-center rounded-[6px] border-2 transition-colors ${everywhere ? "border-accent bg-accent text-accent-ink" : "border-line"}`} aria-hidden>
            <AnimatePresence>{everywhere && <motion.span initial={{ scale: 0.4 }} animate={{ scale: 1 }} exit={{ scale: 0.4, opacity: 0 }}><Check size={13} strokeWidth={3.2} /></motion.span>}</AnimatePresence>
          </span>
          <span>
            <span className="block font-medium">Also log out my other devices</span>
            <span className="block text-[12.5px] text-muted">Use this on a shared or lost computer.</span>
          </span>
        </label>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={busy || done}>Stay logged in</Button>
        <Button loading={busy || logout.isPending} success={done && !busy && !logout.isPending} onClick={confirm}
          className="group !bg-fault !text-white hover:opacity-90">
          <LogOut size={16} className="transition-transform duration-300 group-hover:translate-x-0.5" aria-hidden />
          {everywhere ? "Log out everywhere" : "Log out"}
        </Button>
      </div>
    </Dialog>
  );
}

const WARN_SECONDS = 120;
const CHANNEL = "cs-activity";
const STORE_KEY = "cs-last-active";

function readShared(): number {
  try {
    return Number(localStorage.getItem(STORE_KEY)) || Date.now();
  } catch {
    return Date.now();
  }
}

/**
 * Logs out after the server's idle limit (15 minutes) without any activity, warning 2 minutes before.
 * Activity in any tab counts for every tab. While you are active, the server is told every minute so it keeps
 * your session; the server ends idle sessions by itself too, so closing the laptop lid is covered.
 */
export function IdleGuard() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const [remaining, setRemaining] = useState<number | null>(null);
  const lastActive = useRef(0);
  const lastBeat = useRef(0);
  const lastShare = useRef(0);
  const channel = useRef<BroadcastChannel | null>(null);
  const warning = remaining !== null;
  const warningRef = useRef(false);
  useEffect(() => {
    warningRef.current = warning;
  }, [warning]);

  const markActive = useCallback((at = Date.now(), share = true) => {
    lastActive.current = Math.max(lastActive.current, at);
    if (share && at - lastShare.current > 4000) {
      lastShare.current = at;
      try { localStorage.setItem(STORE_KEY, String(at)); } catch { /* private mode */ }
      channel.current?.postMessage({ type: "active", at });
    }
    if (at - lastBeat.current > 60_000) {
      lastBeat.current = at;
      api.heartbeat().catch(() => undefined);
    }
  }, []);

  const end = useCallback(async () => {
    setRemaining(null);
    channel.current?.postMessage({ type: "ended" });
    await api.logout().catch(() => undefined);
    client.setQueryData(ME_KEY, null);
    toast(`Logged out after ${idleTimeoutMinutes()} minutes without activity. Log in again to continue.`, "info");
    navigate("/login", { replace: true });
  }, [client, navigate]);

  useEffect(() => {
    lastActive.current = Math.max(Date.now(), readShared() > Date.now() - 60_000 ? readShared() : 0);
    channel.current = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL) : null;
    if (channel.current) {
      channel.current.onmessage = (e) => {
        if (e.data?.type === "active") {
          lastActive.current = Math.max(lastActive.current, e.data.at);
          if (warningRef.current) setRemaining(null);
        }
        if (e.data?.type === "ended") {
          client.setQueryData(ME_KEY, null);
          navigate("/login", { replace: true });
        }
      };
    }
    let lastMove = 0;
    const onActivity = (event: Event) => {
      if (warningRef.current) return; // during the warning only the buttons count, so a nudged mouse cannot hide it
      if (event.type === "mousemove") {
        const now = Date.now();
        if (now - lastMove < 1000) return;
        lastMove = now;
      }
      markActive();
    };
    const events = ["pointerdown", "keydown", "wheel", "touchstart", "mousemove", "scroll"];
    events.forEach((name) => window.addEventListener(name, onActivity, { passive: true, capture: true }));
    const tick = setInterval(() => {
      const limit = idleTimeoutMinutes() * 60_000;
      const idle = Date.now() - lastActive.current;
      if (idle >= limit) void end();
      else if (idle >= limit - WARN_SECONDS * 1000) setRemaining(Math.ceil((limit - idle) / 1000));
      else if (warningRef.current) setRemaining(null);
    }, 1000);
    return () => {
      clearInterval(tick);
      events.forEach((name) => window.removeEventListener(name, onActivity, { capture: true }));
      channel.current?.close();
    };
  }, [client, navigate, end, markActive]);

  const stay = () => {
    lastBeat.current = 0;
    lastShare.current = 0;
    markActive(Date.now());
    setRemaining(null);
  };

  const seconds = remaining ?? WARN_SECONDS;
  const share = seconds / WARN_SECONDS;
  const r = 44;
  const circumference = 2 * Math.PI * r;
  return (
    <Dialog open={warning} onClose={stay} title="Are you still there?" width="max-w-[420px]">
      <div className="flex flex-col items-center text-center">
        <div className="relative my-3 size-[124px]" role="timer" aria-label={`${seconds} seconds left`}>
          <svg viewBox="0 0 100 100" className="size-full -rotate-90">
            <circle cx="50" cy="50" r={r} fill="none" stroke="var(--line)" strokeWidth="6" />
            <motion.circle cx="50" cy="50" r={r} fill="none" stroke={seconds <= 30 ? "var(--fault)" : "var(--accent)"} strokeWidth="6"
              strokeLinecap="round" strokeDasharray={circumference}
              animate={{ strokeDashoffset: circumference * (1 - share) }} transition={{ duration: reduced ? 0 : 1, ease: "linear" }} />
          </svg>
          <span className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[28px] font-semibold" style={{ fontStretch: "112%" }}>
              {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
            </span>
            <span className="text-[12px] text-muted">left</span>
          </span>
        </div>
        <p className="text-[14.5px] leading-relaxed text-muted">
          You have been inactive for a while. For your security, CyberSPECTRA logs you out after {idleTimeoutMinutes()} minutes without activity.
        </p>
      </div>
      <div className="mt-6 flex justify-center gap-2">
        <Button variant="secondary" onClick={() => void end()}>Log out now</Button>
        <Button onClick={stay} data-autofocus>Stay logged in</Button>
      </div>
    </Dialog>
  );
}
