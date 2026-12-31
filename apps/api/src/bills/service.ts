import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { getPlatformEnvironment, getSetting, setSetting } from "../lib/settings.js";
import { resolvePaymentRouting } from "../payments/profiles.js";
import { ALL_BILL_CATEGORIES, BILLERS_CATALOG, findBiller } from "./catalog.js";
import type { BillCategoryId, BillPaymentAdapter, BillValidationResult } from "./gateway.js";
import { mockBillPaymentAdapter } from "./mock.js";

export type BillsSettings = {
  enabled: boolean;
  demoMode: boolean;
  convenienceFeeFlat: number;
  minAmount: number;
  maxAmount: number;
  dailyUserLimit: number;
  enabledCategories: BillCategoryId[];
};

const VALID_CATEGORIES = new Set<BillCategoryId>(ALL_BILL_CATEGORIES.map((c) => c.id));

function isMissingTable(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /no such table|does not exist/i.test(msg);
}

function makeReceiptRef(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i += 1) code += chars[Math.floor(Math.random() * chars.length)]!;
  return `PB-BIL-${code}`;
}

function makeLast4(account: string): string {
  const clean = account.replace(/\D/g, "");
  return clean.slice(-4) || account.replace(/\s+/g, "").slice(-4) || "0000";
}

export async function getBillsSettings(): Promise<BillsSettings> {
  const [enabledRaw, demoRaw, feeRaw, minRaw, maxRaw, dailyRaw, catsRaw] = await Promise.all([
    getSetting("bills_enabled"),
    getSetting("bills_demo_mode"),
    getSetting("bills_convenience_fee_flat"),
    getSetting("bills_min_amount"),
    getSetting("bills_max_amount"),
    getSetting("bills_daily_user_limit"),
    getSetting("bills_enabled_categories"),
  ]);

  let enabledCategories: BillCategoryId[] = ALL_BILL_CATEGORIES.map((c) => c.id);
  try {
    const parsed = JSON.parse(catsRaw) as unknown;
    if (Array.isArray(parsed)) {
      const valid = parsed.filter((c): c is BillCategoryId => VALID_CATEGORIES.has(c as BillCategoryId));
      if (valid.length > 0) enabledCategories = valid;
    }
  } catch {
    // Keep all categories as safe default.
  }

  const num = (raw: string, fallback: number, min = 0, max = 1_000_000_000) => {
    const n = Math.floor(Number(raw));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };

  return {
    enabled: enabledRaw === "1",
    demoMode: demoRaw !== "0",
    convenienceFeeFlat: num(feeRaw, 500, 0, 100_000),
    minAmount: num(minRaw, 500, 100, 1_000_000),
    maxAmount: num(maxRaw, 5_000_000, 1_000, 100_000_000),
    dailyUserLimit: num(dailyRaw, 10_000_000, 1_000, 500_000_000),
    enabledCategories,
  };
}

export async function updateBillsSettings(input: Partial<BillsSettings>): Promise<BillsSettings> {
  if (input.enabled !== undefined) await setSetting("bills_enabled", input.enabled ? "1" : "0");
  if (input.demoMode !== undefined) await setSetting("bills_demo_mode", input.demoMode ? "1" : "0");
  if (input.convenienceFeeFlat !== undefined) {
    await setSetting("bills_convenience_fee_flat", String(Math.max(0, Math.min(100_000, Math.floor(input.convenienceFeeFlat)))));
  }
  if (input.minAmount !== undefined) {
    await setSetting("bills_min_amount", String(Math.max(100, Math.min(1_000_000, Math.floor(input.minAmount)))));
  }
  if (input.maxAmount !== undefined) {
    await setSetting("bills_max_amount", String(Math.max(1_000, Math.min(100_000_000, Math.floor(input.maxAmount)))));
  }
  if (input.dailyUserLimit !== undefined) {
    await setSetting("bills_daily_user_limit", String(Math.max(1_000, Math.min(500_000_000, Math.floor(input.dailyUserLimit)))));
  }
  if (input.enabledCategories !== undefined) {
    const valid = [...new Set(input.enabledCategories.filter((c) => VALID_CATEGORIES.has(c)))];
    if (valid.length > 0) await setSetting("bills_enabled_categories", JSON.stringify(valid));
  }
  return getBillsSettings();
}

async function resolveBillAdapter(routingUnit: string): Promise<{
  adapter: BillPaymentAdapter;
  providerKey: string;
  profileId: string | null;
  simulated: boolean;
}> {
  const [settings, env] = await Promise.all([getBillsSettings(), getPlatformEnvironment()]);
  if (settings.demoMode || env === "sandbox") {
    return { adapter: mockBillPaymentAdapter, providerKey: "bills_mock", profileId: null, simulated: true };
  }
  const route = await resolvePaymentRouting({ module: "bills", unit: routingUnit });
  // Until live bill-fulfillment wire adapters (RukaPay/PayWay/Interswitch/Flutterwave)
  // are switched on for a profile, fail closed instead of silently simulating live money.
  return {
    adapter: mockBillPaymentAdapter,
    providerKey: route.provider ?? "bills_unconfigured",
    profileId: route.profileId,
    simulated: false,
  };
}

export async function getBillsCatalog() {
  const settings = await getBillsSettings();
  const allowed = new Set(settings.enabledCategories);
  const categories = ALL_BILL_CATEGORIES.filter((c) => allowed.has(c.id));
  const billers = BILLERS_CATALOG.filter((b) => allowed.has(b.category));
  return {
    enabled: settings.enabled,
    demoMode: settings.demoMode,
    convenienceFeeFlat: settings.convenienceFeeFlat,
    minAmount: settings.minAmount,
    maxAmount: settings.maxAmount,
    dailyUserLimit: settings.dailyUserLimit,
    categories,
    billers,
  };
}

export async function validateBillCustomer(input: {
  billerCode: string;
  customerRef: string;
  mode?: "a" | "b";
}): Promise<BillValidationResult> {
  const biller = findBiller(input.billerCode);
  if (!biller) {
    return { valid: false, customerName: "", customerRef: input.customerRef, accountType: "active", message: "Unknown biller" };
  }
  const resolved = await resolveBillAdapter(biller.routingUnit);
  if (!resolved.simulated) {
    return {
      valid: false,
      customerName: "",
      customerRef: input.customerRef,
      accountType: "active",
      message: `Live bill validation for ${resolved.providerKey} is not activated yet. Enable Bills Demo mode in Admin.`,
    };
  }
  return resolved.adapter.validateCustomer(input);
}

export type BillPaymentRow = {
  id: string;
  user_id: string;
  environment: string;
  category: string;
  biller_code: string;
  biller_name: string;
  mode: string | null;
  customer_ref: string;
  customer_name: string | null;
  amount: number;
  convenience_fee: number;
  total_charged: number;
  currency: string;
  payment_method: string;
  bill_provider: string;
  bill_profile_id: string | null;
  bill_provider_ref: string | null;
  status: string;
  status_message: string | null;
  token_value: string | null;
  token_units: string | null;
  receipt_ref: string;
  created_at: string;
  updated_at: string;
};

export function mapBillPayment(row: BillPaymentRow) {
  return {
    id: row.id,
    category: row.category,
    billerCode: row.biller_code,
    billerName: row.biller_name,
    mode: (row.mode === "b" ? "b" : "a") as "a" | "b",
    customerRef: row.customer_ref,
    customerName: row.customer_name,
    last4: makeLast4(row.customer_ref),
    amount: Number(row.amount),
    convenienceFee: Number(row.convenience_fee),
    totalCharged: Number(row.total_charged),
    currency: row.currency,
    paymentMethod: row.payment_method as "wallet" | "momo" | "card",
    billProvider: row.bill_provider,
    billProfileId: row.bill_profile_id,
    status: row.status as "processing" | "paid" | "pending" | "failed" | "unknown",
    statusMessage: row.status_message,
    tokenValue: row.token_value,
    tokenUnits: row.token_units,
    receiptRef: row.receipt_ref,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function executeBillPayment(input: {
  userId: string;
  billerCode: string;
  customerRef: string;
  customerName?: string;
  mode?: "a" | "b";
  amount: number;
  paymentMethod: "wallet" | "momo" | "card";
  idempotencyKey: string;
  saveAccount?: boolean;
  nickname?: string;
}) {
  const settings = await getBillsSettings();
  if (!settings.enabled && !settings.demoMode) {
    return { error: "bills_disabled", message: "Bill payments are currently disabled by Admin.", status: 403 as const };
  }
  const biller = findBiller(input.billerCode);
  if (!biller) {
    return { error: "invalid_biller", message: "Unknown biller code.", status: 400 as const };
  }
  if (!settings.enabledCategories.includes(biller.category)) {
    return { error: "category_disabled", message: "This bill category is currently disabled.", status: 403 as const };
  }
  if (input.amount < settings.minAmount || input.amount > settings.maxAmount) {
    return {
      error: "amount_out_of_range",
      message: `Amount must be between UGX ${settings.minAmount.toLocaleString("en-UG")} and UGX ${settings.maxAmount.toLocaleString("en-UG")}.`,
      status: 400 as const,
    };
  }

  const env = await getPlatformEnvironment();
  const resolved = await resolveBillAdapter(biller.routingUnit);
  if (!resolved.simulated) {
    return {
      error: "live_biller_not_ready",
      message: `Live bill fulfillment for ${resolved.providerKey} is not activated yet. Turn on Bills Demo mode in Admin.`,
      status: 422 as const,
    };
  }

  // Idempotency check
  try {
    const existing = await db.execute({
      sql: "SELECT * FROM bill_payments WHERE user_id = ? AND idempotency_key = ?",
      args: [input.userId, input.idempotencyKey],
    });
    if (existing.rows[0]) {
      return { payment: mapBillPayment(existing.rows[0] as unknown as BillPaymentRow), idempotent: true as const };
    }
  } catch (err) {
    if (isMissingTable(err)) {
      return { error: "bills_migration_pending", message: "Bill payments migration 0383 has not been applied yet.", status: 503 as const };
    }
    throw err;
  }

  const fee = settings.convenienceFeeFlat;
  const total = input.amount + fee;
  const id = newId("bill");
  const receiptRef = makeReceiptRef();

  const execResult = await resolved.adapter.initiateBillPayment({
    referenceId: id,
    billerCode: biller.id,
    customerRef: input.customerRef.trim(),
    amount: input.amount,
    currency: "UGX",
    mode: input.mode,
    customerName: input.customerName ?? biller.sampleCustomer,
    profileId: resolved.profileId,
  });

  await db.execute({
    sql: `INSERT INTO bill_payments
          (id, user_id, environment, category, biller_code, biller_name, mode, customer_ref, customer_name,
           amount, convenience_fee, total_charged, currency, payment_method, bill_provider, bill_profile_id,
           bill_provider_ref, status, status_message, token_value, token_units, receipt_ref, idempotency_key,
           created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'UGX', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
    args: [
      id,
      input.userId,
      resolved.simulated ? "sandbox" : env,
      biller.category,
      biller.id,
      biller.name,
      input.mode ?? "a",
      input.customerRef.trim(),
      input.customerName ?? biller.sampleCustomer,
      input.amount,
      fee,
      total,
      input.paymentMethod,
      resolved.providerKey,
      resolved.profileId,
      execResult.providerRef,
      execResult.status,
      execResult.statusMessage ?? null,
      execResult.tokenValue ?? null,
      execResult.tokenUnits ?? null,
      receiptRef,
      input.idempotencyKey,
    ],
  });

  if (input.saveAccount) {
    const nick = input.nickname?.trim() || biller.short;
    await db.execute({
      sql: `INSERT INTO saved_bill_accounts (id, user_id, biller_code, mode, customer_ref, nickname, last4, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
            ON CONFLICT(user_id, biller_code, customer_ref)
            DO UPDATE SET nickname = excluded.nickname, mode = excluded.mode, updated_at = datetime('now')`,
      args: [newId("bsa"), input.userId, biller.id, input.mode ?? "a", input.customerRef.trim(), nick, makeLast4(input.customerRef)],
    });
  }

  const inserted = await db.execute({ sql: "SELECT * FROM bill_payments WHERE id = ?", args: [id] });
  return { payment: mapBillPayment(inserted.rows[0] as unknown as BillPaymentRow), idempotent: false as const };
}

export async function listUserBillHistory(userId: string, status?: string) {
  try {
    const hasStatus = status && ["paid", "pending", "failed", "processing", "unknown"].includes(status.toLowerCase());
    const res = await db.execute({
      sql: hasStatus
        ? "SELECT * FROM bill_payments WHERE user_id = ? AND status = ? ORDER BY created_at DESC LIMIT 50"
        : "SELECT * FROM bill_payments WHERE user_id = ? ORDER BY created_at DESC LIMIT 50",
      args: hasStatus ? [userId, status!.toLowerCase()] : [userId],
    });
    return { schemaReady: true, payments: (res.rows as unknown as BillPaymentRow[]).map(mapBillPayment) };
  } catch (err) {
    if (isMissingTable(err)) return { schemaReady: false, payments: [] };
    throw err;
  }
}

export async function getUserBillPayment(userId: string, id: string) {
  try {
    const res = await db.execute({ sql: "SELECT * FROM bill_payments WHERE id = ? AND user_id = ?", args: [id, userId] });
    if (!res.rows[0]) return null;
    return mapBillPayment(res.rows[0] as unknown as BillPaymentRow);
  } catch (err) {
    if (isMissingTable(err)) return null;
    throw err;
  }
}

export async function listSavedBillAccounts(userId: string) {
  try {
    const res = await db.execute({
      sql: "SELECT id, biller_code, mode, customer_ref, nickname, last4, updated_at FROM saved_bill_accounts WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30",
      args: [userId],
    });
    return {
      schemaReady: true,
      accounts: (res.rows as unknown as { id: string; biller_code: string; mode: string | null; customer_ref: string; nickname: string; last4: string; updated_at: string }[]).map(
        (r) => ({
          id: r.id,
          billerCode: r.biller_code,
          mode: (r.mode === "b" ? "b" : "a") as "a" | "b",
          customerRef: r.customer_ref,
          nickname: r.nickname,
          last4: r.last4,
          updatedAt: r.updated_at,
        }),
      ),
    };
  } catch (err) {
    if (isMissingTable(err)) return { schemaReady: false, accounts: [] };
    throw err;
  }
}

export async function deleteSavedBillAccount(userId: string, id: string): Promise<boolean> {
  try {
    const res = await db.execute({ sql: "DELETE FROM saved_bill_accounts WHERE id = ? AND user_id = ?", args: [id, userId] });
    return (res.rowsAffected ?? 0) > 0;
  } catch (err) {
    if (isMissingTable(err)) return false;
    throw err;
  }
}

export async function listAdminBillTransactions(status?: string) {
  try {
    const hasStatus = status && ["paid", "pending", "failed", "processing", "unknown"].includes(status.toLowerCase());
    const res = await db.execute({
      sql: hasStatus
        ? "SELECT * FROM bill_payments WHERE status = ? ORDER BY created_at DESC LIMIT 100"
        : "SELECT * FROM bill_payments ORDER BY created_at DESC LIMIT 100",
      args: hasStatus ? [status!.toLowerCase()] : [],
    });
    return { schemaReady: true, transactions: (res.rows as unknown as BillPaymentRow[]).map(mapBillPayment) };
  } catch (err) {
    if (isMissingTable(err)) return { schemaReady: false, transactions: [] };
    throw err;
  }
}

/** Background sweep for pending/processing bill payments (called from worker.ts). */
export async function sweepPendingBillPayments(): Promise<{ checked: number; updated: number }> {
  try {
    const res = await db.execute({
      sql: "SELECT id, bill_provider, bill_provider_ref, created_at FROM bill_payments WHERE status IN ('processing', 'pending') ORDER BY updated_at ASC LIMIT 25",
      args: [],
    });
    const rows = res.rows as unknown as { id: string; bill_provider: string; bill_provider_ref: string | null; created_at: string }[];
    let updated = 0;
    for (const row of rows) {
      if (row.bill_provider === "bills_mock" && row.bill_provider_ref) {
        const status = await mockBillPaymentAdapter.checkStatus(row.bill_provider_ref, row.created_at);
        if (status.status !== "pending") {
          await db.execute({
            sql: "UPDATE bill_payments SET status = ?, status_message = ?, updated_at = datetime('now') WHERE id = ?",
            args: [status.status, status.statusMessage ?? null, row.id],
          });
          updated += 1;
        }
      }
    }
    return { checked: rows.length, updated };
  } catch (err) {
    if (isMissingTable(err)) return { checked: 0, updated: 0 };
    throw err;
  }
}
