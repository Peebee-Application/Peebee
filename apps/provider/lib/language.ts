"use client";

import { useEffect, useState } from "react";

// Same language preference and storage as the customer app (apps/customer/lib/i18n.tsx): English or Luganda,
// saved on this device under "peebee-language". The customer store is a React context local to that app,
// so the small read/write mechanism is copied here rather than imported.
export type Language = "en" | "lg";

const STORAGE_KEY = "peebee-language";
const EVENT = "peebee-language-change";

function readStored(): Language {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value === "en" || value === "lg") return value;
  } catch { /* storage unavailable */ }
  return "en";
}

export function useLanguage() {
  const [language, setLanguageState] = useState<Language>("en");
  useEffect(() => {
    const sync = () => setLanguageState(readStored());
    queueMicrotask(sync);
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  function setLanguage(next: Language) {
    setLanguageState(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* storage unavailable */ }
    document.documentElement.lang = next;
    window.dispatchEvent(new Event(EVENT));
  }
  return { language, setLanguage };
}
