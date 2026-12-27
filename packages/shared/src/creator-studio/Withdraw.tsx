"use client";

import type { WithdrawalOverview } from "../index.js";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, Chip, Notice, TextField } from "./ui.js";
import { useStudio, StudioLink } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { ugx } from "./format.js";

const ID_LABEL: Record<string, string> = {
  national_id: "National ID (NIN)",
  passport: "Passport",
  driving_permit: "Driving permit",
};

/** Full withdrawal verification: Individual (NIN + phone + proof of address) or Company KYC. */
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

  const Photo = ({
    id,
    label,
    done,
    onFile,
    camera,
  }: {
    id: string;
    label: string;
    done: boolean;
    onFile: (f?: File) => void;
    camera?: boolean;
  }) => (
    <label
      className={`flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-2xl px-4 text-sm font-bold ${
        done ? "bg-green/10 text-green" : "bg-[rgb(var(--surface-muted))] text-ink"
      }`}
    >
      <span>{label}</span>
      <span className="flex items-center gap-1.5 text-xs">
        {busy === id ? "Uploading…" : done ? <><CheckCircle2 className="h-4 w-4" aria-hidden /> Added</> : "Add photo"}
      </span>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        {...(camera ? { capture: "user" as const } : {})}
        className="sr-only"
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </label>
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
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
        ...(accountType === "company"
          ? { companyName, companyRegNumber, companyDocKey: companyDoc! }
          : {}),
      });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const companyIncomplete =
    accountType === "company" && (!companyName.trim() || !companyRegNumber.trim() || !companyDoc);

  return (
    <form onSubmit={submit}>
      <Card
        title="Verify to withdraw funds"
        hint="Anyone can start a Clarion call immediately. Before withdrawing funds, we verify your ID (NIN), registered phone number, proof of address, and (for organizations) company KYC."
      >
        {o.kyc.status === "rejected" && (
          <Notice tone="error">
            Not approved: {o.kyc.reviewNotes ?? "please check your details"}. You can send them again.
          </Notice>
        )}

        <div className="flex flex-wrap gap-2">
          <Chip active={accountType === "individual"} onClick={() => setAccountType("individual")}>
            Individual
          </Chip>
          <Chip active={accountType === "company"} onClick={() => setAccountType("company")}>
            Company / Organization
          </Chip>
        </div>

        {accountType === "company" && (
          <>
            <TextField
              id="kv-co-name"
              label="Registered company / organization name"
              value={companyName}
              onChange={setCompanyName}
              required
            />
            <TextField
              id="kv-co-reg"
              label="URSB registration number or TIN"
              value={companyRegNumber}
              onChange={(v) => setCompanyRegNumber(v.toUpperCase())}
              required
            />
            <Photo
              id="company"
              label="Company registration / URSB certificate"
              done={!!companyDoc}
              onFile={(f) => void pick(setCompanyDoc, "company", f)}
            />
          </>
        )}

        <TextField
          id="kv-name"
          label={accountType === "company" ? "Authorized representative full name (as on ID)" : "Full name, as on your ID (NIN)"}
          value={fullName}
          onChange={setFullName}
          required
          autoComplete="name"
        />
        <div className="flex flex-wrap gap-2">
          {rules.idTypes.map((t) => (
            <Chip key={t} active={idType === t} onClick={() => setIdType(t)}>
              {ID_LABEL[t] ?? t}
            </Chip>
          ))}
        </div>
        <TextField
          id="kv-num"
          label={idType === "national_id" ? "National ID number (NIN)" : "ID number"}
          value={idNumber}
          onChange={(v) => setIdNumber(v.toUpperCase())}
          required
          autoComplete="off"
        />
        <TextField
          id="kv-dob"
          label="Date of birth"
          type="date"
          value={dob}
          onChange={setDob}
          required
          hint={`You must be at least ${rules.minAge}.`}
        />
        <TextField
          id="kv-phone"
          label={accountType === "company" ? "Registered phone number (company or representative)" : "Phone number (registered in your names)"}
          type="tel"
          inputMode="tel"
          value={phoneNumber}
          onChange={setPhoneNumber}
          placeholder="07XX XXX XXX"
          required
        />

        <Photo id="front" label="Front of your ID (NIN)" done={!!front} onFile={(f) => void pick(setFront, "front", f)} />
        {rules.requireIdBack && (
          <Photo id="back" label="Back of your ID" done={!!back} onFile={(f) => void pick(setBack, "back", f)} />
        )}
        {rules.requireSelfie && (
          <Photo id="selfie" label="A live selfie" done={!!selfie} onFile={(f) => void pick(setSelfie, "selfie", f)} camera />
        )}
        <Photo
          id="address"
          label="Proof of address (utility bill, bank statement, or LC1 letter)"
          done={!!proofOfAddress}
          onFile={(f) => void pick(setProofOfAddress, "address", f)}
        />

        {error && <Notice tone="error">{error}</Notice>}
        <Button
          type="submit"
          disabled={
            busy !== null ||
            !front ||
            (rules.requireIdBack && !back) ||
            (rules.requireSelfie && !selfie) ||
            !proofOfAddress ||
            !fullName.trim() ||
            !idNumber.trim() ||
            !dob ||
            !phoneNumber.trim() ||
            companyIncomplete
          }
          className="w-full"
        >
          {busy === "submit" ? "Sending…" : "Send for verification"}
        </Button>
      </Card>
    </form>
  );
}

export default function WithdrawPage() {
  const { api } = useStudio();
  const [o, setO] = useState<WithdrawalOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acctType, setAcctType] = useState<"momo" | "bank">("momo");
  const [msisdn, setMsisdn] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [accountId, setAccountId] = useState("");
  const [amount, setAmount] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(() => {
    api
      .withdrawalOverview()
      .then((r) => {
        setO(r);
        setAccountId((id) => id || r.accounts[0]?.id || "");
      })
      .catch((e) => setError(errorMessage(e)));
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  // A payout in flight is checked every few seconds until it settles (skip manual bank transfers).
  useEffect(() => {
    const pending = o?.recent.filter((r) => r.status === "pending" && r.network !== "Bank") ?? [];
    if (pending.length === 0) return;
    timer.current = setInterval(async () => {
      for (const w of pending) await api.refreshCreatorWithdrawal(w.id).catch(() => undefined);
      load();
    }, 5000);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [o, load, api]);

  if (error && !o) return <Notice tone="error">{error}</Notice>;
  if (!o) return <div className="p-8 text-center text-sm text-ink-500" aria-busy="true">Loading…</div>;

  const verified = o.kyc.status === "approved" || !o.kyc.required;
  const needsVerify = o.kyc.required && o.kyc.status !== "approved" && o.kyc.status !== "pending";

  return (
    <div className="space-y-4">
      <h1 className="page-title">Withdraw</h1>
      <Card>
        <p className="text-xs text-ink-500">Available</p>
        <p className="text-3xl font-extrabold text-ink">{ugx(o.availableUgx)}</p>
        {!o.enabled && (
          <Notice tone="info">
            Cash withdrawals are not open yet. Your funds are safe and keep adding up. You can already spend them on Peebee from the{" "}
            <StudioLink href="/studio/money" className="font-bold underline">
              Money
            </StudioLink>{" "}
            page.
          </Notice>
        )}
      </Card>
      {msg && <Notice tone={msg.ok ? "ok" : "error"}>{msg.text}</Notice>}

      {o.enabled && o.kyc.required && (
        <Card>
          <div className="flex items-center gap-3">
            <ShieldCheck className={`h-6 w-6 ${verified ? "text-green" : "text-gold"}`} aria-hidden />
            <div>
              <p className="text-sm font-bold text-ink">
                {o.kyc.status === "approved"
                  ? "Identity verified"
                  : o.kyc.status === "pending"
                    ? "Checking your verification"
                    : o.kyc.status === "expired"
                      ? "Please verify again"
                      : "Full verification needed to withdraw"}
              </p>
              <p className="text-xs text-ink-500">
                {o.kyc.status === "approved"
                  ? `${o.kyc.companyName ? `${o.kyc.companyName} · ` : ""}${o.kyc.fullName} · ${o.kyc.idNumberMasked}`
                  : o.kyc.status === "pending"
                    ? "This usually takes a short while. We will let you know."
                    : "Verify your ID (NIN), registered phone, proof of address, and payout account."}
              </p>
            </div>
          </div>
        </Card>
      )}
      {o.enabled && needsVerify && <Verify o={o} onDone={load} />}

      {o.enabled && verified && o.kyc.status !== "pending" && (
        <>
          <Card
            title="Where should it go?"
            hint="Add a Mobile Money number or Bank Account registered in your verified name (or company name)."
          >
            <div className="flex flex-wrap gap-2">
              {o.accounts.map((a) => (
                <div key={a.id} className="inline-flex items-center gap-1">
                  <Chip active={accountId === a.id} onClick={() => setAccountId(a.id)}>
                    {a.type === "bank" ? `${a.network ?? "Bank"} · ` : ""}
                    {a.accountName} · {a.accountMasked}
                  </Chip>
                  <button
                    type="button"
                    aria-label={`Remove ${a.accountName}`}
                    disabled={busy !== null}
                    onClick={async () => {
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
                    className="rounded-full px-2 py-1 text-xs font-semibold text-ink-500 hover:text-red-600 disabled:opacity-50"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <Chip active={acctType === "momo"} onClick={() => setAcctType("momo")}>
                Mobile Money
              </Chip>
              <Chip active={acctType === "bank"} onClick={() => setAcctType("bank")}>
                Bank Account
              </Chip>
            </div>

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
                      : { type: "momo", msisdn, accountName }
                  );
                  setAccountId(r.account.id);
                  setMsisdn("");
                  setBankName("");
                  setAccountNumber("");
                  setAccountName("");
                  load();
                } catch (err) {
                  setMsg({ ok: false, text: errorMessage(err) });
                } finally {
                  setBusy(null);
                }
              }}
            >
              {acctType === "momo" ? (
                <TextField
                  id="wd-num"
                  label="MTN or Airtel number"
                  type="tel"
                  inputMode="tel"
                  value={msisdn}
                  onChange={setMsisdn}
                  placeholder="07XX XXX XXX"
                />
              ) : (
                <>
                  <TextField
                    id="wd-bank"
                    label="Bank name"
                    value={bankName}
                    onChange={setBankName}
                    placeholder="e.g. Stanbic Bank, Centenary Bank"
                  />
                  <TextField
                    id="wd-bank-num"
                    label="Bank account number"
                    value={accountNumber}
                    onChange={setAccountNumber}
                    placeholder="Account number"
                  />
                </>
              )}
              <TextField
                id="wd-an"
                label={acctType === "bank" ? "Name on the bank account" : "Name on the mobile money account"}
                value={accountName}
                onChange={setAccountName}
              />
              <Button
                type="submit"
                variant="plain"
                disabled={
                  busy !== null ||
                  !accountName.trim() ||
                  (acctType === "momo" ? !msisdn.trim() : !bankName.trim() || !accountNumber.trim())
                }
                className="w-full"
              >
                Add {acctType === "bank" ? "bank account" : "mobile money account"}
              </Button>
            </form>
            {o.limits.accountCooldownDays > 0 && (
              <p className="text-xs text-ink-500">
                A new account can be used {o.limits.accountCooldownDays} day
                {o.limits.accountCooldownDays === 1 ? "" : "s"} after you add it.
              </p>
            )}
          </Card>

          <Card
            title="How much?"
            hint={`${ugx(o.limits.minUgx)} to ${ugx(o.limits.maxUgx)} each time${
              o.limits.dailyCapUgx ? ` · ${ugx(o.limits.dailyCapUgx)} a day` : ""
            }`}
          >
            <TextField
              id="wd-amt"
              label="Amount (UGX)"
              type="number"
              inputMode="numeric"
              value={amount || ""}
              onChange={(v) => setAmount(Number(v))}
            />
            <div className="flex gap-2">
              <Button
                variant="plain"
                onClick={() => setAmount(Math.min(o.availableUgx, o.limits.maxUgx))}
                className="!min-h-10 !text-xs"
              >
                Most I can
              </Button>
              <Button
                disabled={
                  busy !== null ||
                  !accountId ||
                  !Number.isFinite(amount) ||
                  amount < o.limits.minUgx ||
                  amount > o.limits.maxUgx ||
                  amount > o.availableUgx
                }
                onClick={async () => {
                  const chosen = o.accounts.find((a) => a.id === accountId);
                  if (!window.confirm(`Withdraw ${ugx(amount)} to ${chosen ? `${chosen.accountName} (${chosen.accountMasked})` : "selected account"}?`)) return;
                  setBusy("wd");
                  setMsg(null);
                  try {
                    const idempotencyKey = typeof crypto !== "undefined" && "randomUUID" in crypto
                      ? crypto.randomUUID()
                      : `wd_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
                    const r = await api.withdraw({ amountUgx: amount, payoutAccountId: accountId, idempotencyKey });
                    setAmount(0);
                    setMsg({ ok: true, text: `${ugx(r.amountUgx)} withdrawal request submitted.` });
                    load();
                  } catch (err) {
                    setMsg({ ok: false, text: errorMessage(err) });
                  } finally {
                    setBusy(null);
                  }
                }}
                className="flex-1"
              >
                {busy === "wd" ? "Sending…" : "Withdraw"}
              </Button>
            </div>
          </Card>
        </>
      )}

      {o.recent.length > 0 && (
        <Card title="Recent withdrawals">
          <ul className="divide-y divide-[var(--border-faint)] text-sm">
            {o.recent.map((w) => (
              <li key={w.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-bold text-ink">{ugx(w.amountUgx)}</p>
                  <p className="text-xs text-ink-500">
                    {w.network ? `${w.network} · ` : ""}
                    {w.createdAt.slice(0, 10)}
                  </p>
                </div>
                <span className="text-xs font-bold capitalize text-ink-500">{w.status}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
