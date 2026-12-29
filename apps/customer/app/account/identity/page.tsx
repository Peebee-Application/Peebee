"use client";

import { Select } from "@peebee/shared/select";
import { isWebAuthnSupported, runPasskeyRegistration } from "@peebee/shared/webauthn-browser";
import { CheckCircle2, Fingerprint, IdCard, Phone, ShieldCheck, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

type KycStatus = Awaited<ReturnType<typeof api.getKycStatus>>;
type PasskeyItem = { id: string; created_at: number; last_used: number | null };
type Tab = "overview" | "documents" | "biometrics";

const inputCls = "w-full rounded-xl px-3 py-2.5 text-sm";
const primaryBtn = "rounded-full bg-gold px-4 py-2.5 text-sm font-semibold text-ink disabled:opacity-50";
const secondaryBtn = "rounded-full border border-[var(--border-faint)] px-4 py-2 text-sm font-semibold text-ink disabled:opacity-50";

export default function CustomerIdentityPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>("overview");
  const [kyc, setKyc] = useState<KycStatus | null>(null);
  const [passkeyEnabled, setPasskeyEnabled] = useState(false);
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  // Form fields
  const [nin, setNin] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [msisdn, setMsisdn] = useState("");
  const [tin, setTin] = useState("");
  const [docType, setDocType] = useState<"national_id" | "driving_permit" | "passport" | "refugee_id">("national_id");
  const [passkeyPassword, setPasskeyPassword] = useState("");

  async function refresh() {
    const [k, pkOpts] = await Promise.all([
      api.getKycStatus().catch(() => null),
      api.getPasskeyOptions().catch(() => ({ enabled: false, rpID: "" })),
    ]);
    if (k) setKyc(k);
    setPasskeyEnabled(Boolean(pkOpts.enabled));
    if (pkOpts.enabled) {
      const list = await api.listPasskeys().catch(() => ({ keys: [] }));
      setPasskeys(list.keys);
    } else {
      setPasskeys([]);
    }
  }

  useEffect(() => {
    if (user?.phone && !msisdn) setMsisdn(user.phone);
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  async function runAction(fn: () => Promise<string>) {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const msg = await fn();
      setStatus(msg);
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyPhone(e: React.FormEvent) {
    e.preventDefault();
    const parts = (user?.name ?? "").trim().split(/\s+/);
    await runAction(async () => {
      const res = await api.verifyKycPhone({
        msisdn,
        firstName: parts[0] || undefined,
        lastName: parts.slice(1).join(" ") || undefined,
        nin: nin.trim() || undefined,
      });
      if (res.simSwapFlagged) return "Recent SIM swap detected. Verification has been flagged for review.";
      return `Phone KYC ${res.state} (${res.vendor}).`;
    });
  }

  async function handleVerifyNin(e: React.FormEvent) {
    e.preventDefault();
    const parts = (user?.name ?? "").trim().split(/\s+/);
    await runAction(async () => {
      const res = await api.verifyKycNin({
        nin,
        cardNumber: cardNumber.trim() || undefined,
        givenNames: parts[0] || undefined,
        surname: parts.slice(1).join(" ") || undefined,
      });
      return `NIN verification ${res.state} (${res.vendor}).`;
    });
  }

  async function handleVerifyTin(e: React.FormEvent) {
    e.preventDefault();
    await runAction(async () => {
      const res = await api.verifyKycTin({ tin, expectedName: user?.name || undefined });
      return `URA TIN verification ${res.state} (${res.vendor}).`;
    });
  }

  async function handleStartDocSession(e: React.FormEvent) {
    e.preventDefault();
    await runAction(async () => {
      const res = await api.startKycDocumentSession({ docType, country: "UG" });
      if (res.launchUrl && typeof window !== "undefined") {
        window.open(res.launchUrl, "_blank", "noopener,noreferrer");
        return `Opened ${res.vendor} verification flow in a new tab.`;
      }
      return `Document session created (${res.vendor}, ref ${res.id}).`;
    });
  }

  async function handleAddPasskey(e: React.FormEvent) {
    e.preventDefault();
    if (!passkeyPassword.trim()) {
      setError("Enter your current Peebee password to register a biometric passkey.");
      return;
    }
    await runAction(async () => {
      const { id, options } = await api.startPasskeyRegister();
      const response = await runPasskeyRegistration(options as Parameters<typeof runPasskeyRegistration>[0]);
      await api.savePasskey({ id, password: passkeyPassword, response });
      setPasskeyPassword("");
      return "Biometric passkey added to this device.";
    });
  }

  const profile = kyc?.profile;
  const tier = kyc?.kycTier ?? 0;

  return (
    <div className="space-y-5 px-5 pb-8 pt-6">
      <h1 className="page-title">Identity &amp; biometrics</h1>

      <div className="filter-bar" role="tablist" aria-label="Identity sections">
        {(
          [
            ["overview", "Overview"],
            ["documents", "ID & Documents"],
            ["biometrics", "Biometrics"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {status && (
        <p className="home-card text-sm font-medium text-ink" role="status">
          {status}
        </p>
      )}
      {error && (
        <p className="home-card text-sm font-medium text-ink" role="alert">
          {error}
        </p>
      )}

      {tab === "overview" && (
        <div className="space-y-4">
          <section className="home-card space-y-3">
            <div className="flex items-center gap-3">
              <ShieldCheck className="h-6 w-6 text-gold" aria-hidden />
              <div>
                <p className="text-base font-bold text-ink">Verification Tier {tier}</p>
                <p className="text-xs text-ink-500">
                  {kyc?.enabled
                    ? `Environment: ${kyc.world}`
                    : "Verification checks will activate once enabled by Peebee."}
                </p>
              </div>
            </div>
            <ul className="space-y-2 text-sm text-ink">
              <li className="flex items-center gap-2">
                <CheckCircle2 className={`h-4 w-4 ${profile?.phone_kyc_verified_at ? "text-gold" : "text-ink-500/40"}`} />
                Mobile number KYC (MTN / Airtel)
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className={`h-4 w-4 ${profile?.nin_verified_at ? "text-gold" : "text-ink-500/40"}`} />
                National ID (NIN / NIRA)
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className={`h-4 w-4 ${profile?.liveness_verified_at ? "text-gold" : "text-ink-500/40"}`} />
                3D Face Liveness
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className={`h-4 w-4 ${profile?.permit_verified_at || profile?.passport_verified_at ? "text-gold" : "text-ink-500/40"}`} />
                Driving Permit / Passport
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className={`h-4 w-4 ${profile?.tin_verified_at ? "text-gold" : "text-ink-500/40"}`} />
                URA TIN
              </li>
            </ul>
          </section>

          {kyc?.limits && (
            <section className="home-card space-y-1 text-sm text-ink">
              <p className="font-bold">Daily wallet limits by tier</p>
              <p className="text-ink-500">Tier 0: UGX {kyc.limits.tier0DailyUgx.toLocaleString("en-UG")}</p>
              <p className="text-ink-500">Tier 1 (SIM KYC): UGX {kyc.limits.tier1DailyUgx.toLocaleString("en-UG")}</p>
              <p className="text-ink-500">Tier 2 (NIN + Liveness): UGX {kyc.limits.tier2DailyUgx.toLocaleString("en-UG")}</p>
              <p className="text-ink-500">
                Tier 3 (Enhanced):{" "}
                {kyc.limits.tier3DailyUgx === 0
                  ? "Unlimited"
                  : `UGX ${kyc.limits.tier3DailyUgx.toLocaleString("en-UG")}`}
              </p>
            </section>
          )}
        </div>
      )}

      {tab === "documents" && (
        <div className="space-y-4">
          <form className="home-card space-y-3" onSubmit={handleVerifyPhone}>
            <div className="flex items-center gap-2 font-bold text-ink">
              <Phone className="h-4 w-4 text-gold" aria-hidden />
              MTN / Airtel Phone KYC
            </div>
            <input
              className={inputCls}
              type="tel"
              placeholder="+256772000000"
              value={msisdn}
              onChange={(e) => setMsisdn(e.target.value)}
              required
            />
            <button type="submit" disabled={busy || !kyc?.enabled} className={primaryBtn}>
              Verify mobile number
            </button>
          </form>

          <form className="home-card space-y-3" onSubmit={handleVerifyNin}>
            <div className="flex items-center gap-2 font-bold text-ink">
              <IdCard className="h-4 w-4 text-gold" aria-hidden />
              National ID (NIN)
            </div>
            <input
              className={inputCls}
              type="text"
              placeholder="CM90XXXXXXXXXX"
              value={nin}
              onChange={(e) => setNin(e.target.value)}
              required
            />
            <input
              className={inputCls}
              type="text"
              placeholder="Card number (optional)"
              value={cardNumber}
              onChange={(e) => setCardNumber(e.target.value)}
            />
            <button type="submit" disabled={busy || !kyc?.enabled} className={primaryBtn}>
              Verify NIN
            </button>
          </form>

          <form className="home-card space-y-3" onSubmit={handleStartDocSession}>
            <div className="flex items-center gap-2 font-bold text-ink">
              <IdCard className="h-4 w-4 text-gold" aria-hidden />
              Document scan &amp; 3D liveness
            </div>
            <Select
              sizing="stretch"
              className={inputCls}
              value={docType}
              onValueChange={(v) => setDocType(v as typeof docType)}
            >
              <option value="national_id">Uganda National ID Card</option>
              <option value="driving_permit">Uganda Driving Permit</option>
              <option value="passport">Passport (Uganda or Foreign)</option>
              <option value="refugee_id">Refugee / Resident ID</option>
            </Select>
            <button type="submit" disabled={busy || !kyc?.enabled} className={primaryBtn}>
              Start document &amp; selfie check
            </button>
          </form>

          <form className="home-card space-y-3" onSubmit={handleVerifyTin}>
            <div className="flex items-center gap-2 font-bold text-ink">
              <IdCard className="h-4 w-4 text-gold" aria-hidden />
              URA TIN
            </div>
            <input
              className={inputCls}
              type="text"
              inputMode="numeric"
              placeholder="10-digit URA TIN"
              value={tin}
              onChange={(e) => setTin(e.target.value)}
              required
            />
            <button type="submit" disabled={busy || !kyc?.enabled} className={primaryBtn}>
              Verify TIN
            </button>
          </form>
        </div>
      )}

      {tab === "biometrics" && (
        <div className="space-y-4">
          <section className="home-card space-y-3">
            <div className="flex items-center gap-2 font-bold text-ink">
              <Fingerprint className="h-5 w-5 text-gold" aria-hidden />
              Device biometrics (Passkeys)
            </div>
            <p className="text-sm text-ink-500">
              Use Face ID, Touch ID, or your phone&apos;s fingerprint sensor to confirm wallet transfers, withdrawals, and
              sign-ins. Biometric data never leaves your device.
            </p>
            {!isWebAuthnSupported() ? (
              <p className="text-sm font-medium text-ink">This browser does not support biometric passkeys.</p>
            ) : !passkeyEnabled ? (
              <p className="text-sm font-medium text-ink">Biometric passkeys are not enabled on this environment yet.</p>
            ) : (
              <form className="space-y-3" onSubmit={handleAddPasskey}>
                <input
                  className={inputCls}
                  type="password"
                  autoComplete="current-password"
                  placeholder="Current Peebee password"
                  value={passkeyPassword}
                  onChange={(e) => setPasskeyPassword(e.target.value)}
                  required
                />
                <button type="submit" disabled={busy} className={primaryBtn}>
                  Add this device&apos;s biometrics
                </button>
              </form>
            )}
          </section>

          {passkeys.length > 0 && (
            <section className="home-card space-y-3">
              <p className="font-bold text-ink">Registered devices ({passkeys.length})</p>
              {passkeys.map((k) => (
                <div key={k.id} className="flex items-center justify-between gap-2 text-sm">
                  <div>
                    <p className="font-mono text-xs text-ink">{k.id.slice(0, 14)}…</p>
                    <p className="text-xs text-ink-500">
                      Added {new Date(k.created_at * 1000).toLocaleDateString()}
                      {k.last_used ? ` · Used ${new Date(k.last_used * 1000).toLocaleDateString()}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    className={secondaryBtn}
                    onClick={() =>
                      void runAction(async () => {
                        await api.removePasskey(k.id);
                        return "Passkey removed.";
                      })
                    }
                  >
                    <Trash2 className="h-4 w-4" aria-label="Remove passkey" />
                  </button>
                </div>
              ))}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
