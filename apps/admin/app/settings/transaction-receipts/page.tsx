"use client";

import { hasPermission, type TransactionReceiptConfig, type TransactionReceiptStatus, type TransactionReceiptsOverview } from "@peebee/shared";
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

const NUMBERS: Array<[keyof TransactionReceiptConfig, string]> = [
  ["pendingAfterMinutes", "Send pending after (minutes)"],
  ["abandonAfterMinutes", "Treat as abandoned after (minutes)"],
  ["lookbackHours", "Background check looks back (hours)"],
];

const ugx = (n: number) => `UGX ${Math.round(n).toLocaleString("en-UG")}`;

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
      apply(await api.adminSetTransactionReceipts(config));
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
      const res = await api.adminSendTestReceipt(testStatus, testEmail.trim() || undefined);
      setTestNote(`Test receipt sent to ${res.to ?? "your email"}.`);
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
            <h2 className="text-sm font-bold text-ink">Timing</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {NUMBERS.map(([key, label]) => (
                <div key={key} className="space-y-1">
                  <label className="text-xs font-semibold text-ink-500" htmlFor={key}>{label}</label>
                  <input id={key} inputMode="numeric" value={String(config[key])} onChange={(e) => set({ [key]: Number(e.target.value.replace(/[^\d]/g, "")) || 0 } as Partial<TransactionReceiptConfig>)} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold" />
                </div>
              ))}
            </div>
            <p className="text-xs text-ink-500">Each transaction gets at most one email per status. A receipt never delays or fails the payment itself.</p>
          </section>
          <SettingsSaveBar busy={busy} error={error} saved={saved} />
          <section className="home-card space-y-3">
            <h2 className="text-sm font-bold text-ink">Send a test receipt</h2>
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-500" htmlFor="testStatus">Status</label>
                <select id="testStatus" value={testStatus} onChange={(e) => setTestStatus(e.target.value as TransactionReceiptStatus)} className="rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px]">
                  {STATUSES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </div>
              <div className="min-w-[200px] flex-1 space-y-1">
                <label className="text-xs font-semibold text-ink-500" htmlFor="testEmail">Email (blank = your admin email)</label>
                <input id="testEmail" type="email" value={testEmail} onChange={(e) => setTestEmail(e.target.value)} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold" />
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
