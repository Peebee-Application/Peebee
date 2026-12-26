"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, getCustomerSettingsScope } from "../../lib/api";
import type { PayMethod } from "./ui";

/** Flow state that survives a reload or a trip to the pay page, scoped per account and world, never persisting handover PINs. */
function scopedKey(key: string): string {
  try {
    const scope = getCustomerSettingsScope();
    const shortScope = scope.length > 24 ? `${scope.slice(-12)}:${scope.endsWith(":practice") ? "practice" : "live"}` : scope;
    return `${key}:${shortScope}`;
  } catch {
    return key;
  }
}

export function useFlowState<T extends object>(key: string, initial: T): [T, (next: T | ((prev: T) => T)) => void] {
  const [state, setState] = useState<T>(initial);
  const loaded = useRef(false);
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(scopedKey(key));
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<T> & { pin?: unknown };
        delete parsed.pin;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the step from sessionStorage after hydration
        setState({ ...initial, ...parsed });
      }
    } catch { /* Storage can be unavailable; start fresh. */ }
    loaded.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (!loaded.current) return;
    try {
      const safe = { ...(state as Record<string, unknown>) };
      delete safe.pin;
      window.sessionStorage.setItem(scopedKey(key), JSON.stringify(safe));
    } catch { /* Ignore quota and privacy errors. */ }
  }, [key, state]);
  const set = useCallback((next: T | ((prev: T) => T)) => setState(next), []);
  return [state, set];
}

/** Pays a just-created order from the flow. Never reports "paid" unless the server confirms verified funding. */
export async function payForOrder(orderId: string, method: PayMethod, amount: number, phone: string | null): Promise<"paid" | "pending" | "redirect" | "failed"> {
  try {
    const result = await api.fundOrder(orderId, method === "wallet"
      ? { paymentMethod: "wallet", useWallet: true, acceptedAmount: amount }
      : { paymentMethod: "mobile_money", acceptedAmount: amount, ...(phone ? { msisdn: phone } : {}) }) as {
        redirectUrl?: string;
        funded?: boolean;
        order?: { stage?: string };
        payment?: { status?: string };
      };
    if (result.redirectUrl && /^https:\/\//.test(result.redirectUrl)) { window.location.href = result.redirectUrl; return "redirect"; }
    if (result.funded === true || result.order?.stage === "Shop" || result.payment?.status === "successful" || result.payment?.status === "succeeded") {
      return "paid";
    }
    return "pending";
  } catch {
    return "failed";
  }
}
