const VARIANTS = {
  primary: "bg-accent text-accent-ink hover:bg-accent-hover",
  secondary: "border border-line bg-surface text-text hover:border-muted",
  ghost: "text-muted hover:bg-surface-2 hover:text-text",
};

export type ButtonVariant = keyof typeof VARIANTS;

/** Shared button look, also used for links that look like buttons. */
export const buttonClass = (variant: ButtonVariant = "primary") =>
  `inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 py-2 text-[14.5px] font-medium disabled:cursor-not-allowed disabled:opacity-60 ${VARIANTS[variant]}`;
