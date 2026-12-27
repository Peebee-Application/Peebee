import { normalizeUgandaMsisdn, detectMobileMoneyNetwork, type ChannelsConfig } from "@peebee/shared";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasColumn } from "../lib/schema.js";
import { getPlatformEnvironment, type PlatformEnvironment } from "../lib/settings.js";
import { checkPaymentStatus, initiateDisbursement, paymentProviderErrorResponse, UnsupportedNetworkError } from "../payments/service.js";
import { postLedgerTransaction, reverseLedgerTransaction } from "../ledger/service.js";
import { creditWallet } from "../wallet/service.js";
import { personalWalletIsActive } from "../wallet/personal-wallet.js";
import { ChannelsError, requireChannels, type Row } from "./common.js";
import { KYC_PREFIX } from "./media.js";
import { channelIsSuspended, creatorBalance, debitCreator, isStreamBot, postCreatorDebit, restoreCreator } from "./money.js";
import { settleAdShare } from "./rewards.js";

/**
 * Verification is asked for in one place only: when someone wants to take cash out. Opening a channel,
 * posting, earning and spending inside Peebee never need it. One approved check covers every kind of
 * withdrawal (earnings, rewards, cause funds).
 */
export type KycStatus = "none" | "pending" | "approved" | "rejected" | "expired";

const maskId = (n: string) => (n.length <= 3 ? "***" : `${"*".repeat(Math.max(0, n.length - 3))}${n.slice(-3)}`);

export function ageOn(dob: string, now = new Date()): number | null {
  const d = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  let age = now.getUTCFullYear() - d.getUTCFullYear();
  const m = now.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < d.getUTCDate())) age -= 1;
  return age;
}

function expired(cfg: ChannelsConfig, reviewedAt: unknown): boolean {
  if (cfg.kyc.reverifyDays <= 0 || !reviewedAt) return false;
  return Date.now() > new Date(`${String(reviewedAt).replace(" ", "T")}Z`).getTime() + cfg.kyc.reverifyDays * 86_400_000;
}

export async function kycState(userId: string, cfg: ChannelsConfig) {
  const row = (await db.execute({ sql: "SELECT * FROM creator_kyc WHERE user_id = ?", args: [userId] })).rows[0] as Row | undefined;
  let status: KycStatus = "none";
  if (row) status = row.status === "approved" && expired(cfg, row.reviewed_at) ? "expired" : (row.status as KycStatus);
  return {
    status,
    required: cfg.kyc.required,
    accountType: row && row.account_type === "company" ? ("company" as const) : ("individual" as const),
    fullName: row ? String(row.full_name) : null,
    idType: row ? String(row.id_type) : null,
    idNumberMasked: row ? maskId(String(row.id_number)) : null,
    phoneNumber: row && row.phone_number ? String(row.phone_number) : null,
    companyName: row && row.company_name ? String(row.company_name) : null,
    companyRegNumber: row && row.company_reg_number ? String(row.company_reg_number) : null,
    hasProofOfAddress: !!(row && row.proof_of_address_key),
    hasCompanyDoc: !!(row && row.company_doc_key),
    reviewNotes: row && row.status === "rejected" ? (row.review_notes as string | null) : null,
    submittedAt: row ? String(row.submitted_at) : null,
    reviewedAt: row ? ((row.reviewed_at as string | null) ?? null) : null,
    rules: { idTypes: cfg.kyc.idTypes, requireSelfie: cfg.kyc.requireSelfie, requireIdBack: cfg.kyc.requireIdBack, minAge: cfg.kyc.minAgeToWithdraw, maxDocumentMb: cfg.kyc.maxDocumentMb },
  };
}

export type KycInput = {
  accountType?: "individual" | "company";
  fullName: string;
  idType: string;
  idNumber: string;
  dateOfBirth: string;
  phoneNumber?: string;
  idFrontKey: string;
  idBackKey?: string | null;
  selfieKey?: string | null;
  proofOfAddressKey?: string | null;
  companyName?: string | null;
  companyRegNumber?: string | null;
  companyDocKey?: string | null;
};

export async function submitKyc(userId: string, input: KycInput) {
  const cfg = await requireChannels();
  if (!cfg.kyc.withdrawalsEnabled && !cfg.kyc.required) throw new ChannelsError("kyc_unavailable", "Verification is not needed right now.", 400);
  const current = await kycState(userId, cfg);
  if (current.status === "approved") throw new ChannelsError("already_verified", "You are already verified.", 409);
  if (!cfg.kyc.idTypes.includes(input.idType)) throw new ChannelsError("invalid_id_type", "That kind of ID is not accepted.", 400);
  const accountType = input.accountType === "company" ? "company" : "individual";
  const fullName = input.fullName.trim().replace(/\s+/g, " ");
  if (fullName.split(" ").length < 2 || fullName.length > 80) throw new ChannelsError("invalid_name", "Enter your full name as it appears on your ID.", 400);
  const idNumber = input.idNumber.trim().toUpperCase();
  if (!/^[A-Z0-9-]{5,30}$/.test(idNumber)) throw new ChannelsError("invalid_id_number", "Check the ID / NIN number.", 400);
  const age = ageOn(input.dateOfBirth);
  if (age === null || age > 120) throw new ChannelsError("invalid_dob", "Check the date of birth.", 400);
  if (age < cfg.kyc.minAgeToWithdraw) throw new ChannelsError("underage", `You must be at least ${cfg.kyc.minAgeToWithdraw} to withdraw.`, 403);

  const phoneNumber = input.phoneNumber?.trim() ? normalizeUgandaMsisdn(input.phoneNumber) : null;
  if (input.phoneNumber !== undefined && !phoneNumber) {
    throw new ChannelsError("invalid_phone", "Enter a valid Ugandan phone number registered in your name.", 400);
  }

  const own = (k: string | null | undefined) => !!k && k.startsWith(`${KYC_PREFIX}${userId}/`) && !k.includes("..");
  if (!own(input.idFrontKey)) throw new ChannelsError("front_required", "Add a photo of the front of your ID (NIN).", 400);
  if (cfg.kyc.requireIdBack && !own(input.idBackKey)) throw new ChannelsError("back_required", "Add a photo of the back of your ID.", 400);
  if (cfg.kyc.requireSelfie && !own(input.selfieKey)) throw new ChannelsError("selfie_required", "Add a selfie.", 400);
  if (input.idBackKey && !own(input.idBackKey)) throw new ChannelsError("invalid_document", "That document is not yours.", 400);
  if (input.selfieKey && !own(input.selfieKey)) throw new ChannelsError("invalid_document", "That document is not yours.", 400);
  if (input.proofOfAddressKey && !own(input.proofOfAddressKey)) throw new ChannelsError("invalid_document", "That proof of address document is not yours.", 400);
  if (input.companyDocKey && !own(input.companyDocKey)) throw new ChannelsError("invalid_document", "That company document is not yours.", 400);

  let companyName: string | null = null;
  let companyRegNumber: string | null = null;
  if (accountType === "company") {
    companyName = (input.companyName ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
    companyRegNumber = (input.companyRegNumber ?? "").trim().toUpperCase().slice(0, 60);
    if (companyName.length < 2) throw new ChannelsError("company_name_required", "Enter the registered company name.", 400);
    if (companyRegNumber.length < 4) throw new ChannelsError("company_reg_required", "Enter the company URSB registration number or TIN.", 400);
    if (!own(input.companyDocKey)) throw new ChannelsError("company_doc_required", "Add your company registration / URSB certificate.", 400);
  }

  const hasExtended = await hasColumn("creator_kyc", "account_type");
  if (hasExtended) {
    if (input.proofOfAddressKey !== undefined && !own(input.proofOfAddressKey)) {
      throw new ChannelsError("address_proof_required", "Add a proof of address document (utility bill, bank statement, or LC1 letter).", 400);
    }
    await db.execute({
      sql: `INSERT INTO creator_kyc (user_id, account_type, full_name, id_type, id_number, date_of_birth, phone_number, id_front_key, id_back_key, selfie_key, proof_of_address_key, company_name, company_reg_number, company_doc_key, status, review_notes, reviewed_by, reviewed_at, submitted_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL, datetime('now'))
            ON CONFLICT(user_id) DO UPDATE SET account_type = excluded.account_type, full_name = excluded.full_name, id_type = excluded.id_type, id_number = excluded.id_number, date_of_birth = excluded.date_of_birth,
              phone_number = excluded.phone_number, id_front_key = excluded.id_front_key, id_back_key = excluded.id_back_key, selfie_key = excluded.selfie_key,
              proof_of_address_key = excluded.proof_of_address_key, company_name = excluded.company_name, company_reg_number = excluded.company_reg_number, company_doc_key = excluded.company_doc_key,
              status = 'pending', review_notes = NULL, reviewed_by = NULL, reviewed_at = NULL, submitted_at = datetime('now'), updated_at = datetime('now')`,
      args: [
        userId, accountType, fullName, input.idType, idNumber, input.dateOfBirth, phoneNumber,
        input.idFrontKey, input.idBackKey ?? null, input.selfieKey ?? null, input.proofOfAddressKey ?? null,
        companyName, companyRegNumber, input.companyDocKey ?? null,
      ],
    });
  } else {
    await db.execute({
      sql: `INSERT INTO creator_kyc (user_id, full_name, id_type, id_number, date_of_birth, id_front_key, id_back_key, selfie_key, status, review_notes, reviewed_by, reviewed_at, submitted_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL, datetime('now'))
            ON CONFLICT(user_id) DO UPDATE SET full_name = excluded.full_name, id_type = excluded.id_type, id_number = excluded.id_number, date_of_birth = excluded.date_of_birth,
              id_front_key = excluded.id_front_key, id_back_key = excluded.id_back_key, selfie_key = excluded.selfie_key, status = 'pending', review_notes = NULL,
              reviewed_by = NULL, reviewed_at = NULL, submitted_at = datetime('now'), updated_at = datetime('now')`,
      args: [userId, fullName, input.idType, idNumber, input.dateOfBirth, input.idFrontKey, input.idBackKey ?? null, input.selfieKey ?? null],
    });
  }
  return kycState(userId, cfg);
}

export async function reviewKyc(userId: string, decision: "approve" | "reject", reviewerId: string, notes?: string) {
  const row = (await db.execute({ sql: "SELECT status FROM creator_kyc WHERE user_id = ?", args: [userId] })).rows[0] as Row | undefined;
  if (!row) throw new ChannelsError("not_found", "No verification found.", 404);
  if (decision === "reject" && !notes?.trim()) throw new ChannelsError("reason_required", "Say why it was rejected so the person can fix it.", 400);
  await db.execute({
    sql: "UPDATE creator_kyc SET status = ?, review_notes = ?, reviewed_by = ?, reviewed_at = datetime('now'), updated_at = datetime('now') WHERE user_id = ?",
    args: [decision === "approve" ? "approved" : "rejected", notes?.trim().slice(0, 300) || null, reviewerId, userId],
  });
}

// -------------------------------------------------------------- payout accounts

const nameTokens = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter((t) => t.length > 1);

/** The payout account name must match the person's verified name (at least two distinct names in common, or all of a 1-token verified name). */
export function namesMatch(accountName: string, verifiedName: string): boolean {
  const a = [...new Set(nameTokens(accountName))];
  const b = new Set(nameTokens(verifiedName));
  if (!a.length || !b.size) return false;
  const shared = a.filter((t) => b.has(t)).length;
  return shared >= Math.min(2, b.size);
}

export async function listPayoutAccounts(userId: string) {
  const rows = (await db.execute({ sql: "SELECT * FROM creator_payout_accounts WHERE user_id = ? AND status = 'active' ORDER BY created_at DESC", args: [userId] })).rows as Row[];
  return rows.map((r) => ({ id: String(r.id), type: String(r.type), network: (r.network as string) ?? null, accountMasked: `${"*".repeat(6)}${String(r.account_ref).slice(-3)}`, accountName: String(r.account_name), createdAt: String(r.created_at) }));
}

export async function addPayoutAccount(
  userId: string,
  input: { type?: "momo" | "bank"; msisdn?: string; bankName?: string; accountNumber?: string; accountName: string }
) {
  await requireChannels();
  const type = input.type === "bank" ? "bank" : "momo";
  const name = input.accountName.trim().replace(/\s+/g, " ").slice(0, 100);
  if (name.length < 2) throw new ChannelsError("invalid_name", "Enter the registered account name.", 400);

  let network: string;
  let accountRef: string;
  if (type === "bank") {
    network = (input.bankName ?? "").trim().slice(0, 60);
    accountRef = (input.accountNumber ?? "").trim().replace(/\s+/g, "").slice(0, 40);
    if (network.length < 2) throw new ChannelsError("invalid_bank", "Enter the bank name.", 400);
    if (!/^[A-Za-z0-9-]{6,34}$/.test(accountRef)) throw new ChannelsError("invalid_account_number", "Enter a valid bank account number.", 400);
  } else {
    const msisdn = normalizeUgandaMsisdn(input.msisdn ?? "");
    const detected = msisdn ? detectMobileMoneyNetwork(msisdn) : null;
    if (!msisdn || !detected) throw new ChannelsError("invalid_number", "Enter an MTN or Airtel mobile money number.", 400);
    if (name.split(" ").length < 2) throw new ChannelsError("invalid_name", "Enter the name registered on the mobile money account.", 400);
    network = detected;
    accountRef = msisdn;
  }

  const existing = (await db.execute({ sql: "SELECT id FROM creator_payout_accounts WHERE user_id = ? AND account_ref = ? AND status = 'active'", args: [userId, accountRef] })).rows[0] as Row | undefined;
  if (existing) throw new ChannelsError("duplicate", "That account is already added.", 409);
  const count = Number(((await db.execute({ sql: "SELECT COUNT(*) AS n FROM creator_payout_accounts WHERE user_id = ? AND status = 'active'", args: [userId] })).rows[0] as Row).n);
  if (count >= 5) throw new ChannelsError("too_many_accounts", "You can keep up to 5 payout accounts.", 400);
  const id = newId("pya");
  await db.execute({ sql: "INSERT INTO creator_payout_accounts (id, user_id, type, network, account_ref, account_name) VALUES (?, ?, ?, ?, ?, ?)", args: [id, userId, type, network, accountRef, name] });
  return (await listPayoutAccounts(userId)).find((a) => a.id === id)!;
}

export async function removePayoutAccount(userId: string, id: string) {
  await db.execute({ sql: "UPDATE creator_payout_accounts SET status = 'disabled' WHERE id = ? AND user_id = ?", args: [id, userId] });
}

// -------------------------------------------------------------------- withdrawals

async function withdrawnSince(userId: string, since: string, env: PlatformEnvironment): Promise<number> {
  const row = (await db.execute({ sql: "SELECT COALESCE(SUM(amount_ugx), 0) AS n FROM creator_withdrawals WHERE user_id = ? AND environment = ? AND status != 'failed' AND created_at >= " + since, args: [userId, env] })).rows[0] as Row;
  return Number(row.n);
}

export async function withdrawalOverview(userId: string) {
  const cfg = await requireChannels();
  await settleAdShare(userId).catch((e) => console.error("ad share settle failed:", e));
  const env = await getPlatformEnvironment();
  const bal = await creatorBalance(userId, env);
  const kyc = await kycState(userId, cfg);
  const [today, month] = await Promise.all([withdrawnSince(userId, "date('now')", env), withdrawnSince(userId, "date('now', 'start of month')", env)]);
  const recent = (await db.execute({ sql: "SELECT id, amount_ugx, status, network, created_at FROM creator_withdrawals WHERE user_id = ? AND environment = ? ORDER BY created_at DESC LIMIT 20", args: [userId, env] })).rows as Row[];
  return {
    enabled: cfg.kyc.withdrawalsEnabled,
    availableUgx: bal.availableUgx,
    lifetimeUgx: bal.lifetimeUgx,
    kyc,
    accounts: await listPayoutAccounts(userId),
    limits: { minUgx: cfg.kyc.minWithdrawUgx, maxUgx: cfg.kyc.maxWithdrawUgx, dailyCapUgx: cfg.kyc.dailyCapUgx, monthlyCapUgx: cfg.kyc.monthlyCapUgx, withdrawnTodayUgx: today, withdrawnThisMonthUgx: month, accountCooldownDays: cfg.kyc.payoutAccountCooldownDays },
    canMoveToWallet: cfg.monetization.earningsToWalletEnabled,
    recent: recent.map((r) => ({ id: String(r.id), amountUgx: Number(r.amount_ugx), status: String(r.status), network: (r.network as string) ?? null, createdAt: String(r.created_at) })),
  };
}

export async function withdraw(userId: string, input: { amountUgx: number; payoutAccountId: string; idempotencyKey?: string }) {
  const cfg = await requireChannels();
  if (!cfg.kyc.withdrawalsEnabled) throw new ChannelsError("withdrawals_unavailable", "Withdrawals are not available yet. Your earnings are safe and keep adding up.", 503);

  const env = await getPlatformEnvironment();
  if (await isStreamBot(userId)) {
    throw new ChannelsError("bot_not_monetizable", "Automated accounts cannot withdraw.", 403);
  }
  if (await channelIsSuspended(userId, env)) {
    throw new ChannelsError("channel_suspended", "Withdrawals are paused while your channel is suspended.", 403);
  }

  const idemKey = input.idempotencyKey?.trim().slice(0, 120) || null;
  const hasIdemCol = idemKey ? await hasColumn("creator_withdrawals", "idempotency_key") : false;
  if (idemKey && hasIdemCol) {
    const existing = (await db.execute({
      sql: "SELECT id, amount_ugx, payout_account_id, status FROM creator_withdrawals WHERE user_id = ? AND idempotency_key = ? LIMIT 1",
      args: [userId, idemKey],
    })).rows[0] as Row | undefined;
    if (existing) {
      if (Number(existing.amount_ugx) !== Math.round(input.amountUgx) || String(existing.payout_account_id ?? "") !== String(input.payoutAccountId)) {
        throw new ChannelsError("idempotency_conflict", "That withdrawal request key was already used with different details.", 409);
      }
      return { withdrawalId: String(existing.id), amountUgx: Number(existing.amount_ugx), status: String(existing.status) as "pending" | "successful" | "failed" };
    }
  }

  const kyc = await kycState(userId, cfg);
  if (cfg.kyc.required && kyc.status !== "approved") {
    throw new ChannelsError("kyc_required", kyc.status === "pending" ? "Your verification is being reviewed." : "Verify your identity to withdraw.", 403, { kycStatus: kyc.status });
  }
  await settleAdShare(userId).catch((e) => console.error("ad share settle failed:", e));

  const amount = Math.round(input.amountUgx);
  if (!Number.isSafeInteger(amount) || amount < cfg.kyc.minWithdrawUgx) throw new ChannelsError("below_minimum", `The smallest withdrawal is UGX ${cfg.kyc.minWithdrawUgx.toLocaleString()}.`, 400);
  if (amount > cfg.kyc.maxWithdrawUgx) throw new ChannelsError("above_maximum", `The largest single withdrawal is UGX ${cfg.kyc.maxWithdrawUgx.toLocaleString()}.`, 400);
  if (cfg.kyc.dailyCapUgx > 0 && (await withdrawnSince(userId, "date('now')", env)) + amount > cfg.kyc.dailyCapUgx) throw new ChannelsError("daily_cap", "That is over today's withdrawal limit.", 409);
  if (cfg.kyc.monthlyCapUgx > 0 && (await withdrawnSince(userId, "date('now', 'start of month')", env)) + amount > cfg.kyc.monthlyCapUgx) throw new ChannelsError("monthly_cap", "That is over this month's withdrawal limit.", 409);

  const account = (await db.execute({ sql: "SELECT * FROM creator_payout_accounts WHERE id = ? AND user_id = ? AND status = 'active'", args: [input.payoutAccountId, userId] })).rows[0] as Row | undefined;
  if (!account) throw new ChannelsError("account_required", "Choose a payout account.", 400);
  if (cfg.kyc.payoutAccountCooldownDays > 0) {
    const ready = new Date(`${String(account.created_at).replace(" ", "T")}Z`).getTime() + cfg.kyc.payoutAccountCooldownDays * 86_400_000;
    if (Date.now() < ready) throw new ChannelsError("account_cooling_off", `A new payout account can be used from ${new Date(ready).toDateString()}.`, 409);
  }
  const matchesIndividual = !!kyc.fullName && namesMatch(String(account.account_name), kyc.fullName);
  const matchesCompany = kyc.accountType === "company" && !!kyc.companyName && namesMatch(String(account.account_name), kyc.companyName);
  if (cfg.kyc.required && !matchesIndividual && !matchesCompany) {
    throw new ChannelsError(
      "name_mismatch",
      kyc.accountType === "company"
        ? "The payout account name must match your verified company name or representative name."
        : "The payout account name must match your verified name.",
      409
    );
  }

  // Take the money and persist the pending withdrawal row atomically BEFORE dispatching to any provider.
  if (!(await debitCreator(userId, amount, env))) throw new ChannelsError("insufficient_balance", "You do not have that much to withdraw.", 409);
  const withdrawalId = newId("cwd");
  const isBank = String(account.type) === "bank";
  const insertStmt = hasIdemCol
    ? {
        sql: "INSERT INTO creator_withdrawals (id, user_id, amount_ugx, payout_account_id, provider, provider_ref, msisdn, network, status, environment, idempotency_key) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'pending', ?, ?)",
        args: [withdrawalId, userId, amount, String(account.id), isBank ? "bank_transfer" : "pending", String(account.account_ref), String(account.network ?? (isBank ? "Bank" : "")), env, idemKey],
      }
    : {
        sql: "INSERT INTO creator_withdrawals (id, user_id, amount_ugx, payout_account_id, provider, provider_ref, msisdn, network, status, environment) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'pending', ?)",
        args: [withdrawalId, userId, amount, String(account.id), isBank ? "bank_transfer" : "pending", String(account.account_ref), String(account.network ?? (isBank ? "Bank" : "")), env],
      };

  try {
    await postCreatorDebit({ userId, amountUgx: amount, purpose: "creator_payouts", key: `wd:${withdrawalId}`, environment: env, note: "Creator withdrawal", additionalStatements: [insertStmt] });
  } catch (err) {
    await restoreCreator(userId, amount, env).catch(() => {});
    if (idemKey && hasIdemCol && String((err as Error)?.message ?? "").toLowerCase().includes("unique")) {
      const existing = (await db.execute({ sql: "SELECT id, amount_ugx, status FROM creator_withdrawals WHERE user_id = ? AND idempotency_key = ? LIMIT 1", args: [userId, idemKey] })).rows[0] as Row | undefined;
      if (existing) return { withdrawalId: String(existing.id), amountUgx: Number(existing.amount_ugx), status: String(existing.status) as "pending" | "successful" | "failed" };
    }
    throw err;
  }

  if (isBank) {
    return { withdrawalId, amountUgx: amount, status: "pending" as const };
  }

  let started: Awaited<ReturnType<typeof initiateDisbursement>>;
  try {
    started = await initiateDisbursement({ referenceId: withdrawalId, msisdn: String(account.account_ref), amount, forceMock: env === "sandbox", narrative: "Peebee payout" });
  } catch (err) {
    await db.execute({ sql: "UPDATE creator_withdrawals SET status = 'failed', updated_at = datetime('now') WHERE id = ? AND status = 'pending'", args: [withdrawalId] }).catch(() => {});
    await undoWithdrawal(userId, withdrawalId, amount, env);
    if (err instanceof UnsupportedNetworkError) throw new ChannelsError("unsupported_network", err.message, 400);
    const shaped = paymentProviderErrorResponse(err, "Could not reach mobile money. Your balance was not changed.");
    throw new ChannelsError(shaped.error, shaped.message, 502);
  }
  await db.execute({
    sql: "UPDATE creator_withdrawals SET provider = ?, provider_ref = ?, network = ?, updated_at = datetime('now') WHERE id = ?",
    args: [started.provider, started.providerRef, started.network, withdrawalId],
  }).catch((e) => console.error("creator_withdrawals provider metadata update failed (disbursement already sent):", withdrawalId, e));
  return { withdrawalId, amountUgx: amount, status: "pending" as const };
}

/** Admin settlement for manual bank_transfer withdrawals: marks paid or fails & refunds creator atomically. */
export async function adminSettleBankWithdrawal(withdrawalId: string, decision: "paid" | "failed"): Promise<{ id: string; status: "successful" | "failed"; amountUgx: number; userId: string }> {
  const w = (await db.execute({ sql: "SELECT * FROM creator_withdrawals WHERE id = ?", args: [withdrawalId] })).rows[0] as Row | undefined;
  if (!w) throw new ChannelsError("not_found", "Withdrawal not found.", 404);
  if (String(w.provider) !== "bank_transfer") throw new ChannelsError("not_bank_transfer", "Only manual bank transfers can be settled here.", 409);
  if (w.status !== "pending") throw new ChannelsError("already_settled", "This withdrawal has already been settled.", 409);
  const nextStatus = decision === "paid" ? "successful" : "failed";
  const moved = await db.execute({
    sql: "UPDATE creator_withdrawals SET status = ?, updated_at = datetime('now') WHERE id = ? AND status = 'pending' AND provider = 'bank_transfer'",
    args: [nextStatus, withdrawalId],
  });
  if (!moved.rowsAffected) throw new ChannelsError("already_settled", "This withdrawal has already been settled.", 409);
  if (decision === "failed") {
    await undoWithdrawal(String(w.user_id), withdrawalId, Number(w.amount_ugx), String(w.environment) as PlatformEnvironment);
  }
  return { id: withdrawalId, status: nextStatus, amountUgx: Number(w.amount_ugx), userId: String(w.user_id) };
}

/** Gives a failed payout back to the creator's balance (both the cache and the ledger) atomically. Safe to repeat. */
async function undoWithdrawal(userId: string, withdrawalId: string, amount: number, env: PlatformEnvironment) {
  await postLedgerTransaction({
    kind: "creator:payout_failed",
    idempotencyKey: `creator-debit:wd-undo:${withdrawalId}`,
    environment: env,
    referenceType: "creator_debit",
    referenceId: withdrawalId,
    postings: [
      { ownerType: "customer", ownerId: userId, purpose: "creator_earnings", environment: env, amount },
      { ownerType: "platform", ownerId: "platform", purpose: "creator_payouts", environment: env, amount: -amount },
    ],
    additionalStatements: [
      {
        sql: "UPDATE creator_balances SET available_ugx = available_ugx + ? WHERE user_id = ? AND environment = ?",
        args: [amount, userId, env],
      },
    ],
  });
}

export async function refreshWithdrawal(userId: string, id: string) {
  const w = (await db.execute({ sql: "SELECT * FROM creator_withdrawals WHERE id = ? AND user_id = ?", args: [id, userId] })).rows[0] as Row | undefined;
  if (!w) throw new ChannelsError("not_found", "Withdrawal not found.", 404);
  if (w.status !== "pending") return { id, status: String(w.status) };
  const status = await checkPaymentStatus({ provider: String(w.provider), provider_ref: (w.provider_ref as string) ?? null, created_at: String(w.created_at), type: "disbursement", expectedAmount: Number(w.amount_ugx), expectedCurrency: "UGX" });
  if (status === "successful") {
    await db.execute({ sql: "UPDATE creator_withdrawals SET status = 'successful', updated_at = datetime('now') WHERE id = ? AND status = 'pending'", args: [id] });
    return { id, status: "successful" };
  }
  if (status === "failed") {
    const moved = await db.execute({ sql: "UPDATE creator_withdrawals SET status = 'failed', updated_at = datetime('now') WHERE id = ? AND status = 'pending'", args: [id] });
    if (moved.rowsAffected) await undoWithdrawal(userId, id, Number(w.amount_ugx), String(w.environment) as PlatformEnvironment);
    return { id, status: "failed" };
  }
  return { id, status: "pending" };
}

/** Earnings can always be spent inside Peebee. This moves them to the person's wallet without an ID check. */
export async function moveToWallet(userId: string, amountUgx: number) {
  const cfg = await requireChannels();
  if (!cfg.monetization.earningsToWalletEnabled) throw new ChannelsError("unavailable", "Moving earnings to your wallet is not available.", 503);
  const env = await getPlatformEnvironment();
  if (await isStreamBot(userId)) throw new ChannelsError("bot_not_monetizable", "Automated accounts cannot move earnings.", 403);
  if (await channelIsSuspended(userId, env)) throw new ChannelsError("channel_suspended", "Earnings transfers are paused while your channel is suspended.", 403);
  if (!(await personalWalletIsActive(userId))) throw new ChannelsError("personal_wallet_not_active", "Activate your personal Peebee wallet before moving creator earnings into it.", 409);
  await settleAdShare(userId).catch((e) => console.error("ad share settle failed:", e));
  const amount = Math.round(amountUgx);
  if (!Number.isSafeInteger(amount) || amount < 1) throw new ChannelsError("invalid_amount", "Enter an amount.", 400);
  if (!(await debitCreator(userId, amount, env))) throw new ChannelsError("insufficient_balance", "You do not have that much.", 409);
  const key = newId("mtw");
  let ledgerTxId: string | null = null;
  try {
    const tx = await postCreatorDebit({ userId, amountUgx: amount, purpose: "creator_to_wallet", key, environment: env, note: "Moved to wallet" });
    ledgerTxId = tx.id;
    const balance = await creditWallet(userId, amount, { type: "transfer_in", environment: env, note: "Channel earnings" });
    return { walletBalanceUgx: balance, movedUgx: amount };
  } catch (err) {
    if (ledgerTxId) {
      await reverseLedgerTransaction({ transactionId: ledgerTxId, idempotencyKey: `creator-debit-undo:${key}` }).catch(() => {});
    }
    await restoreCreator(userId, amount, env).catch(() => {});
    throw err;
  }
}
