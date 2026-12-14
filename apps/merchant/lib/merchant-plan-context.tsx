"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { api, errorMessage } from "./api";
import { useAuth } from "./auth-context";

type PlanAccess = { plan: string; isElite: boolean; features?: { catalog: boolean; live: boolean; ads: boolean }; pages?: { services: boolean; outlets: boolean } };
type State = { key: string; merchantId: string; plan: PlanAccess | null; error: string | null; hasStore?: boolean; storeOpen?: boolean };
type Ctx = {
  plan: PlanAccess | null; loading: boolean; error: string | null; retry: () => void;
  /** The store's "accepting orders" switch (stores.is_open): null while loading, undefined when there is no store yet. */
  storeOpen: boolean | null | undefined;
  setStoreOpen: (next: boolean) => Promise<void>;
};
const Context = createContext<Ctx>({ plan: null, loading: true, error: null, retry: () => {}, storeOpen: null, setStoreOpen: async () => {} });
const isOn = (v: unknown) => v == null ? true : v === true || Number(v) === 1;

/** One selected-business entitlement request shared by navigation and route gates. */
export function MerchantPlanProvider({ children }: { children: React.ReactNode }) {
  const { merchant } = useAuth();
  const pathname = usePathname();
  const key = `${merchant?.id ?? ""}:${pathname}`;
  const [state, setState] = useState<State | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!merchant) return;
    let active = true;
    api.getMerchantProStore().then(({ store }) => {
      if (active) setState({ key, merchantId: merchant.id, plan: store?.plan ?? null, error: null, hasStore: !!store, storeOpen: store ? isOn(store.is_open) : undefined });
    }).catch(cause => { if (active) setState({ key, merchantId: merchant.id, plan: null, error: errorMessage(cause) }); });
    return () => { active = false; };
  }, [merchant?.id, key, attempt]);
  // The plan stays known while the next page re-checks it, so navigation doesn't drop Services and Outlets from the menu.
  const mine = state && state.merchantId === merchant?.id ? state : null;
  const plan = mine ? mine.plan : null;
  const storeOpen = !mine ? null : mine.error ? null : mine.hasStore ? !!mine.storeOpen : undefined;
  async function setStoreOpen(next: boolean) {
    const res = await api.updateMerchantProStore({ is_open: next });
    const open = res?.store ? isOn(res.store.is_open) : next;
    setState(current => current ? { ...current, hasStore: true, storeOpen: open } : current);
  }
  return <Context.Provider value={{
    plan, loading: Boolean(merchant) && state?.key !== key, error: state?.key === key ? state.error : null, retry: () => setAttempt(value => value + 1),
    storeOpen, setStoreOpen }}>{children}</Context.Provider>;
}
export const useMerchantPlan = () => useContext(Context);
