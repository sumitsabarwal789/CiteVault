import { useSyncExternalStore } from "react";

const SLOW_KEY = "citevault-slow";

interface Hints {
  /** In GB. Chrome and Edge only. */
  deviceMemory?: number;
  hardwareConcurrency?: number;
  connection?: { saveData?: boolean; effectiveType?: string };
}

/** Little memory, few cores, or a connection that is slow or saving data. Unknown counts as capable. */
export function looksWeak({ deviceMemory = 8, hardwareConcurrency = 8, connection }: Hints): boolean {
  return deviceMemory <= 4 || hardwareConcurrency <= 2 || Boolean(connection?.saveData) || /2g|3g/.test(connection?.effectiveType ?? "");
}

/** Browser only. Also true once an animation has run slowly in this tab. */
export function isLowEnd(): boolean {
  try {
    if (sessionStorage.getItem(SLOW_KEY)) return true;
  } catch {
    // Storage is blocked, so go by the hints alone.
  }
  return looksWeak(navigator as Hints);
}

export function rememberSlow() {
  try {
    sessionStorage.setItem(SLOW_KEY, "1");
  } catch {
    // Storage is blocked, so the next page measures again.
  }
}

/**
 * Give it the time of every animation frame. True when the last 60 averaged under 25 a second.
 * Phones saving battery run at 30, which is fine. Long gaps are a hidden tab or loading, so they don't count.
 */
export function createSlowCheck() {
  let last = 0;
  let total = 0;
  let count = -20; // the first frames include setting up
  return (now: number): boolean => {
    const gap = now - last;
    last = now;
    if (gap > 500) return false;
    count += 1;
    if (count <= 0) return false;
    total += gap;
    if (count < 60) return false;
    const slow = total / count > 40;
    total = 0;
    count = 0;
    return slow;
  };
}

const REDUCED = "(prefers-reduced-motion: reduce)";

function onMotionChange(callback: () => void) {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(onMotionChange, () => window.matchMedia(REDUCED).matches, () => false);
}
