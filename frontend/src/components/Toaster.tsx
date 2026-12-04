import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { dismiss, useToasts } from "../lib/toast";

const ICON = { ok: CircleCheck, fault: CircleAlert, info: Info };
const TONE = { ok: "text-ok", fault: "text-fault", info: "text-muted" };

export function Toaster() {
  const toasts = useToasts();
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-[80] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const Icon = ICON[t.tone];
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, scale: 0.97, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, x: 24 }}
              transition={{ type: "spring", duration: 0.35, bounce: 0.1 }}
              className="glass pointer-events-auto flex items-start gap-3 rounded-xl px-4 py-3 shadow-xl"
              role="status"
            >
              <Icon size={18} className={`mt-px shrink-0 ${TONE[t.tone]}`} aria-hidden />
              <p className="flex-1 text-[14px] leading-snug">{t.message}</p>
              {t.action && (
                <button
                  type="button"
                  className="text-[14px] font-medium text-accent hover:underline"
                  onClick={() => {
                    t.action!.run();
                    dismiss(t.id);
                  }}
                >
                  {t.action.label}
                </button>
              )}
              <button type="button" onClick={() => dismiss(t.id)} className="text-faint hover:text-text" aria-label="Dismiss">
                <X size={16} aria-hidden />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
