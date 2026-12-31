"use client";

import { Fold } from "../../../components/Fold";
import { Switch } from "../../../components/ui/Switch";
import {
  hasPermission,
  type PlatformEnvironment,
  type PaymentCredentialFieldStatus,
  type PaymentProviderIdentity,
  type PaymentProviderInfo,
} from "@peebee/shared";
import { AlertTriangle, CreditCard, FlaskConical, KeyRound, Smartphone } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { SettingsPageShell, SettingsSaveBar } from "../../../components/SettingsPageShell";
import {
  SectionCard,
  SectionNav,
  SlideOverDrawer,
  StatusPill,
} from "../../../components/ui/AdminKit";
import { api, errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

import { ProfilesAndRoutingSection } from "../../../components/payments/ProfilesAndRoutingSection";
import { BillsSettingsSection } from "../../../components/payments/BillsSettingsSection";

const ALL_PROVIDERS: PaymentProviderIdentity[] = [
  "pesapal",
  "rukapay",
  "payway",
  "interswitch",
  "flutterwave",
  "mtn",
  "airtel",
  "yo",
];
const PAYMENT_SECTIONS = [
  { id: "aggregators", label: "Aggregators" },
  { id: "key-profiles", label: "Key profiles" },
  { id: "routing", label: "Module & unit routing" },
  { id: "bills", label: "Bill payments" },
  { id: "demo-mode", label: "Demo mode" },
  { id: "checkout-screen", label: "Checkout screen" },
];

export default function PaymentsSettingsPage() {
  const { user } = useAuth();
  const canManagePayments = hasPermission(user?.adminRole ?? null, "payments.manage");
  const [activeSection, setActiveSection] = useState("aggregators");
  const [keysProvider, setKeysProvider] = useState<PaymentProviderIdentity | null>(null);
  const [activeProviders, setActiveProviders] = useState<PaymentProviderIdentity[]>(["yo"]);
  const [paymentsDemoMode, setPaymentsDemoMode] = useState(false);
  const [directMobileMoney, setDirectMobileMoney] = useState(true);
  const [directCard, setDirectCard] = useState(false);
  const [pendingTimeout, setPendingTimeout] = useState("10");
  const [lateWatchHours, setLateWatchHours] = useState("24");
  const [verifyNumbers, setVerifyNumbers] = useState(false);
  const [platformEnvironment, setPlatformEnvironment] = useState<PlatformEnvironment>("live");
  const [providerInfo, setProviderInfo] = useState<PaymentProviderInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [settingsReady, setSettingsReady] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function refreshIntegrations() {
    return api.adminIntegrations().then((res) => setProviderInfo(res.integrations.mobileMoney.providers));
  }

  useEffect(() => {
    if (!canManagePayments) { setSettingsReady(false); setLoading(false); return; }
    let current = true;
    setLoading(true);
    setSettingsReady(false);
    setError(null);
    Promise.all([api.getSettings(), api.adminIntegrations()])
      .then(([settingsRes, integrationsRes]) => {
        if (!current) return;
        setSettingsReady(true);
        setActiveProviders(settingsRes.settings.paymentsActiveProviders);
        setPaymentsDemoMode(settingsRes.settings.paymentsDemoMode);
        setDirectMobileMoney(settingsRes.settings.paymentsFlutterwaveDirectMobileMoney);
        setDirectCard(settingsRes.settings.paymentsFlutterwaveDirectCard);
        setPendingTimeout(String(settingsRes.settings.paymentsPendingTimeoutMinutes ?? 10));
        setLateWatchHours(String(settingsRes.settings.paymentsLateWatchHours ?? 24));
        setVerifyNumbers(!!settingsRes.settings.withdrawalNumbersRequireVerification);
        setPlatformEnvironment(settingsRes.settings.platformEnvironment);
        setProviderInfo(integrationsRes.integrations.mobileMoney.providers);
      })
      .catch((err) => { if (current) setError(errorMessage(err)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [canManagePayments, loadAttempt]);

  function toggleProvider(provider: PaymentProviderIdentity) {
    setActiveProviders((prev) => (prev.includes(provider) ? prev.filter((p) => p !== provider) : [...prev, provider]));
  }

  function makePrimary(provider: PaymentProviderIdentity) {
    setActiveProviders((prev) => [provider, ...prev.filter((p) => p !== provider)]);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canManagePayments || !settingsReady || loading || busy) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const res = await api.adminUpdateSettings({
        paymentsActiveProviders: activeProviders.length > 0 ? activeProviders : (["yo"] as PaymentProviderIdentity[]),
        paymentsDemoMode,
        paymentsFlutterwaveDirectMobileMoney: directMobileMoney,
        paymentsFlutterwaveDirectCard: directCard,
        paymentsPendingTimeoutMinutes: Math.min(1440, Math.max(0, Math.floor(Number(pendingTimeout)) || 0)),
        paymentsLateWatchHours: Math.min(168, Math.max(0, Math.floor(Number(lateWatchHours)) || 0)),
        withdrawalNumbersRequireVerification: verifyNumbers,
      });
      setActiveProviders(res.settings.paymentsActiveProviders);
      setPaymentsDemoMode(res.settings.paymentsDemoMode);
      setDirectMobileMoney(res.settings.paymentsFlutterwaveDirectMobileMoney);
      setDirectCard(res.settings.paymentsFlutterwaveDirectCard);
      setPendingTimeout(String(res.settings.paymentsPendingTimeoutMinutes ?? 10));
      setLateWatchHours(String(res.settings.paymentsLateWatchHours ?? 24));
      setVerifyNumbers(!!res.settings.withdrawalNumbersRequireVerification);
      await refreshIntegrations();
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!loading && !canManagePayments) {
    return (
      <SettingsPageShell title="Payments" loading={false}>
        <p className="text-sm text-ink-500">You don&apos;t have permission to manage payments.</p>
      </SettingsPageShell>
    );
  }

  if (!loading && !settingsReady) {
    return <SettingsPageShell title="Payments" loading={false}>
      <div className="home-card space-y-3">
        <p role="alert" className="text-sm text-ink">Current settings couldn’t be loaded. No changes can be made until they load.</p>
        <button type="button" className="admin-btn-gold px-4 py-2" onClick={() => { setLoading(true); setLoadAttempt(count => count + 1); }}>Try again</button>
      </div>
    </SettingsPageShell>;
  }

  const drawerInfo = keysProvider ? providerInfo.find((p) => p.key === keysProvider) ?? null : null;

  function jumpTo(id: string) {
    setActiveSection(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <SettingsPageShell
      eyebrow="Finance & Pricing"
      title="Payments"
      loading={loading}
      actions={
        <StatusPill tone={paymentsDemoMode ? "amber" : "green"}>
          {paymentsDemoMode ? "Demo mode on" : "Demo mode off"}
        </StatusPill>
      }
    >
      <div className="flex flex-col items-stretch gap-4 md:flex-row md:items-start md:gap-5">
        <SectionNav items={PAYMENT_SECTIONS} activeId={activeSection} onSelect={jumpTo} />

        <form onSubmit={onSubmit} className="min-w-0 flex-1 space-y-5 pb-20 md:pb-0">
          {platformEnvironment === "sandbox" && (
            <section className="rounded-2xl border border-gold/40 bg-[#fdf3df] p-4 dark:bg-amber-500/10">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#9a6b16]" strokeWidth={2} aria-hidden />
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-bold text-ink">Live payments are blocked by Sandbox platform state</p>
                  <p className="text-xs text-ink-500">
                    Turning Demo mode off is not enough while the whole platform is in Sandbox.
                  </p>
                  <Link href="/settings/platform" className="inline-block text-xs font-bold text-[#9a7a16] underline">
                    Review Platform state
                  </Link>
                </div>
              </div>
            </section>
          )}

          {/* Aggregators Card matching payments.png */}
          <SectionCard
            id="aggregators"
            icon={CreditCard}
            title="Aggregators"
            noPadding
            right={<span className="text-xs font-medium text-ink-500">First on, first used</span>}
          >
            <div className="divide-y divide-[var(--border-faint)]">
              {ALL_PROVIDERS.map((provider) => {
                const info = providerInfo.find((p) => p.key === provider);
                const isActive = activeProviders.includes(provider);
                const isPrimary = isActive && activeProviders[0] === provider;
                return (
                  <div
                    key={provider}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="text-sm font-bold text-ink">
                        {info?.displayName ?? provider}
                      </span>
                      {isPrimary && <StatusPill tone="gold">Primary</StatusPill>}
                      {info?.supportsBills && <StatusPill tone="muted">Bills</StatusPill>}
                      {info?.supportsDisbursement && <StatusPill tone="muted">Payouts</StatusPill>}
                      {!info?.configured && <StatusPill tone="amber">No keys</StatusPill>}
                      {info?.configured && info.testMode && <StatusPill tone="amber">Test keys</StatusPill>}
                      {isActive && !isPrimary && (
                        <button
                          type="button"
                          onClick={() => makePrimary(provider)}
                          className="text-xs font-bold text-[#9a7a16] hover:underline"
                        >
                          Make primary
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      {info && info.credentialFields.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setKeysProvider(provider)}
                          className="admin-btn-secondary h-9 px-3.5 text-xs font-bold"
                        >
                          <KeyRound className="h-3.5 w-3.5" aria-hidden />
                          Set keys
                        </button>
                      )}
                      <Switch
                        checked={isActive}
                        onChange={() => toggleProvider(provider)}
                        aria-label={`Toggle ${info?.displayName ?? provider}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </SectionCard>

          <ProfilesAndRoutingSection />

          <BillsSettingsSection />

          {/* Demo Mode Card */}
          <SectionCard id="demo-mode" icon={FlaskConical} title="Demo mode" noPadding>
            <label className="px-5 py-4">
              <Switch
                checked={paymentsDemoMode}
                onChange={(e) => setPaymentsDemoMode(e.target.checked)}
              />
              <span>
                <span className="block text-sm font-bold text-ink">Simulate every payment</span>
                <span className="mt-0.5 block text-xs text-ink-500">
                  Saved keys stay untouched
                </span>
              </span>
            </label>
          </SectionCard>

          <div id="checkout-screen">
          <Fold head={<div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-[#b58f1d]" aria-hidden />
              <div>
                <h2 className="text-sm font-extrabold text-ink">Checkout screen</h2>
                <p className="mt-0.5 text-xs text-ink-500">
                  Choose between Peebee&apos;s in-app screen and Flutterwave&apos;s hosted payment page.
                </p>
              </div>
            </div>}>
          <label
            className={`flex items-start gap-2.5 rounded-xl border p-3 ${directMobileMoney ? "border-gold/40 bg-gold/5" : "border-[var(--border-faint)]"}`}
          >
            <Switch checked={directMobileMoney} onChange={(e) => setDirectMobileMoney(e.target.checked)} />
            <span>
              <span className="text-sm font-semibold text-ink">Direct mobile money</span>
              <span className="mt-0.5 block text-xs text-ink-500">
                On: the MTN / Airtel approval prompt goes straight to the customer&apos;s phone and they never leave
                the app. Off: customers pay on Flutterwave&apos;s mobile money page.
              </span>
            </span>
          </label>
          <label
            className={`flex items-start gap-2.5 rounded-xl border p-3 ${directCard ? "border-gold/40 bg-gold/5" : "border-[var(--border-faint)]"}`}
          >
            <Switch checked={directCard} onChange={(e) => setDirectCard(e.target.checked)} />
            <span>
              <span className="text-sm font-semibold text-ink">Direct card payments</span>
              <span className="mt-0.5 block text-xs text-ink-500">
                On: customers type their card into Peebee&apos;s own form. Card details pass through Peebee&apos;s
                server, so turn this on only once PCI DSS accreditation is verified, and after saving
                Flutterwave&apos;s Encryption key above. Off (default): customers pay on Flutterwave&apos;s hosted
                card page.
              </span>
              {directCard && !providerInfo.find((p) => p.key === "flutterwave")?.credentialFields.find((f) => f.key === "encryptionKey")?.set && (
                <span className="mt-1 block text-xs font-semibold text-gold">
                  No Flutterwave Encryption key saved yet — cards will keep using the hosted page until you add it.
                </span>
              )}
            </span>
          </label>
        </Fold>
        <Fold head={<div>
            <h2 className="text-sm font-semibold text-ink">Pending payments</h2>
            <p className="mt-0.5 text-xs text-ink-500">
              If a customer&apos;s mobile money or card payment is still unconfirmed after this many minutes, Peebee
              stops waiting and marks it failed so they can try again and the order isn&apos;t held. Payouts never time
              out. 0 waits indefinitely.
            </p>
          </div>}>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-ink-500">Minutes before a pending payment fails</span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={1440}
              value={pendingTimeout}
              onChange={(e) => setPendingTimeout(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-ink-500">Hours to keep watching for a late approval</span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={168}
              value={lateWatchHours}
              onChange={(e) => setLateWatchHours(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
            />
            <span className="block text-xs text-ink-500">
              A customer can still approve the prompt after it timed out. For this long Peebee keeps asking the provider,
              and if the payment did go through, the amount is added to the customer&apos;s Peebee wallet and they are told.
              0 stops watching the moment a payment times out.
            </span>
          </label>
        </Fold>
        <Fold head={<div>
            <h2 className="text-sm font-semibold text-ink">Withdrawal numbers</h2>
            <p className="mt-0.5 text-xs text-ink-500">
              Cash-outs by riders, car drivers and customers can only go to a mobile money number the owner has proved
              is theirs with a code texted to that number. Riders and customers verify under their saved withdrawal
              numbers. Needs the SMS provider to be set up and the number-verification database update applied; until
              then this can&apos;t be switched on.
            </p>
          </div>}>
          <label
            className={`flex items-start gap-2.5 rounded-xl border p-3 ${verifyNumbers ? "border-gold/40 bg-gold/5" : "border-[var(--border-faint)]"}`}
          >
            <Switch checked={verifyNumbers} onChange={(e) => setVerifyNumbers(e.target.checked)} />
            <span>
              <span className="text-sm font-semibold text-ink">Require a verified number to withdraw</span>
              <span className="mt-0.5 block text-xs text-ink-500">
                On: a withdrawal to an unverified or unsaved number is refused with a message that says how to verify it.
                Off: any saved number works, as before.
              </span>
            </span>
          </label>
            </Fold>
          </div>
          <SettingsSaveBar
            busy={busy}
            error={error}
            saved={saved}
            onDiscard={() => setLoadAttempt((c) => c + 1)}
          />
        </form>
      </div>

      <SlideOverDrawer
        open={Boolean(drawerInfo)}
        onClose={() => setKeysProvider(null)}
        eyebrow="Aggregator keys"
        title={drawerInfo?.displayName ?? ""}
      >
        {drawerInfo && keysProvider && (
          <CredentialFieldsForm
            provider={keysProvider}
            displayName={drawerInfo.displayName}
            fields={drawerInfo.credentialFields}
            onSaved={async () => {
              await refreshIntegrations();
              setKeysProvider(null);
            }}
          />
        )}
      </SlideOverDrawer>
    </SettingsPageShell>
  );
}

/**
 * Per-provider API credential inputs, saved independently of the main
 * "Save settings" button below — these hit their own endpoint immediately
 * (see api.adminSavePaymentCredentials) rather than riding along with the
 * rest of the form, since a wrong key here should fail loudly on its own,
 * not get silently bundled into an otherwise-successful settings save.
 */
function CredentialFieldsForm({
  provider,
  displayName,
  fields,
  onSaved,
}: {
  provider: PaymentProviderIdentity;
  displayName: string;
  fields: PaymentCredentialFieldStatus[];
  onSaved: () => Promise<void> | void;
}) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function onSave() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const nonBlank = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim().length > 0));
      await api.adminSavePaymentCredentials(provider, nonBlank);
      setValues({});
      setSaved(true);
      await onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onClear(field: string) {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await api.adminClearPaymentCredential(provider, field);
      await onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2.5 border-t border-[var(--border-faint)] pt-2.5">
      <button type="button" onClick={() => setOpen((v) => !v)} className="text-xs font-semibold text-gold">
        {open ? "Hide" : "Set"} {displayName} API credentials
      </button>
      {open && (
        <div className="mt-2 space-y-2.5">
          {fields.map((field) => (
            <div key={field.key} className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-ink-500" htmlFor={`${provider}-${field.key}`}>
                  {field.label}
                  {field.required && <span className="text-gold"> *</span>}
                </label>
                {field.set && (
                  <button
                    type="button"
                    onClick={() => onClear(field.key)}
                    disabled={busy}
                    className="text-[11px] font-semibold text-ink-500 underline disabled:opacity-60"
                  >
                    Clear
                  </button>
                )}
              </div>
              <input
                id={`${provider}-${field.key}`}
                type={field.secret ? "password" : "text"}
                value={values[field.key] ?? ""}
                onChange={(e) => setValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                placeholder={field.set ? "•••••••• (already set — leave blank to keep)" : field.placeholder}
                autoComplete="off"
                className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
              />
              {field.helpText && <p className="text-xs text-ink-500">{field.helpText}</p>}
            </div>
          ))}
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
          {saved && <p className="text-xs font-medium text-green">Saved.</p>}
          <button
            type="button"
            onClick={onSave}
            disabled={busy || Object.values(values).every((v) => !v.trim())}
            className="min-h-9 w-full rounded-full border border-gold px-4 text-xs font-bold text-gold disabled:opacity-60"
          >
            {busy ? "Saving…" : `Save ${displayName} credentials`}
          </button>
        </div>
      )}
    </div>
  );
}
