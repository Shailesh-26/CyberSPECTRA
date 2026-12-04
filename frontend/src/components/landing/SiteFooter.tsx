import { ArrowUp } from "lucide-react";
import { Link } from "react-router";

import { CAPABILITIES, bandColor } from "../../lib/capabilities";
import { Logo } from "../SpectrumMark";
import { ThemeToggle } from "../ThemeToggle";

const COLUMNS = [
  {
    title: "Product",
    links: [
      { label: "Capabilities", href: "#capabilities" },
      { label: "How it works", href: "#how" },
      { label: "Modules", href: "#modules" },
      { label: "Who it is for", href: "#audience" },
    ],
  },
  {
    title: "Account",
    links: [
      { label: "Create a workspace", to: "/signup" },
      { label: "Log in", to: "/login" },
      { label: "Reset your password", to: "/forgot-password" },
      { label: "System status", to: "/system" },
    ],
  },
  {
    title: "Project",
    links: [
      { label: "SIH 2026 problem 26157", href: "https://www.sih.gov.in/" },
      { label: "SIH 2026 problem 26105", href: "https://www.sih.gov.in/" },
      { label: "Source code on GitHub", href: "https://github.com/Shailesh-26/CyberSPECTRA" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="relative mt-8 border-t border-line">
      {/* The spectrum as a thin rule along the top of the footer. */}
      <div className="absolute inset-x-0 -top-px grid h-[3px] grid-cols-8" aria-hidden>
        {CAPABILITIES.map((c, i) => (
          <span key={c.key} style={{ background: bandColor(i) }} />
        ))}
      </div>
      <div className="mx-auto grid max-w-[1200px] gap-12 px-5 py-14 sm:px-8 lg:grid-cols-[1.3fr_2fr]">
        <div className="max-w-[40ch]">
          <Logo />
          <p className="mt-4 text-[14.5px] leading-relaxed text-muted">
            Supervisory Platform for Evidence-based Cyber Threat and Risk Analytics. A B.Tech major project by Sri
            Shaileswara Rao Sulakay, Rachana Reddy Kancharla and Kavya Buri, guided by Dr. Jhum Swain.
          </p>
        </div>
        <div className="grid gap-8 sm:grid-cols-3">
          {COLUMNS.map((column) => (
            <div key={column.title}>
              <h2 className="text-[13.5px] font-semibold">{column.title}</h2>
              <ul className="mt-3 space-y-2.5 text-[14.5px]">
                {column.links.map((link) => (
                  <li key={link.label}>
                    {"to" in link ? (
                      <Link to={link.to!} className="text-muted transition-colors hover:text-text">
                        {link.label}
                      </Link>
                    ) : link.href!.startsWith("#") ? (
                      <a href={link.href} className="text-muted transition-colors hover:text-text">
                        {link.label}
                      </a>
                    ) : (
                      <a href={link.href} target="_blank" rel="noreferrer noopener" className="text-muted transition-colors hover:text-text">
                        {link.label}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-5 py-5 text-[13px] text-muted sm:px-8">
          <p>&copy; 2026 CyberSPECTRA team. Version 0.2.1.</p>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <a
              href="#top"
              className="press inline-flex min-h-10 items-center gap-2 rounded-lg px-3 hover:bg-surface-2 hover:text-text"
            >
              <ArrowUp size={16} aria-hidden />
              Back to top
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
