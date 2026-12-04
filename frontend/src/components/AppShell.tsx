import {
  Bot,
  Boxes,
  Building2,
  ChartNoAxesCombined,
  FileSearch,
  FileText,
  Gauge,
  Inbox,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Radar,
  ScrollText,
  ShieldCheck,
  Upload,
  Users,
  Wallet,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { NavLink } from "react-router";

import type { Me } from "../lib/api";
import { ROLE_LABEL, type Workspace } from "../lib/roles";
import { useLogout } from "../lib/session";
import { Logo } from "./SpectrumMark";
import { ThemeToggle } from "./ThemeToggle";

type NavItem = { label: string; icon: LucideIcon; to?: string; phase?: string };

const NAV: Record<Workspace, NavItem[]> = {
  entity: [
    { label: "Overview", icon: LayoutDashboard, to: "/app/entity" },
    { label: "Submissions", icon: Upload, phase: "3" },
    { label: "Log Lens", icon: FileSearch, phase: "4" },
    { label: "Findings", icon: ListChecks, phase: "5" },
    { label: "Assets and coverage", icon: Boxes, phase: "6" },
    { label: "Risk", icon: Gauge, phase: "8" },
    { label: "Investment planner", icon: Wallet, phase: "9" },
    { label: "Compliance", icon: ShieldCheck, phase: "10" },
    { label: "Reports", icon: FileText, phase: "10" },
    { label: "Assistant", icon: Bot, phase: "11" },
  ],
  supervisor: [
    { label: "Overview", icon: LayoutDashboard, to: "/app/supervisor" },
    { label: "Entities", icon: Building2, phase: "1.2" },
    { label: "Evidence explorer", icon: FileSearch, phase: "5" },
    { label: "Coverage gaps", icon: Radar, phase: "6" },
    { label: "Benchmarks", icon: ChartNoAxesCombined, phase: "6" },
    { label: "Review queue", icon: Inbox, phase: "7" },
    { label: "Audit log", icon: ScrollText, phase: "7" },
    { label: "Reports", icon: FileText, phase: "10" },
    { label: "Assistant", icon: Bot, phase: "11" },
  ],
  admin: [
    { label: "Workspaces", icon: Users, to: "/app/admin" },
    { label: "Audit log", icon: ScrollText, to: "/app/admin/audit" },
  ],
};

function NavList({ workspace, onNavigate }: { workspace: Workspace; onNavigate?: () => void }) {
  return (
    <ul className="m-0 list-none space-y-0.5 p-0">
      {NAV[workspace].map((item) => (
        <li key={item.label}>
          {item.to ? (
            <NavLink
              to={item.to}
              end
              onClick={onNavigate}
              className={({ isActive }) =>
                `flex min-h-10 items-center gap-3 rounded-lg px-3 text-[14.5px] ${
                  isActive ? "bg-surface-2 font-medium text-text" : "text-muted hover:bg-surface-2 hover:text-text"
                }`
              }
            >
              <item.icon size={18} strokeWidth={1.9} aria-hidden />
              {item.label}
            </NavLink>
          ) : (
            <span
              className="flex min-h-10 cursor-not-allowed items-center gap-3 rounded-lg px-3 text-[14.5px] text-faint"
              aria-disabled="true"
              title={`Arrives in phase ${item.phase}`}
            >
              <item.icon size={18} strokeWidth={1.9} aria-hidden />
              <span className="flex-1">{item.label}</span>
              <span className="text-[11.5px]">Phase {item.phase}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

export function AppShell({
  me,
  workspace,
  title,
  children,
}: {
  me: Me;
  workspace: Workspace;
  title: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const logout = useLogout();
  const membership =
    workspace === "admin" ? undefined : me.memberships.find((m) => m.organisation.kind === workspace);
  const subtitle = workspace === "admin" ? "Platform administration" : membership?.organisation.name;

  const sidebar = (
    <div className="flex h-full flex-col gap-6 px-3 py-5">
      <div className="px-2">
        <Logo to="/" />
        <p className="mt-4 truncate text-[13px] text-muted" title={subtitle}>
          {subtitle}
        </p>
      </div>
      <nav aria-label="Workspace" className="flex-1 overflow-y-auto">
        <NavList workspace={workspace} onNavigate={() => setOpen(false)} />
      </nav>
      <div className="border-t border-line px-2 pt-4">
        <p className="truncate text-[14px] font-medium" title={me.user.full_name}>
          {me.user.full_name}
        </p>
        <p className="truncate text-[12.5px] text-muted">
          {workspace === "admin" ? "Platform admin" : membership ? ROLE_LABEL[membership.role] : ""}
        </p>
        <button
          type="button"
          onClick={() => logout.mutate()}
          disabled={logout.isPending}
          className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-lg px-2 text-[14px] text-muted hover:bg-surface-2 hover:text-text"
        >
          <LogOut size={16} aria-hidden />
          Log out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="sticky top-0 hidden h-dvh border-r border-line bg-surface lg:block">{sidebar}</aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
          />
          <div className="enter absolute inset-y-0 left-0 w-[280px] max-w-[85vw] border-r border-line bg-surface">
            {sidebar}
          </div>
        </div>
      )}

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-bg/90 px-4 py-3 backdrop-blur sm:px-8">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              className="inline-flex size-10 items-center justify-center rounded-lg text-muted hover:bg-surface-2 lg:hidden"
              onClick={() => setOpen((v) => !v)}
              aria-label={open ? "Close menu" : "Open menu"}
            >
              {open ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}
            </button>
            <h1 className="truncate text-[18px] font-semibold">{title}</h1>
          </div>
          <ThemeToggle />
        </header>
        <main className="enter px-4 py-8 sm:px-8 sm:py-10">{children}</main>
      </div>
    </div>
  );
}
