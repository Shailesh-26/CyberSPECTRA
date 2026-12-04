import type { ReactNode } from "react";

import { Logo } from "../components/SpectrumMark";
import { ThemeToggle } from "../components/ThemeToggle";
import { CAPABILITIES, bandColor } from "../lib/capabilities";

// Form on the left; on wide screens the spectrum runs down the right edge.
export function AuthLayout({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)]">
      <div className="flex flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <Logo />
          <ThemeToggle />
        </div>
        <main className="enter flex w-full max-w-[440px] flex-1 flex-col justify-center py-12 lg:ml-[8%]">
          <h1 className="text-[28px] leading-tight font-semibold" style={{ fontStretch: "118%" }}>
            {title}
          </h1>
          <div className="mt-2 text-[15px] leading-relaxed text-muted">{intro}</div>
          <div className="mt-8">{children}</div>
        </main>
      </div>
      <aside className="relative hidden overflow-hidden lg:block" aria-hidden>
        <div className="spectrum-reveal absolute inset-0 grid grid-rows-8">
          {CAPABILITIES.map((capability, index) => (
            <div key={capability.key} className="flex items-end px-10 pb-3" style={{ background: bandColor(index) }}>
              <span className={`text-[13px] font-medium ${index < 4 ? "text-white/85" : "text-black/70"}`}>
                {capability.label}
              </span>
            </div>
          ))}
        </div>
        <span className="absorption-line absolute inset-x-0 top-[31.5%] h-[5px]" />
      </aside>
    </div>
  );
}
