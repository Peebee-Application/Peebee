"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { api, errorMessage, getSelectedMerchant } from "./api";
import { useAuth } from "./auth-context";

type PlanAccess = { plan: string; isElite: boolean; features?: { catalog: boolean; live: boolean; ads: boolean }; pages?: { services: boolean; outlets: boolean } };
type State = { key: string; merchantId: string; plan: PlanAccess | null; error: string | null; hasStore?: boolean; storeOpen?: boolean };
type Ctx = {
  plan: PlanAccess | null; loading: boolean; error: string | null; retry: () => void;
  /** The store's "accepting orders" switch (stores.is_open): null while loading, undefined when there is no store yet. */
  storeOpen: boolean | null | undefined;
  savingStoreOpen: boolean;
  setStoreOpen: (next: boolean) => Promise<void>;
};
const Context = createContext<Ctx>({ plan: null, loading: true, error: null, retry: () => {}, storeOpen: null, savingStoreOpen: false, setStoreOpen: async () => {} });
const isOn = (v: unknown) => v == null ? true : v === true || Number(v) === 1;

/** One selected-business entitlement request shared by navigation and route gates. */
export function MerchantPlanProvider({ children }: { children: React.ReactNode }) {
  const { merchant } = useAuth();
  const pathname = usePathname();
  const key = `${merchant?.id ?? ""}:${pathname}`;
  const [state, setState] = useState<State | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState<ReadonlySet<string>>(() => new Set());
  const writes = useRef(new Set<string>());
  const writeEpoch = useRef(new Map<string, number>());
  useEffect(() => {
    if (!merchant) return;
    let active = true;
    const startedDuringWrite = writes.current.has(merchant.id);
    const epoch = writeEpoch.current.get(merchant.id);
    api.getMerchantProStore().then(({ store }) => {
      if (!active || startedDuringWrite || epoch !== writeEpoch.current.get(merchant.id)) return;
      setState({ key, merchantId: merchant.id, plan: store?.plan ?? null, error: null, hasStore: !!store, storeOpen: store ? isOn(store.is_open) : undefined });
    }).catch(cause => { if (active && !startedDuringWrite && epoch === writeEpoch.current.get(merchant.id)) setState({ key, merchantId: merchant.id, plan: null, error: errorMessage(cause) }); });
    return () => { active = false; };
  }, [merchant?.id, key, attempt]);
  // The plan stays known while the next page re-checks it, so navigation doesn't drop Services and Outlets from the menu.
  const mine = state && state.merchantId === merchant?.id ? state : null;
  const plan = mine ? mine.plan : null;
  const storeOpen = !mine ? null : mine.error ? null : mine.hasStore ? !!mine.storeOpen : undefined;
  async function setStoreOpen(next: boolean) {
    const id = merchant?.id;
    if (!merchant || !id || typeof storeOpen !== "boolean") throw new Error("Store status is not ready. Refresh and try again.");
    const selected = getSelectedMerchant();
    if (selected && selected !== id) throw new Error("The selected store changed. Try again from the current store.");
    if (merchant.member_role !== "owner" && merchant.member_role !== "manager") {
      throw new Error("Only owners and managers can change this.");
    }
    if (writes.current.has(id)) throw new Error("A change is already being saved.");
    writes.current.add(id);
    writeEpoch.current.set(id, (writeEpoch.current.get(id) ?? 0) + 1);
    setSaving(new Set(writes.current));
    try {
      const res = await api.updateMerchantProStore({ is_open: next });
      const open = res?.store ? isOn(res.store.is_open) : next;
      setState(current => current?.merchantId === id ? { ...current, hasStore: true, storeOpen: open } : current);
    } finally {
      writes.current.delete(id);
      setSaving(new Set(writes.current));
      setAttempt(value => value + 1);
    }
  }
  return <Context.Provider value={{
    plan, loading: Boolean(merchant) && state?.key !== key, error: state?.key === key ? state.error : null, retry: () => setAttempt(value => value + 1),
    storeOpen, savingStoreOpen: Boolean(merchant && saving.has(merchant.id)), setStoreOpen }}>{children}</Context.Provider>;
}
export const useMerchantPlan = () => useContext(Context);
