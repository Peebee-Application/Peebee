"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

export type ThemeMode = "light" | "dark" | "auto";

const STORAGE_KEY = "peebee-theme";
const listeners = new Set<() => void>();

function readStoredMode(): ThemeMode {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === "light" || stored === "dark" || stored === "auto" ? stored : "auto";
  } catch {
    return "auto";
  }
}

function subscribeThemeMode(onStoreChange: () => void) {
  listeners.add(onStoreChange);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) onStoreChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onStoreChange);
    window.removeEventListener("storage", onStorage);
  };
}

function computeTheme(mode: ThemeMode): "light" | "dark" {
  if (mode !== "auto") return mode;
  const hour = new Date().getHours();
  return hour >= 6 && hour < 19 ? "light" : "dark";
}

function apply(mode: ThemeMode) {
  document.documentElement.setAttribute("data-theme", computeTheme(mode));
}

/** Reads/writes the appearance preference and keeps the DOM in sync */
export function useThemeMode() {
  const mode = useSyncExternalStore<ThemeMode>(subscribeThemeMode, readStoredMode, () => "auto");

  useEffect(() => {
    apply(mode);
    if (mode !== "auto") return;
    const interval = setInterval(() => apply(mode), 60000);
    return () => clearInterval(interval);
  }, [mode]);

  function setMode(next: ThemeMode) {
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {}
    listeners.forEach((l) => l());
  }

  return { mode, setMode };
}

/** The theme actually on screen right now ("auto" already resolved) */
export function useResolvedTheme(): "light" | "dark" {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    const read = () =>
      setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return theme;
}
