import { Menu, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { Link } from "react-router";

import { buttonClass } from "../../lib/buttonClass";
import { homeFor } from "../../lib/roles";
import { useMe } from "../../lib/session";
import { Logo } from "../SpectrumMark";
import { ThemeToggle } from "../ThemeToggle";

const SECTIONS = [
  { id: "demo", label: "Live demo" },
  { id: "capabilities", label: "Capabilities" },
  { id: "how", label: "How it works" },
  { id: "modules", label: "Modules" },
  { id: "audience", label: "Who it is for" },
];

/** Highlights the section currently in view. */
function useActiveSection() {
  const [active, setActive] = useState<string>();
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "-40% 0px -50% 0px", threshold: [0, 0.25, 0.5] },
    );
    SECTIONS.forEach(({ id }) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    const onTop = () => window.scrollY < 200 && setActive(undefined);
    window.addEventListener("scroll", onTop, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onTop);
    };
  }, []);
  return active;
}

export function SiteHeader() {
  const { data: me } = useMe();
  const [scrolled, setScrolled] = useState(false);
  const [menu, setMenu] = useState(false);
  const active = useActiveSection();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menu]);

  const actions = me ? (
    <Link to={homeFor(me)} className={`press whitespace-nowrap ${buttonClass("primary")}`}>
      Open workspace
    </Link>
  ) : (
    <>
      <Link to="/login" className={`press whitespace-nowrap ${buttonClass("ghost")}`}>
        Log in
      </Link>
      <Link to="/signup" className={`press whitespace-nowrap ${buttonClass("primary")}`}>
        Create workspace
      </Link>
    </>
  );

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-5">
      <div
        className={`mx-auto flex max-w-[1200px] items-center justify-between gap-4 rounded-2xl px-4 transition-[padding,background-color,border-color,box-shadow] duration-300 sm:px-5 ${
          scrolled ? "glass py-2.5 shadow-lg shadow-black/5" : "border border-transparent py-4"
        }`}
      >
        <Logo />
        <nav aria-label="Sections" className="hidden items-center gap-1 lg:flex">
          {SECTIONS.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className={`relative rounded-lg px-3 py-2 text-[14.5px] transition-colors ${
                active === section.id ? "text-text" : "text-muted hover:text-text"
              }`}
            >
              {active === section.id && (
                <motion.span
                  layoutId="nav-active"
                  className="absolute inset-0 rounded-lg bg-surface-2"
                  transition={{ type: "spring", duration: 0.4, bounce: 0.15 }}
                />
              )}
              <span className="relative">{section.label}</span>
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-1.5">
          <ThemeToggle />
          <div className="hidden items-center gap-1.5 sm:flex">{actions}</div>
          <button
            type="button"
            className="inline-flex size-10 items-center justify-center rounded-lg text-muted hover:bg-surface-2 lg:hidden"
            onClick={() => setMenu((v) => !v)}
            aria-expanded={menu}
            aria-label={menu ? "Close menu" : "Open menu"}
          >
            {menu ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {menu && (
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -8 }}
            transition={{ type: "spring", duration: 0.32, bounce: 0.1 }}
            className="glass mx-auto mt-2 max-w-[1200px] origin-top rounded-2xl p-3 shadow-xl lg:hidden"
          >
            <nav aria-label="Sections" className="flex flex-col">
              {SECTIONS.map((section) => (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  onClick={() => setMenu(false)}
                  className="rounded-lg px-3 py-3 text-[16px] hover:bg-surface-2"
                >
                  {section.label}
                </a>
              ))}
            </nav>
            <div className="mt-2 flex gap-2 border-t border-line pt-3 sm:hidden">{actions}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
