"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { THEME_KEY } from "@/lib/theme";

const isDark = () => document.documentElement.classList.contains("dark");

function onThemeChange(callback: () => void) {
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, { attributeFilter: ["class"] });
  return () => observer.disconnect();
}

export function ThemeToggle() {
  const dark = useSyncExternalStore(onThemeChange, isDark, () => false);

  function toggle() {
    const next = !isDark();
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    } catch {
      // Storage is blocked, so the choice lasts until the page reloads.
    }
  }

  return (
    <Button variant="ghost" size="icon-lg" className="rounded-full hover:bg-primary/20 dark:hover:bg-primary/40" aria-label="Dark mode" aria-pressed={dark} title={dark ? "Switch to light mode" : "Switch to dark mode"} onClick={toggle}>
      {/* CSS picks the icon, so it is right before React loads. */}
      <Moon className="transition-transform duration-300 ease-out group-hover/button:-rotate-20 motion-reduce:transition-none dark:hidden" />
      <Sun className="hidden transition-transform duration-300 ease-out group-hover/button:rotate-90 motion-reduce:transition-none dark:block" />
    </Button>
  );
}
