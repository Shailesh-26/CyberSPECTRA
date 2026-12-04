import { CornerDownLeft, Search } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type Command = { id: string; label: string; group: string; icon: LucideIcon; run: () => void; keywords?: string };

/** Ctrl+K (Cmd+K on Mac): type to filter, arrows to move, Enter to run, Esc to close. */
export function CommandMenu({ open, onClose, commands }: { open: boolean; onClose: () => void; commands: Command[] }) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? commands.filter((c) => `${c.label} ${c.group} ${c.keywords ?? ""}`.toLowerCase().includes(q)) : commands;
  }, [commands, query]);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => input.current?.focus());
  }, [open]);

  const close = () => {
    setQuery("");
    setIndex(0);
    onClose();
  };
  const run = (command?: Command) => {
    if (!command) return;
    close();
    command.run();
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[75] flex items-start justify-center px-4 pt-[12vh]">
          <motion.button type="button" tabIndex={-1} aria-label="Close" className="absolute inset-0 bg-black/45" onClick={close}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} />
          <motion.div role="dialog" aria-modal="true" aria-label="Command menu"
            className="glass relative w-full max-w-[560px] overflow-hidden rounded-[18px] shadow-2xl"
            initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }}
            transition={{ type: "spring", duration: 0.28, bounce: 0.1 }}
            onKeyDown={(e) => {
              if (e.key === "Escape") close();
              if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => Math.min(results.length - 1, i + 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
              if (e.key === "Enter") { e.preventDefault(); run(results[index]); }
            }}>
            <div className="flex items-center gap-3 border-b border-line px-4">
              <Search size={18} className="text-muted" aria-hidden />
              <input ref={input} value={query} onChange={(e) => { setQuery(e.target.value); setIndex(0); }}
                placeholder="Search pages and actions" aria-label="Search pages and actions" maxLength={80}
                className="h-14 flex-1 bg-transparent text-[16px] outline-none placeholder:text-faint" />
              <kbd className="rounded border border-line px-1.5 py-0.5 text-[11.5px] text-muted">Esc</kbd>
            </div>
            <ul className="max-h-[50vh] list-none overflow-y-auto p-2" role="listbox">
              {results.length === 0 && <li className="px-3 py-6 text-center text-[14px] text-muted">Nothing matches &ldquo;{query}&rdquo;.</li>}
              {results.map((command, i) => (
                <li key={command.id} role="option" aria-selected={i === index}>
                  <button type="button" onMouseEnter={() => setIndex(i)} onClick={() => run(command)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[14.5px] ${i === index ? "bg-surface-2" : ""}`}>
                    <command.icon size={17} className="text-muted" aria-hidden />
                    <span className="flex-1">{command.label}</span>
                    <span className="text-[12.5px] text-faint">{command.group}</span>
                    {i === index && <CornerDownLeft size={14} className="text-muted" aria-hidden />}
                  </button>
                </li>
              ))}
            </ul>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
