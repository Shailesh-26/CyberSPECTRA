import { Moon, Sun } from "lucide-react";
import { useState } from "react";

import { currentTheme, switchThemeFrom, type Theme } from "../lib/theme";

export function ThemeToggle({ className = "" }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        switchThemeFrom(next, rect.left + rect.width / 2, rect.top + rect.height / 2);
        setTheme(next);
      }}
      className={`inline-flex size-10 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-text ${className}`}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
    >
      {theme === "dark" ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
    </button>
  );
}
