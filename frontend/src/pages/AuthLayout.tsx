import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";

import { SignalField } from "../components/SignalField";
import { Logo } from "../components/SpectrumMark";
import { ThemeToggle } from "../components/ThemeToggle";
import { CAPABILITIES } from "../lib/capabilities";

function CapabilityTicker() {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setIndex((i) => (i + 1) % CAPABILITIES.length), 3200);
    return () => clearInterval(timer);
  }, []);
  const item = CAPABILITIES[index];
  return (
    <div className="max-w-[46ch]">
      <p className="text-[13px] text-muted">CyberSPECTRA checks</p>
      <AnimatePresence mode="wait">
        <motion.div
          key={item.key}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.3, ease: "easeOut" }}
        >
          <p className="mt-2 text-[22px] font-semibold" style={{ fontStretch: "115%" }}>
            {item.label}
          </p>
          <p className="mt-2 text-[16px] leading-relaxed text-muted">{item.checks}</p>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/** Full-screen interactive signal field, with the form on a glass panel floating over it. */
export function AuthLayout({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <div className="relative isolate min-h-dvh overflow-hidden">
      <div className="absolute inset-0 -z-10">
        <SignalField />
      </div>
      <div className="mx-auto flex min-h-dvh max-w-[1200px] flex-col px-4 py-5 sm:px-8">
        <div className="flex items-center justify-between">
          <Logo />
          <ThemeToggle />
        </div>
        <div className="grid flex-1 items-center gap-12 py-10 lg:grid-cols-[480px_1fr] lg:gap-20">
          <main className="glass enter rounded-[24px] p-6 shadow-2xl shadow-black/10 sm:p-9">
            <h1 className="text-[28px] leading-tight font-semibold" style={{ fontStretch: "118%" }}>
              {title}
            </h1>
            {intro && <div className="mt-2 text-[15px] leading-relaxed text-muted">{intro}</div>}
            <div className="mt-7">{children}</div>
          </main>
          <aside className="hidden lg:block" aria-hidden>
            <p className="display-wide max-w-[14ch] text-[clamp(2rem,3.6vw,3.2rem)] leading-[1.05]">
              Every finding traces back to evidence.
            </p>
            <div className="mt-10">
              <CapabilityTicker />
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
