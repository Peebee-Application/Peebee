"use client";

import type { WithdrawalOverview } from "../index.js";
import { AlertTriangle, ArrowLeft, ArrowUpRight, Building2, Camera, CheckCircle2, Clock, CreditCard, FileText, Hash, Hourglass, Info, Landmark, Phone, Plus, Send, ShieldAlert, ShieldCheck, Smartphone, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CsField, CsLoading, CsNotice, CsRange, CsSegmented, CsSheet } from "./kit.js";
import { useStudio, useStudioNavAction } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { ugx } from "./format.js";
import { Select } from "@peebee/shared/select";

const ID_LABEL: Record<string, string> = {
  national_id: "National ID (NIN)",
  passport: "Passport",
  driving_permit: "Driving permit",
};

/** Screen 35: Full withdrawal verification form. */
function Verify({ o, onDone }: { o: WithdrawalOverview; onDone: () => void }) {
  const { api, uploadKycDocument } = useStudio();
  const rules = o.kyc.rules;
  const [accountType, setAccountType] = useState<"individual" | "company">(o.kyc.accountType ?? "individual");
  const [fullName, setFullName] = useState(o.kyc.fullName ?? "");
  const [idType, setIdType] = useState(rules.idTypes[0] ?? "national_id");
  const [idNumber, setIdNumber] = useState("");
  const [dob, setDob] = useState("");
  const [phoneNumber, setPhoneNumber] = useState(o.kyc.phoneNumber ?? "");
  const [companyName, setCompanyName] = useState(o.kyc.companyName ?? "");
  const [companyRegNumber, setCompanyRegNumber] = useState(o.kyc.companyRegNumber ?? "");
  const [front, setFront] = useState<string | null>(null);
  const [back, setBack] = useState<string | null>(null);
  const [selfie, setSelfie] = useState<string | null>(null);
  const [proofOfAddress, setProofOfAddress] = useState<string | null>(null);
  const [companyDoc, setCompanyDoc] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  async function pick(setter: (k: string) => void, key: string, file?: File) {
    if (!file) return;
    setBusy(key);
    setError(null);
    try {
      setter(await uploadKycDocument(file));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const companyIncomplete = accountType === "company" && (!companyName.trim() || !companyRegNumber.trim() || !companyDoc);
  const canSend =
    busy === null &&
    !!front &&
    (!rules.requireIdBack || !!back) &&
    (!rules.requireSelfie || !!selfie) &&
    !!proofOfAddress &&
    fullName.trim().length > 0 &&
    idNumber.trim().length > 0 &&
    dob !== "" &&
    phoneNumber.trim().length > 0 &&
    !companyIncomplete;

  const inNav = useStudioNavAction({
    label: busy === "submit" ? "Sending…" : "Send for checking",
    icon: Send,
    busy: busy === "submit",
    disabled: !canSend,
    onClick: () => formRef.current?.requestSubmit(),
  });

  const PhotoTile = ({ id, label, done, onFile, icon, camera }: { id: string; label: string; done: boolean; onFile: (f?: File) => void; icon: React.ReactNode; camera?: boolean }) => (
    <label className={done ? "cs-photo-tile is-done" : "cs-photo-tile"}>
      <span className="cs-photo-tile-ico" aria-hidden>{done ? <CheckCircle2 /> : icon}</span>
      <b>{label}</b>
      <small>{busy === id ? "Uploading…" : done ? "Added" : "Add photo"}</small>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        {...(camera ? { capture: "user" as const } : {})}
        className="sr-only-cs"
        onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }}
      />
    </label>
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSend) return;
    setBusy("submit");
    setError(null);
    try {
      await api.submitKyc({
        accountType,
        fullName,
        idType,
        idNumber,
        dateOfBirth: dob,
        phoneNumber,
        idFrontKey: front!,
        idBackKey: back,
        selfieKey: selfie,
        proofOfAddressKey: proofOfAddress!,
        ...(accountType === "company" ? { companyName, companyRegNumber, companyDocKey: companyDoc! } : {}),
      });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <form ref={formRef} onSubmit={submit} className="space-y-3">
      {o.kyc.status === "rejected" && (
        <CsNotice tone="error">Not approved: {o.kyc.reviewNotes ?? "please check your details"}. You can send them again.</CsNotice>
      )}

      <CsSegmented<"individual" | "company">
        ariaLabel="Account type"
        value={accountType}
        onChange={setAccountType}
        options={[
          { id: "individual", label: "Individual" },
          { id: "company", label: "Company" },
        ]}
      />

      {accountType === "company" && (
        <>
          <CsField id="kv-co-name" label="Company name" prefix={<Building2 />} value={companyName} onChange={setCompanyName} required />
          <CsField id="kv-co-reg" label="URSB registration or TIN" prefix={<Hash />} value={companyRegNumber} onChange={(v) => setCompanyRegNumber(v.toUpperCase())} required />
          <PhotoTile id="company" label="Company certificate" icon={<FileText />} done={!!companyDoc} onFile={(f) => void pick(setCompanyDoc, "company", f)} />
        </>
      )}

      <CsField id="kv-name" label={accountType === "company" ? "Representative full name" : "Full name, as on your ID"} value={fullName} onChange={setFullName} required autoComplete="name" />

      <label className="cs-field">
        <span className="cs-label">ID type</span>
        <span className="cs-box field-box">
          <span className="cs-pre" aria-hidden><CreditCard /></span>
          <Select sizing="stretch" value={idType} onValueChange={setIdType} className="h-12 w-full text-sm font-bold text-ink outline-none">
            {rules.idTypes.map((t) => <option key={t} value={t}>{ID_LABEL[t] ?? t}</option>)}
          </Select>
        </span>
      </label>

      <CsField id="kv-num" label={idType === "national_id" ? "NIN" : "ID number"} prefix={<Hash />} value={idNumber} onChange={(v) => setIdNumber(v.toUpperCase())} required autoComplete="off" />
      <CsField id="kv-dob" label="Date of birth" type="date" value={dob} onChange={setDob} required hint={`Must be at least ${rules.minAge}.`} />
      <CsField id="kv-phone" label="Phone in your names" prefix={<Phone />} type="tel" inputMode="tel" value={phoneNumber} onChange={setPhoneNumber} placeholder="07XX XXX XXX" required />

      <div className="cs-photo-grid pt-1">
        <PhotoTile id="front" label="ID front" icon={<CreditCard />} done={!!front} onFile={(f) => void pick(setFront, "front", f)} />
        {rules.requireIdBack && <PhotoTile id="back" label="ID back" icon={<CreditCard />} done={!!back} onFile={(f) => void pick(setBack, "back", f)} />}
        {rules.requireSelfie && <PhotoTile id="selfie" label="Live selfie" icon={<Camera />} done={!!selfie} onFile={(f) => void pick(setSelfie, "selfie", f)} camera />}
        <PhotoTile id="address" label="Proof of address" icon={<FileText />} done={!!proofOfAddress} onFile={(f) => void pick(setProofOfAddress, "address", f)} />
      </div>

      {error && <CsNotice tone="error">{error}</CsNotice>}
      {!inNav && (
        <button type="submit" disabled={!canSend} className="cs-btn cs-btn--gold cs-full">
          <Send aria-hidden />{busy === "submit" ? "Sending…" : "Send for checking"}
        </button>
      )}
    </form>
  );
}

/** Withdraw (Screens 35–41). */
export default function WithdrawPage() {
  const { api } = useStudio();
  const router = useRouter();
  const [o, setO] = useState<WithdrawalOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acctType, setAcctType] = useState<"momo" | "bank">("momo");
  const [msisdn, setMsisdn] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [accountId, setAccountId] = useState("");
  const [amount, setAmount] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(() => {
    api.withdrawalOverview().then((r) => {
      setO(r);
      setAccountId((id) => id || r.accounts[0]?.id || "");
      setAmount((cur) => cur || Math.min(r.availableUgx, r.limits.maxUgx));
    }).catch((e) => setError(errorMessage(e)));
  }, [api]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const pending = o?.recent.filter((r) => r.status === "pending" && r.network !== "Bank") ?? [];
    if (pending.length === 0) return;
    timer.current = setInterval(async () => {
      for (const w of pending) await api.refreshCreatorWithdrawal(w.id).catch(() => undefined);
      load();
    }, 5000);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [o, load, api]);

  const verified = !!o && (o.kyc.status === "approved" || !o.kyc.required);
  const needsVerify = !!o && o.kyc.required && o.kyc.status !== "approved" && o.kyc.status !== "pending";
  const maxWithdraw = o ? Math.max(o.limits.minUgx, Math.min(o.availableUgx, o.limits.maxUgx)) : 0;
  const canWithdraw = !!o && o.enabled && verified && !!accountId && Number.isFinite(amount) && amount >= o.limits.minUgx && amount <= o.limits.maxUgx && amount <= o.availableUgx && busy === null;
  const chosenAccount = o?.accounts.find((a) => a.id === accountId) ?? null;

  const navAction = !o ? null
    : (!o.enabled || o.kyc.status === "pending")
      ? { label: "Back to Money", icon: ArrowLeft, onClick: () => router.push("/studio/money") }
      : (o.enabled && verified)
        ? { label: "Withdraw", icon: ArrowUpRight, disabled: !canWithdraw, onClick: () => setConfirmOpen(true) }
        : null;
  const inNav = useStudioNavAction(navAction);

  if (error && !o) return <CsNotice tone="error">{error}</CsNotice>;
  if (!o) return <CsLoading />;

  async function confirmWithdraw() {
    if (!canWithdraw) return;
    setBusy("wd");
    setMsg(null);
    try {
      const idempotencyKey = typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `wd_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      const r = await api.withdraw({ amountUgx: amount, payoutAccountId: accountId, idempotencyKey });
      setConfirmOpen(false);
      setAmount(0);
      setMsg({ ok: true, text: `${ugx(r.amountUgx)} on its way` });
      load();
    } catch (err) {
      setConfirmOpen(false);
      setMsg({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="cs">
      <h1 className="page-title">Withdraw</h1>
      {msg && <CsNotice tone={msg.ok ? "ok" : "error"} icon={msg.ok ? <CheckCircle2 /> : undefined}>{msg.text}</CsNotice>}

      <section className="cs-hero" aria-label="Available to withdraw">
        <div className="cs-bal-top cs-bal-top--stack">
          <small>Available to use</small>
          <b>{ugx(o.availableUgx)}</b>
        </div>
        <div className="cs-bal-limits">
          <span>Each time <strong>{ugx(o.limits.minUgx)} – {o.limits.maxUgx.toLocaleString()}</strong></span>
          {o.limits.dailyCapUgx ? <span className="text-right">Daily <strong>{ugx(o.limits.dailyCapUgx)}</strong></span> : <span />}
        </div>
      </section>

      {!o.enabled && (
        <>
          <p className="cs-post-banner flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm">
            <Info className="h-5 w-5 shrink-0" aria-hidden />Withdrawals open soon. Spend on Peebee now.
          </p>
          {!inNav && <button type="button" onClick={() => router.push("/studio/money")} className="cs-btn cs-btn--gold cs-full"><ArrowLeft aria-hidden />Back to Money</button>}
        </>
      )}

      {o.enabled && o.kyc.required && (
        <div className="cs-kyc-row">
          <span className={`cs-kyc-ico${o.kyc.status === "approved" ? " cs-kyc-ico--green" : o.kyc.status === "pending" ? "" : " cs-kyc-ico--red"}`} aria-hidden>
            {o.kyc.status === "approved" ? <ShieldCheck /> : o.kyc.status === "pending" ? <Hourglass /> : <ShieldAlert />}
          </span>
          <div className="cs-kyc-copy">
            <b>
              {o.kyc.status === "approved" ? "Identity verified"
                : o.kyc.status === "pending" ? "Checking your ID"
                : o.kyc.status === "expired" ? "Verify again"
                : "Verify to withdraw"}
            </b>
            <small>
              {o.kyc.status === "approved" ? `${o.kyc.companyName ? `${o.kyc.companyName} · ` : ""}${o.kyc.fullName}`
                : o.kyc.status === "pending" ? "We will let you know"
                : "ID, phone, address"}
            </small>
          </div>
          <span className={o.kyc.status === "approved" ? "cs-pill cs-pill--ok" : o.kyc.status === "pending" ? "cs-pill" : "cs-pill cs-pill--red"}>
            {o.kyc.status === "approved" ? "Verified" : o.kyc.status === "pending" ? "Pending" : "Needed"}
          </span>
        </div>
      )}

      {o.enabled && o.kyc.status === "pending" && (
        <>
          <div className="cs-empty-card">
            <span className="cs-empty-ico" aria-hidden><Hourglass /></span>
            <b>Checking your ID</b>
          </div>
          {!inNav && <button type="button" onClick={() => router.push("/studio/money")} className="cs-btn cs-btn--gold cs-full"><ArrowLeft aria-hidden />Back to Money</button>}
        </>
      )}

      {o.enabled && needsVerify && <Verify o={o} onDone={load} />}

      {o.enabled && verified && o.kyc.status !== "pending" && (
        <>
          {o.availableUgx >= o.limits.minUgx && (
            <section className="cs-card">
              <CsRange
                id="wd-amt"
                label="How much?"
                value={Math.min(amount || o.limits.minUgx, maxWithdraw)}
                display={ugx(amount || 0)}
                min={o.limits.minUgx}
                max={maxWithdraw}
                step={5000}
                minLabel={ugx(o.limits.minUgx)}
                maxLabel={ugx(o.limits.maxUgx)}
                onChange={setAmount}
              />
              <button type="button" onClick={() => setAmount(Math.min(o.availableUgx, o.limits.maxUgx))} className="cs-btn cs-btn--outline cs-full">
                Most I can
              </button>
            </section>
          )}

          {o.accounts.length > 0 && (
            <div className="space-y-2">
              <span className="cs-label mb-0">Send to</span>
              {o.accounts.map((a) => {
                const on = accountId === a.id;
                return (
                  <div key={a.id} className={on ? "cs-acct-card is-on" : "cs-acct-card"} onClick={() => setAccountId(a.id)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setAccountId(a.id); }}>
                    <span className="cs-h-ico" aria-hidden>{a.type === "bank" ? <Landmark /> : <Smartphone />}</span>
                    <div className="cs-acct-card-copy">
                      <b>{a.type === "bank" ? `${a.network ?? "Bank"} · ` : ""}{a.accountName}</b>
                      <small>{a.accountMasked}</small>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${a.accountName}`}
                      className="cs-acct-rm"
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (!window.confirm(`Remove payout account ${a.accountName} (${a.accountMasked})?`)) return;
                        setBusy(`rm:${a.id}`);
                        setMsg(null);
                        try {
                          await api.removePayoutAccount(a.id);
                          if (accountId === a.id) setAccountId("");
                          load();
                        } catch (err) {
                          setMsg({ ok: false, text: errorMessage(err) });
                        } finally {
                          setBusy(null);
                        }
                      }}
                    >
                      <X className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="space-y-3 pt-1">
            <h2 className="cs-sec"><Plus aria-hidden />Add an account</h2>
            <CsSegmented<"momo" | "bank">
              ariaLabel="Account kind"
              value={acctType}
              onChange={setAcctType}
              options={[
                { id: "momo", label: "Mobile Money", icon: <Smartphone aria-hidden /> },
                { id: "bank", label: "Bank", icon: <Landmark aria-hidden /> },
              ]}
            />
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy("acct");
                setMsg(null);
                try {
                  const r = await api.addPayoutAccount(
                    acctType === "bank"
                      ? { type: "bank", bankName, accountNumber, accountName }
                      : { type: "momo", msisdn, accountName },
                  );
                  setAccountId(r.account.id);
                  setMsisdn(""); setBankName(""); setAccountNumber(""); setAccountName("");
                  load();
                } catch (err) {
                  setMsg({ ok: false, text: errorMessage(err) });
                } finally {
                  setBusy(null);
                }
              }}
            >
              {acctType === "momo" ? (
                <CsField id="wd-num" label="MTN or Airtel number" prefix={<Phone />} type="tel" inputMode="tel" value={msisdn} onChange={setMsisdn} placeholder="07XX XXX XXX" />
              ) : (
                <>
                  <CsField id="wd-bank" label="Bank name" prefix={<Landmark />} value={bankName} onChange={setBankName} placeholder="Centenary Bank" />
                  <CsField id="wd-bank-num" label="Account number" prefix={<Hash />} value={accountNumber} onChange={setAccountNumber} placeholder="Account number" />
                </>
              )}
              <CsField id="wd-an" label="Name on the account" value={accountName} onChange={setAccountName} placeholder={o.kyc.fullName ?? "Full name"} />
              <button
                type="submit"
                disabled={busy !== null || !accountName.trim() || (acctType === "momo" ? !msisdn.trim() : !bankName.trim() || !accountNumber.trim())}
                className="cs-btn cs-btn--outline cs-full"
              >
                <Plus aria-hidden />Add {acctType === "bank" ? "bank account" : "account"}
              </button>
            </form>
            {o.limits.accountCooldownDays > 0 && (
              <CsNotice tone="warn" icon={<Clock />}>Usable {o.limits.accountCooldownDays} day{o.limits.accountCooldownDays === 1 ? "" : "s"} after adding</CsNotice>
            )}
          </div>

          {!inNav && (
            <button type="button" disabled={!canWithdraw} onClick={() => setConfirmOpen(true)} className="cs-btn cs-btn--gold cs-full">
              <ArrowUpRight aria-hidden />Withdraw
            </button>
          )}
        </>
      )}

      {o.recent.length > 0 && (
        <>
          <h2 className="cs-sec"><Clock aria-hidden />Recent</h2>
          <section className="cs-card cs-list py-2">
            <ul>
              {o.recent.map((w) => (
                <li key={w.id}>
                  <span className="cs-li-ico" aria-hidden><ArrowUpRight /></span>
                  <span className="cs-li-copy">
                    <b>{w.network || "Payout"}</b>
                    <small>{w.createdAt.slice(0, 10)}</small>
                  </span>
                  <div className="flex flex-col items-end gap-1">
                    <span className="cs-li-amt">{ugx(w.amountUgx)}</span>
                    <span className={w.status === "paid" ? "cs-pill cs-pill--ok" : w.status === "failed" ? "cs-pill cs-pill--red" : "cs-pill"}>
                      {w.status === "pending" ? "Processing" : w.status === "paid" ? "Paid" : w.status === "failed" ? "Failed" : w.status}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      <CsSheet
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Withdraw?"
        footer={
          <button type="button" disabled={busy === "wd"} onClick={() => void confirmWithdraw()} className="cs-btn cs-btn--gold cs-full">
            <ArrowUpRight aria-hidden />{busy === "wd" ? "Sending…" : "Withdraw"}
          </button>
        }
      >
        <p className="cs-big-amt">{ugx(amount)}</p>
        <div className="cs-sum-box">
          <div className="cs-sum-row"><span>To</span><strong>{chosenAccount ? `${chosenAccount.network ? `${chosenAccount.network} · ` : ""}${chosenAccount.accountName}` : "—"}</strong></div>
          <div className="cs-sum-row"><span>Number</span><strong>{chosenAccount?.accountMasked ?? "—"}</strong></div>
          <div className="cs-sum-row"><span>Left after</span><strong>{ugx(Math.max(0, o.availableUgx - amount))}</strong></div>
        </div>
        <CsNotice tone="warn" icon={<AlertTriangle />}>A sent withdrawal cannot be stopped</CsNotice>
      </CsSheet>
    </div>
  );
}
