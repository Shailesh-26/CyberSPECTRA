import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

// What CyberSPECTRA does, one claim at a time. Each line names a real capability of the product.
const HEADLINES = [
  "See where security operations fall short, and what it could cost.",
  "Find the escalations that never happened.",
  "Spot the log sources that stopped sending.",
  "Catch backlogs closed in minutes with one copied note.",
  "Turn confirmed gaps into a rupee range, not a guess.",
  "Spend the security budget where it removes the most risk.",
  "Rank supervised entities by evidence, not self-assessment.",
  "Check your own SOC before your supervisor does.",
];

const HOLD_MS = 4600;

/**
 * The hero headline: each sentence arrives word by word (blur and lift), stays, then gives way to the next.
 * Pauses while hovered or focused and when the tab is hidden. Screen readers get one stable sentence.
 * The segments below are clickable to jump to a line; the active one fills while it is shown.
 */
export function RotatingHeadline() {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(() => {
    if (paused || hidden) return;
    const timer = setTimeout(() => setIndex((i) => (i + 1) % HEADLINES.length), HOLD_MS);
    return () => clearTimeout(timer);
  }, [index, paused, hidden]);

  const words = HEADLINES[index].split(" ");
  const running = !paused && !hidden;

  return (
    <div onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <h1 className="display-wide grid text-balance text-[clamp(2.2rem,4.6vw,3.75rem)] leading-[1.03]">
        <span className="sr-only">{HEADLINES[0]}</span>
        {/* Every line sits invisibly in the same grid cell, so the heading is as tall as the longest one and nothing below jumps. */}
        {HEADLINES.map((line) => (
          <span key={line} aria-hidden className="invisible [grid-area:1/1]">{line}</span>
        ))}
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={index} aria-hidden className="block [grid-area:1/1]" exit={reduced ? { opacity: 0 } : { opacity: 0, y: -14, filter: "blur(6px)" }} transition={{ duration: 0.32, ease: [0.4, 0, 1, 1] }}>
            {words.map((word, i) => (
              <motion.span
                key={`${word}-${i}`}
                className="inline-block whitespace-pre"
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 18, filter: "blur(8px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                transition={{ duration: 0.55, delay: reduced ? 0 : i * 0.05, ease: [0.2, 0.7, 0.1, 1] }}
              >
                {word}{i < words.length - 1 ? " " : ""}
              </motion.span>
            ))}
          </motion.span>
        </AnimatePresence>
      </h1>
      <div className="mt-6 flex max-w-[420px] gap-1.5" role="tablist" aria-label="Headlines">
        {HEADLINES.map((line, i) => (
          <button
            key={line}
            type="button"
            role="tab"
            aria-selected={i === index}
            aria-label={`Show headline ${i + 1}: ${line}`}
            onClick={() => setIndex(i)}
            className="group relative h-6 flex-1"
          >
            <span className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 overflow-hidden rounded-full bg-line transition-[height] group-hover:h-[5px]">
              {i < index && <span className="absolute inset-0 bg-muted/50" />}
              {i === index && (
                <motion.span
                  key={`${index}-${running}`}
                  className="absolute inset-0 origin-left bg-accent"
                  initial={{ scaleX: running ? 0 : 1 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: running ? HOLD_MS / 1000 : 0, ease: "linear" }}
                />
              )}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
