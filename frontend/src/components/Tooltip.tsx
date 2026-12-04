import { useRef, useState, type ReactNode } from "react";

// Only the first tooltip waits. Once one has been shown, the next ones appear at once (for a short while).
let lastHiddenAt = 0;

export function Tooltip({ label, children, side = "right" }: { label: string; children: ReactNode; side?: "right" | "bottom" }) {
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const show = () => {
    const warm = Date.now() - lastHiddenAt < 600;
    window.clearTimeout(timer.current);
    if (warm) setOpen(true);
    else timer.current = window.setTimeout(() => setOpen(true), 450);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    if (open) lastHiddenAt = Date.now();
    setOpen(false);
  };

  return (
    <span className="relative block" onPointerEnter={show} onPointerLeave={hide} onFocus={show} onBlur={hide}>
      {children}
      {open && (
        <span
          role="tooltip"
          className={`pointer-events-none absolute z-50 rounded-md bg-text px-2 py-1 text-[12.5px] whitespace-nowrap text-bg shadow-lg ${
            side === "right" ? "top-1/2 left-full ml-2 -translate-y-1/2" : "top-full left-1/2 mt-2 -translate-x-1/2"
          }`}
        >
          {label}
        </span>
      )}
    </span>
  );
}
