import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/*
  Press and hold to confirm a destructive action: the fill grows while held, and letting go early cancels.
  Works with the mouse, touch, and the keyboard (hold Space or Enter). Inspired by HoldButton on reactbits.dev
  (MIT + Commons Clause), written here from scratch without the glow and wave, in this app's colours.
*/
export function HoldButton({ onConfirm, label = "Hold to remove", doneLabel = "Removing", holdMs = 1200, disabled = false }: {
  onConfirm: () => void;
  label?: string;
  doneLabel?: string;
  holdMs?: number;
  disabled?: boolean;
}) {
  const [progress, setProgress] = useState(0);
  const [done, setDone] = useState(false);
  const raf = useRef(0);
  const start = useRef(0);

  const stop = () => {
    cancelAnimationFrame(raf.current);
    if (!done) setProgress(0);
  };
  const begin = () => {
    if (disabled || done) return;
    start.current = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start.current) / holdMs);
      setProgress(p);
      if (p >= 1) {
        setDone(true);
        onConfirm();
        return;
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  return (
    <button
      type="button"
      disabled={disabled || done}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); begin(); }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); begin(); } }}
      onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") stop(); }}
      onClick={(e) => e.preventDefault()}
      aria-label={`${label}: press and hold`}
      className="relative inline-flex h-10 items-center gap-2 overflow-hidden rounded-[12px] border border-line bg-surface px-4 text-[14px] font-medium text-fault select-none transition-transform active:scale-[0.97] disabled:opacity-70"
    >
      <span className="absolute inset-y-0 left-0 bg-fault-soft" style={{ width: `${progress * 100}%` }} aria-hidden />
      <span className="relative inline-flex items-center gap-2"><Trash2 size={15} aria-hidden /> {done ? doneLabel : progress > 0 ? "Keep holding" : label}</span>
    </button>
  );
}
