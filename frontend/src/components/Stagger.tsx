import { motion } from "motion/react";
import { Children, type ReactNode } from "react";

/** Children arrive one after another (lift and fade), once, when the group mounts. */
export function Stagger({ children, className = "", delay = 0.05, start = 0.08 }: { children: ReactNode; className?: string; delay?: number; start?: number }) {
  return (
    <div className={className}>
      {Children.toArray(children).filter(Boolean).map((child, i) => (
        <motion.div key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: start + i * delay, ease: [0.2, 0.7, 0.1, 1] }}>
          {child}
        </motion.div>
      ))}
    </div>
  );
}
