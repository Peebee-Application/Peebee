"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import type { PayMethod } from "./ui";

/** Flow state that survives a reload or a trip to the pay page, per browser tab. */
export function useFlowState<T extends object>(key: string, initial: T): [T, (next: T | ((prev: T) => T)) => void] {
  const [state, setState] = useState<T>(initial);
  const loaded = useRef(false);
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(key);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the step from sessionStorage after hydration
      if (raw) setState({ ...initial, ...(JSON.parse(raw) as Partial<T>) });
    } catch { /* Storage can be unavailable; start fresh. */ }
    loaded.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (!loaded.current) return;
    try { window.sessionStorage.setItem(key, JSON.stringify(state)); } catch { /* Ignore quota and privacy errors. */ }
  }, [key, state]);
  const set = useCallback((next: T | ((prev: T) => T)) => setState(next), []);
  return [state, set];
}

/** Pays a just-created order from the flow. "failed" sends the customer to the full pay page to finish. */
export async function payForOrder(orderId: string, method: PayMethod, amount: number, phone: string | null): Promise<"paid" | "redirect" | "failed"> {
  try {
    const result = await api.fundOrder(orderId, method === "wallet"
      ? { paymentMethod: "wallet", useWallet: true, acceptedAmount: amount }
      : { paymentMethod: "mobile_money", acceptedAmount: amount, ...(phone ? { msisdn: phone } : {}) });
    if (result.redirectUrl && /^https:\/\//.test(result.redirectUrl)) { window.location.href = result.redirectUrl; return "redirect"; }
    return "paid";
  } catch {
    return "failed";
  }
}
