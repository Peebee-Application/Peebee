"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, PhoneCall, RefreshCw, ShieldCheck } from "lucide-react";
import { CARD, Field, Pill, SectionHead, SwitchRow } from "../../../../components/channels/ui";
import { SettingsPageShell } from "../../../../components/SettingsPageShell";
import { getStoredToken, errorMessage } from "../../../../lib/api";

const API_BASE = `${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"}/v1`;

async function adminFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
  if (!res.ok) throw new Error(data.message ?? data.error ?? `Request failed (${res.status})`);
  return data as T;
}

interface EnterpriseConfigState {
  environment: "live" | "sandbox";
  schema: {
    enterpriseGroups: boolean;
    externalPassbooks: boolean;
    dailyCashbook: boolean;
    ussd: boolean;
  };
  enterpriseGroupsSandboxEnabled: boolean;
  enterpriseGroupsLiveEnabled: boolean;
  groupSizeMin: number;
  groupSizeMax: number;
  maxPerHousehold: number;
  quotaTargets: { women: number; youth: number; general: number; pwd: number; older_person: number };
  sectors: string[];
  externalPassbookEnabled: boolean;
  dailyCashbookEnabled: boolean;
  circleGracePolicyEnabled: boolean;
  ussdSandboxEnabled: boolean;
  ussdLiveEnabled: boolean;
  ussdDialect: "africas_talking" | "freeflow";
  ussdShortcode: string;
  ussdSessionTtlSeconds: number;
  ussdMaxScreenChars: number;
  ussdPinMaxAttempts: number;
  ussdPinLockoutMinutes: number;
  ussdPinRequired: boolean;
  ussdLocales: string[];
  ussdSmsReceiptsEnabled: boolean;
  ussdSecretPresent: boolean;
  smsProvider: string;
  smsCredentialsPresent: boolean;
  smsInboundSchemaReady: boolean;
  smsInboundEnabled: boolean;
  smsPinRequired: boolean;
  smsFallbackOrder: string[];
  smsInboundSecretPresent: boolean;
  groupsProSchemaReady: boolean;
  groupsProEnabled: boolean;
  groupsProPaymentsEnabled: boolean;
  groupsProMonthlyFeeUgx: number;
  groupsProAnnualFeeUgx: number;
  groupsProTrialDays: number;
  groupOwnedCirclesEnabled: boolean;
}

export default function ClarionEnterpriseAdminPage() {
  const [cfg, setCfg] = useState<EnterpriseConfigState | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  // Sandbox USSD simulator state
  const [simPhone, setSimPhone] = useState("+256700000001");
  const [simSession, setSimSession] = useState("SIM-1001");
  const [simText, setSimText] = useState("");
  const [simLog, setSimLog] = useState<Array<{ dir: "in" | "out"; text: string }>>([]);
  const [simBusy, setSimBusy] = useState(false);

  async function load() {
    setBusy(true);
    try {
      const data = await adminFetch<EnterpriseConfigState>("/admin/clarion/enterprise/config");
      setCfg(data);
    } catch (e) {
      setStatus({ ok: false, msg: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function save(patch: Record<string, unknown>) {
    if (!cfg) return;
    setBusy(true);
    setStatus(null);
    try {
      const next = await adminFetch<EnterpriseConfigState>("/admin/clarion/enterprise/config", {
        method: "PUT",
        body: JSON.stringify(patch),
      });
      setCfg(next);
      setStatus({ ok: true, msg: "Settings saved and logged." });
    } catch (e) {
      setStatus({ ok: false, msg: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  async function runSim() {
    setSimBusy(true);
    try {
      setSimLog((prev) => [...prev, { dir: "in", text: simText || "(dial)" }]);
      const res = await adminFetch<{ dialect: string; end: boolean; message: string }>("/admin/clarion/ussd/simulate", {
        method: "POST",
        body: JSON.stringify({ sessionId: simSession, phoneNumber: simPhone, text: simText }),
      });
      setSimLog((prev) => [
        ...prev,
        { dir: "out", text: `[${res.dialect} · ${res.end ? "END" : "CON"}]\n${res.message}` },
      ]);
    } catch (e) {
      setSimLog((prev) => [...prev, { dir: "out", text: `Error: ${errorMessage(e)}` }]);
    } finally {
      setSimBusy(false);
    }
  }

  return (
    <SettingsPageShell
      title="Enterprise Groups & USSD"
      description="Neutral community enterprise group readiness, non-custodial external loan passbooks, daily cashbook, and PIN-protected USSD gateway controls."
      loading={!cfg && busy}
    >
      {status && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
          {status.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
          <span>{status.msg}</span>
        </div>
      )}

      {!cfg ? (
        <div className={CARD}>Loading configuration…</div>
      ) : (
        <div className="space-y-6">
          <section className={CARD}>
            <SectionHead title="Manual D1 Schema Readiness" icon={<ShieldCheck className="h-4 w-4" />} />
            <div className="mt-3 flex flex-wrap gap-2">
              <Pill tone={cfg.schema.enterpriseGroups ? "green" : "gold"}>{`0375 Enterprise Groups: ${cfg.schema.enterpriseGroups ? "Ready" : "Pending"}`}</Pill>
              <Pill tone={cfg.schema.externalPassbooks ? "green" : "gold"}>{`0376 External Passbooks: ${cfg.schema.externalPassbooks ? "Ready" : "Pending"}`}</Pill>
              <Pill tone={cfg.schema.dailyCashbook ? "green" : "gold"}>{`0377 Daily Cashbook: ${cfg.schema.dailyCashbook ? "Ready" : "Pending"}`}</Pill>
              <Pill tone={cfg.schema.ussd ? "green" : "gold"}>{`0378 USSD & Confirmations: ${cfg.schema.ussd ? "Ready" : "Pending"}`}</Pill>
              <Pill tone={cfg.smsInboundSchemaReady ? "green" : "gold"}>{`0379 SMS Fallback Log: ${cfg.smsInboundSchemaReady ? "Ready" : "Pending"}`}</Pill>
              <Pill tone={cfg.groupsProSchemaReady ? "green" : "gold"}>{`0380 Groups Pro & Circles: ${cfg.groupsProSchemaReady ? "Ready" : "Pending"}`}</Pill>
              <Pill tone={cfg.ussdSecretPresent ? "green" : "grey"}>{`USSD Secret: ${cfg.ussdSecretPresent ? "Set" : "Missing"}`}</Pill>
              <Pill tone={cfg.smsCredentialsPresent ? "green" : "grey"}>{`SMS (${cfg.smsProvider}): ${cfg.smsCredentialsPresent ? "Configured" : "Not configured"}`}</Pill>
            </div>
          </section>

          <section className={CARD}>
            <SectionHead title="Groups Pro & Built-in Circles" icon={<ShieldCheck className="h-4 w-4" />} />
            <div className="mt-3 space-y-2">
              <SwitchRow
                title="Enable Groups Pro"
                hint="Allows users to choose Groups Pro when creating a Group or upgrade an existing Group."
                on={cfg.groupsProEnabled}
                disabled={busy}
                onChange={(v) => void save({ groupsProEnabled: v })}
              />
              <SwitchRow
                title="Enable Groups Pro Payments"
                hint="By default ALL payments are OFF. When OFF, Groups Pro activates free with no charge."
                on={cfg.groupsProPaymentsEnabled}
                disabled={busy}
                onChange={(v) => void save({ groupsProPaymentsEnabled: v })}
              />
              <SwitchRow
                title="Allow Group-Owned Circles"
                hint="Lets Approval or Private Groups start a built-in Savings Circle (no second invitation list; members accept rules once)."
                on={cfg.groupOwnedCirclesEnabled}
                disabled={busy}
                onChange={(v) => void save({ groupOwnedCirclesEnabled: v })}
              />
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <Field id="pro-monthly" label="Monthly fee (UGX)">
                <input
                  id="pro-monthly"
                  type="number"
                  value={cfg.groupsProMonthlyFeeUgx}
                  onChange={(e) => setCfg({ ...cfg, groupsProMonthlyFeeUgx: Number(e.target.value) })}
                  onBlur={() => void save({ groupsProMonthlyFeeUgx: cfg.groupsProMonthlyFeeUgx })}
                />
              </Field>
              <Field id="pro-annual" label="Annual fee (UGX)">
                <input
                  id="pro-annual"
                  type="number"
                  value={cfg.groupsProAnnualFeeUgx}
                  onChange={(e) => setCfg({ ...cfg, groupsProAnnualFeeUgx: Number(e.target.value) })}
                  onBlur={() => void save({ groupsProAnnualFeeUgx: cfg.groupsProAnnualFeeUgx })}
                />
              </Field>
              <Field id="pro-trial" label="Free trial (days)">
                <input
                  id="pro-trial"
                  type="number"
                  value={cfg.groupsProTrialDays}
                  onChange={(e) => setCfg({ ...cfg, groupsProTrialDays: Number(e.target.value) })}
                  onBlur={() => void save({ groupsProTrialDays: cfg.groupsProTrialDays })}
                />
              </Field>
            </div>
          </section>

          <section className={CARD}>
            <SectionHead title="Feature Switches (Default OFF)" icon={<ShieldCheck className="h-4 w-4" />} />
            <div className="mt-3 space-y-2">
              <SwitchRow
                title="Enterprise Group Workspace (Sandbox)"
                hint="Enables readiness checklists, inclusion gauges, and environment-isolated Group–Circle links in Sandbox."
                on={cfg.enterpriseGroupsSandboxEnabled}
                disabled={busy}
                onChange={(v) => void save({ enterpriseGroupsSandboxEnabled: v })}
              />
              <SwitchRow
                title="Enterprise Group Workspace (Live)"
                hint="Enables Enterprise Group features in Live after migration 0375."
                on={cfg.enterpriseGroupsLiveEnabled}
                disabled={busy}
                onChange={(v) => void save({ enterpriseGroupsLiveEnabled: v })}
              />
              <SwitchRow
                title="External Loan Passbook"
                hint="Non-custodial tracker for multi-year revolving loans, grace periods, and pro-rated interest."
                on={cfg.externalPassbookEnabled}
                disabled={busy}
                onChange={(v) => void save({ externalPassbookEnabled: v })}
              />
              <SwitchRow
                title="3-Button Daily Cashbook"
                hint="Separates business spend, sales, and household draws; pre-fills project operating reports."
                on={cfg.dailyCashbookEnabled}
                disabled={busy}
                onChange={(v) => void save({ dailyCashbookEnabled: v })}
              />
              <SwitchRow
                title="Circle Grace Policy"
                hint="Allows new internal Circle cycles to propose grace days and early-payoff pro-rated interest."
                on={cfg.circleGracePolicyEnabled}
                disabled={busy}
                onChange={(v) => void save({ circleGracePolicyEnabled: v })}
              />
            </div>
          </section>

          <section className={CARD}>
            <SectionHead title="Group Readiness Bounds" icon={<ShieldCheck className="h-4 w-4" />} />
            <div className="mt-3 grid gap-4 md:grid-cols-3">
              <Field id="size-min" label="Target min members">
                <input
                  id="size-min"
                  type="number"
                  value={cfg.groupSizeMin}
                  onChange={(e) => setCfg({ ...cfg, groupSizeMin: Number(e.target.value) })}
                  onBlur={() => void save({ groupSizeMin: cfg.groupSizeMin })}
                />
              </Field>
              <Field id="size-max" label="Target max members">
                <input
                  id="size-max"
                  type="number"
                  value={cfg.groupSizeMax}
                  onChange={(e) => setCfg({ ...cfg, groupSizeMax: Number(e.target.value) })}
                  onBlur={() => void save({ groupSizeMax: cfg.groupSizeMax })}
                />
              </Field>
              <Field id="max-hh" label="Max members per household">
                <input
                  id="max-hh"
                  type="number"
                  value={cfg.maxPerHousehold}
                  onChange={(e) => setCfg({ ...cfg, maxPerHousehold: Number(e.target.value) })}
                  onBlur={() => void save({ maxPerHousehold: cfg.maxPerHousehold })}
                />
              </Field>
            </div>
          </section>

          <section className={CARD}>
            <SectionHead title="USSD Gateway & Security" icon={<PhoneCall className="h-4 w-4" />} />
            <div className="mt-3 space-y-2">
              <SwitchRow
                title="USSD Sandbox Mode"
                hint="Enables the Sandbox USSD callback and keypad simulator below."
                on={cfg.ussdSandboxEnabled}
                disabled={busy}
                onChange={(v) => void save({ ussdSandboxEnabled: v })}
              />
              <SwitchRow
                title="USSD Live Callback"
                hint="Requires CLARION_USSD_CALLBACK_SECRET and migration 0378."
                on={cfg.ussdLiveEnabled}
                disabled={busy}
                onChange={(v) => void save({ ussdLiveEnabled: v })}
              />
              <SwitchRow
                title="Require PIN on USSD"
                hint="Recommended ON for shared rural phones. When OFF, verified phone numbers skip PIN entry."
                on={cfg.ussdPinRequired}
                disabled={busy}
                onChange={(v) => void save({ ussdPinRequired: v })}
              />
              <SwitchRow
                title="USSD SMS Receipts"
                hint="Sends privacy-safe reference SMS confirmations after USSD writes."
                on={cfg.ussdSmsReceiptsEnabled}
                disabled={busy}
                onChange={(v) => void save({ ussdSmsReceiptsEnabled: v })}
              />
              <SwitchRow
                title="Two-Way Inbound SMS Fallback"
                hint="Accepts keyword SMS commands (BAL, SALE, SPEND, HOME, SAVE, REPAY, CONFIRM, DISPUTE, HELP) at /v1/clarion/sms/inbound."
                on={cfg.smsInboundEnabled}
                disabled={busy}
                onChange={(v) => void save({ smsInboundEnabled: v })}
              />
              <SwitchRow
                title="Require PIN on Inbound SMS"
                hint="Recommended ON to guard against SMS spoofing and shared phones. PINs are redacted before logging."
                on={cfg.smsPinRequired}
                disabled={busy}
                onChange={(v) => void save({ smsPinRequired: v })}
              />
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <Field id="ussd-dialect" label="Wire dialect">
                <select
                  id="ussd-dialect"
                  value={cfg.ussdDialect}
                  onChange={(e) => void save({ ussdDialect: e.target.value })}
                >
                  <option value="africas_talking">Africa&apos;s Talking (CON / END)</option>
                  <option value="freeflow">Direct Telco (Freeflow: FC / FB)</option>
                </select>
              </Field>
              <Field id="ussd-code" label="Shortcode (prefix stripped safely)">
                <input
                  id="ussd-code"
                  type="text"
                  value={cfg.ussdShortcode}
                  placeholder="*2719#"
                  onChange={(e) => setCfg({ ...cfg, ussdShortcode: e.target.value })}
                  onBlur={() => void save({ ussdShortcode: cfg.ussdShortcode })}
                />
              </Field>
              <Field id="ussd-chars" label="Max screen chars">
                <input
                  id="ussd-chars"
                  type="number"
                  value={cfg.ussdMaxScreenChars}
                  onChange={(e) => setCfg({ ...cfg, ussdMaxScreenChars: Number(e.target.value) })}
                  onBlur={() => void save({ ussdMaxScreenChars: cfg.ussdMaxScreenChars })}
                />
              </Field>
              <Field id="ussd-ttl" label="Session TTL (seconds)">
                <input
                  id="ussd-ttl"
                  type="number"
                  value={cfg.ussdSessionTtlSeconds}
                  onChange={(e) => setCfg({ ...cfg, ussdSessionTtlSeconds: Number(e.target.value) })}
                  onBlur={() => void save({ ussdSessionTtlSeconds: cfg.ussdSessionTtlSeconds })}
                />
              </Field>
              <Field id="pin-attempts" label="PIN max attempts">
                <input
                  id="pin-attempts"
                  type="number"
                  value={cfg.ussdPinMaxAttempts}
                  onChange={(e) => setCfg({ ...cfg, ussdPinMaxAttempts: Number(e.target.value) })}
                  onBlur={() => void save({ ussdPinMaxAttempts: cfg.ussdPinMaxAttempts })}
                />
              </Field>
              <Field id="pin-lock" label="PIN lockout (minutes)">
                <input
                  id="pin-lock"
                  type="number"
                  value={cfg.ussdPinLockoutMinutes}
                  onChange={(e) => setCfg({ ...cfg, ussdPinLockoutMinutes: Number(e.target.value) })}
                  onBlur={() => void save({ ussdPinLockoutMinutes: cfg.ussdPinLockoutMinutes })}
                />
              </Field>
            </div>
          </section>

          <section className={CARD}>
            <SectionHead title="Sandbox USSD Keypad Simulator" icon={<PhoneCall className="h-4 w-4" />} />
            <p className="mt-1 text-xs opacity-75">
              Exercises the real server state machine in Sandbox mode (never touches live data or real telecoms).
            </p>
            <div className="mt-3 grid gap-3 md:grid-cols-3">
              <Field id="sim-phone" label="Verified phone">
                <input id="sim-phone" value={simPhone} onChange={(e) => setSimPhone(e.target.value)} />
              </Field>
              <Field id="sim-session" label="Session ID">
                <input id="sim-session" value={simSession} onChange={(e) => setSimSession(e.target.value)} />
              </Field>
              <Field id="sim-text" label="USSD text (e.g. 1234*3*2*45000)">
                <input id="sim-text" value={simText} onChange={(e) => setSimText(e.target.value)} />
              </Field>
            </div>
            <div className="mt-3 flex gap-2">
              <button type="button" className="btn-primary px-4 py-2 text-sm" disabled={simBusy} onClick={() => void runSim()}>
                {simBusy ? "Sending…" : "Send Hop"}
              </button>
              <button
                type="button"
                className="flex items-center gap-1 rounded border px-3 py-2 text-sm"
                onClick={() => {
                  setSimSession(`SIM-${Date.now()}`);
                  setSimText("");
                  setSimLog([]);
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" /> New Session
              </button>
            </div>
            {simLog.length > 0 && (
              <div className="mt-4 space-y-2 rounded border p-3 font-mono text-xs">
                {simLog.map((entry, idx) => (
                  <div key={idx} className={entry.dir === "in" ? "opacity-70" : "whitespace-pre-wrap font-semibold"}>
                    {entry.dir === "in" ? `> ${entry.text}` : entry.text}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </SettingsPageShell>
  );
}
