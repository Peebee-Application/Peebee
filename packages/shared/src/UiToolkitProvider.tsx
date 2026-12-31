"use client";

import { useEffect, useState, type ReactNode } from "react";
import { UiToolkitContext } from "./ui-icons.js";
import {
  buildUiToolkitCss,
  DEFAULT_UI_TOOLKIT,
  resolveUiToolkit,
  type UiCustomFont,
  type UiCustomIcon,
  type UiToolkitConfig,
  type UiToolkitScope,
} from "./ui-toolkit.js";

const STYLE_TAG_ID = "peebee-ui-toolkit-style";
const cacheKeyFor = (scope: UiToolkitScope) => `peebee-ui-toolkit-cache-v3:${scope}`;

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
  const [customIcons, setCustomIcons] = useState<UiCustomIcon[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    const cacheKey = cacheKeyFor(scope);
    // Fast paint from last cached toolkit config (avoids FOUC)
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          config?: unknown;
          customFonts?: UiCustomFont[];
          customIcons?: UiCustomIcon[];
        };
        const cfg = resolveUiToolkit(parsed.config);
        const fonts = Array.isArray(parsed.customFonts) ? parsed.customFonts : [];
        const icons = Array.isArray(parsed.customIcons) ? parsed.customIcons : [];
        setConfig(cfg);
        setCustomFonts(fonts);
        setCustomIcons(icons);
        applyToolkitToDocument(cfg, fonts);
      } else {
        applyToolkitToDocument(DEFAULT_UI_TOOLKIT, []);
      }
    } catch {
      applyToolkitToDocument(DEFAULT_UI_TOOLKIT, []);
    }

    const base = (apiBaseUrl || "").replace(/\/+$/, "");
    const loadFromServer = () => {
      fetch(`${base}/v1/ui-toolkit?scope=${encodeURIComponent(scope)}&t=${Date.now()}`, {
        credentials: "omit",
        cache: "no-store",
      })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              config?: unknown;
              customFonts?: UiCustomFont[];
              customIcons?: UiCustomIcon[];
            } | null,
          ) => {
            if (!alive || !data) return;
            const cfg = resolveUiToolkit(data.config);
            const fonts = Array.isArray(data.customFonts) ? data.customFonts : [];
            const icons = Array.isArray(data.customIcons) ? data.customIcons : [];
            setConfig(cfg);
            setCustomFonts(fonts);
            setCustomIcons(icons);
            applyToolkitToDocument(cfg, fonts);
            try {
              localStorage.setItem(
                cacheKey,
                JSON.stringify({ config: cfg, customFonts: fonts, customIcons: icons }),
              );
            } catch {
              /* ignore storage quota errors */
            }
          },
        )
        .catch(() => {
          /* keep default or cached look */
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    };

    loadFromServer();
    const onUpdated = () => loadFromServer();
    window.addEventListener("peebee-ui-toolkit-updated", onUpdated);

    return () => {
      alive = false;
      window.removeEventListener("peebee-ui-toolkit-updated", onUpdated);
    };
  }, [apiBaseUrl, scope]);

  return (
    <UiToolkitContext.Provider value={{ config, customFonts, customIcons, loading }}>
      {children}
    </UiToolkitContext.Provider>
  );
}
