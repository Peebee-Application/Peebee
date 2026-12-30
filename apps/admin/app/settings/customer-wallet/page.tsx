"use client";

import { hasPermission } from "@peebee/shared";
import { ArrowUpRight, Bell, Gauge, PlusCircle, Shield } from "lucide-react";
import { useEffect, useState } from "react";
import { SettingsPageShell, SettingsSaveBar } from "../../../components/SettingsPageShell";
import { SectionCard, SectionNav } from "../../../components/ui/AdminKit";
import { Switch } from "../../../components/ui/Switch";
import { api, errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

const FIELDS = [
  ["walletMaxAccounts", "Accounts per customer, including Main", "number"],
  ["walletSuggestedNames", "Suggested account names, comma-separated", "text"],
  ["walletTransferPerHour", "Sends per hour", "number"],
  ["walletLookupPerHour", "Name checks per hour", "number"],
  ["walletShareInvitePerHour", "Share invites per hour", "number"],
  ["walletContactsMax", "Saved contacts", "number"],
  ["walletRequestExpiryHours", "Request expiry (hours)", "number"],
  ["walletRequestMaxOpen", "Open requests at once", "number"],
  ["walletRequestLaterHours", "Later snooze (hours)", "number"],
  ["walletRequestPerHour", "Requests created per hour", "number"],
  ["walletIdempotencyHours", "Send key retention (hours)", "number"],
  ["purposeAccountMaxPerUser", "Purpose Accounts per customer", "number"],
  ["purposeAccountDefaultMonthlyLimitUgx", "Purpose Account default monthly cap (UGX)", "number"],
  ["purposeAccountMaxMonthlyLimitUgx", "Purpose Account max monthly cap (UGX)", "number"],
  ["clearanceRequestExpiryHours", "Send for Clearance expiry (hours)", "number"],
  ["clearanceRequestMaxAmountUgx", "Send for Clearance max amount (UGX)", "number"],
  ["clearanceAllowedModes", "Send for Clearance enabled modes", "text"],
  ["careFamilyAllowedWithdrawalModes", "Family Care allowed presets", "text"],
] as const;

const ALERTS = [
  ["walletAlertEmail", "Email"],
  ["walletAlertSms", "SMS"],
  ["walletAlertChat", "Peebee chat"],
  ["walletAlertNotifications", "Notifications"],
  ["walletAlertPush", "Web push"],
] as const;

const SWITCHES = [
  ["providerWalletTransfersEnabled", "Provider owners may move work-wallet funds to their personal wallet"],
  ["walletFreezeEnabled", "Customers can freeze an account"],
  ["walletSendFromShared", "Allow sends from shared accounts"],
  ["walletContactNicknames", "Saved contacts can have nicknames"],
  ["walletIncludeFrozenInTotal", "Include frozen accounts in home total"],
  ["walletRequestsEnabled", "Customers can request money"],
  ["walletRequestContactsOnly", "Requests only to saved contacts"],
  ["walletRequestAllowCancel", "Requester can cancel open requests"],
  ["walletRequestDeclinesVisible", "Show declined request status"],
  ["walletRequestNotify", "Highlight incoming requests in wallet"],
  ["purposeAccountsEnabled", "Enable Peebee Purpose Accounts"],
  ["careFamilyApproversControlDestination", "Family Care approvers control withdrawal destination"],
  ["clearanceRequestsEnabled", "Enable Send for Clearance across apps"],
] as const;

const SECTIONS = [
  { id: "limits", label: "Limits" },
  { id: "controls", label: "Top-up & Controls" },
  { id: "transfers", label: "Transfers & Rules" },
  { id: "alerts", label: "Alerts" },
];

export default function CustomerWalletSettingsPage() {
  const { user } = useAuth();
  const canManagePayments = hasPermission(user?.adminRole ?? null, "payments.manage");
  const [activeSection, setActiveSection] = useState("limits");
  const [walletUnverifiedCap, setWalletUnverifiedCap] = useState("");
  const [walletVerifiedCap, setWalletVerifiedCap] = useState("");
  const [walletMaxTopup, setWalletMaxTopup] = useState("");
  const [text, setText] = useState<Record<string, string>>({});
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [settingsReady, setSettingsReady] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!canManagePayments) {
      setSettingsReady(false);
      setLoading(false);
      return;
    }
    let current = true;
    setLoading(true);
    setSettingsReady(false);
    setError(null);
    api
      .getSettings()
      .then(({ settings }) => {
        if (!current) return;
        setSettingsReady(true);
        setWalletUnverifiedCap(String(settings.walletUnverifiedCap));
        setWalletVerifiedCap(String(settings.walletVerifiedCap));
        setWalletMaxTopup(String(settings.walletMaxTopup));
        const next: Record<string, string> = {};
        for (const [key] of FIELDS) next[key] = String(settings[key] ?? "");
        setText(next);
        const on: Record<string, boolean> = {};
        for (const [key] of SWITCHES) on[key] = Boolean(settings[key]);
        for (const [key] of ALERTS) {
          on[`${key}Sent`] = Boolean(settings[`${key}Sent` as keyof typeof settings]);
          on[`${key}Received`] = Boolean(settings[`${key}Received` as keyof typeof settings]);
        }
        setFlags(on);
      })
      .catch((err) => {
        if (current) setError(errorMessage(err));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [canManagePayments, loadAttempt]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canManagePayments || !settingsReady || loading || busy) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const payload: Record<string, unknown> = {
        walletUnverifiedCap: Number(walletUnverifiedCap),
        walletVerifiedCap: Number(walletVerifiedCap),
        walletMaxTopup: Number(walletMaxTopup),
      };
      for (const [key, , kind] of FIELDS) {
        payload[key] = kind === "number" ? Number(text[key]) : text[key];
      }
      for (const [key] of SWITCHES) payload[key] = Boolean(flags[key]);
      for (const [key] of ALERTS) {
        payload[`${key}Sent`] = Boolean(flags[`${key}Sent`]);
        payload[`${key}Received`] = Boolean(flags[`${key}Received`]);
      }
      await api.adminUpdateSettings(payload as never);
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function jumpTo(id: string) {
    setActiveSection(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <SettingsPageShell eyebrow="Finance & Pricing" title="Customer wallet" loading={loading}>
      {!canManagePayments ? (
        <p className="text-sm text-ink-500">You don&apos;t have permission to manage wallet settings.</p>
      ) : !loading && !settingsReady ? (
        <div className="admin-card space-y-3 p-5">
          <p role="alert" className="text-sm text-ink">
            {error ?? "Current settings couldn\u2019t be loaded. No changes can be made until they load."}
          </p>
          <button
            type="button"
            className="admin-btn-gold px-4 py-2 text-xs font-bold"
            onClick={() => {
              setLoading(true);
              setLoadAttempt((count) => count + 1);
            }}
          >
            Try again
          </button>
        </div>
      ) : (
        <div className="flex flex-col items-stretch gap-4 md:flex-row md:items-start md:gap-5">
          <SectionNav items={SECTIONS} activeId={activeSection} onSelect={jumpTo} />

          <form onSubmit={onSubmit} className="min-w-0 flex-1 space-y-5 pb-20 md:pb-0">
            {/* Limits */}
            <SectionCard id="limits" icon={Gauge} title="Limits">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="wallet-verified-cap" className="text-xs font-medium text-ink-500">Max balance (verified)</label>
                  <div className="field-box flex items-center gap-2 rounded-xl border border-[var(--border-faint)] px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-ink-500">UGX</span>
                    <input
                      id="wallet-verified-cap"
                      type="number"
                      value={walletVerifiedCap}
                      onChange={(e) => {
                        setWalletVerifiedCap(e.target.value);
                        setSaved(false);
                      }}
                      className="w-full text-sm font-bold text-ink outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="wallet-max-topup" className="text-xs font-medium text-ink-500">Max single top-up</label>
                  <div className="field-box flex items-center gap-2 rounded-xl border border-[var(--border-faint)] px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-ink-500">UGX</span>
                    <input
                      id="wallet-max-topup"
                      type="number"
                      value={walletMaxTopup}
                      onChange={(e) => {
                        setWalletMaxTopup(e.target.value);
                        setSaved(false);
                      }}
                      className="w-full text-sm font-bold text-ink outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="wallet-unverified-cap" className="text-xs font-medium text-ink-500">Unverified cap (UGX)</label>
                  <div className="field-box flex items-center gap-2 rounded-xl border border-[var(--border-faint)] px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-ink-500">UGX</span>
                    <input
                      id="wallet-unverified-cap"
                      type="number"
                      value={walletUnverifiedCap}
                      onChange={(e) => {
                        setWalletUnverifiedCap(e.target.value);
                        setSaved(false);
                      }}
                      className="w-full text-sm font-bold text-ink outline-none"
                    />
                  </div>
                </div>
              </div>
            </SectionCard>

            {/* Top-up & Controls */}
            <SectionCard id="controls" icon={PlusCircle} title="Controls & features" noPadding>
              <div className="divide-y divide-[var(--border-faint)]">
                {SWITCHES.map(([key, label]) => (
                  <label key={key} className="px-5 py-3.5">
                    <Switch
                      checked={Boolean(flags[key])}
                      onChange={(e) => {
                        setFlags({ ...flags, [key]: e.target.checked });
                        setSaved(false);
                      }}
                    />
                    <span className="text-sm font-semibold text-ink">{label}</span>
                  </label>
                ))}
              </div>
            </SectionCard>

            {/* Transfers & Rules */}
            <SectionCard id="transfers" icon={ArrowUpRight} title="Transfers & rules">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {FIELDS.map(([key, label, kind]) => (
                  <div key={key} className="space-y-1.5">
                    <label className="text-xs font-medium text-ink-500">{label}</label>
                    <input
                      type={kind}
                      value={text[key] ?? ""}
                      onChange={(e) => {
                        setText({ ...text, [key]: e.target.value });
                        setSaved(false);
                      }}
                      className="w-full px-3.5 py-2.5 text-sm font-semibold text-ink"
                    />
                  </div>
                ))}
              </div>
            </SectionCard>

            {/* Alerts */}
            <SectionCard id="alerts" icon={Bell} title="Transfer alerts" noPadding>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Channel</th>
                    <th className="text-right">Sent</th>
                    <th className="text-right">Received</th>
                  </tr>
                </thead>
                <tbody>
                  {ALERTS.map(([key, label]) => (
                    <tr key={key}>
                      <td className="font-semibold text-ink">{label}</td>
                      <td className="text-right">
                        <Switch
                          checked={Boolean(flags[`${key}Sent`])}
                          onChange={(e) => {
                            setFlags({ ...flags, [`${key}Sent`]: e.target.checked });
                            setSaved(false);
                          }}
                          aria-label={`${label} sent alerts`}
                        />
                      </td>
                      <td className="text-right">
                        <Switch
                          checked={Boolean(flags[`${key}Received`])}
                          onChange={(e) => {
                            setFlags({ ...flags, [`${key}Received`]: e.target.checked });
                            setSaved(false);
                          }}
                          aria-label={`${label} received alerts`}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </SectionCard>

            <SettingsSaveBar
              busy={busy}
              error={error}
              saved={saved}
              onDiscard={() => setLoadAttempt((n) => n + 1)}
            />
          </form>
        </div>
      )}
    </SettingsPageShell>
  );
}
