import { motion, useReducedMotion } from "motion/react";

/*
  A number whose digits roll to their new value, like an odometer. Inspired by the Counter component on
  reactbits.dev (MIT + Commons Clause), written here from scratch for this design: no gradients, Indian digit
  grouping, and a plain number for screen readers and reduced-motion users.
*/
const nf = new Intl.NumberFormat("en-IN");

function Digit({ value, height }: { value: number; height: number }) {
  return (
    <span className="relative inline-block overflow-hidden" style={{ height, width: "0.62em" }} aria-hidden>
      <motion.span className="absolute inset-x-0 top-0 flex flex-col items-center" animate={{ y: -value * height }}
        transition={{ type: "spring", stiffness: 140, damping: 20, mass: 0.8 }}>
        {Array.from({ length: 10 }, (_, i) => <span key={i} className="block text-center" style={{ height, lineHeight: `${height}px` }}>{i}</span>)}
      </motion.span>
    </span>
  );
}

export function RollingNumber({ value, height = 28, className = "" }: { value: number; height?: number; className?: string }) {
  const reduced = useReducedMotion();
  const text = nf.format(Math.max(0, Math.round(value)));
  if (reduced) return <span className={className}>{text}</span>;
  // Keyed from the right, so the units digit stays the same element when the number grows a digit.
  const chars = text.split("");
  return (
    <span className={`inline-flex items-start ${className}`} style={{ height }}>
      <span className="sr-only">{text}</span>
      {chars.map((ch, i) => {
        const fromRight = chars.length - i;
        return /\d/.test(ch)
          ? <Digit key={`d${fromRight}`} value={Number(ch)} height={height} />
          : <span key={`s${fromRight}`} aria-hidden className="inline-block" style={{ height, lineHeight: `${height}px` }}>{ch}</span>;
      })}
    </span>
  );
}
