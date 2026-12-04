export type Theme = "light" | "dark";

const KEY = "cs-theme";

export function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Storage can be blocked; fall back to the system preference.
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyTheme(theme: Theme, animate = true) {
  const root = document.documentElement;
  if (animate) root.classList.add("theme-switching");
  root.dataset.theme = theme;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // ignore
  }
  if (animate) {
    // Re-enable transitions after the browser has painted the new colours.
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("theme-switching")));
  }
}

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

/** Switches theme with a circle that grows from (x, y), where the user clicked. Falls back to an instant switch. */
export function switchThemeFrom(theme: Theme, x: number, y: number) {
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const doc = document as Document & { startViewTransition?: (update: () => void) => { ready: Promise<void> } };
  if (!doc.startViewTransition || reduced) {
    applyTheme(theme);
    return;
  }
  const root = document.documentElement;
  root.classList.add("theme-switching");
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const transition = doc.startViewTransition(() => applyTheme(theme, false));
  transition.ready
    .then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 560, easing: "cubic-bezier(0.2, 0.7, 0.1, 1)", pseudoElement: "::view-transition-new(root)" },
      );
    })
    .finally(() => setTimeout(() => root.classList.remove("theme-switching"), 600));
}
