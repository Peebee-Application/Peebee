// Appearance preference for the Provider app: System, Light or Dark, saved on this device.
// Provider's dark styles (globals.css, provider-ui.css, chrome.css) key off data-theme on <html>:
//   :root[data-theme="dark"] is dark, and prefers-color-scheme: dark applies unless data-theme="light".
// So Light/Dark set data-theme explicitly; System sets it to the device's prefers-color-scheme result,
// which also keeps Tailwind's [data-theme="dark"] variant in step. System follows live OS changes.

export type ThemePref = "system" | "light" | "dark";

export const THEME_KEY = "peebee-provider-theme";
export const THEME_EVENT = "peebee-provider-theme-change";

/** Inline, runs before first paint (see app/layout.tsx) so the saved theme never flashes. */
export const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem("${THEME_KEY}");var d=p==="dark"||(p!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.setAttribute("data-theme",d?"dark":"light");}catch(e){}})();`;

export function readThemePref(): ThemePref {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") return stored;
  } catch { /* storage unavailable */ }
  return "system";
}

export function applyThemePref(pref: ThemePref) {
  const dark = pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
}

export function saveThemePref(pref: ThemePref) {
  try { localStorage.setItem(THEME_KEY, pref); } catch { /* storage unavailable */ }
  applyThemePref(pref);
  window.dispatchEvent(new Event(THEME_EVENT));
}

/** Keeps System in step with the device while the app is open. Mount once per page (ProviderShell). */
export function watchSystemTheme() {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const sync = () => { if (readThemePref() === "system") applyThemePref("system"); };
  media.addEventListener("change", sync);
  window.addEventListener("storage", sync);
  return () => { media.removeEventListener("change", sync); window.removeEventListener("storage", sync); };
}
