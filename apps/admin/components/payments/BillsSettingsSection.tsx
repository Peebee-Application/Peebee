"use client";

import { Receipt } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { SectionCard, StatusPill } from "../ui/AdminKit";
import { Switch } from "../ui/Switch";
import { api, errorMessage } from "../../lib/api";

type BillCategoryId = "utilities" | "airtime" | "pay_tv" | "internet" | "solar" | "school" | "gov";

const CATEGORY_OPTIONS: { id: BillCategoryId; label: string }[] = [
  { id: "utilities", label: "Utilities" },
  { id: "airtime", label: "Airtime & Data" },
  { id: "pay_tv", label: "Pay TV" },
  { id: "internet", label: "Internet" },
  { id: "solar", label: "Solar" },
  { id: "school", label: "School" },
  { id: "gov", label: "Gov" },
];

type TxRow = {
  id: string;
  billerName: string;
  customerRef: string;
  customerName: string | null;
  amount: number;
  convenienceFee: number;
  totalCharged: number;
  billProvider: string;
  status: "processing" | "paid" | "pending" | "failed" | "unknown";
  receiptRef: string;
  createdAt: string;
};

export function BillsSettingsSection() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [enabled, setEnabled] = useState(false);
  const [demoMode, setDemoMode] = useState(true);
  const [fee, setFee] = useState("500");
  const [minAmount, setMinAmount] = useState("500");
  const [maxAmount, setMaxAmount] = useState("5000000");
  const [dailyLimit, setDailyLimit] = useState("10000000");
  const [categories, setCategories] = useState<BillCategoryId[]>(CATEGORY_OPTIONS.map((c) => c.id));
  const [transactions, setTransactions] = useState<TxRow[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [settingsRes, txRes] = await Promise.all([
        api.adminBillsSettings(),
        api.adminBillsTransactions(),
      ]);
      const s = settingsRes.settings;
      setEnabled(s.enabled);
      setDemoMode(s.demoMode);
      setFee(String(s.convenienceFeeFlat));
      setMinAmount(String(s.minAmount));
      setMaxAmount(String(s.maxAmount));
      setDailyLimit(String(s.dailyUserLimit));
      setCategories(s.enabledCategories);
      setTransactions(txRes.transactions);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function toggleCategory(id: BillCategoryId) {
    setCategories((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((c) => c !== id) : prev;
      }
      return [...prev, id];
    });
  }

  async function save() {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await api.adminUpdateBillsSettings({
        enabled,
        demoMode,
        convenienceFeeFlat: Math.max(0, Math.floor(Number(fee)) || 0),
        minAmount: Math.max(100, Math.floor(Number(minAmount)) || 500),
        maxAmount: Math.max(1000, Math.floor(Number(maxAmount)) || 5000000),
        dailyUserLimit: Math.max(1000, Math.floor(Number(dailyLimit)) || 10000000),
        enabledCategories: categories,
      });
      const s = res.settings;
      setEnabled(s.enabled);
      setDemoMode(s.demoMode);
      setFee(String(s.convenienceFeeFlat));
      setMinAmount(String(s.minAmount));
      setMaxAmount(String(s.maxAmount));
      setDailyLimit(String(s.dailyUserLimit));
      setCategories(s.enabledCategories);
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SectionCard
      id="bills"
      icon={Receipt}
      title="Bill payments"
      noPadding
      right={
        <StatusPill tone={demoMode ? "amber" : enabled ? "green" : "muted"}>
          {demoMode ? "Demo mode" : enabled ? "Live" : "Paused"}
        </StatusPill>
      }
    >
      <div className="divide-y divide-[var(--border-faint)]">
        {error && (
          <div role="alert" className="px-5 py-3 text-xs font-medium text-rose-600">
            {error}
          </div>
        )}
        {loading ? (
          <div className="px-5 py-4 text-xs text-ink-500">Loading bill payment settings…</div>
        ) : (
          <>
            <label className="flex items-center justify-between gap-3 px-5 py-4">
              <span>
                <span className="block text-sm font-bold text-ink">Enable bill payments</span>
                <span className="mt-0.5 block text-xs text-ink-500">Allows customers to submit bills inside Wallets.</span>
              </span>
              <Switch checked={enabled} onChange={(e) => setEnabled(e.target.checked)} aria-label="Enable bill payments" />
            </label>

            <label className="flex items-center justify-between gap-3 px-5 py-4">
              <span>
                <span className="block text-sm font-bold text-ink">Bills demo mode</span>
                <span className="mt-0.5 block text-xs text-ink-500">
                  Simulates customer validation and tokens while live biller adapters are being connected.
                </span>
              </span>
              <Switch checked={demoMode} onChange={(e) => setDemoMode(e.target.checked)} aria-label="Bills demo mode" />
            </label>

            <div className="grid gap-3 px-5 py-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1">
                <span className="text-xs font-bold text-ink">Convenience fee (UGX)</span>
                <input
                  value={fee}
                  onChange={(e) => setFee(e.target.value)}
                  inputMode="numeric"
                  className="h-10 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm text-ink tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-bold text-ink">Min amount (UGX)</span>
                <input
                  value={minAmount}
                  onChange={(e) => setMinAmount(e.target.value)}
                  inputMode="numeric"
                  className="h-10 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm text-ink tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-bold text-ink">Max amount (UGX)</span>
                <input
                  value={maxAmount}
                  onChange={(e) => setMaxAmount(e.target.value)}
                  inputMode="numeric"
                  className="h-10 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm text-ink tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-bold text-ink">Daily user cap (UGX)</span>
                <input
                  value={dailyLimit}
                  onChange={(e) => setDailyLimit(e.target.value)}
                  inputMode="numeric"
                  className="h-10 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm text-ink tabular-nums"
                />
              </label>
            </div>

            <div className="space-y-2 px-5 py-4">
              <span className="block text-xs font-bold text-ink">Enabled categories</span>
              <div className="flex flex-wrap gap-2">
                {CATEGORY_OPTIONS.map((cat) => {
                  const active = categories.includes(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleCategory(cat.id)}
                      className={`h-8 rounded-full border px-3 text-xs font-bold transition-colors ${
                        active
                          ? "border-gold bg-gold/15 text-ink"
                          : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink-500"
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-end gap-3 pt-2">
                {saved && <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">Saved.</span>}
                <button
                  type="button"
                  disabled={saving}
                  onClick={save}
                  className="admin-btn-gold h-9 px-4 text-xs font-bold disabled:opacity-50"
                >
                  {saving ? "Saving…" : "Save bill settings"}
                </button>
              </div>
            </div>

            <div className="px-5 py-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-bold text-ink">Recent bill transactions</span>
                <span className="text-xs text-ink-500 tabular-nums">{transactions.length}</span>
              </div>
              {transactions.length === 0 ? (
                <p className="text-xs text-ink-500">No bill transactions recorded yet.</p>
              ) : (
                <div className="divide-y divide-[var(--border-faint)] rounded-xl border border-[var(--border-faint)]">
                  {transactions.slice(0, 10).map((tx) => (
                    <div key={tx.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                      <div className="min-w-0">
                        <span className="font-bold text-ink">{tx.billerName}</span>
                        <span className="ml-2 text-ink-500 tabular-nums">{tx.customerRef}</span>
                        <span className="ml-2 text-ink-500">· {tx.receiptRef}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-ink tabular-nums">UGX {tx.totalCharged.toLocaleString("en-UG")}</span>
                        <StatusPill tone={tx.status === "paid" ? "green" : tx.status === "failed" ? "red" : "amber"}>
                          {tx.status}
                        </StatusPill>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </SectionCard>
  );
}
