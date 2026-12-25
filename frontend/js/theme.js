/* Light / dark switch. theme-init.js has already applied the starting theme. */
import { t } from "./i18n.js";

const STORAGE_KEY = "waqt:theme";
const root = document.documentElement;

export function initTheme(button) {
  const meta = document.querySelector('meta[name="theme-color"]');

  function refresh() {
    const dark = root.classList.contains("dark");
    button.setAttribute("aria-label", t(dark ? "toLight" : "toDark"));
    button.setAttribute("aria-pressed", String(dark));
    meta?.setAttribute("content", dark ? "#04150f" : "#06372b");
  }

  button.addEventListener("click", () => {
    const dark = root.classList.toggle("dark");
    try {
      localStorage.setItem(STORAGE_KEY, dark ? "dark" : "light");
    } catch {
      /* preference lasts for this visit only */
    }
    refresh();
  });

  refresh();
  return { refresh };
}
