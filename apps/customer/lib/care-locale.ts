"use client";
import { useSyncExternalStore } from "react";
import type { CareLocale } from "@peebee/shared";

/** The language Care messages (SMS reminders, waitlist offers) are sent in. In memory only, so practice never touches storage. */
export const CARE_LOCALES: Array<{ value: CareLocale; label: string }> = [
  { value: "en", label: "English" },
  { value: "lg", label: "Luganda" },
  { value: "nyn", label: "Runyankole" },
  { value: "xog", label: "Lusoga" },
  { value: "sw", label: "Kiswahili" },
];

let current: CareLocale = "en";
const listeners = new Set<() => void>();

export function setCareLocale(next: CareLocale) {
  current = next;
  listeners.forEach((l) => l());
}

export function useCareLocale(): CareLocale {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => current, () => "en");
}

export const localeLabel = (l: CareLocale) => CARE_LOCALES.find((x) => x.value === l)?.label ?? "English";
