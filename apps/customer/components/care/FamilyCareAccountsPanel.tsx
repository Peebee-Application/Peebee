"use client";

import Link from "next/link";
import { Select } from "@peebee/shared/select";
import {
  CARE_FAMILY_WITHDRAWAL_MODE_LABELS,
  type CareFamilyAccount,
  type CareFamilyWalletLedgerEntry,
  type CareFamilyWithdrawalMode,
} from "@peebee/shared";
import { useState } from "react";
import { api, errorMessage } from "../../lib/api";

const ALL_MODES: CareFamilyWithdrawalMode[] = [
  "approval_required",
  "free_withdraw",
  "purpose_account_only",
  "medical_only",
];

interface Props {
  accounts: CareFamilyAccount[];
  ledger: CareFamilyWalletLedgerEntry[];
  approversControlDestination?: boolean;
  purposeAccountsEnabled?: boolean;
  allowedWithdrawalModes?: CareFamilyWithdrawalMode[];
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const inputCls = "w-full rounded-xl px-3 py-2 text-sm";
const primaryBtn = "rounded-xl bg-[var(--ink,#18181b)] px-3.5 py-2 text-xs font-medium text-white disabled:opacity-50";
const secondaryBtn = "rounded-xl border border-[var(--border-faint,#e4e4e7)] px-3 py-1.5 text-xs font-medium disabled:opacity-50";

export function FamilyCareAccountsPanel({
  accounts,
  ledger,
  approversControlDestination = false,
  purposeAccountsEnabled = true,
  allowedWithdrawalModes = ALL_MODES,
  onRefresh,
  onNotice,
  onError,
}: Props) {
  const [label, setLabel] = useState("");
  const [monthlyLimit, setMonthlyLimit] = useState("500000");
  const [beneficiaryId, setBeneficiaryId] = useState("");
  const [createMode, setCreateMode] = useState<CareFamilyWithdrawalMode>("approval_required");
  const [busy, setBusy] = useState(false);

  // Per-account draft state
  const [contribAmount, setContribAmount] = useState<Record<string, string>>({});
  const [contribSource, setContribSource] = useState<Record<string, "wallet" | "mobile_money">>({});
  const [contribMsisdn, setContribMsisdn] = useState<Record<string, string>>({});

  const [memberInput, setMemberInput] = useState<Record<string, string>>({});
  const [memberRole, setMemberRole] = useState<Record<string, "contributor" | "beneficiary" | "manager">>({});

  const [leewayUser, setLeewayUser] = useState<Record<string, string>>({});
  const [leewayAmount, setLeewayAmount] = useState<Record<string, string>>({});
  const [leewayReason, setLeewayReason] = useState<Record<string, string>>({});

  const [approveWallet, setApproveWallet] = useState<Record<string, boolean>>({});
  const [approveMomo, setApproveMomo] = useState<Record<string, boolean>>({});
  const [approvePurpose, setApprovePurpose] = useState<Record<string, boolean>>({});

  const [releaseDest, setReleaseDest] = useState<Record<string, "wallet" | "mtn_momo" | "airtel_money" | "purpose_account">>({});
  const [releaseAmount, setReleaseAmount] = useState<Record<string, string>>({});
  const [releaseMsisdn, setReleaseMsisdn] = useState<Record<string, string>>({});

  const [reqAmount, setReqAmount] = useState<Record<string, string>>({});
  const [reqReason, setReqReason] = useState<Record<string, string>>({});

  async function run(work: () => Promise<string>) {
    setBusy(true);
    onError("");
    try {
      const msg = await work();
      onNotice(msg);
      await onRefresh();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!label.trim()) return;
    const limit = Math.max(10000, Number(monthlyLimit) || 500000);
    await run(async () => {
      await api.careCreateFamilyAccount({
        beneficiary_label: label.trim(),
        beneficiary_identifier: beneficiaryId.trim() || undefined,
        monthly_limit_ugx: limit,
        withdrawal_mode: createMode,
      });
      setLabel("");
      setBeneficiaryId("");
      return `Family Care Account created (${CARE_FAMILY_WITHDRAWAL_MODE_LABELS[createMode]}).`;
    });
  }

  const selectableModes = ALL_MODES.filter((m) => allowedWithdrawalModes.includes(m));

  return (
    <div className="rounded-2xl bg-[var(--surface-1,#fff)] p-4 shadow-sm space-y-4">
      <div className="space-y-1">
        <h2 className="text-base font-semibold">Family Care Accounts</h2>
        <p className="text-xs text-[var(--ink-muted,#666)]">
          Joint medical care accounts funded by one or more contributors. Choose a preset operating mode per account —
          strictly medical facilities, manager approval required, direct withdraw without requests, or Peebee Purpose Account only.
        </p>
      </div>

      <form onSubmit={handleCreate} className="grid gap-2 md:grid-cols-4">
        <input
          type="text"
          required
          placeholder="Account label (e.g. Mum — Kampala)"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className={inputCls}
        />
        <input
          type="text"
          placeholder="Beneficiary phone / username (optional)"
          value={beneficiaryId}
          onChange={(e) => setBeneficiaryId(e.target.value)}
          className={inputCls}
        />
        <Select
          sizing="stretch"
          className={inputCls}
          value={createMode}
          onValueChange={(v) => setCreateMode(v as CareFamilyWithdrawalMode)}
        >
          {selectableModes.map((m) => (
            <option key={m} value={m}>
              {CARE_FAMILY_WITHDRAWAL_MODE_LABELS[m]}
            </option>
          ))}
        </Select>
        <div className="flex gap-2">
          <input
            type="number"
            min={10000}
            step={10000}
            placeholder="Monthly limit (UGX)"
            value={monthlyLimit}
            onChange={(e) => setMonthlyLimit(e.target.value)}
            className={inputCls}
          />
          <button type="submit" disabled={busy} className={primaryBtn}>
            Create
          </button>
        </div>
      </form>

      {accounts.map((acc) => {
        const spent = Number(acc.spent_this_month_ugx ?? 0);
        const limit = Number(acc.monthly_limit_ugx ?? 500000);
        const remainingMonthly = Number(acc.remaining_monthly_ugx ?? Math.max(0, limit - spent));
        const isManager = acc.my_role === "manager";
        const canContribute = Boolean(acc.can_contribute);
        const src = contribSource[acc.id] ?? "wallet";
        const mode: CareFamilyWithdrawalMode = acc.withdrawal_mode ?? "approval_required";

        return (
          <div key={acc.id} className="rounded-xl border p-3.5 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold">{acc.beneficiary_label}</p>
                <p className="text-[11px] text-[var(--ink-muted,#666)]">
                  Preset: <strong>{CARE_FAMILY_WITHDRAWAL_MODE_LABELS[mode]}</strong>
                </p>
                <p className="text-[var(--ink-muted,#666)]">
                  Balance: <strong>UGX {Number(acc.balance_ugx).toLocaleString()}</strong> · Monthly limit: UGX{" "}
                  {spent.toLocaleString()} / {limit.toLocaleString()} (Remaining: UGX {remainingMonthly.toLocaleString()})
                </p>
                <p className="text-[var(--ink-muted,#666)] capitalize">
                  Your role: {acc.my_role ?? "member"} · {acc.members?.length ?? 1} member(s)
                </p>
              </div>
            </div>

            {canContribute && (
              <div className="grid gap-2 md:grid-cols-4 pt-1">
                <input
                  type="number"
                  min={1000}
                  step={1000}
                  placeholder="Contribution (UGX)"
                  value={contribAmount[acc.id] ?? "50000"}
                  onChange={(e) => setContribAmount((p) => ({ ...p, [acc.id]: e.target.value }))}
                  className={inputCls}
                />
                <Select
                  sizing="stretch"
                  className={inputCls}
                  value={src}
                  onValueChange={(v) => setContribSource((p) => ({ ...p, [acc.id]: v as "wallet" | "mobile_money" }))}
                >
                  <option value="wallet">From my Peebee Wallet</option>
                  <option value="mobile_money">MTN MoMo / Airtel Money</option>
                </Select>
                {src === "mobile_money" ? (
                  <input
                    type="tel"
                    placeholder="Phone (+2567...)"
                    value={contribMsisdn[acc.id] ?? ""}
                    onChange={(e) => setContribMsisdn((p) => ({ ...p, [acc.id]: e.target.value }))}
                    className={inputCls}
                  />
                ) : (
                  <div className="hidden md:block" />
                )}
                <button
                  type="button"
                  disabled={busy}
                  className={primaryBtn}
                  onClick={() =>
                    void run(async () => {
                      const amt = Math.max(1000, Number(contribAmount[acc.id] ?? 50000));
                      const res = await api.careContributeFamilyAccount(acc.id, {
                        amount_ugx: amt,
                        funding_source: src,
                        msisdn: src === "mobile_money" ? contribMsisdn[acc.id]?.trim() : undefined,
                      });
                      return `Contributed UGX ${amt.toLocaleString()} (${res.receipt_ref}).`;
                    })
                  }
                >
                  Contribute
                </button>
              </div>
            )}

            {isManager && (
              <div className="space-y-2 border-t pt-2.5">
                <p className="font-semibold">Contributors &amp; authorized spenders</p>
                {acc.members && acc.members.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {acc.members.map((m) => (
                      <span key={m.user_id} className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1">
                        <span>
                          {m.name || m.user_id.slice(0, 8)} · {m.role}
                        </span>
                        {m.user_id !== acc.sponsor_user_id && (
                          <button
                            type="button"
                            disabled={busy}
                            className="underline"
                            onClick={() =>
                              void run(async () => {
                                await api.careRemoveFamilyAccountMember(acc.id, m.user_id);
                                return "Member removed from Care Account.";
                              })
                            }
                          >
                            remove
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                )}

                <div className="grid gap-2 md:grid-cols-3">
                  <input
                    type="text"
                    placeholder="Phone, email, or username"
                    value={memberInput[acc.id] ?? ""}
                    onChange={(e) => setMemberInput((p) => ({ ...p, [acc.id]: e.target.value }))}
                    className={inputCls}
                  />
                  <Select
                    sizing="stretch"
                    className={inputCls}
                    value={memberRole[acc.id] ?? "contributor"}
                    onValueChange={(v) =>
                      setMemberRole((p) => ({ ...p, [acc.id]: v as "contributor" | "beneficiary" | "manager" }))
                    }
                  >
                    <option value="contributor">Contributor (can fund)</option>
                    <option value="beneficiary">Beneficiary / Spender (medical care only)</option>
                    <option value="manager">Co-Manager (fund, spend &amp; approve)</option>
                  </Select>
                  <button
                    type="button"
                    disabled={busy}
                    className={secondaryBtn}
                    onClick={() =>
                      void run(async () => {
                        const identifier = (memberInput[acc.id] ?? "").trim();
                        if (!identifier) throw new Error("Enter a phone number, email, or username.");
                        const role = memberRole[acc.id] ?? "contributor";
                        await api.careAddFamilyAccountMember(acc.id, { identifier, role });
                        setMemberInput((p) => ({ ...p, [acc.id]: "" }));
                        return `Added ${role} to ${acc.beneficiary_label}.`;
                      })
                    }
                  >
                    Add member
                  </button>
                </div>

                {acc.members && acc.members.length > 0 && (
                  <div className="space-y-2 border-t pt-2.5">
                    <p className="font-semibold">Grant beneficiary leeway (wallet transfer / MoMo or Airtel withdrawal)</p>
                    <div className="grid gap-2 md:grid-cols-4">
                      <Select
                        sizing="stretch"
                        className={inputCls}
                        value={leewayUser[acc.id] ?? acc.members[0]?.user_id ?? ""}
                        onValueChange={(v) => setLeewayUser((p) => ({ ...p, [acc.id]: v }))}
                      >
                        {acc.members.map((m) => (
                          <option key={m.user_id} value={m.user_id}>
                            {m.name || m.user_id.slice(0, 8)} ({m.role})
                          </option>
                        ))}
                      </Select>
                      <input
                        type="number"
                        min={1000}
                        step={5000}
                        placeholder="Max amount (UGX)"
                        value={leewayAmount[acc.id] ?? "100000"}
                        onChange={(e) => setLeewayAmount((p) => ({ ...p, [acc.id]: e.target.value }))}
                        className={inputCls}
                      />
                      <input
                        type="text"
                        placeholder="Reason (optional)"
                        value={leewayReason[acc.id] ?? ""}
                        onChange={(e) => setLeewayReason((p) => ({ ...p, [acc.id]: e.target.value }))}
                        className={inputCls}
                      />
                      <button
                        type="button"
                        disabled={busy}
                        className={secondaryBtn}
                        onClick={() =>
                          void run(async () => {
                            const target = leewayUser[acc.id] ?? acc.members?.[0]?.user_id;
                            if (!target) throw new Error("Select a beneficiary first.");
                            const maxAmt = Math.max(1000, Number(leewayAmount[acc.id] ?? 100000));
                            await api.careGrantFamilyAccountLeeway(acc.id, {
                              beneficiary_user_id: target,
                              max_amount_ugx: maxAmt,
                              reason: leewayReason[acc.id]?.trim() || undefined,
                            });
                            setLeewayReason((p) => ({ ...p, [acc.id]: "" }));
                            return `Approved up to UGX ${maxAmt.toLocaleString()}. Beneficiary may withdraw to Peebee Wallet, MTN MoMo, or Airtel Money.`;
                          })
                        }
                      >
                        Approve leeway
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {isManager && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
                <span className="font-semibold">Account preset mode</span>
                <div className="w-full sm:w-72">
                  <Select
                    sizing="stretch"
                    className={inputCls}
                    value={mode}
                    onValueChange={(v) =>
                      void run(async () => {
                        const next = v as CareFamilyWithdrawalMode;
                        await api.careUpdateFamilyAccountPolicy(acc.id, { withdrawal_mode: next });
                        return `Updated preset to "${CARE_FAMILY_WITHDRAWAL_MODE_LABELS[next]}".`;
                      })
                    }
                  >
                    {selectableModes.map((m) => (
                      <option key={m} value={m}>
                        {CARE_FAMILY_WITHDRAWAL_MODE_LABELS[m]}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            )}

            {mode === "free_withdraw" || mode === "purpose_account_only" ? (
              <div className="space-y-2 border-t pt-2.5">
                <p className="font-semibold">
                  {mode === "purpose_account_only"
                    ? "Move directly to Purpose Account (no approval needed)"
                    : "Withdraw or move funds directly (no approval needed)"}
                </p>
                <div className="grid gap-2 md:grid-cols-4">
                  <Select
                    sizing="stretch"
                    className={inputCls}
                    value={
                      mode === "purpose_account_only"
                        ? "purpose_account"
                        : (releaseDest[`direct:${acc.id}`] ?? "wallet")
                    }
                    onValueChange={(v) =>
                      setReleaseDest((p) => ({
                        ...p,
                        [`direct:${acc.id}`]: v as "wallet" | "mtn_momo" | "airtel_money" | "purpose_account",
                      }))
                    }
                  >
                    {mode === "free_withdraw" && <option value="wallet">Transfer to Peebee Wallet</option>}
                    {purposeAccountsEnabled && <option value="purpose_account">Purpose Account (Peebee-only monitored)</option>}
                    {mode === "free_withdraw" && <option value="mtn_momo">Withdraw to MTN MoMo</option>}
                    {mode === "free_withdraw" && <option value="airtel_money">Withdraw to Airtel Money</option>}
                  </Select>
                  <input
                    type="number"
                    min={1000}
                    placeholder="Amount (UGX)"
                    value={releaseAmount[`direct:${acc.id}`] ?? "50000"}
                    onChange={(e) => setReleaseAmount((p) => ({ ...p, [`direct:${acc.id}`]: e.target.value }))}
                    className={inputCls}
                  />
                  {mode === "free_withdraw" &&
                  ((releaseDest[`direct:${acc.id}`] ?? "wallet") === "mtn_momo" ||
                    (releaseDest[`direct:${acc.id}`] ?? "wallet") === "airtel_money") ? (
                    <input
                      type="tel"
                      placeholder="Phone (+2567...)"
                      value={releaseMsisdn[`direct:${acc.id}`] ?? ""}
                      onChange={(e) => setReleaseMsisdn((p) => ({ ...p, [`direct:${acc.id}`]: e.target.value }))}
                      className={inputCls}
                    />
                  ) : (
                    <div className="hidden md:block" />
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    className={primaryBtn}
                    onClick={() =>
                      void run(async () => {
                        const directDest =
                          mode === "purpose_account_only"
                            ? "purpose_account"
                            : (releaseDest[`direct:${acc.id}`] ?? "wallet");
                        const amt = Math.max(1000, Number(releaseAmount[`direct:${acc.id}`] ?? 50000));
                        const res = await api.careReleaseFamilyAccountFunds(acc.id, {
                          destination: directDest,
                          amount_ugx: amt,
                          msisdn:
                            directDest === "mtn_momo" || directDest === "airtel_money"
                              ? releaseMsisdn[`direct:${acc.id}`]?.trim()
                              : undefined,
                        });
                        return res.purpose_account_name
                          ? `Moved UGX ${amt.toLocaleString()} into ${res.purpose_account_name} (${res.receipt_ref}).`
                          : `Released UGX ${amt.toLocaleString()} via ${directDest} (${res.receipt_ref}).`;
                      })
                    }
                  >
                    Withdraw / Move
                  </button>
                </div>
              </div>
            ) : mode === "approval_required" ? (
              <div className="space-y-2 border-t pt-2.5">
                <p className="font-semibold">Request withdrawal (beneficiary)</p>
                <p className="text-[var(--ink-muted,#666)]">
                  Request manager approval for an amount. Once approved, release to Peebee Wallet, Purpose Account, MTN MoMo, or Airtel Money.
                </p>
                <div className="grid gap-2 md:grid-cols-3">
                  <input
                    type="number"
                    min={1000}
                    step={5000}
                    placeholder="Amount to request (UGX)"
                    value={reqAmount[acc.id] ?? "50000"}
                    onChange={(e) => setReqAmount((p) => ({ ...p, [acc.id]: e.target.value }))}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    placeholder="Note / reason (optional)"
                    value={reqReason[acc.id] ?? ""}
                    onChange={(e) => setReqReason((p) => ({ ...p, [acc.id]: e.target.value }))}
                    className={inputCls}
                  />
                  <button
                    type="button"
                    disabled={busy}
                    className={secondaryBtn}
                    onClick={() =>
                      void run(async () => {
                        const amt = Math.max(1000, Number(reqAmount[acc.id] ?? 50000));
                        await api.careRequestFamilyAccountWithdrawal(acc.id, {
                          requested_amount_ugx: amt,
                          reason: reqReason[acc.id]?.trim() || undefined,
                        });
                        setReqReason((p) => ({ ...p, [acc.id]: "" }));
                        return `Withdrawal request for UGX ${amt.toLocaleString()} sent to account managers.`;
                      })
                    }
                  >
                    Request withdrawal
                  </button>
                </div>
              </div>
            ) : null}

            {acc.withdrawal_requests && acc.withdrawal_requests.length > 0 && (
              <div className="space-y-2 border-t pt-2.5">
                <p className="font-semibold">Withdrawal requests</p>
                {acc.withdrawal_requests.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5">
                    <div>
                      <p>
                        <strong>{r.beneficiary_name || r.beneficiary_user_id.slice(0, 8)}</strong> · Requested UGX{" "}
                        {Number(r.requested_amount_ugx).toLocaleString()} · <span className="uppercase">{r.status}</span>
                      </p>
                      {r.reason && <p className="text-[var(--ink-muted,#666)]">{r.reason}</p>}
                    </div>
                    {isManager && r.status === "pending" && (
                      <div className="space-y-2">
                        {approversControlDestination && (
                          <div className="flex flex-wrap gap-3 text-[11px]">
                            <label className="flex items-center gap-1">
                              <input
                                type="checkbox"
                                checked={approveWallet[r.id] ?? true}
                                onChange={(e) => setApproveWallet((p) => ({ ...p, [r.id]: e.target.checked }))}
                              />
                              Wallet
                            </label>
                            <label className="flex items-center gap-1">
                              <input
                                type="checkbox"
                                checked={approveMomo[r.id] ?? true}
                                onChange={(e) => setApproveMomo((p) => ({ ...p, [r.id]: e.target.checked }))}
                              />
                              Mobile Money
                            </label>
                            {purposeAccountsEnabled && (
                              <label className="flex items-center gap-1">
                                <input
                                  type="checkbox"
                                  checked={approvePurpose[r.id] ?? true}
                                  onChange={(e) => setApprovePurpose((p) => ({ ...p, [r.id]: e.target.checked }))}
                                />
                                Purpose Account
                              </label>
                            )}
                          </div>
                        )}
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            className={primaryBtn}
                            onClick={() =>
                              void run(async () => {
                                await api.careDecideFamilyAccountWithdrawalRequest(acc.id, r.id, {
                                  action: "approve",
                                  ...(approversControlDestination
                                    ? {
                                        allow_wallet_transfer: approveWallet[r.id] ?? true,
                                        allow_momo_withdraw: approveMomo[r.id] ?? true,
                                        allow_purpose_account: approvePurpose[r.id] ?? true,
                                      }
                                    : {}),
                                });
                                return `Approved UGX ${Number(r.requested_amount_ugx).toLocaleString()}.`;
                              })
                            }
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            className={secondaryBtn}
                            onClick={() =>
                              void run(async () => {
                                await api.careDecideFamilyAccountWithdrawalRequest(acc.id, r.id, { action: "decline" });
                                return "Withdrawal request declined.";
                              })
                            }
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {acc.active_leeways && acc.active_leeways.length > 0 && (
              <div className="space-y-2 border-t pt-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">Approved withdrawals</p>
                  {purposeAccountsEnabled && (
                    <Link href="/wallet/purpose-accounts" className="text-xs font-semibold underline">
                      Open Purpose Accounts
                    </Link>
                  )}
                </div>
                {acc.active_leeways.map((lw) => {
                  const remainingLw = Math.max(0, Number(lw.max_amount_ugx) - Number(lw.used_amount_ugx));
                  const canWallet = !approversControlDestination || Number(lw.allow_wallet_transfer ?? 1) === 1;
                  const canMomo = !approversControlDestination || Number(lw.allow_momo_withdraw ?? 1) === 1;
                  const canPurpose =
                    purposeAccountsEnabled &&
                    (!approversControlDestination || Number(lw.allow_purpose_account ?? 1) === 1);
                  const fallbackDest = canWallet
                    ? "wallet"
                    : canPurpose
                      ? "purpose_account"
                      : "mtn_momo";
                  const dest = releaseDest[lw.id] ?? fallbackDest;
                  return (
                    <div key={lw.id} className="rounded-lg border p-2.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <strong>{lw.beneficiary_name || lw.beneficiary_user_id.slice(0, 8)}</strong> · Up to UGX{" "}
                          {remainingLw.toLocaleString()} remaining (expires {lw.expires_at})
                          {lw.reason ? ` · ${lw.reason}` : ""}
                        </span>
                        {isManager && (
                          <button
                            type="button"
                            disabled={busy}
                            className="underline"
                            onClick={() =>
                              void run(async () => {
                                await api.careRevokeFamilyAccountLeeway(acc.id, lw.id);
                                return "Leeway approval revoked.";
                              })
                            }
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                      <div className="grid gap-2 md:grid-cols-4">
                        <Select
                          sizing="stretch"
                          className={inputCls}
                          value={dest}
                          onValueChange={(v) =>
                            setReleaseDest((p) => ({
                              ...p,
                              [lw.id]: v as "wallet" | "mtn_momo" | "airtel_money" | "purpose_account",
                            }))
                          }
                        >
                          {canWallet && <option value="wallet">Transfer to Peebee Wallet</option>}
                          {canPurpose && <option value="purpose_account">Purpose Account (Peebee-only monitored)</option>}
                          {canMomo && <option value="mtn_momo">Withdraw to MTN MoMo</option>}
                          {canMomo && <option value="airtel_money">Withdraw to Airtel Money</option>}
                        </Select>
                        <input
                          type="number"
                          min={1000}
                          max={remainingLw}
                          placeholder="Amount (UGX)"
                          value={releaseAmount[lw.id] ?? String(remainingLw)}
                          onChange={(e) => setReleaseAmount((p) => ({ ...p, [lw.id]: e.target.value }))}
                          className={inputCls}
                        />
                        {dest === "mtn_momo" || dest === "airtel_money" ? (
                          <input
                            type="tel"
                            placeholder="Phone (+2567...)"
                            value={releaseMsisdn[lw.id] ?? ""}
                            onChange={(e) => setReleaseMsisdn((p) => ({ ...p, [lw.id]: e.target.value }))}
                            className={inputCls}
                          />
                        ) : (
                          <div className="hidden md:block" />
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          className={primaryBtn}
                          onClick={() =>
                            void run(async () => {
                              const amt = Math.max(1000, Number(releaseAmount[lw.id] ?? remainingLw));
                              const res = await api.careReleaseFamilyAccountFunds(acc.id, {
                                leeway_id: lw.id,
                                destination: dest,
                                amount_ugx: amt,
                                msisdn:
                                  dest === "mtn_momo" || dest === "airtel_money"
                                    ? releaseMsisdn[lw.id]?.trim()
                                    : undefined,
                              });
                              return res.purpose_account_name
                                ? `Moved UGX ${amt.toLocaleString()} into ${res.purpose_account_name} (${res.receipt_ref}).`
                                : `Released UGX ${amt.toLocaleString()} via ${dest} (${res.receipt_ref}).`;
                            })
                          }
                        >
                          Release funds
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {ledger.length > 0 && (
        <div className="space-y-1 pt-2 border-t">
          <p className="text-xs font-semibold">Financial-Only Receipts</p>
          {ledger.slice(0, 8).map((l) => (
            <div key={l.id} className="text-xs text-[var(--ink-muted,#555)]">
              {l.receipt_ref} · {l.facility_name} · UGX {Number(l.amount_ugx).toLocaleString()} ({l.entry_type})
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
