import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";

import { CAPABILITIES, bandColor } from "../lib/capabilities";

// Bands with a gap in the example assessment (index into CAPABILITIES) and where the line sits inside the band.
const GAPS: Record<number, number> = { 1: 0.45, 2: 0.7 };

export function HeroSpectrum() {
  const [selected, setSelected] = useState(1);
  const capability = CAPABILITIES[selected];
  const hasGap = selected in GAPS;

  return (
    <section aria-labelledby="spectrum-title" className="mt-14 sm:mt-20">
      <h2 id="spectrum-title" className="sr-only">
        The eight capabilities CyberSPECTRA assesses
      </h2>
      <div className="spectrum-reveal flex h-36 items-end gap-0 sm:h-44" role="group" aria-label="Capability bands">
        {CAPABILITIES.map((item, index) => {
          const active = index === selected;
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={active}
              aria-label={`${item.label}${index in GAPS ? ", gap found in the example" : ""}`}
              onMouseEnter={() => setSelected(index)}
              onFocus={() => setSelected(index)}
              onClick={() => setSelected(index)}
              className={`relative h-full flex-1 origin-bottom overflow-hidden first:rounded-l-[12px] last:rounded-r-[12px] transition-transform duration-300 ease-out focus-visible:z-10 ${
                active ? "z-[1] scale-y-[1.08]" : "scale-y-100"
              }`}
              style={{ background: bandColor(index) }}
            >
              {index in GAPS && (
                <span
                  className="absorption-line absolute inset-y-0 w-[5px]"
                  style={{ left: `${GAPS[index] * 100}%`, animationDelay: `${950 + index * 140}ms` }}
                  aria-hidden
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-3 hidden grid-cols-8 gap-x-2 text-[12.5px] leading-snug sm:grid">
        {CAPABILITIES.map((item, index) => (
          <span key={item.key} className={index === selected ? "font-medium text-text" : "text-muted"}>
            {item.label}
          </span>
        ))}
      </div>

      <div className="mt-6 min-h-[132px] border-t border-line pt-5" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={capability.key}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="grid gap-4 sm:grid-cols-[220px_1fr_1fr] sm:gap-8"
          >
            <div>
              <p className="text-[18px] font-semibold" style={{ fontStretch: "112%" }}>
                {capability.label}
              </p>
              {hasGap && (
                <p className="mt-2 inline-flex items-center gap-2 text-[13px] text-muted">
                  <span className="inline-block h-3.5 w-1 rounded-sm bg-signal" aria-hidden />
                  Gap found in this example
                </p>
              )}
            </div>
            <div>
              <p className="text-[13px] text-muted">What it checks</p>
              <p className="mt-1 text-[15px] leading-relaxed">{capability.checks}</p>
            </div>
            <div>
              <p className="text-[13px] text-muted">Example signal</p>
              <p className="mt-1 text-[15px] leading-relaxed">{capability.example}</p>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}
