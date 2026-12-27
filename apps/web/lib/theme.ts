export const THEME_KEY = "theme";

/**
 * Runs in <head> before the page is drawn, so a dark page never flashes white.
 * Light unless dark was chosen with the toggle, whatever the system setting is.
 * Keeps up with a choice made in another tab.
 */
export const themeScript = `(function () {
  function apply() {
    var saved = null;
    try { saved = localStorage.getItem("${THEME_KEY}"); } catch (e) {}
    document.documentElement.classList.toggle("dark", saved === "dark");
  }
  apply();
  addEventListener("storage", apply);
})();`;
