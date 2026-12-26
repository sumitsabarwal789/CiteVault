export const THEME_KEY = "theme";

/**
 * Runs in <head> before the page is drawn, so a dark page never flashes white.
 * Uses the saved choice, or the system setting if there isn't one, and keeps up
 * with changes to either (including a choice made in another tab).
 */
export const themeScript = `(function () {
  var system = matchMedia("(prefers-color-scheme: dark)");
  function apply() {
    var saved = null;
    try { saved = localStorage.getItem("${THEME_KEY}"); } catch (e) {}
    var dark = saved === "dark" || (saved !== "light" && system.matches);
    document.documentElement.classList.toggle("dark", dark);
  }
  apply();
  system.addEventListener("change", apply);
  addEventListener("storage", apply);
})();`;
