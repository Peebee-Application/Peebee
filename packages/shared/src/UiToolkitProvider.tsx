"use client";

import { useEffect, useState, type ReactNode } from "react";
import { UiToolkitContext } from "./ui-icons.js";
import {
  buildUiToolkitCss,
  DEFAULT_UI_TOOLKIT,
  ICON_LIBRARIES,
  resolveUiToolkit,
  type IconLibraryId,
  type UiCustomFont,
  type UiToolkitConfig,
  type UiToolkitScope,
} from "./ui-toolkit.js";

const STYLE_TAG_ID = "peebee-ui-toolkit-style";
const cacheKeyFor = (scope: UiToolkitScope) => `peebee-ui-toolkit-cache-v2:${scope}`;

function ensureIconStylesheet(lib: IconLibraryId): void {
  if (typeof document === "undefined") return;
  const info = ICON_LIBRARIES[lib];
  if (!info?.stylesheetUrl) return;
  const linkId = `peebee-icon-lib-${lib}`;
  if (document.getElementById(linkId)) return;
  const link = document.createElement("link");
  link.id = linkId;
  link.rel = "stylesheet";
  link.href = info.stylesheetUrl;
  link.crossOrigin = "anonymous";
  document.head.appendChild(link);
}

function applyToolkitToDocument(config: UiToolkitConfig, customFonts: UiCustomFont[]): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (config.enabled) {
    root.setAttribute("data-ui-toolkit", "on");
  } else {
    root.removeAttribute("data-ui-toolkit");
  }

  let styleEl = document.getElementById(STYLE_TAG_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = STYLE_TAG_ID;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = buildUiToolkitCss(config, customFonts);

  if (config.enabled) {
    ensureIconStylesheet(config.icons.library);
    // Load any library referenced by a per-icon override
    const libs = new Set<IconLibraryId>();
    for (const ov of Object.values(config.icons.overrides ?? {})) {
      if (ov.library) libs.add(ov.library);
    }
    libs.forEach((l) => ensureIconStylesheet(l));
  }
}

export function UiToolkitProvider({
  apiBaseUrl,
  scope = "customer",
  children,
}: {
  apiBaseUrl: string;
  scope?: UiToolkitScope;
  children: ReactNode;
}) {
  const [config, setConfig] = useState<UiToolkitConfig>(DEFAULT_UI_TOOLKIT);
  const [customFonts, setCustomFonts] = useState<UiCustomFont[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    const cacheKey = cacheKeyFor(scope);
    // Fast paint from last cached toolkit config (avoids FOUC)
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { config?: unknown; customFonts?: UiCustomFont[] };
        const cfg = resolveUiToolkit(parsed.config);
        const fonts = Array.isArray(parsed.customFonts) ? parsed.customFonts : [];
        setConfig(cfg);
        setCustomFonts(fonts);
        applyToolkitToDocument(cfg, fonts);
      } else {
        applyToolkitToDocument(DEFAULT_UI_TOOLKIT, []);
      }
    } catch {
      applyToolkitToDocument(DEFAULT_UI_TOOLKIT, []);
    }

    const base = (apiBaseUrl || "").replace(/\/+$/, "");
    fetch(`${base}/v1/ui-toolkit?scope=${encodeURIComponent(scope)}`, { credentials: "omit" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { config?: unknown; customFonts?: UiCustomFont[] } | null) => {
        if (!alive || !data) return;
        const cfg = resolveUiToolkit(data.config);
        const fonts = Array.isArray(data.customFonts) ? data.customFonts : [];
        setConfig(cfg);
        setCustomFonts(fonts);
        applyToolkitToDocument(cfg, fonts);
        try {
          localStorage.setItem(cacheKey, JSON.stringify({ config: cfg, customFonts: fonts }));
        } catch {
          /* ignore storage quota errors */
        }
      })
      .catch(() => {
        /* keep default or cached look */
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [apiBaseUrl, scope]);

  return (
    <UiToolkitContext.Provider value={{ config, customFonts, loading }}>
      {children}
    </UiToolkitContext.Provider>
  );
}
