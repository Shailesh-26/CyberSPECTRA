import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { dismiss, useToasts, type Toast } from "../lib/toast";

const ICON = { ok: CircleCheck, fault: CircleAlert, info: Info };
const TONE = { ok: "bg-ok/12 text-ok", fault: "bg-fault-soft text-fault", info: "bg-surface-2 text-text" };
const BAR = { ok: "bg-ok", fault: "bg-fault", info: "bg-accent" };

/** One toast: counts down along its bottom edge, pauses while hovered or focused, swipes away to the right. */
function ToastItem({ t }: { t: Toast }) {
  const Icon = ICON[t.tone];
  const [paused, setPaused] = useState(false);
  const left = useRef(t.duration);
  const started = useRef(0);

  useEffect(() => {
    if (paused) return;
    started.current = Date.now();
    const timer = setTimeout(() => dismiss(t.id), left.current);
    return () => {
      clearTimeout(timer);
      left.current -= Date.now() - started.current;
    };
  }, [paused, t.id]);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.96, y: 16 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96, x: 40, transition: { duration: 0.2 } }}
      transition={{ type: "spring", duration: 0.4, bounce: 0.14 }}
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={{ left: 0.05, right: 0.7 }}
      onDragEnd={(_, info) => (info.offset.x > 90 || info.velocity.x > 500) && dismiss(t.id)}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="glass pointer-events-auto relative overflow-hidden rounded-[16px] shadow-2xl shadow-black/15"
      role={t.tone === "fault" ? "alert" : "status"}
    >
      <div className="flex items-start gap-3.5 px-4 py-3.5 pr-3">
        <span className={`flex size-9 shrink-0 items-center justify-center rounded-[10px] ${TONE[t.tone]}`}>
          <Icon size={19} aria-hidden />
        </span>
        <p className="flex-1 self-center text-[15px] leading-snug">{t.message}</p>
        {t.action && (
          <button type="button" className="self-center rounded-lg px-2.5 py-1.5 text-[14px] font-medium text-accent hover:bg-surface-2"
            onClick={() => { t.action!.run(); dismiss(t.id); }}>
            {t.action.label}
          </button>
        )}
        <button type="button" onClick={() => dismiss(t.id)} className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-faint hover:bg-surface-2 hover:text-text" aria-label="Dismiss">
          <X size={16} aria-hidden />
        </button>
      </div>
      <span
        className={`absolute bottom-0 left-0 h-[3px] w-full origin-left ${BAR[t.tone]} opacity-70`}
        style={{ animation: `toast-countdown ${t.duration}ms linear forwards`, animationPlayState: paused ? "paused" : "running" }}
        aria-hidden
      />
    </motion.div>
  );
}

export function Toaster() {
  const toasts = useToasts();
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-[80] flex w-[min(460px,calc(100vw-2rem))] flex-col gap-2.5" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((t) => <ToastItem key={t.id} t={t} />)}
      </AnimatePresence>
    </div>
  );
}
