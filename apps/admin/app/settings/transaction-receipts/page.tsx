"use client";

import { Select as PeebeeSelect } from "@peebee/shared/select";
import {
  hasPermission,
  type TransactionReceiptAddonItem,
  type TransactionReceiptAddonType,
  type TransactionReceiptAddons,
  type TransactionReceiptConfig,
  type TransactionReceiptStatus,
  type TransactionReceiptsOverview,
} from "@peebee/shared";
import { useEffect, useState } from "react";
import { SettingsPageShell, SettingsSaveBar } from "../../../components/SettingsPageShell";
import { api, errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

const STATUSES: Array<[TransactionReceiptStatus, string, string]> = [
  ["successful", "Successful", "Payment went through: the receipt."],
  ["pending", "Pending", "Still waiting for the payment to confirm after the delay below. Off by default, because most payments settle within a minute."],
  ["abandoned", "Abandoned", "Checkout started but never completed (prompt ignored, timed out or cancelled). No money taken."],
  ["unsuccessful", "Unsuccessful", "Payment failed or was declined. No money taken."],
];

const NUMBERS: Array<["pendingAfterMinutes" | "abandonAfterMinutes" | "lookbackHours", string]> = [
  ["pendingAfterMinutes", "Send pending after (minutes)"],
  ["abandonAfterMinutes", "Treat as abandoned after (minutes)"],
  ["lookbackHours", "Background check looks back (hours)"],
];

const ADDON_TYPES: Array<[TransactionReceiptAddonType, string]> = [
  ["upsell", "Upsell"],
  ["cross_sell", "Cross-sell"],
  ["discount", "Discount"],
  ["special_offer", "Special offer"],
];

const ADDON_SWITCHES: Array<[keyof Pick<TransactionReceiptAddons, "upsells" | "discounts" | "specialOffers" | "smartSuggestions">, string, string]> = [
  ["upsells", "Upsells & cross-sells", "Your upsell and cross-sell items below."],
  ["smartSuggestions", "Smart suggestions", "Automatic cross-sells picked from the transaction's module (for example food after a ride). Needs Upsells & cross-sells. Successful receipts only."],
  ["discounts", "Discounts", "Promo codes and discount offers."],
  ["specialOffers", "Special offers", "Campaigns and limited-time offers, including win-back offers on abandoned or unsuccessful receipts."],
];

const fieldClass = "w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold";
const ugx = (n: number) => `UGX ${Math.round(n).toLocaleString("en-UG")}`;
const blankItem = (): TransactionReceiptAddonItem => ({
  id: `addon_${Date.now().toString(36)}`, type: "discount", title: "", body: "", promoCode: "", ctaLabel: "", ctaUrl: "", imageUrl: "", module: "all", status: "all", enabled: true,
});

export default function TransactionReceiptsPage() {
  const { user } = useAuth();
  const canManage = hasPermission(user?.adminRole ?? null, "payments.manage");
  const [data, setData] = useState<TransactionReceiptsOverview | null>(null);
  const [config, setConfig] = useState<TransactionReceiptConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testStatus, setTestStatus] = useState<TransactionReceiptStatus>("successful");
  const [testModule, setTestModule] = useState("Shopping");
  const [testEmail, setTestEmail] = useState("");
  const [testNote, setTestNote] = useState<string | null>(null);

  function apply(next: TransactionReceiptsOverview) {
    setData(next);
    setConfig(next.config);
  }

  useEffect(() => {
    if (!canManage) { setLoading(false); return; }
    api.adminTransactionReceipts().then(apply).catch((err) => setError(errorMessage(err))).finally(() => setLoading(false));
  }, [canManage]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!config) return;
    setBusy(true); setError(null); setSaved(false);
    try {
      const items = config.addons.items.filter((it) => it.title.trim());
      apply(await api.adminSetTransactionReceipts({ ...config, addons: { ...config.addons, items } }));
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setTestNote(null);
    try {
      const res = await api.adminSendTestReceipt(testStatus, testEmail.trim() || undefined, testModule);
      const extras = [res.images ? "pictures" : null, res.routeMap ? "route map" : null, res.addons ? `${res.addons} addon${res.addons === 1 ? "" : "s"}` : null].filter(Boolean);
      setTestNote(`Test ${res.module} receipt sent to ${res.to ?? "your email"}${extras.length ? ` with ${extras.join(", ")}` : ""}. Save first to preview unsaved addon changes.`);
    } catch (err) {
      setTestNote(errorMessage(err));
    }
  }

  if (!loading && !canManage) {
    return (
      <SettingsPageShell title="Transaction receipts" loading={false}>
        <p className="text-sm text-ink-500">You don&apos;t have permission to manage this.</p>
      </SettingsPageShell>
    );
  }

  const set = (patch: Partial<TransactionReceiptConfig>) => setConfig((cur) => (cur ? { ...cur, ...patch } : cur));
  const setAddons = (patch: Partial<TransactionReceiptAddons>) => setConfig((cur) => (cur ? { ...cur, addons: { ...cur.addons, ...patch } } : cur));
  const setItem = (index: number, patch: Partial<TransactionReceiptAddonItem>) =>
    setConfig((cur) => (cur ? { ...cur, addons: { ...cur.addons, items: cur.addons.items.map((it, i) => (i === index ? { ...it, ...patch } : it)) } } : cur));
  const removeItem = (index: number) => setConfig((cur) => (cur ? { ...cur, addons: { ...cur.addons, items: cur.addons.items.filter((_, i) => i !== index) } } : cur));

  return (
    <SettingsPageShell title="Transaction receipts" description="Peebee-branded receipt emails for every payment, purchase, subscription and order across all modules." loading={loading}>
      {config && data && (
        <form onSubmit={onSubmit} className="space-y-5">
          {!data.ready && (
            <section className="home-card space-y-1">
              <p className="text-sm font-semibold text-ink">Waiting for the database update</p>
              <p className="text-xs text-ink-500">Apply migration {data.migration} with the &quot;Apply reviewed database migration&quot; workflow. Until then no receipts are sent (so nobody can get a duplicate), and every payment keeps working.</p>
            </section>
          )}
          {!data.emailReady && (
            <section className="home-card space-y-1">
              <p className="text-sm font-semibold text-ink">No email provider set up</p>
              <p className="text-xs text-ink-500">Add a Resend key in Settings → Email API keys. Receipts start once a key is saved.</p>
            </section>
          )}
          <section className="home-card space-y-3">
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1" checked={config.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
              <span><span className="font-semibold">Automated receipts</span><br /><span className="text-xs text-ink-500">Master switch. Off stops every receipt below.</span></span>
            </label>
          </section>
          <section className="home-card space-y-3">
            <h2 className="text-sm font-bold text-ink">Send a receipt when a transaction is</h2>
            {STATUSES.map(([key, label, hint]) => (
              <label key={key} className={`flex items-start gap-3 text-sm ${config.enabled ? "" : "opacity-50"}`}>
                <input type="checkbox" className="mt-1" disabled={!config.enabled} checked={config[key]} onChange={(e) => set({ [key]: e.target.checked } as Partial<TransactionReceiptConfig>)} />
                <span><span className="font-semibold">{label}</span><br /><span className="text-xs text-ink-500">{hint}</span></span>
              </label>
            ))}
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1" checked={config.includeSandbox} onChange={(e) => set({ includeSandbox: e.target.checked })} />
              <span>Also send for sandbox (test) transactions</span>
            </label>
          </section>
          <section className="home-card space-y-3">
            <h2 className="text-sm font-bold text-ink">Pictures</h2>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1" checked={config.images} onChange={(e) => set({ images: e.target.checked })} />
              <span><span className="font-semibold">Item pictures</span><br /><span className="text-xs text-ink-500">Dish photos on food orders, product photos on shopping items, the course cover for Learn, and the service, campaign, channel or store picture elsewhere, when one exists.</span></span>
            </label>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1" checked={config.routeMap} onChange={(e) => set({ routeMap: e.target.checked })} />
              <span><span className="font-semibold">Route snapshot on rides and deliveries</span><br /><span className="text-xs text-ink-500">A pickup → drop-off map from the active maps provider (Google, Mapbox or MapTiler; Settings → Maps). Its key must allow static map images from any referrer, because email apps load images without one. Other providers, or rides without coordinates, show a Peebee route card instead.</span></span>
            </label>
          </section>
          <section className="home-card space-y-3">
            <h2 className="text-sm font-bold text-ink">Timing</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {NUMBERS.map(([key, label]) => (
                <div key={key} className="space-y-1">
                  <label className="text-xs font-semibold text-ink-500" htmlFor={key}>{label}</label>
                  <input id={key} inputMode="numeric" value={String(config[key])} onChange={(e) => set({ [key]: Number(e.target.value.replace(/[^\d]/g, "")) || 0 } as Partial<TransactionReceiptConfig>)} className={fieldClass} />
                </div>
              ))}
            </div>
            <p className="text-xs text-ink-500">Each transaction gets at most one email per status. A receipt never delays or fails the payment itself.</p>
          </section>
          <section className="home-card space-y-3">
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1" checked={config.addons.enabled} onChange={(e) => setAddons({ enabled: e.target.checked })} />
              <span><span className="font-semibold">Dynamic addons</span><br /><span className="text-xs text-ink-500">Upsells, cross-sells, discounts and special offers in a &quot;For you&quot; block under the receipt summary. Off by default.</span></span>
            </label>
            <div className={`space-y-3 ${config.addons.enabled ? "" : "opacity-50"}`}>
              {ADDON_SWITCHES.map(([key, label, hint]) => (
                <label key={key} className="flex items-start gap-3 text-sm">
                  <input type="checkbox" className="mt-1" disabled={!config.addons.enabled} checked={config.addons[key]} onChange={(e) => setAddons({ [key]: e.target.checked } as Partial<TransactionReceiptAddons>)} />
                  <span><span className="font-semibold">{label}</span><br /><span className="text-xs text-ink-500">{hint}</span></span>
                </label>
              ))}
              <div className="max-w-[220px] space-y-1">
                <label className="text-xs font-semibold text-ink-500" htmlFor="maxPerEmail">Most addons per email</label>
                <input id="maxPerEmail" inputMode="numeric" disabled={!config.addons.enabled} value={String(config.addons.maxPerEmail)} onChange={(e) => setAddons({ maxPerEmail: Math.min(6, Math.max(1, Number(e.target.value.replace(/[^\d]/g, "")) || 1)) })} className={fieldClass} />
              </div>
            </div>
          </section>
          <section className="home-card space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-ink">Addon items</h2>
              <button type="button" onClick={() => setAddons({ items: [...config.addons.items, blankItem()] })} className="rounded-xl bg-ink px-3 py-2 text-sm font-semibold text-cream">Add item</button>
            </div>
            {config.addons.items.length === 0 && <p className="text-xs text-ink-500">No items yet. Add a discount, special offer, upsell or cross-sell. Each one shows only on receipts that match its module and status.</p>}
            {config.addons.items.map((it, i) => (
              <div key={it.id} className="space-y-3 rounded-xl border border-[var(--border-faint)] p-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <Select id={`type-${i}`} label="Type" value={it.type} onChange={(v) => setItem(i, { type: v as TransactionReceiptAddonType })} options={ADDON_TYPES} />
                  <Select id={`module-${i}`} label="Module" value={it.module} onChange={(v) => setItem(i, { module: v })} options={[["all", "All modules"], ...data.modules.map((m) => [m, m] as [string, string])]} />
                  <Select id={`status-${i}`} label="Status" value={it.status} onChange={(v) => setItem(i, { status: v as TransactionReceiptAddonItem["status"] })} options={[["all", "All statuses"], ...STATUSES.map(([k, l]) => [k, l] as [string, string])]} />
                  <label className="flex items-end gap-2 pb-2.5 text-sm"><input type="checkbox" checked={it.enabled} onChange={(e) => setItem(i, { enabled: e.target.checked })} /> Enabled</label>
                </div>
                <Text id={`title-${i}`} label="Title" value={it.title} onChange={(v) => setItem(i, { title: v })} />
                <Text id={`body-${i}`} label="Subtitle / body" value={it.body} onChange={(v) => setItem(i, { body: v })} />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Text id={`code-${i}`} label="Promo code (optional)" value={it.promoCode} onChange={(v) => setItem(i, { promoCode: v.toUpperCase() })} />
                  <Text id={`cta-${i}`} label="Button label" value={it.ctaLabel} onChange={(v) => setItem(i, { ctaLabel: v })} />
                  <Text id={`link-${i}`} label="Button link (https:// or /path)" value={it.ctaUrl} onChange={(v) => setItem(i, { ctaUrl: v })} />
                </div>
                <Text id={`img-${i}`} label="Image URL (optional, https:// or /path)" value={it.imageUrl} onChange={(v) => setItem(i, { imageUrl: v })} />
                <button type="button" onClick={() => removeItem(i)} className="text-sm font-semibold text-ink underline">Remove</button>
              </div>
            ))}
          </section>
          <SettingsSaveBar busy={busy} error={error} saved={saved} />
          <section className="home-card space-y-3">
            <h2 className="text-sm font-bold text-ink">Send a test receipt</h2>
            <p className="text-xs text-ink-500">Previews the pictures, route snapshot and saved dynamic addons for the module you pick (addons are shown even while their master switch is off).</p>
            <div className="flex flex-wrap items-end gap-3">
              <Select id="testModule" label="Module" value={testModule} onChange={setTestModule} options={data.testModules.map((m) => [m, m] as [string, string])} />
              <Select id="testStatus" label="Status" value={testStatus} onChange={(v) => setTestStatus(v as TransactionReceiptStatus)} options={STATUSES.map(([k, l]) => [k, l] as [string, string])} />
              <div className="min-w-[200px] flex-1 space-y-1">
                <label className="text-xs font-semibold text-ink-500" htmlFor="testEmail">Email (blank = your admin email)</label>
                <input id="testEmail" type="email" value={testEmail} onChange={(e) => setTestEmail(e.target.value)} className={fieldClass} />
              </div>
              <button type="button" onClick={sendTest} className="rounded-xl bg-ink px-4 py-2.5 text-sm font-semibold text-cream">Send test</button>
            </div>
            {testNote && <p className="text-xs text-ink-500">{testNote}</p>}
          </section>
          <section className="home-card space-y-3">
            <h2 className="text-sm font-bold text-ink">Recent receipts</h2>
            {data.counts.length > 0 && (
              <p className="text-xs text-ink-500">Last 7 days: {data.counts.map((c) => `${c.count} ${c.status} ${c.outcome}`).join(" · ")}</p>
            )}
            {data.recent.length === 0 ? (
              <p className="text-xs text-ink-500">No receipts yet.</p>
            ) : (
              <ul className="divide-y divide-[var(--border-faint)] text-sm">
                {data.recent.map((r) => (
                  <li key={`${r.sourceType}-${r.sourceId}-${r.status}`} className="flex items-start justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="font-semibold">{r.module ?? r.sourceType}</span> · {r.status}<br />
                      <span className="text-xs text-ink-500">{r.reference} · {r.email ?? "no email"} · {r.createdAt}{r.error ? ` · ${r.error}` : ""}</span>
                    </span>
                    <span className="shrink-0 text-right"><span className="font-semibold">{ugx(r.amount)}</span><br /><span className="text-xs text-ink-500">{r.outcome}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </form>
      )}
    </SettingsPageShell>
  );
}

function Text({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="space-y-1">
      <label className="text-xs font-semibold text-ink-500" htmlFor={id}>{label}</label>
      <input id={id} value={value} onChange={(e) => onChange(e.target.value)} className={fieldClass} />
    </div>
  );
}

function Select({ id, label, value, onChange, options }: { id: string; label: string; value: string; onChange: (value: string) => void; options: Array<[string, string]> }) {
  return (
    <div className="space-y-1">
      <label className="text-xs font-semibold text-ink-500" htmlFor={id}>{label}</label>
      <PeebeeSelect sizing="stretch" id={id} value={value} onValueChange={(__val) => onChange(__val)} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px]">
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </PeebeeSelect>
    </div>
  );
}
