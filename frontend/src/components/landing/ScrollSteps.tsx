import { motion, useMotionValueEvent, useScroll, useSpring } from "motion/react";
import { useRef, useState } from "react";

const STEPS = [
  { title: "Submit records", text: "An organisation uploads its SOC alert, case and escalation exports. Any common format is read and mapped." },
  { title: "Detect gaps", text: "Rules, statistics and machine learning look for execution gaps and for evidence that should exist but does not." },
  { title: "Confirm findings", text: "An examiner reviews each finding with its evidence and an innocent explanation, then confirms or rejects it." },
  { title: "Quantify and decide", text: "Confirmed weaknesses feed a FAIR risk model. Monte Carlo simulation gives a rupee range and the best fixes for a budget." },
];

/** The line fills as you scroll through the section; each step lights up as the line reaches it. */
export function ScrollSteps() {
  const ref = useRef<HTMLOListElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 85%", "end 45%"] });
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 24 });
  const [reached, setReached] = useState(0);
  useMotionValueEvent(scrollYProgress, "change", (v) => setReached(Math.min(STEPS.length, Math.floor(v * STEPS.length + 0.35))));

  return (
    <ol ref={ref} className="relative mt-14 grid list-none gap-10 p-0 md:grid-cols-4 md:gap-8">
      <div className="absolute top-0 left-0 hidden h-[2px] w-full bg-line md:block" aria-hidden />
      <motion.div className="absolute top-0 left-0 hidden h-[2px] w-full origin-left bg-accent md:block" style={{ scaleX: progress }} aria-hidden />
      {STEPS.map((step, index) => {
        const on = index < reached;
        return (
          <li key={step.title} className="relative md:pt-9">
            <span
              className={`absolute -top-[7px] left-0 hidden size-4 rounded-full border-2 transition-colors duration-300 md:block ${
                on ? "border-accent bg-accent" : "border-line bg-bg"
              }`}
              aria-hidden
            />
            <p className={`text-[13px] transition-colors duration-300 ${on ? "text-accent" : "text-faint"}`}>Step {index + 1}</p>
            <p className="mt-1 text-[19px] font-semibold">{step.title}</p>
            <p className="mt-2 text-[15px] leading-relaxed text-muted">{step.text}</p>
          </li>
        );
      })}
    </ol>
  );
}
