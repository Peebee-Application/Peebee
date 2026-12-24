"use client";

import { useEffect, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { Switch } from "../ui/Switch";

type OptionalView = Awaited<ReturnType<typeof api.adminGetStageOptionalSettings>>;
type FeatureKey = keyof OptionalView["flags"];

const OPTIONAL_FEATURES: { key: FeatureKey; label: string; detail: string; liveUnlock?: boolean }[] = [
  { key: "disputes_live", label: "Unlock Private Cash Disputes in Live", detail: "Allows migration 0277 private cash disputes on approved live stages (defaults OFF).", liveUnlock: true },
  { key: "offline_live", label: "Unlock Offline Requests in Live", detail: "Allows migration 0275 offline cash & prospect outbox on approved live stages (defaults OFF).", liveUnlock: true },
  { key: "installments_live", label: "Unlock Installment Schedules in Live", detail: "Allows migration 0276 consented installment schedules on approved live stages (defaults OFF).", liveUnlock: true },
  { key: "corrections_live", label: "Unlock Fine Disputes & Payout Recovery in Live", detail: "Allows migration 0295 fine disputes with compensating refunds and exceptional payout recovery on approved live stages (defaults OFF).", liveUnlock: true },
  { key: "repayment_reminders", label: "Automated Loan Repayment Reminders", detail: "Scheduled privacy-safe push (and optional SMS) reminders before/after due dates." },
  { key: "default_tracking", label: "Loan Default Marking & Write-Off", detail: "Explicit 2-officer independent review to mark overdue loans defaulted or record write-offs." },
  { key: "social_fund", label: "Separate Social / Welfare / Emergency Fund", detail: "Isolated welfare pot with officer confirmation and 2-officer emergency grant approvals." },
  { key: "offline_loan_approval", label: "Staged Offline Loan Approvals", detail: "Officers stage loan votes offline; online sync re-verifies current mandate. Never disburses offline." },
  { key: "live_sms", label: "Live SMS Delivery Transport", detail: "Uses Peebee's configured Africa's Talking / Twilio gateway for privacy-safe reminders." },
];

export function StageOptionalSettings() {
  const [view, setView] = useState<OptionalView | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void api
      .adminGetStageOptionalSettings()
      .then((v) => {
        if (active) setView(v);
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, []);

  async function toggle(key: FeatureKey) {
    if (!view) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await api.adminSetStageOptionalSetting(key, !view.flags[key]);
      setView(next);
      setNotice(`Updated ${key} (${next.flags[key] ? "ON" : "OFF"}).`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-5 space-y-3 rounded-2xl bg-[rgb(var(--surface-card))] p-4">
      <h2 className="text-sm font-bold text-ink">Optional Rider RSLA capabilities &amp; Live unlocks</h2>
      <p className="text-xs text-ink-500">
        Independent from Clarion Circles. Every switch defaults OFF. Migration 0293: {view?.schemaReady ? "ready" : "pending"}. SMS provider: {view?.smsProvider ?? "simulator"} ({view?.smsCredentialsPresent ? "credentials present" : "no credentials"}).
      </p>
      {view &&
        OPTIONAL_FEATURES.map((item) => {
          const checked = view.flags[item.key];
          const missingReq =
            (!item.liveUnlock && !view.schemaReady) ||
            (item.key === "disputes_live" && !view.disputesReady) ||
            (item.key === "offline_live" && !view.offlineReady) ||
            (item.key === "installments_live" && !view.installmentsReady) ||
            (item.key === "corrections_live" && !view.correctionsReady) ||
            (item.key === "live_sms" && !view.smsCredentialsPresent);
          return (
            <label key={item.key} className="flex items-start gap-2.5">
              <Switch
                checked={checked}
                disabled={busy || (!checked && missingReq)}
                onChange={() => void toggle(item.key)}
              />
              <span>
                <span className="block text-sm font-semibold text-ink">{item.label}</span>
                <span className="block text-xs text-ink-500">{item.detail}</span>
              </span>
            </label>
          );
        })}
      {notice && (
        <p role="status" className="text-xs text-ink-500">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
