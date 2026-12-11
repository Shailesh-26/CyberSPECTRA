import { Check, ChevronDown, CircleAlert, Eye, EyeOff, LoaderCircle, Search, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ClipboardEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { buttonClass, type ButtonVariant } from "../lib/buttonClass";
import { passwordScore } from "../lib/password";

const EASE = [0.2, 0.7, 0.1, 1] as const;

/* ------------------------------------------------------------------ Button */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  loading?: boolean;
  /** Shows a tick in place of the label for a moment after a successful action. */
  success?: boolean;
};

export function Button({ variant = "primary", loading = false, success = false, disabled, children, className = "", ...rest }: ButtonProps) {
  return (
    <button {...rest} disabled={disabled || loading || success} aria-busy={loading || undefined} className={`${buttonClass(variant)} relative ${className}`}>
      <span className={`inline-flex items-center gap-2 transition-opacity duration-150 ${loading || success ? "opacity-0" : "opacity-100"}`}>{children}</span>
      <AnimatePresence>
        {(loading || success) && (
          <motion.span
            key={success ? "ok" : "busy"}
            className="absolute inset-0 flex items-center justify-center"
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: EASE }}
          >
            {success ? <Check size={18} strokeWidth={2.6} aria-label="Done" /> : <LoaderCircle size={17} className="animate-spin" aria-label="Working" />}
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
}

/* ------------------------------------------------------------------ Field parts */

function FieldMessage({ id, error, hint }: { id: string; error?: string; hint?: ReactNode }) {
  return (
    <AnimatePresence initial={false} mode="wait">
      {error ? (
        <motion.p
          key={`e-${error}`}
          id={`${id}-error`}
          role="alert"
          className="flex items-start gap-1.5 overflow-hidden text-[13.5px] text-fault"
          initial={{ opacity: 0, height: 0, marginTop: 0 }}
          animate={{ opacity: 1, height: "auto", marginTop: 7 }}
          exit={{ opacity: 0, height: 0, marginTop: 0 }}
          transition={{ duration: 0.2, ease: EASE }}
        >
          <CircleAlert size={15} className="mt-px shrink-0" aria-hidden />
          {error}
        </motion.p>
      ) : hint ? (
        <motion.p key="hint" id={`${id}-hint`} className="mt-[7px] text-[13px] leading-snug text-muted" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          {hint}
        </motion.p>
      ) : null}
    </AnimatePresence>
  );
}

const shellClass = (error?: boolean) =>
  `field-shell group relative flex items-center rounded-[11px] border bg-surface transition-[border-color,box-shadow,background-color] duration-200 ${
    error ? "border-fault field-shell-error" : "border-line hover:border-muted/60"
  }`;

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: ReactNode;
  error?: string;
  /** Changing this number replays the shake animation (wrong password). */
  shakeKey?: number;
  /** Red border without a message (the message is shown elsewhere). */
  invalid?: boolean;
  icon?: LucideIcon;
  /** Shows a tick at the end of the field. */
  valid?: boolean;
};

export function TextField({ label, hint, error, shakeKey, invalid, icon: Icon, valid, className = "", maxLength, value, ...rest }: FieldProps) {
  const id = useId();
  const length = typeof value === "string" ? value.length : 0;
  const nearLimit = maxLength && length > maxLength * 0.8;
  return (
    <div className={className}>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[14px] font-medium">{label}</label>
        {nearLimit ? <span className="text-[12px] text-faint">{length} / {maxLength}</span> : null}
      </div>
      <div key={shakeKey} className={`${shellClass(Boolean(error || invalid))} ${shakeKey ? "shake" : ""}`}>
        {Icon && <Icon size={17} strokeWidth={1.9} className="pointer-events-none absolute left-3.5 text-faint transition-colors group-focus-within:text-accent" aria-hidden />}
        <input
          id={id}
          value={value}
          maxLength={maxLength}
          {...rest}
          aria-invalid={error || invalid ? true : undefined}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
          className={`h-[46px] w-full min-w-0 rounded-[11px] bg-transparent text-[15px] text-text outline-none placeholder:text-faint ${Icon ? "pl-10" : "pl-3.5"} ${valid ? "pr-10" : "pr-3.5"}`}
        />
        <AnimatePresence>
          {valid && !error && (
            <motion.span className="pointer-events-none absolute right-3.5 text-ok" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }} transition={{ type: "spring", duration: 0.35, bounce: 0.4 }}>
              <Check size={17} strokeWidth={2.6} aria-hidden />
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      <FieldMessage id={id} error={error} hint={hint} />
    </div>
  );
}

export function PasswordField({ label, hint, error, shakeKey, invalid, icon: Icon, className = "", children, ...rest }: FieldProps & { children?: ReactNode }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const [caps, setCaps] = useState(false);
  const checkCaps = (event: KeyboardEvent<HTMLInputElement>) => setCaps(event.getModifierState?.("CapsLock") ?? false);
  return (
    <div className={className}>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[14px] font-medium">{label}</label>
        <AnimatePresence>
          {caps && (
            <motion.span className="text-[12.5px] font-medium text-fault" initial={{ opacity: 0, x: 6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
              Caps Lock is on
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      <div key={shakeKey} className={`${shellClass(Boolean(error || invalid))} ${shakeKey ? "shake" : ""}`}>
        {Icon && <Icon size={17} strokeWidth={1.9} className="pointer-events-none absolute left-3.5 text-faint transition-colors group-focus-within:text-accent" aria-hidden />}
        <input
          id={id}
          type={visible ? "text" : "password"}
          {...rest}
          onKeyDown={(e) => { checkCaps(e); rest.onKeyDown?.(e); }}
          onKeyUp={checkCaps}
          onBlur={(e) => { setCaps(false); rest.onBlur?.(e); }}
          aria-invalid={error || invalid ? true : undefined}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
          className={`h-[46px] w-full min-w-0 rounded-[11px] bg-transparent pr-12 text-[15px] text-text outline-none placeholder:text-faint ${Icon ? "pl-10" : "pl-3.5"}`}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="absolute inset-y-1 right-1 flex w-10 items-center justify-center rounded-[8px] text-muted hover:bg-surface-2 hover:text-text"
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={visible ? "hide" : "show"} initial={{ opacity: 0, rotate: -30 }} animate={{ opacity: 1, rotate: 0 }} exit={{ opacity: 0, rotate: 30 }} transition={{ duration: 0.14 }}>
              {visible ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
            </motion.span>
          </AnimatePresence>
        </button>
      </div>
      {children}
      <FieldMessage id={id} error={error} hint={hint} />
    </div>
  );
}

/* ------------------------------------------------------------------ Password strength */

export function PasswordStrength({ password, email }: { password: string; email?: string }) {
  const { score, label, checks } = passwordScore(password, email);
  if (!password) return null;
  return (
    <motion.div className="mt-2.5" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} transition={{ duration: 0.22, ease: EASE }}>
      <div className="flex items-center gap-3">
        <div className="grid flex-1 grid-cols-4 gap-1.5" aria-hidden>
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-1.5 overflow-hidden rounded-full bg-surface-2">
              <motion.div
                className={`h-full rounded-full ${score <= 1 ? "bg-fault" : "bg-accent"}`}
                initial={false}
                animate={{ scaleX: score >= i ? 1 : 0 }}
                style={{ originX: 0 }}
                transition={{ duration: 0.3, ease: EASE, delay: (i - 1) * 0.04 }}
              />
            </div>
          ))}
        </div>
        <span className={`w-[78px] text-right text-[12.5px] font-medium ${score <= 1 ? "text-fault" : "text-text"}`} aria-live="polite">{label}</span>
      </div>
      <ul className="mt-2.5 grid gap-1">
        {checks.map((c) => (
          <li key={c.label} className={`flex items-center gap-2 text-[12.5px] transition-colors ${c.ok ? "text-text" : "text-muted"}`}>
            <span className={`flex size-4 items-center justify-center rounded-full border transition-colors ${c.ok ? "border-accent bg-accent text-accent-ink" : "border-line"}`}>
              <AnimatePresence>{c.ok && <motion.span initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }}><Check size={10} strokeWidth={3.4} aria-hidden /></motion.span>}</AnimatePresence>
            </span>
            {c.label}
          </li>
        ))}
      </ul>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ Select (custom listbox) */

export type SelectOption = { value: string; label: string; description?: string; icon?: LucideIcon };

/**
 * A dropdown that looks and moves like the rest of the app, with full keyboard support:
 * Arrow keys, Home, End, typing to jump, Enter to choose, Esc to close. Filter box when there are many options.
 */
export function SelectField({
  label,
  options,
  error,
  value,
  onChange,
  placeholder,
  hint,
  searchable,
  className = "",
  compact = false,
}: {
  label: string;
  options: SelectOption[];
  error?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  hint?: ReactNode;
  searchable?: boolean;
  className?: string;
  /** Smaller trigger, for filter bars. */
  compact?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [query, setQuery] = useState("");
  const [up, setUp] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const withSearch = searchable ?? options.length > 7;

  const shown = useMemo(
    () => (query ? options.filter((o) => `${o.label} ${o.description ?? ""}`.toLowerCase().includes(query.toLowerCase())) : options),
    [options, query],
  );
  const selected = options.find((o) => o.value === value);

  const close = useCallback((refocus = true) => {
    setOpen(false);
    setQuery("");
    if (refocus) trigger.current?.focus();
  }, []);

  const openList = () => {
    const rect = trigger.current?.getBoundingClientRect();
    if (rect) setUp(window.innerHeight - rect.bottom < 300 && rect.top > 300);
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => root.current && !root.current.contains(e.target as Node) && close(false);
    document.addEventListener("pointerdown", onDown);
    requestAnimationFrame(() => (withSearch ? search.current : list.current)?.focus());
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, close, withSearch]);

  useLayoutEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const choose = (option?: SelectOption) => {
    if (!option) return;
    onChange(option.value);
    close();
  };

  const onListKey = (e: KeyboardEvent) => {
    const last = shown.length - 1;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(last, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === "Home") { e.preventDefault(); setActive(0); }
    else if (e.key === "End") { e.preventDefault(); setActive(last); }
    else if (e.key === "Enter" || (e.key === " " && !withSearch)) { e.preventDefault(); choose(shown[active]); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Tab") close(false);
    else if (!withSearch && e.key.length === 1) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 600 ? typed.current.text : "") + e.key.toLowerCase(), at: now };
      const hit = shown.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.text));
      if (hit >= 0) setActive(hit);
    }
  };

  const SelectedIcon = selected?.icon;
  return (
    <div ref={root} className={`relative ${className}`}>
      {!compact && <span id={`${id}-label`} className="mb-1.5 block text-[14px] font-medium">{label}</span>}
      <button
        ref={trigger}
        type="button"
        id={id}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-labelledby={compact ? undefined : `${id}-label ${id}`}
        aria-label={compact ? `${label}: ${selected?.label ?? placeholder}` : undefined}
        aria-invalid={error ? true : undefined}
        onClick={() => (open ? close() : openList())}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); openList(); }
        }}
        className={`${shellClass(Boolean(error))} w-full gap-2.5 text-left ${compact ? "h-10 px-3 text-[14px]" : "h-[46px] px-3.5 text-[15px]"} ${open ? "field-shell-open" : ""}`}
      >
        {SelectedIcon && <SelectedIcon size={17} strokeWidth={1.9} className="shrink-0 text-accent" aria-hidden />}
        <span className={`flex-1 truncate ${selected ? "text-text" : "text-faint"}`}>{compact && !selected ? label : selected?.label ?? placeholder}</span>
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.2, ease: EASE }} className="text-muted">
          <ChevronDown size={17} aria-hidden />
        </motion.span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            className={`absolute right-0 left-0 z-50 overflow-hidden rounded-[14px] border border-line bg-surface shadow-2xl shadow-black/15 ${up ? "bottom-full mb-2 origin-bottom" : "top-full mt-2 origin-top"} ${compact ? "min-w-[220px]" : ""}`}
            initial={{ opacity: 0, scale: 0.97, y: up ? 6 : -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: up ? 4 : -4, transition: { duration: 0.12 } }}
            transition={{ type: "spring", duration: 0.32, bounce: 0.12 }}
          >
            {withSearch && (
              <div className="flex items-center gap-2 border-b border-line px-3">
                <Search size={15} className="text-faint" aria-hidden />
                <input
                  ref={search}
                  value={query}
                  onChange={(e) => { setQuery(e.target.value); setActive(0); }}
                  onKeyDown={onListKey}
                  placeholder="Type to filter"
                  aria-label={`Filter ${label}`}
                  aria-controls={`${id}-list`}
                  aria-activedescendant={shown[active] ? `${id}-opt-${shown[active].value}` : undefined}
                  className="h-11 w-full bg-transparent text-[14px] outline-none placeholder:text-faint"
                />
              </div>
            )}
            <ul
              ref={list}
              id={`${id}-list`}
              role="listbox"
              tabIndex={-1}
              aria-label={label}
              aria-activedescendant={shown[active] ? `${id}-opt-${shown[active].value}` : undefined}
              onKeyDown={onListKey}
              className="m-0 max-h-72 list-none overflow-y-auto p-1.5 outline-none"
            >
              {shown.length === 0 && <li className="px-3 py-3 text-[14px] text-muted">Nothing matches “{query}”.</li>}
              {shown.map((option, index) => {
                const isActive = index === active;
                const isSelected = option.value === value;
                const Icon = option.icon;
                return (
                  <li
                    key={option.value}
                    id={`${id}-opt-${option.value}`}
                    data-index={index}
                    role="option"
                    aria-selected={isSelected}
                    onPointerMove={() => setActive(index)}
                    onClick={() => choose(option)}
                    className="relative flex cursor-pointer items-start gap-3 rounded-[9px] px-3 py-2.5"
                  >
                    {isActive && <motion.span layoutId={`${id}-pill`} className="absolute inset-0 rounded-[9px] bg-surface-2" transition={{ type: "spring", duration: 0.25, bounce: 0 }} />}
                    {Icon && <Icon size={17} strokeWidth={1.9} className={`relative mt-0.5 shrink-0 ${isSelected ? "text-accent" : "text-muted"}`} aria-hidden />}
                    <span className="relative min-w-0 flex-1">
                      <span className={`block text-[14.5px] ${isSelected ? "font-medium" : ""}`}>{option.label}</span>
                      {option.description && <span className="mt-0.5 block text-[12.5px] leading-snug text-muted">{option.description}</span>}
                    </span>
                    {isSelected && <Check size={16} strokeWidth={2.6} className="relative mt-0.5 shrink-0 text-accent" aria-hidden />}
                  </li>
                );
              })}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
      {!compact && <FieldMessage id={id} error={error} hint={hint} />}
    </div>
  );
}

/* ------------------------------------------------------------------ Choice cards (radio group) */

export function ChoiceCards({
  label,
  options,
  value,
  onChange,
  error,
  columns = "sm:grid-cols-2",
}: {
  label: string;
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  error?: string;
  columns?: string;
}) {
  const id = useId();
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0" aria-invalid={error ? true : undefined}>
      <legend className="mb-2 text-[14px] font-medium">{label}</legend>
      <div className={`grid gap-2 ${columns}`}>
        {options.map((option) => {
          const checked = option.value === value;
          const Icon = option.icon;
          return (
            <label
              key={option.value}
              className={`choice-card relative flex cursor-pointer items-start gap-3 rounded-[12px] border px-3.5 py-3 transition-[border-color,background-color,transform] duration-200 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent active:scale-[0.985] ${
                checked ? "border-accent bg-accent/[0.06]" : error ? "border-fault/70" : "border-line bg-surface hover:border-muted/60"
              }`}
            >
              <input type="radio" name={id} value={option.value} checked={checked} onChange={() => onChange(option.value)} className="sr-only" />
              {Icon && (
                <span className={`flex size-9 shrink-0 items-center justify-center rounded-[9px] transition-colors ${checked ? "bg-accent text-accent-ink" : "bg-surface-2 text-muted"}`}>
                  <Icon size={18} strokeWidth={1.9} aria-hidden />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] leading-tight font-medium">{option.label}</span>
                {option.description && <span className="mt-1 block text-[12.5px] leading-snug text-muted">{option.description}</span>}
              </span>
              <span className={`mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-full border-2 transition-colors ${checked ? "border-accent" : "border-line"}`} aria-hidden>
                <AnimatePresence>{checked && <motion.span className="size-2 rounded-full bg-accent" initial={{ scale: 0.3 }} animate={{ scale: 1 }} exit={{ scale: 0.3, opacity: 0 }} transition={{ type: "spring", duration: 0.3, bounce: 0.5 }} />}</AnimatePresence>
              </span>
            </label>
          );
        })}
      </div>
      <FieldMessage id={id} error={error} />
    </fieldset>
  );
}

/* ------------------------------------------------------------------ Segmented control */

export function Segmented<T extends string>({ label, options, value, onChange, size = "md" }: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  size?: "sm" | "md";
}) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-[10px] border border-line bg-surface p-1"
      onKeyDown={(e) => {
        const i = options.findIndex((o) => o.value === value);
        if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); onChange(options[(i + 1) % options.length].value); }
        if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); onChange(options[(i - 1 + options.length) % options.length].value); }
      }}>
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <button key={option.value} type="button" role="radio" aria-checked={checked}
            tabIndex={checked || (option === options[0] && !options.some((o) => o.value === value)) ? 0 : -1} onClick={() => onChange(option.value)}
            className={`relative rounded-[7px] font-medium transition-colors ${size === "sm" ? "px-3 py-1.5 text-[13px]" : "px-4 py-2 text-[14px]"} ${checked ? "text-text" : "text-muted hover:text-text"}`}>
            {checked && <motion.span layoutId={`${id}-thumb`} className="absolute inset-0 rounded-[7px] bg-surface-2 shadow-sm" transition={{ type: "spring", duration: 0.35, bounce: 0.15 }} />}
            <span className="relative">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ One-time code boxes */

export function OtpInput({ value, onChange, onComplete, length = 6, invalid, shakeKey, label = "Authentication code" }: {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  length?: number;
  invalid?: boolean;
  shakeKey?: number;
  label?: string;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length }, (_, i) => value[i] ?? "");
  const focus = (i: number) => refs.current[Math.max(0, Math.min(length - 1, i))]?.focus();

  useEffect(() => { focus(Math.min(value.length, length - 1)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (next: string) => {
    const clean = next.replace(/\D/g, "").slice(0, length);
    onChange(clean);
    if (clean.length === length) onComplete?.(clean);
    return clean;
  };

  const onPaste = (e: ClipboardEvent) => {
    e.preventDefault();
    const clean = set(e.clipboardData.getData("text"));
    focus(clean.length);
  };

  return (
    <div role="group" aria-label={label} key={shakeKey} className={`flex justify-between gap-2 ${shakeKey ? "shake" : ""}`}>
      {digits.map((digit, i) => (
        <div key={i} className="relative flex-1">
          <input
            ref={(el) => { refs.current[i] = el; }}
            inputMode="numeric"
            autoComplete={i === 0 ? "one-time-code" : "off"}
            aria-label={`Digit ${i + 1} of ${length}`}
            value={digit}
            onPaste={onPaste}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              const typed = e.target.value.replace(/\D/g, "");
              if (!typed) return;
              const next = (value.slice(0, i) + typed + value.slice(i + typed.length)).slice(0, length);
              set(next);
              focus(i + typed.length);
            }}
            onKeyDown={(e) => {
              if (e.key === "Backspace") {
                e.preventDefault();
                if (digit) set(value.slice(0, i) + value.slice(i + 1));
                else if (i > 0) { set(value.slice(0, i - 1) + value.slice(i)); focus(i - 1); }
              }
              if (e.key === "ArrowLeft") { e.preventDefault(); focus(i - 1); }
              if (e.key === "ArrowRight") { e.preventDefault(); focus(i + 1); }
            }}
            className={`otp-box h-14 w-full rounded-[12px] border bg-surface text-center text-[24px] font-semibold text-text caret-transparent outline-none transition-[border-color,box-shadow] duration-150 sm:h-[60px] ${
              invalid ? "border-fault" : digit ? "border-muted/70" : "border-line"
            }`}
          />
          <AnimatePresence>
            {digit && (
              <motion.span key={digit + i} className="pointer-events-none absolute inset-x-3 bottom-2 h-0.5 rounded-full bg-accent" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
            )}
          </AnimatePresence>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Misc */

export function FormAlert({ message }: { message?: string }) {
  return (
    <AnimatePresence initial={false}>
      {message && (
        <motion.div
          key={message}
          role="alert"
          className="overflow-hidden"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.22, ease: EASE }}
        >
          <div className="flex items-start gap-2.5 rounded-[11px] bg-fault-soft px-3.5 py-3 text-[14px] text-fault">
            <CircleAlert size={18} className="mt-px shrink-0" aria-hidden />
            <span>{message}</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Skeleton({ className = "", style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={`skeleton ${className}`} style={style} aria-hidden />;
}
