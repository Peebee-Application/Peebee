"use client";

import { Select } from "@peebee/shared/select";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

type PlatformData = Awaited<ReturnType<typeof api.getIdentityPlatform>>;

const btn = "rounded-full px-4 py-2 bg-ink text-cream font-semibold disabled:opacity-50";
const btnSecondary = "rounded-full px-4 py-2 bg-surface-muted text-ink font-semibold disabled:opacity-50";
const fieldCls = "rounded-xl p-3 w-full";

const CAPABILITY_OPTIONS: Record<string, { label: string; options: Array<[string, string]> }> = {
  ninProvider: {
    label: "NIN registry (NIRA)",
    options: [
      ["laboremus", "Laboremus STREAMLINE"],
      ["smile_id", "Smile ID"],
      ["nita_ughub", "NITA-U UGHub (Direct Institutional)"],
      ["mock", "Simulated (Sandbox Mock)"],
    ],
  },
  ninFallbackProvider: {
    label: "NIN fallback provider",
    options: [
      ["smile_id", "Smile ID"],
      ["laboremus", "Laboremus STREAMLINE"],
      ["none", "No fallback"],
    ],
  },
  phoneKycProvider: {
    label: "Phone KYC (MTN & Airtel)",
    options: [
      ["laboremus", "Laboremus STREAMLINE"],
      ["telco_direct", "Direct MTN & Airtel APIs"],
      ["mock", "Simulated (Sandbox Mock)"],
    ],
  },
  simSwapProvider: {
    label: "SIM swap fraud check",
    options: [
      ["off", "Off"],
      ["telco_direct", "Direct MTN SIM Swap API"],
      ["mock", "Simulated (Sandbox Mock)"],
    ],
  },
  tinProvider: {
    label: "URA TIN verification",
    options: [
      ["laboremus", "Laboremus STREAMLINE"],
      ["nita_ughub", "NITA-U UGHub (Direct URA)"],
      ["mock", "Simulated (Sandbox Mock)"],
    ],
  },
  kybProvider: {
    label: "Business KYB (URSB / KCCA)",
    options: [
      ["laboremus", "Laboremus STREAMLINE (URSB + KCCA)"],
      ["nita_ughub", "NITA-U UGHub (Direct URSB)"],
      ["mock", "Simulated (Sandbox Mock)"],
    ],
  },
  documentProvider: {
    label: "Documents & initial liveness (National ID, Driving Permit, Passport, Refugee ID)",
    options: [
      ["smile_id", "Smile ID (SmartSelfie + 6 UG docs)"],
      ["veriff", "Veriff (Toggleable global docs)"],
      ["mock", "Simulated (Sandbox Mock)"],
    ],
  },
  ongoingLivenessProvider: {
    label: "Ongoing face liveness re-checks",
    options: [
      ["aws_rekognition", "AWS Rekognition (~$0.015/check)"],
      ["smile_id", "Smile ID SmartSelfie Auth"],
      ["off", "Off"],
    ],
  },
  faceDedupProvider: {
    label: "1:N duplicate face prevention",
    options: [
      ["smile_id", "Smile ID (Smile Secure)"],
      ["off", "Off"],
    ],
  },
};

export function IdentityPlatformPanel() {
  const { user } = useAuth();
  const [data, setData] = useState<PlatformData>();
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});
  const [testResults, setTestResults] = useState<Record<string, string>>({});

  async function load() {
    const res = await api.getIdentityPlatform();
    setData(res);
  }

  useEffect(() => {
    void load().catch((e) => setStatusMsg(errorMessage(e)));
  }, []);

  const locked = busy || user?.adminRole !== "super_admin";

  function setSetting(key: string, value: string | boolean | number) {
    if (!data) return;
    setData({ ...data, settings: { ...data.settings, [key]: value } });
  }

  function setDraftField(vendor: string, field: string, value: string) {
    setDrafts((prev) => ({
      ...prev,
      [vendor]: { ...(prev[vendor] || {}), [field]: value },
    }));
  }

  async function saveRouting(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    setBusy(true);
    setStatusMsg("");
    try {
      await api.saveIdentityPlatform(data.settings);
      await load();
      setStatusMsg("Unified identity platform routing and KYC policy saved.");
    } catch (err) {
      setStatusMsg(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveVendor(vendor: string) {
    const payload = drafts[vendor];
    if (!payload || !Object.keys(payload).length) {
      setStatusMsg("Enter at least one field to update.");
      return;
    }
    setBusy(true);
    setStatusMsg("");
    try {
      const res = await api.saveIdentityVendorCredentials(vendor, payload);
      setDrafts((prev) => ({ ...prev, [vendor]: {} }));
      await load();
      setStatusMsg(`Saved encrypted credentials for ${vendor} (${res.saved.length} updated, ${res.cleared.length} cleared).`);
    } catch (err) {
      setStatusMsg(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function testVendor(vendor: string) {
    setBusy(true);
    try {
      const res = await api.testIdentityVendor(vendor);
      setTestResults((prev) => ({
        ...prev,
        [vendor]: `${res.ok ? "OK" : "Failed"}: ${res.message}${res.latencyMs ? ` (${res.latencyMs}ms)` : ""}`,
      }));
    } catch (err) {
      setTestResults((prev) => ({ ...prev, [vendor]: `Failed: ${errorMessage(err)}` }));
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return statusMsg ? <p className="admin-card p-4">{statusMsg}</p> : null;
  }

  return (
    <div className="space-y-6 mt-8">
      <section className="admin-card p-5 space-y-2">
        <h2 className="font-bold text-lg">
          Unified Identity &amp; KYC Platform · {data.world} · {data.ready ? "Migration 0366 ready" : "Migration 0366 pending"}
        </h2>
        <p>
          Switch active verification APIs independently per capability — start with Laboremus + Smile ID (keeping Veriff
          toggleable), then flip to NITA-U UGHub and direct MTN/Airtel APIs once institutional credentials are active.
        </p>
        {!data.encryptionConfigured && (
          <p className="font-semibold">CREDENTIALS_ENCRYPTION_KEY is not configured — credential saving is disabled.</p>
        )}
        {statusMsg && (
          <p className="bg-cream p-3 rounded-xl" role="status">
            {statusMsg}
          </p>
        )}
      </section>

      <form className="space-y-4" onSubmit={saveRouting}>
        <fieldset disabled={locked} className="admin-card p-5 grid gap-4 md:grid-cols-2">
          <legend className="font-bold text-lg">Active API routing (per capability)</legend>
          <label className="flex gap-3 items-center md:col-span-2">
            <input
              type="checkbox"
              checked={Boolean(data.settings.enabled)}
              onChange={(e) => setSetting("enabled", e.target.checked)}
            />
            Enable unified KYC platform (NIN, Phone KYC, TIN, KYB, Documents)
          </label>
          <label className="flex gap-3 items-center md:col-span-2">
            <input
              type="checkbox"
              checked={Boolean(data.settings.sandboxUseMock)}
              onChange={(e) => setSetting("sandboxUseMock", e.target.checked)}
            />
            Use deterministic mock adapters automatically when platform environment is sandbox
          </label>
          {Object.entries(CAPABILITY_OPTIONS).map(([key, cfg]) => (
            <label key={key} className="grid gap-2">
              {cfg.label}
              <Select
                sizing="stretch"
                className={fieldCls}
                value={String(data.settings[key] ?? "")}
                onValueChange={(val) => setSetting(key, val)}
              >
                {cfg.options.map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </Select>
            </label>
          ))}
          <label className="grid gap-2">
            Shadow institutional canary (%)
            <input
              className={fieldCls}
              type="number"
              min={0}
              max={100}
              value={Number(data.settings.shadowInstitutionalPercent ?? 0)}
              onChange={(e) => setSetting("shadowInstitutionalPercent", e.target.valueAsNumber || 0)}
            />
          </label>
        </fieldset>

        <fieldset disabled={locked} className="admin-card p-5 grid gap-4 md:grid-cols-2">
          <legend className="font-bold text-lg">Biometric Passkeys &amp; KYC wallet limits</legend>
          <label className="flex gap-3 items-center">
            <input
              type="checkbox"
              checked={Boolean(data.settings.crossAppPasskeys)}
              onChange={(e) => setSetting("crossAppPasskeys", e.target.checked)}
            />
            Cross-app Passkeys (shared rpID: peebee.online)
          </label>
          <label className="flex gap-3 items-center">
            <input
              type="checkbox"
              checked={Boolean(data.settings.passkeyWalletStepUp)}
              onChange={(e) => setSetting("passkeyWalletStepUp", e.target.checked)}
            />
            Allow biometric Passkey for wallet transfer &amp; withdrawal step-up
          </label>
          <label className="flex gap-3 items-center">
            <input
              type="checkbox"
              checked={Boolean(data.settings.passkeyProfileStepUp)}
              onChange={(e) => setSetting("passkeyProfileStepUp", e.target.checked)}
            />
            Require biometric Passkey / MFA for sensitive profile changes
          </label>
          <label className="flex gap-3 items-center">
            <input
              type="checkbox"
              checked={Boolean(data.settings.livenessRecoveryRequired)}
              onChange={(e) => setSetting("livenessRecoveryRequired", e.target.checked)}
            />
            Require Face Liveness for account &amp; SIM-swap recovery
          </label>
          <label className="grid gap-2">
            Minimum SIM KYC name-match score (%)
            <input
              className={fieldCls}
              type="number"
              min={50}
              max={100}
              value={Number(data.settings.simNameMatchMinScore ?? 80)}
              onChange={(e) => setSetting("simNameMatchMinScore", e.target.valueAsNumber || 80)}
            />
          </label>
          <label className="grid gap-2">
            SIM swap withdrawal cooldown (hours)
            <input
              className={fieldCls}
              type="number"
              min={0}
              max={720}
              value={Number(data.settings.simSwapCooldownHours ?? 72)}
              onChange={(e) => setSetting("simSwapCooldownHours", e.target.valueAsNumber || 0)}
            />
          </label>
          <label className="grid gap-2">
            Tier 0 daily wallet limit (UGX, 0 = unlimited)
            <input
              className={fieldCls}
              type="number"
              min={0}
              value={Number(data.settings.tier0WalletDailyLimitUgx ?? 0)}
              onChange={(e) => setSetting("tier0WalletDailyLimitUgx", e.target.valueAsNumber || 0)}
            />
          </label>
          <label className="grid gap-2">
            Tier 1 daily wallet limit (UGX)
            <input
              className={fieldCls}
              type="number"
              min={0}
              value={Number(data.settings.tier1WalletDailyLimitUgx ?? 0)}
              onChange={(e) => setSetting("tier1WalletDailyLimitUgx", e.target.valueAsNumber || 0)}
            />
          </label>
          <label className="grid gap-2">
            Tier 2 daily wallet limit (UGX)
            <input
              className={fieldCls}
              type="number"
              min={0}
              value={Number(data.settings.tier2WalletDailyLimitUgx ?? 0)}
              onChange={(e) => setSetting("tier2WalletDailyLimitUgx", e.target.valueAsNumber || 0)}
            />
          </label>
          <label className="grid gap-2">
            Tier 3 daily wallet limit (UGX, 0 = unlimited)
            <input
              className={fieldCls}
              type="number"
              min={0}
              value={Number(data.settings.tier3WalletDailyLimitUgx ?? 0)}
              onChange={(e) => setSetting("tier3WalletDailyLimitUgx", e.target.valueAsNumber || 0)}
            />
          </label>
        </fieldset>

        <button disabled={locked} className={btn}>
          Save platform routing &amp; KYC policy
        </button>
      </form>

      <section className="space-y-4">
        <h2 className="admin-title">Encrypted vendor credentials vault</h2>
        {Object.entries(data.vendors).map(([vendorId, vendor]) => (
          <article key={vendorId} className="admin-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-bold">{vendor.label}</h3>
                <p className="text-sm opacity-80">
                  Status: {vendor.configured ? "Configured" : "Missing required credentials"}
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" disabled={locked} className={btnSecondary} onClick={() => void testVendor(vendorId)}>
                  Test connection
                </button>
                <button type="button" disabled={locked || !data.ready} className={btn} onClick={() => void saveVendor(vendorId)}>
                  Save credentials
                </button>
              </div>
            </div>
            {testResults[vendorId] && <p className="text-sm font-medium">{testResults[vendorId]}</p>}
            <div className="grid gap-3 md:grid-cols-2">
              {vendor.fields.map((f) => (
                <label key={f.key} className="grid gap-1 text-sm">
                  <span>
                    {f.label} {f.required ? "*" : ""}{" "}
                    <span className="opacity-70">
                      ({f.source === "unset" ? "not set" : `${f.source}: ${f.preview}`})
                    </span>
                  </span>
                  <input
                    className={fieldCls}
                    type={f.secret ? "password" : "text"}
                    disabled={locked}
                    placeholder={f.placeholder || (f.secret ? "Enter new secret to replace" : "")}
                    value={drafts[vendorId]?.[f.key] ?? ""}
                    onChange={(e) => setDraftField(vendorId, f.key, e.target.value)}
                  />
                </label>
              ))}
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
