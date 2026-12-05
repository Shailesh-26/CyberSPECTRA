import {
  Bot, Boxes, Building2, ChartNoAxesCombined, FileSearch, FileText, Gauge, Inbox, LayoutDashboard, ListChecks, LogOut,
  FlaskConical, Menu, Moon, PanelLeftClose, Table2, PanelLeftOpen, Radar, ScrollText, Search, ShieldCheck, Upload, UserRound, Users, Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { NavLink, useNavigate } from "react-router";

import type { Me } from "../lib/api";
import { ROLE_LABEL, type Workspace } from "../lib/roles";
import { useLogout } from "../lib/session";
import { currentTheme, switchThemeFrom } from "../lib/theme";
import { CommandMenu, type Command } from "./CommandMenu";
import { Dialog } from "./Dialog";
import { Logo, SpectrumMark } from "./SpectrumMark";
import { ThemeToggle } from "./ThemeToggle";
import { Tooltip } from "./Tooltip";
import { Button } from "./ui";

type NavItem = { label: string; icon: LucideIcon; to?: string; phase?: string };

const NAV: Record<Workspace, NavItem[]> = {
  entity: [
    { label: "Overview", icon: LayoutDashboard, to: "/app/entity" },
    { label: "Records", icon: Table2, to: "/app/entity/records" },
    { label: "Assets and coverage", icon: Boxes, to: "/app/entity/coverage" },
    { label: "Team", icon: Users, to: "/app/entity/team" },
    { label: "Submissions", icon: Upload, phase: "3" },
    { label: "Log Lens", icon: FileSearch, phase: "4" },
    { label: "Findings", icon: ListChecks, phase: "5" },
    { label: "Risk", icon: Gauge, phase: "8" },
    { label: "Investment planner", icon: Wallet, phase: "9" },
    { label: "Compliance", icon: ShieldCheck, phase: "10" },
    { label: "Reports", icon: FileText, phase: "10" },
    { label: "Assistant", icon: Bot, phase: "11" },
  ],
  supervisor: [
    { label: "Overview", icon: LayoutDashboard, to: "/app/supervisor" },
    { label: "Entities", icon: Building2, to: "/app/supervisor/entities" },
    { label: "Team", icon: Users, to: "/app/supervisor/team" },
    { label: "Evidence explorer", icon: FileSearch, phase: "5" },
    { label: "Coverage gaps", icon: Radar, phase: "6" },
    { label: "Benchmarks", icon: ChartNoAxesCombined, phase: "6" },
    { label: "Review queue", icon: Inbox, phase: "7" },
    { label: "Reports", icon: FileText, phase: "10" },
    { label: "Assistant", icon: Bot, phase: "11" },
  ],
  admin: [
    { label: "Workspaces", icon: Users, to: "/app/admin" },
    { label: "Demo workspace", icon: FlaskConical, to: "/app/admin/demo" },
    { label: "Audit log", icon: ScrollText, to: "/app/admin/audit" },
  ],
};

const SIDEBAR_KEY = "cs-sidebar-collapsed";

function readCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === "1";
  } catch {
    return false;
  }
}

function NavList({ items, collapsed, onNavigate }: { items: NavItem[]; collapsed: boolean; onNavigate?: () => void }) {
  return (
    <ul className="m-0 list-none space-y-0.5 p-0">
      {items.map((item) => {
        const body = item.to ? (
          <NavLink to={item.to} end onClick={onNavigate} aria-label={collapsed ? item.label : undefined}
            className={({ isActive }) =>
              `relative flex min-h-10 items-center gap-3 rounded-lg px-3 text-[14.5px] transition-colors ${
                isActive ? "font-medium text-text" : "text-muted hover:bg-surface-2 hover:text-text"
              } ${collapsed ? "justify-center px-0" : ""}`}>
            {({ isActive }) => (
              <>
                {isActive && <motion.span layoutId="side-active" className="absolute inset-0 rounded-lg bg-surface-2" transition={{ type: "spring", duration: 0.35, bounce: 0.15 }} />}
                <item.icon size={18} strokeWidth={1.9} className="relative shrink-0" aria-hidden />
                {!collapsed && <span className="relative truncate">{item.label}</span>}
              </>
            )}
          </NavLink>
        ) : (
          <span aria-disabled="true" aria-label={`${item.label}, arrives in phase ${item.phase}`}
            className={`flex min-h-10 cursor-not-allowed items-center gap-3 rounded-lg px-3 text-[14.5px] text-faint ${collapsed ? "justify-center px-0" : ""}`}>
            <item.icon size={18} strokeWidth={1.9} className="shrink-0" aria-hidden />
            {!collapsed && (<><span className="flex-1 truncate">{item.label}</span><span className="text-[11.5px]">Phase {item.phase}</span></>)}
          </span>
        );
        return (
          <li key={item.label}>
            {collapsed ? <Tooltip label={item.to ? item.label : `${item.label}, phase ${item.phase}`}>{body}</Tooltip> : body}
          </li>
        );
      })}
    </ul>
  );
}

function UserMenu({ me, subtitle, onLogout }: { me: Me; subtitle: string; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  const initials = me.user.full_name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="menu" aria-label="Account menu"
        className="flex size-10 items-center justify-center rounded-full bg-accent text-[13.5px] font-semibold text-accent-ink">
        {initials}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div role="menu" initial={{ opacity: 0, scale: 0.97, y: -4 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97, y: -4 }}
            transition={{ duration: 0.16 }} className="glass absolute top-12 right-0 z-50 w-64 origin-top-right rounded-xl p-2 shadow-xl">
            <div className="px-3 py-2">
              <p className="truncate text-[14.5px] font-medium">{me.user.full_name}</p>
              <p className="truncate text-[12.5px] text-muted">{me.user.email}</p>
              <p className="mt-0.5 truncate text-[12.5px] text-muted">{subtitle}</p>
            </div>
            <div className="my-1 h-px bg-line" />
            <button type="button" role="menuitem" onClick={() => { setOpen(false); navigate("/app/account"); }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[14px] hover:bg-surface-2">
              <UserRound size={16} aria-hidden /> Account and security
            </button>
            <button type="button" role="menuitem" onClick={() => { setOpen(false); onLogout(); }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[14px] text-fault hover:bg-fault-soft">
              <LogOut size={16} aria-hidden /> Log out
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function AppShell({ me, workspace, title, children }: { me: Me; workspace: Workspace; title: string; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [drawer, setDrawer] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [commands, setCommands] = useState(false);
  const navigate = useNavigate();
  const logout = useLogout();
  const membership = workspace === "admin" ? undefined : me.memberships.find((m) => m.organisation.kind === workspace);
  const subtitle = workspace === "admin" ? "Platform administration" : membership?.organisation.name ?? "";
  const roleLabel = workspace === "admin" ? "Platform admin" : membership ? ROLE_LABEL[membership.role] : "";
  const items = NAV[workspace];

  const toggleCollapsed = useCallback(() => {
    setCollapsed((value) => {
      try { localStorage.setItem(SIDEBAR_KEY, value ? "0" : "1"); } catch { /* ignore */ }
      return !value;
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setCommands((v) => !v); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") { e.preventDefault(); toggleCollapsed(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [toggleCollapsed]);

  const commandList: Command[] = useMemo(() => [
    ...items.filter((i) => i.to).map((i) => ({ id: i.to!, label: i.label, group: "Go to", icon: i.icon, run: () => navigate(i.to!) })),
    { id: "account", label: "Account and security", group: "Go to", icon: UserRound, run: () => navigate("/app/account"), keywords: "password mfa sessions" },
    { id: "theme", label: "Switch light or dark theme", group: "Action", icon: Moon, run: () => switchThemeFrom(currentTheme() === "dark" ? "light" : "dark", innerWidth / 2, 40) },
    { id: "collapse", label: collapsed ? "Expand sidebar" : "Collapse sidebar", group: "Action", icon: PanelLeftClose, run: toggleCollapsed },
    { id: "logout", label: "Log out", group: "Action", icon: LogOut, run: () => setConfirmLogout(true) },
  ], [items, navigate, collapsed, toggleCollapsed]);

  const sidebar = (isCollapsed: boolean, onNavigate?: () => void) => (
    <div className="flex h-full flex-col gap-5 px-3 py-4">
      <div className={`flex items-center ${isCollapsed ? "flex-col gap-3" : "justify-between gap-2 px-1"}`}>
        {isCollapsed ? <SpectrumMark /> : <Logo to="/" />}
        {onNavigate === undefined && (
          <Tooltip label={`${isCollapsed ? "Expand" : "Collapse"} sidebar (Ctrl+B)`} side={isCollapsed ? "right" : "bottom"}>
            <button type="button" onClick={toggleCollapsed} aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="inline-flex size-9 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-text">
              {isCollapsed ? <PanelLeftOpen size={18} aria-hidden /> : <PanelLeftClose size={18} aria-hidden />}
            </button>
          </Tooltip>
        )}
      </div>
      {!isCollapsed && <p className="-mt-2 truncate px-2 text-[13px] text-muted" title={subtitle}>{subtitle}</p>}
      <nav aria-label="Workspace" className="-mx-1 flex-1 overflow-x-hidden overflow-y-auto px-1">
        <NavList items={items} collapsed={isCollapsed} onNavigate={onNavigate} />
      </nav>
      <div className="border-t border-line pt-3">
        <NavList items={[{ label: "Account and security", icon: UserRound, to: "/app/account" }]} collapsed={isCollapsed} onNavigate={onNavigate} />
        {isCollapsed ? (
          <Tooltip label="Log out">
            <button type="button" onClick={() => setConfirmLogout(true)} aria-label="Log out"
              className="mt-0.5 flex min-h-10 w-full items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-text">
              <LogOut size={18} aria-hidden />
            </button>
          </Tooltip>
        ) : (
          <button type="button" onClick={() => setConfirmLogout(true)}
            className="mt-0.5 flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-[14.5px] text-muted hover:bg-surface-2 hover:text-text">
            <LogOut size={18} aria-hidden /> Log out
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[var(--sidebar)_1fr] lg:transition-[grid-template-columns] lg:duration-300 lg:ease-out"
      style={{ "--sidebar": collapsed ? "76px" : "264px" } as React.CSSProperties}>
      <aside className="sticky top-0 hidden h-dvh overflow-hidden border-r border-line bg-surface lg:block">{sidebar(collapsed)}</aside>

      <AnimatePresence>
        {drawer && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <motion.button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/45" onClick={() => setDrawer(false)}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
            <motion.div role="dialog" aria-modal="true" aria-label="Menu"
              className="absolute inset-y-0 left-0 w-[290px] max-w-[85vw] border-r border-line bg-surface shadow-2xl"
              initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }}
              transition={{ type: "spring", duration: 0.4, bounce: 0 }}
              drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={{ left: 0.7, right: 0 }}
              onDragEnd={(_, info) => { if (info.offset.x < -80 || info.velocity.x < -500) setDrawer(false); }}>
              {sidebar(false, () => setDrawer(false))}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-bg/80 px-4 py-2.5 backdrop-blur-md sm:px-8">
          <div className="flex min-w-0 items-center gap-2">
            <button type="button" className="inline-flex size-10 items-center justify-center rounded-lg text-muted hover:bg-surface-2 lg:hidden"
              onClick={() => setDrawer(true)} aria-label="Open menu">
              <Menu size={20} aria-hidden />
            </button>
            <h1 className="truncate text-[18px] font-semibold">{title}</h1>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => setCommands(true)} aria-label="Search pages and actions"
              className="hidden min-h-10 items-center gap-2.5 rounded-lg border border-line bg-surface px-3 text-[14px] text-muted hover:border-muted hover:text-text md:inline-flex">
              <Search size={16} aria-hidden /> Search or jump to
              <kbd className="rounded border border-line px-1.5 text-[11.5px]">Ctrl K</kbd>
            </button>
            <button type="button" onClick={() => setCommands(true)} aria-label="Search pages and actions"
              className="inline-flex size-10 items-center justify-center rounded-lg text-muted hover:bg-surface-2 md:hidden">
              <Search size={18} aria-hidden />
            </button>
            <ThemeToggle />
            <UserMenu me={me} subtitle={`${roleLabel}, ${subtitle}`} onLogout={() => setConfirmLogout(true)} />
          </div>
        </header>
        {me.user.is_demo && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-surface-2/60 px-4 py-2.5 text-[13.5px] sm:px-8">
            <span className="flex items-center gap-2"><FlaskConical size={15} className="text-accent" aria-hidden /> You are in the read-only demo. Every record here is simulated.</span>
            <NavLink to="/signup" onClick={(e) => { e.preventDefault(); logout.mutateAsync().finally(() => navigate("/signup")); }} className="font-medium underline decoration-accent decoration-2 underline-offset-4">Create your own workspace</NavLink>
          </div>
        )}
        <motion.main key={title} className="px-4 py-8 sm:px-8 sm:py-10"
          initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: [0.2, 0.7, 0.1, 1] }}>
          {children}
        </motion.main>
      </div>

      <Dialog open={confirmLogout} onClose={() => setConfirmLogout(false)} title="Log out of CyberSPECTRA?">
        <p className="text-[15px] leading-relaxed text-muted">
          You will need your password{me.user.mfa_enabled ? " and your authenticator code" : ""} to come back. Other open tabs will be logged out too.
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmLogout(false)}>Stay logged in</Button>
          <Button loading={logout.isPending} onClick={() => logout.mutate()} className="!bg-fault !text-white hover:opacity-90">
            <LogOut size={16} aria-hidden /> Log out
          </Button>
        </div>
      </Dialog>
      <CommandMenu open={commands} onClose={() => setCommands(false)} commands={commandList} />
    </div>
  );
}
