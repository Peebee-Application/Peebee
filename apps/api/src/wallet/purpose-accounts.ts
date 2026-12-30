/**
 * Peebee Purpose Accounts — Peebee-only monitored spend accounts.
 *
 * Designed for system-wide use whenever someone funds another person's spending and wants
 * accountability (e.g., household groceries, school requirements, family care releases):
 *  - Peebee-only spend: funds can NEVER be withdrawn to cash or Mobile Money by a spender.
 *  - Funder chooses per account:
 *      - `category_locked`: checkout blocks any spend outside the allowed Peebee categories.
 *      - `monitor_only`: spendable on any Peebee category, with full itemized receipts.
 *  - Itemized receipts for non-medical purchases (item name, quantity, unit price, line total).
 *  - Medical/Care privacy: `health_care` purchases record clinic/facility + total only (no treatment details).
 *  - Unused balance can only be returned to the primary funder's Peebee Wallet by an owner/manager.
 */

import { Hono, type Context } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getPlatformEnvironment, getPurposeAccountSettings, type PlatformEnvironment } from "../lib/settings.js";
import { getTotalCustomerWalletBalance, getWalletCap, primaryWalletMovementStatements, resolveCustomerByIdentifier } from "./service.js";
import { initiateCollection, paymentProviderErrorResponse, paymentProviderHttpStatus } from "../payments/service.js";

export const PURPOSE_ACCOUNT_CATEGORIES = [
  "groceries_household",
  "school_education",
  "health_care",
  "food_dining",
  "transport",
  "utilities_airtime",
  "shopping_general",
  "beauty_personal_care",
  "entertainment_gaming",
] as const;

export type PurposeAccountCategory = (typeof PURPOSE_ACCOUNT_CATEGORIES)[number];

const categorySchema = z.enum(PURPOSE_ACCOUNT_CATEGORIES);

function getUserId(c: Context): string {
  const u = c.get("user") as { sub?: string; id?: string } | undefined;
  return u?.sub ?? u?.id ?? "";
}

function makeRef(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${rand}`;
}

async function hasPurposeTables(): Promise<boolean> {
  return (
    (await hasTable("purpose_accounts")) &&
    (await hasTable("purpose_account_members")) &&
    (await hasTable("purpose_account_transactions")) &&
    (await hasTable("purpose_account_receipt_items"))
  );
}

function parseCategories(raw: unknown): PurposeAccountCategory[] {
  if (typeof raw !== "string" || !raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((v): v is PurposeAccountCategory =>
      (PURPOSE_ACCOUNT_CATEGORIES as readonly string[]).includes(String(v)),
    );
  } catch {
    return [];
  }
}

type PurposeAccess = {
  accountId: string;
  ownerUserId: string;
  name: string;
  purposeNote: string | null;
  restrictionMode: "category_locked" | "monitor_only";
  allowedCategories: PurposeAccountCategory[];
  balanceUgx: number;
  monthlyLimitUgx: number;
  status: string;
  environment?: PlatformEnvironment;
  sourceFamilyAccountId: string | null;
  role: "owner" | "manager" | "funder" | "spender";
  canFund: boolean;
  canSpend: boolean;
  canMonitor: boolean;
  canManage: boolean;
};

async function getPurposeAccess(accountId: string, userId: string, env?: PlatformEnvironment): Promise<PurposeAccess | null> {
  const accRes = await db.execute({
    sql: `SELECT * FROM purpose_accounts WHERE id = ?`,
    args: [accountId],
  });
  const acc = accRes.rows[0];
  if (!acc) return null;
  const accountEnv: PlatformEnvironment | undefined =
    acc.environment === "sandbox" || acc.environment === "live" ? acc.environment : undefined;
  if (env && accountEnv && accountEnv !== env) return null;

  const base = {
    accountId: String(acc.id),
    ownerUserId: String(acc.owner_user_id),
    name: String(acc.name),
    purposeNote: acc.purpose_note ? String(acc.purpose_note) : null,
    restrictionMode: (String(acc.restriction_mode) === "monitor_only" ? "monitor_only" : "category_locked") as
      | "category_locked"
      | "monitor_only",
    allowedCategories: parseCategories(acc.allowed_categories_json),
    balanceUgx: Number(acc.balance_ugx ?? 0),
    monthlyLimitUgx: Number(acc.monthly_limit_ugx ?? 500_000),
    status: String(acc.status ?? "active"),
    environment: accountEnv,
    sourceFamilyAccountId: acc.source_family_account_id ? String(acc.source_family_account_id) : null,
  };

  if (base.ownerUserId === userId) {
    return { ...base, role: "owner", canFund: true, canSpend: true, canMonitor: true, canManage: true };
  }

  const memRes = await db.execute({
    sql: `SELECT role, can_fund, can_spend, can_monitor
          FROM purpose_account_members
          WHERE account_id = ? AND user_id = ? AND status = 'active'`,
    args: [accountId, userId],
  });
  const mem = memRes.rows[0];
  if (!mem) return null;

  const role = String(mem.role) as "manager" | "funder" | "spender";
  return {
    ...base,
    role,
    canFund: Number(mem.can_fund) === 1 || role === "manager" || role === "funder",
    canSpend: Number(mem.can_spend) === 1 || role === "spender",
    canMonitor: Number(mem.can_monitor) === 1 || role === "manager" || role === "funder",
    canManage: role === "manager",
  };
}

async function getMonthSpentUgx(accountId: string): Promise<number> {
  const res = await db.execute({
    sql: `SELECT COALESCE(SUM(amount_ugx), 0) AS total
          FROM purpose_account_transactions
          WHERE account_id = ? AND tx_type = 'spend'
            AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')`,
    args: [accountId],
  });
  return Number(res.rows[0]?.total ?? 0);
}

async function notifyMonitors(accountId: string, excludeUserId: string, title: string, body: string) {
  try {
    const accRes = await db.execute({ sql: `SELECT owner_user_id FROM purpose_accounts WHERE id = ?`, args: [accountId] });
    const recipients = new Set<string>();
    const ownerId = accRes.rows[0]?.owner_user_id ? String(accRes.rows[0].owner_user_id) : null;
    if (ownerId && ownerId !== excludeUserId) recipients.add(ownerId);

    const memRes = await db.execute({
      sql: `SELECT user_id FROM purpose_account_members
            WHERE account_id = ? AND status = 'active' AND (can_monitor = 1 OR role IN ('manager', 'funder'))`,
      args: [accountId],
    });
    for (const r of memRes.rows) {
      const uid = String(r.user_id);
      if (uid !== excludeUserId) recipients.add(uid);
    }

    for (const uid of recipients) {
      await db.execute({
        sql: `INSERT INTO notifications (id, user_id, title, body, category, read)
              VALUES (?, ?, ?, ?, 'wallet', 0)`,
        args: [newId("notif"), uid, title, body],
      });
    }
  } catch {
    // non-fatal
  }
}

/**
 * Credits an approved Family Care Account release into a Peebee-only Purpose Account.
 * If `purposeAccountId` is omitted, creates a dedicated Purpose Account for the beneficiary
 * with the Family Care Account's managers attached as monitors so they can track spending.
 */
export async function creditPurposeAccountFromCareRelease(input: {
  beneficiaryUserId: string;
  actorUserId: string;
  sourceFamilyAccountId: string;
  sourceAccountLabel: string;
  managerUserIds: string[];
  amountUgx: number;
  receiptRef: string;
  purposeAccountId?: string;
}): Promise<{ purposeAccountId: string; purposeAccountName: string; created: boolean }> {
  if (!(await hasPurposeTables())) {
    throw new Error("purpose_accounts_migration_pending");
  }

  let accountId = input.purposeAccountId?.trim() || "";
  let accountName = `${input.sourceAccountLabel} — Purpose Account`;
  let created = false;

  if (accountId) {
    const access = await getPurposeAccess(accountId, input.beneficiaryUserId);
    if (!access || access.status !== "active") {
      throw new Error("purpose_account_not_found");
    }
    accountName = access.name;
  } else {
    // Reuse an existing Purpose Account linked to this Family Care Account for this beneficiary if present
    const existing = await db.execute({
      sql: `SELECT pa.id, pa.name
            FROM purpose_accounts pa
            LEFT JOIN purpose_account_members m ON m.account_id = pa.id AND m.user_id = ? AND m.status = 'active'
            WHERE pa.source_family_account_id = ? AND pa.status = 'active'
              AND (pa.owner_user_id = ? OR m.user_id IS NOT NULL)
            ORDER BY pa.created_at ASC LIMIT 1`,
      args: [input.beneficiaryUserId, input.sourceFamilyAccountId, input.beneficiaryUserId],
    });
    if (existing.rows[0]) {
      accountId = String(existing.rows[0].id);
      accountName = String(existing.rows[0].name);
    } else {
      accountId = newId("pacc");
      created = true;
      const settings = await getPurposeAccountSettings();
      const env = await getPlatformEnvironment();
      const hasEnvCol = await hasColumn("purpose_accounts", "environment");
      const primaryOwner = input.managerUserIds[0] || input.beneficiaryUserId;
      await db.execute({
        sql: hasEnvCol
          ? `INSERT INTO purpose_accounts (
               id, owner_user_id, name, purpose_note, restriction_mode, allowed_categories_json,
               balance_ugx, monthly_limit_ugx, status, source_family_account_id, environment
             ) VALUES (?, ?, ?, ?, 'monitor_only', '[]', 0, ?, 'active', ?, ?)`
          : `INSERT INTO purpose_accounts (
               id, owner_user_id, name, purpose_note, restriction_mode, allowed_categories_json,
               balance_ugx, monthly_limit_ugx, status, source_family_account_id
             ) VALUES (?, ?, ?, ?, 'monitor_only', '[]', 0, ?, 'active', ?)`,
        args: hasEnvCol
          ? [
              accountId,
              primaryOwner,
              accountName,
              `Monitored Peebee-only spend account funded from ${input.sourceAccountLabel}`,
              Math.max(settings.defaultMonthlyLimitUgx, input.amountUgx),
              input.sourceFamilyAccountId,
              env,
            ]
          : [
              accountId,
              primaryOwner,
              accountName,
              `Monitored Peebee-only spend account funded from ${input.sourceAccountLabel}`,
              Math.max(settings.defaultMonthlyLimitUgx, input.amountUgx),
              input.sourceFamilyAccountId,
            ],
      });

      // Attach beneficiary as spender
      if (input.beneficiaryUserId !== primaryOwner) {
        await db.execute({
          sql: `INSERT OR IGNORE INTO purpose_account_members
                (account_id, user_id, role, can_fund, can_spend, can_monitor, status, added_by)
                VALUES (?, ?, 'spender', 0, 1, 1, 'active', ?)`,
          args: [accountId, input.beneficiaryUserId, input.actorUserId],
        });
      }

      // Attach all Family Care Account managers as monitors/managers
      for (const mgrId of input.managerUserIds) {
        if (mgrId === primaryOwner) continue;
        await db.execute({
          sql: `INSERT OR IGNORE INTO purpose_account_members
                (account_id, user_id, role, can_fund, can_spend, can_monitor, status, added_by)
                VALUES (?, ?, 'manager', 1, 0, 1, 'active', ?)`,
          args: [accountId, mgrId, input.actorUserId],
        });
      }
    }
  }

  await executeBatch([
    {
      sql: `UPDATE purpose_accounts SET balance_ugx = balance_ugx + ?, updated_at = datetime('now') WHERE id = ?`,
      args: [input.amountUgx, accountId],
    },
    {
      sql: `INSERT INTO purpose_account_transactions
            (id, account_id, actor_user_id, tx_type, amount_ugx, category, merchant_name, receipt_ref, is_medical_private, note)
            VALUES (?, ?, ?, 'care_release_in', ?, NULL, ?, ?, 0, ?)`,
      args: [
        newId("patx"),
        accountId,
        input.actorUserId,
        input.amountUgx,
        input.sourceAccountLabel,
        input.receiptRef,
        `Approved release from Family Care Account (${input.sourceAccountLabel})`,
      ],
    },
  ]);

  return { purposeAccountId: accountId, purposeAccountName: accountName, created };
}

export const purposeAccountRoutes = new Hono();
purposeAccountRoutes.use("/wallet/purpose-accounts", requireAuth);
purposeAccountRoutes.use("/wallet/purpose-accounts/*", requireAuth);

/** GET /v1/wallet/purpose-accounts — list all Purpose Accounts the user owns, funds, manages, or spends from. */
purposeAccountRoutes.get("/wallet/purpose-accounts", async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json({ error: "unauthorized" }, 401);
  const settings = await getPurposeAccountSettings();
  if (!settings.enabled) {
    return c.json({ enabled: false, accounts: [], categories: PURPOSE_ACCOUNT_CATEGORIES });
  }
  if (!(await hasPurposeTables())) {
    return c.json({ enabled: true, available: false, accounts: [], categories: PURPOSE_ACCOUNT_CATEGORIES });
  }

  const env = await getPlatformEnvironment();
  const hasEnvCol = await hasColumn("purpose_accounts", "environment");
  const accRes = await db.execute({
    sql: `SELECT DISTINCT pa.*
          FROM purpose_accounts pa
          LEFT JOIN purpose_account_members m ON m.account_id = pa.id AND m.user_id = ? AND m.status = 'active'
          WHERE (pa.owner_user_id = ? OR m.user_id IS NOT NULL) AND pa.status != 'closed'
            ${hasEnvCol ? "AND pa.environment = ?" : ""}
          ORDER BY pa.created_at DESC`,
    args: hasEnvCol ? [userId, userId, env] : [userId, userId],
  });

  const accounts = await Promise.all(
    accRes.rows.map(async (row) => {
      const id = String(row.id);
      const access = await getPurposeAccess(id, userId);
      const [monthSpentUgx, membersRes, txRes] = await Promise.all([
        getMonthSpentUgx(id),
        db.execute({
          sql: `SELECT m.user_id, m.role, m.can_fund, m.can_spend, m.can_monitor, m.created_at, u.name
                FROM purpose_account_members m
                LEFT JOIN users u ON u.id = m.user_id
                WHERE m.account_id = ? AND m.status = 'active'
                ORDER BY m.created_at ASC`,
          args: [id],
        }),
        db.execute({
          sql: `SELECT t.*, u.name AS actor_name
                FROM purpose_account_transactions t
                LEFT JOIN users u ON u.id = t.actor_user_id
                WHERE t.account_id = ?
                ORDER BY t.created_at DESC LIMIT 40`,
          args: [id],
        }),
      ]);

      // Load itemized receipt lines for non-medical transactions
      const txIds = txRes.rows
        .filter((t) => Number(t.is_medical_private ?? 0) !== 1 && String(t.category ?? "") !== "health_care")
        .map((t) => String(t.id));

      const itemsByTx = new Map<string, Array<Record<string, unknown>>>();
      if (txIds.length > 0) {
        const placeholders = txIds.map(() => "?").join(",");
        const itemsRes = await db.execute({
          sql: `SELECT id, transaction_id, item_name, item_category, quantity, unit_price_ugx, line_total_ugx
                FROM purpose_account_receipt_items
                WHERE transaction_id IN (${placeholders})
                ORDER BY created_at ASC`,
          args: txIds,
        });
        for (const it of itemsRes.rows) {
          const tid = String(it.transaction_id);
          const list = itemsByTx.get(tid) ?? [];
          list.push({
            id: String(it.id),
            item_name: String(it.item_name),
            item_category: it.item_category ? String(it.item_category) : null,
            quantity: Number(it.quantity ?? 1),
            unit_price_ugx: Number(it.unit_price_ugx ?? 0),
            line_total_ugx: Number(it.line_total_ugx ?? 0),
          });
          itemsByTx.set(tid, list);
        }
      }

      const ownerRes = await db.execute({ sql: `SELECT name FROM users WHERE id = ?`, args: [String(row.owner_user_id)] });
      const ownerName = ownerRes.rows[0]?.name ? String(ownerRes.rows[0].name) : "Owner";

      const monthlyLimit = Number(row.monthly_limit_ugx ?? 500_000);
      return {
        id,
        owner_user_id: String(row.owner_user_id),
        owner_name: ownerName,
        name: String(row.name),
        purpose_note: row.purpose_note ? String(row.purpose_note) : null,
        restriction_mode: String(row.restriction_mode),
        allowed_categories: parseCategories(row.allowed_categories_json),
        balance_ugx: Number(row.balance_ugx ?? 0),
        monthly_limit_ugx: monthlyLimit,
        month_spent_ugx: monthSpentUgx,
        month_remaining_ugx: Math.max(0, monthlyLimit - monthSpentUgx),
        status: String(row.status),
        source_family_account_id: row.source_family_account_id ? String(row.source_family_account_id) : null,
        created_at: String(row.created_at),
        my_role: access?.role ?? "spender",
        can_fund: access?.canFund ?? false,
        can_spend: access?.canSpend ?? false,
        can_monitor: access?.canMonitor ?? false,
        can_manage: access?.canManage ?? false,
        members: membersRes.rows.map((m) => ({
          user_id: String(m.user_id),
          name: m.name ? String(m.name) : "Member",
          role: String(m.role),
          can_fund: Number(m.can_fund) === 1,
          can_spend: Number(m.can_spend) === 1,
          can_monitor: Number(m.can_monitor) === 1,
          created_at: String(m.created_at),
        })),
        transactions: txRes.rows.map((t) => {
          const isMedicalPrivate = Number(t.is_medical_private ?? 0) === 1 || String(t.category ?? "") === "health_care";
          return {
            id: String(t.id),
            actor_user_id: String(t.actor_user_id),
            actor_name: t.actor_name ? String(t.actor_name) : "User",
            tx_type: String(t.tx_type),
            amount_ugx: Number(t.amount_ugx ?? 0),
            category: t.category ? String(t.category) : null,
            merchant_name: t.merchant_name ? String(t.merchant_name) : null,
            order_id: t.order_id ? String(t.order_id) : null,
            receipt_ref: t.receipt_ref ? String(t.receipt_ref) : null,
            is_medical_private: isMedicalPrivate,
            note: isMedicalPrivate ? "Medical payment — treatment details kept private." : (t.note ? String(t.note) : null),
            created_at: String(t.created_at),
            items: isMedicalPrivate ? [] : (itemsByTx.get(String(t.id)) ?? []),
          };
        }),
      };
    }),
  );

  return c.json({
    enabled: true,
    available: true,
    accounts,
    categories: PURPOSE_ACCOUNT_CATEGORIES,
    limits: {
      max_per_user: settings.maxPerUser,
      default_monthly_limit_ugx: settings.defaultMonthlyLimitUgx,
      max_monthly_limit_ugx: settings.maxMonthlyLimitUgx,
    },
  });
});

/** POST /v1/wallet/purpose-accounts — create a new Purpose Account. */
purposeAccountRoutes.post("/wallet/purpose-accounts", async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json({ error: "unauthorized" }, 401);
  const settings = await getPurposeAccountSettings();
  if (!settings.enabled) return c.json({ error: "purpose_accounts_disabled", message: "Purpose Accounts are currently disabled by Admin." }, 403);
  if (!(await hasPurposeTables())) {
    return c.json({ error: "migration_pending", message: "Apply migration 0370_purpose_accounts.sql first." }, 503);
  }

  const body = z.object({
    name: z.string().trim().min(2).max(80),
    purpose_note: z.string().trim().max(240).optional(),
    restriction_mode: z.enum(["category_locked", "monitor_only"]).default("category_locked"),
    allowed_categories: z.array(categorySchema).default([]),
    monthly_limit_ugx: z.number().int().min(10_000).max(settings.maxMonthlyLimitUgx).optional(),
    spender_identifier: z.string().trim().min(3).max(200).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload", issues: body.error.issues }, 400);

  const { name, purpose_note, restriction_mode, allowed_categories, monthly_limit_ugx, spender_identifier } = body.data;
  if (restriction_mode === "category_locked" && allowed_categories.length === 0) {
    return c.json({ error: "categories_required", message: "Select at least one allowed category for a category-locked Purpose Account." }, 400);
  }

  const countRes = await db.execute({
    sql: `SELECT COUNT(*) AS cnt FROM purpose_accounts WHERE owner_user_id = ? AND status != 'closed'`,
    args: [userId],
  });
  if (Number(countRes.rows[0]?.cnt ?? 0) >= settings.maxPerUser) {
    return c.json({ error: "account_limit_reached", message: `You can own up to ${settings.maxPerUser} active Purpose Accounts.` }, 409);
  }

  let spenderUserId: string | null = null;
  if (spender_identifier) {
    const found = await resolveCustomerByIdentifier(spender_identifier);
    if (!found) {
      return c.json({ error: "spender_not_found", message: "Could not find a Peebee user with that phone number or email." }, 404);
    }
    if (found.id !== userId) spenderUserId = found.id;
  }

  const id = newId("pacc");
  const limit = monthly_limit_ugx ?? settings.defaultMonthlyLimitUgx;
  const uniqueCats = Array.from(new Set(allowed_categories));

  const env = await getPlatformEnvironment();
  const hasEnvCol = await hasColumn("purpose_accounts", "environment");
  await db.execute({
    sql: hasEnvCol
      ? `INSERT INTO purpose_accounts (
           id, owner_user_id, name, purpose_note, restriction_mode, allowed_categories_json,
           balance_ugx, monthly_limit_ugx, status, environment
         ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'active', ?)`
      : `INSERT INTO purpose_accounts (
           id, owner_user_id, name, purpose_note, restriction_mode, allowed_categories_json,
           balance_ugx, monthly_limit_ugx, status
         ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'active')`,
    args: hasEnvCol
      ? [id, userId, name, purpose_note ?? null, restriction_mode, JSON.stringify(uniqueCats), limit, env]
      : [id, userId, name, purpose_note ?? null, restriction_mode, JSON.stringify(uniqueCats), limit],
  });

  if (spenderUserId) {
    await db.execute({
      sql: `INSERT INTO purpose_account_members
            (account_id, user_id, role, can_fund, can_spend, can_monitor, status, added_by)
            VALUES (?, ?, 'spender', 0, 1, 1, 'active', ?)`,
      args: [id, spenderUserId, userId],
    });
  }

  return c.json({
    id,
    name,
    restriction_mode,
    allowed_categories: uniqueCats,
    monthly_limit_ugx: limit,
    spender_added: Boolean(spenderUserId),
  }, 201);
});

/** PATCH /v1/wallet/purpose-accounts/:id — owner/manager updates categories, mode, monthly limit, or freeze status. */
purposeAccountRoutes.patch("/wallet/purpose-accounts/:id", async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json({ error: "unauthorized" }, 401);
  if (!(await hasPurposeTables())) return c.json({ error: "migration_pending" }, 503);

  const id = c.req.param("id");
  const access = await getPurposeAccess(id, userId);
  if (!access || !access.canManage) return c.json({ error: "forbidden", message: "Only account managers can update rules." }, 403);

  const settings = await getPurposeAccountSettings();
  const body = z.object({
    name: z.string().trim().min(2).max(80).optional(),
    purpose_note: z.string().trim().max(240).nullable().optional(),
    restriction_mode: z.enum(["category_locked", "monitor_only"]).optional(),
    allowed_categories: z.array(categorySchema).optional(),
    monthly_limit_ugx: z.number().int().min(10_000).max(settings.maxMonthlyLimitUgx).optional(),
    status: z.enum(["active", "frozen"]).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload", issues: body.error.issues }, 400);

  const nextMode = body.data.restriction_mode ?? access.restrictionMode;
  const nextCats = body.data.allowed_categories !== undefined
    ? Array.from(new Set(body.data.allowed_categories))
    : access.allowedCategories;
  if (nextMode === "category_locked" && nextCats.length === 0) {
    return c.json({ error: "categories_required", message: "Select at least one allowed category for category-locked mode." }, 400);
  }

  await db.execute({
    sql: `UPDATE purpose_accounts
          SET name = ?, purpose_note = ?, restriction_mode = ?, allowed_categories_json = ?,
              monthly_limit_ugx = ?, status = ?, updated_at = datetime('now')
          WHERE id = ?`,
    args: [
      body.data.name ?? access.name,
      body.data.purpose_note !== undefined ? body.data.purpose_note : access.purposeNote,
      nextMode,
      JSON.stringify(nextCats),
      body.data.monthly_limit_ugx ?? access.monthlyLimitUgx,
      body.data.status ?? access.status,
      id,
    ],
  });

  return c.json({ ok: true, id, restriction_mode: nextMode, allowed_categories: nextCats });
});

/** POST /v1/wallet/purpose-accounts/:id/members — add a spender, funder, or manager. */
purposeAccountRoutes.post("/wallet/purpose-accounts/:id/members", async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json({ error: "unauthorized" }, 401);
  if (!(await hasPurposeTables())) return c.json({ error: "migration_pending" }, 503);

  const id = c.req.param("id");
  const access = await getPurposeAccess(id, userId);
  if (!access || !access.canManage) return c.json({ error: "forbidden", message: "Only managers can add members." }, 403);

  const body = z.object({
    identifier: z.string().trim().min(3).max(200),
    role: z.enum(["spender", "funder", "manager"]).default("spender"),
  }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload" }, 400);

  const target = await resolveCustomerByIdentifier(body.data.identifier);
  if (!target) return c.json({ error: "user_not_found", message: "No Peebee user found with that phone or email." }, 404);
  if (target.id === access.ownerUserId) return c.json({ error: "already_owner" }, 409);

  const role = body.data.role;
  const canFund = role === "funder" || role === "manager" ? 1 : 0;
  const canSpend = role === "spender" || role === "manager" ? 1 : 0;
  const canMonitor = 1;

  await db.execute({
    sql: `INSERT INTO purpose_account_members
          (account_id, user_id, role, can_fund, can_spend, can_monitor, status, added_by)
          VALUES (?, ?, ?, ?, ?, ?, 'active', ?)
          ON CONFLICT(account_id, user_id) DO UPDATE SET
            role = excluded.role,
            can_fund = excluded.can_fund,
            can_spend = excluded.can_spend,
            can_monitor = excluded.can_monitor,
            status = 'active',
            updated_at = datetime('now')`,
    args: [id, target.id, role, canFund, canSpend, canMonitor, userId],
  });

  return c.json({ ok: true, member: { user_id: target.id, name: target.name, role } }, 201);
});

/** DELETE /v1/wallet/purpose-accounts/:id/members/:memberId — remove a member. */
purposeAccountRoutes.delete("/wallet/purpose-accounts/:id/members/:memberId", async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json({ error: "unauthorized" }, 401);
  if (!(await hasPurposeTables())) return c.json({ error: "migration_pending" }, 503);

  const id = c.req.param("id");
  const memberId = c.req.param("memberId");
  const access = await getPurposeAccess(id, userId);
  if (!access || !access.canManage) return c.json({ error: "forbidden" }, 403);

  await db.execute({
    sql: `UPDATE purpose_account_members SET status = 'removed', updated_at = datetime('now') WHERE account_id = ? AND user_id = ?`,
    args: [id, memberId],
  });
  return c.json({ ok: true });
});

/** POST /v1/wallet/purpose-accounts/:id/fund — fund a Purpose Account from Peebee Wallet or Mobile Money. */
purposeAccountRoutes.post("/wallet/purpose-accounts/:id/fund", async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json({ error: "unauthorized" }, 401);
  if (!(await hasPurposeTables())) return c.json({ error: "migration_pending" }, 503);

  const env = await getPlatformEnvironment();
  const id = c.req.param("id");
  const access = await getPurposeAccess(id, userId, env);
  if (!access || !access.canFund) return c.json({ error: "forbidden", message: "You do not have permission to fund this Purpose Account." }, 403);
  if (access.status !== "active") return c.json({ error: "account_not_active", message: "This Purpose Account is frozen or closed." }, 409);

  const body = z.object({
    amount_ugx: z.number().int().min(1_000).max(50_000_000),
    funding_source: z.enum(["wallet", "mtn_momo", "airtel_money", "sandbox"]).default("wallet"),
    phone_number: z.string().trim().min(9).max(20).optional(),
    note: z.string().trim().max(160).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload", issues: body.error.issues }, 400);

  const { amount_ugx, funding_source, phone_number, note } = body.data;
  const receiptRef = makeRef("PFND");

  if (funding_source === "sandbox") {
    if (env !== "sandbox") {
      return c.json({ error: "real_funding_required", message: "In live mode, fund using your Peebee Wallet or Mobile Money." }, 400);
    }
    await executeBatch([
      {
        sql: `UPDATE purpose_accounts SET balance_ugx = balance_ugx + ?, updated_at = datetime('now') WHERE id = ? AND status = 'active'`,
        args: [amount_ugx, id],
      },
      requireChangedRow,
      {
        sql: `INSERT INTO purpose_account_transactions
              (id, account_id, actor_user_id, tx_type, amount_ugx, receipt_ref, note)
              VALUES (?, ?, ?, 'fund', ?, ?, ?)`,
        args: [newId("patx"), id, userId, amount_ugx, receiptRef, note ?? "Funded via sandbox"],
      },
    ]);
    return c.json({ ok: true, receipt_ref: receiptRef, balance_ugx: access.balanceUgx + amount_ugx });
  }

  if (funding_source === "wallet") {
    const debitStmts = await primaryWalletMovementStatements({
      userId,
      amount: amount_ugx,
      environment: env,
      type: "order_payment",
      note: `Purpose Account funding: ${access.name}`,
      idempotencyKey: receiptRef,
    });
    if (!debitStmts) {
      return c.json({ error: "personal_wallet_inactive", message: "Activate your Peebee Wallet before funding a Purpose Account." }, 409);
    }
    try {
      await executeBatch([
        ...debitStmts,
        {
          sql: `UPDATE purpose_accounts SET balance_ugx = balance_ugx + ?, updated_at = datetime('now') WHERE id = ? AND status = 'active'`,
          args: [amount_ugx, id],
        },
        requireChangedRow,
        {
          sql: `INSERT INTO purpose_account_transactions
                (id, account_id, actor_user_id, tx_type, amount_ugx, receipt_ref, note)
                VALUES (?, ?, ?, 'fund', ?, ?, ?)`,
          args: [newId("patx"), id, userId, amount_ugx, receiptRef, note ?? "Funded via wallet"],
        },
      ]);
    } catch {
      return c.json({ error: "insufficient_wallet_balance", message: "Your Peebee Wallet balance is too low for this transfer." }, 402);
    }
    return c.json({ ok: true, receipt_ref: receiptRef, balance_ugx: access.balanceUgx + amount_ugx });
  }

  if (!phone_number) {
    return c.json({ error: "phone_required", message: "Enter your MTN MoMo or Airtel Money number." }, 400);
  }
  try {
    const col = await initiateCollection({
      referenceId: receiptRef,
      msisdn: phone_number,
      amount: amount_ugx,
      narrative: `Fund Peebee Purpose Account: ${access.name}`,
      method: "mobile_money",
      forceMock: env === "sandbox",
    });
    // Never credit a Purpose Account before the mobile money provider confirms payment.
    return c.json({
      pending: true,
      payment_ref: col.providerRef || receiptRef,
      ...(col.redirectUrl ? { redirect_url: col.redirectUrl } : {}),
      message: "Complete mobile money approval to finish funding this Purpose Account. Balance updates once confirmed.",
    }, 202);
  } catch (err) {
    return c.json(paymentProviderErrorResponse(err, "Mobile Money collection failed."), paymentProviderHttpStatus(err));
  }
});

/**
 * POST /v1/wallet/purpose-accounts/:id/spend
 * Peebee-only spend endpoint. Enforces category lock (if `category_locked`), monthly cap,
 * balance, and records itemized line-items for non-medical purchases (redacting medical details).
 */
purposeAccountRoutes.post("/wallet/purpose-accounts/:id/spend", async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json({ error: "unauthorized" }, 401);
  if (!(await hasPurposeTables())) return c.json({ error: "migration_pending" }, 503);

  const env = await getPlatformEnvironment();
  const id = c.req.param("id");
  const access = await getPurposeAccess(id, userId, env);
  if (!access || !access.canSpend) {
    return c.json({ error: "forbidden", message: "You are not authorized to spend from this Purpose Account." }, 403);
  }
  if (access.status !== "active") {
    return c.json({ error: "account_not_active", message: "This Purpose Account is currently frozen or closed." }, 409);
  }

  const itemSchema = z.object({
    item_name: z.string().trim().min(1).max(160),
    item_category: categorySchema.optional(),
    quantity: z.number().positive().max(10_000).default(1),
    unit_price_ugx: z.number().int().min(0).max(50_000_000),
    line_total_ugx: z.number().int().min(0).max(50_000_000),
  });

  const body = z.object({
    amount_ugx: z.number().int().min(100).max(50_000_000),
    category: categorySchema,
    merchant_name: z.string().trim().min(1).max(160),
    order_id: z.string().trim().max(100).optional(),
    note: z.string().trim().max(240).optional(),
    items: z.array(itemSchema).max(100).default([]),
  }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload", issues: body.error.issues }, 400);

  const { amount_ugx, category, merchant_name, order_id, note, items } = body.data;
  if (items.length > 0) {
    const itemsTotal = items.reduce((sum, it) => sum + it.line_total_ugx, 0);
    if (itemsTotal !== amount_ugx) {
      return c.json({
        error: "items_total_mismatch",
        items_total_ugx: itemsTotal,
        amount_ugx,
        message: "Itemized receipt totals must match the spend amount.",
      }, 400);
    }
  }

  // Enforce category lock on the order category AND any item-level category
  if (access.restrictionMode === "category_locked") {
    if (!access.allowedCategories.includes(category)) {
      return c.json({
        error: "category_not_allowed",
        allowed_categories: access.allowedCategories,
        message: `This Purpose Account is locked to: ${access.allowedCategories.join(", ")}. Purchases in "${category}" are not permitted.`,
      }, 403);
    }
    const blockedItem = items.find((it) => it.item_category && !access.allowedCategories.includes(it.item_category));
    if (blockedItem) {
      return c.json({
        error: "item_category_not_allowed",
        item_name: blockedItem.item_name,
        item_category: blockedItem.item_category,
        allowed_categories: access.allowedCategories,
        message: `Item "${blockedItem.item_name}" (${blockedItem.item_category}) is outside this Purpose Account's allowed categories.`,
      }, 403);
    }
  }

  // Enforce monthly spending limit
  const monthSpent = await getMonthSpentUgx(id);
  if (monthSpent + amount_ugx > access.monthlyLimitUgx) {
    return c.json({
      error: "monthly_limit_exceeded",
      monthly_limit_ugx: access.monthlyLimitUgx,
      month_spent_ugx: monthSpent,
      month_remaining_ugx: Math.max(0, access.monthlyLimitUgx - monthSpent),
      message: `Monthly limit exceeded. Remaining this month: UGX ${Math.max(0, access.monthlyLimitUgx - monthSpent).toLocaleString()}.`,
    }, 409);
  }

  if (access.balanceUgx < amount_ugx) {
    return c.json({ error: "insufficient_balance", message: "Purpose Account balance is too low for this purchase." }, 402);
  }

  const txId = newId("patx");
  const receiptRef = makeRef("PSPD");
  const isMedicalPrivate = category === "health_care";

  const stmts: Array<{ sql: string; args?: unknown[] }> = [
    {
      sql: `UPDATE purpose_accounts SET balance_ugx = balance_ugx - ?, updated_at = datetime('now')
            WHERE id = ? AND status = 'active' AND balance_ugx >= ?
              AND (SELECT COALESCE(SUM(amount_ugx), 0)
                   FROM purpose_account_transactions
                   WHERE account_id = ? AND tx_type = 'spend'
                     AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')) + ? <= monthly_limit_ugx`,
      args: [amount_ugx, id, amount_ugx, id, amount_ugx],
    },
    requireChangedRow,
    {
      sql: `INSERT INTO purpose_account_transactions
            (id, account_id, actor_user_id, tx_type, amount_ugx, category, merchant_name, order_id, receipt_ref, is_medical_private, note)
            VALUES (?, ?, ?, 'spend', ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        txId,
        id,
        userId,
        amount_ugx,
        category,
        merchant_name,
        order_id ?? null,
        receiptRef,
        isMedicalPrivate ? 1 : 0,
        isMedicalPrivate ? null : (note ?? null),
      ],
    },
  ];

  // Store itemized receipt lines ONLY for non-medical purchases
  if (!isMedicalPrivate && items.length > 0) {
    for (const it of items) {
      stmts.push({
        sql: `INSERT INTO purpose_account_receipt_items
              (id, transaction_id, account_id, item_name, item_category, quantity, unit_price_ugx, line_total_ugx)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          newId("pait"),
          txId,
          id,
          it.item_name,
          it.item_category ?? category,
          it.quantity,
          it.unit_price_ugx,
          it.line_total_ugx,
        ],
      });
    }
  }

  try {
    await executeBatch(stmts);
  } catch {
    return c.json({ error: "insufficient_balance", message: "Purpose Account balance is too low." }, 402);
  }

  const itemSummary = !isMedicalPrivate && items.length > 0
    ? ` (${items.slice(0, 3).map((i) => i.item_name).join(", ")}${items.length > 3 ? ` +${items.length - 3} more` : ""})`
    : "";
  await notifyMonitors(
    id,
    userId,
    `Purpose Account spent: ${access.name}`,
    `UGX ${amount_ugx.toLocaleString()} spent at ${merchant_name}${itemSummary}. Ref: ${receiptRef}`,
  );

  return c.json({
    ok: true,
    transaction_id: txId,
    receipt_ref: receiptRef,
    balance_ugx: access.balanceUgx - amount_ugx,
    month_spent_ugx: monthSpent + amount_ugx,
    is_medical_private: isMedicalPrivate,
    items_recorded: isMedicalPrivate ? 0 : items.length,
  });
});

/**
 * POST /v1/wallet/purpose-accounts/:id/return-to-funder
 * Allows the account owner/manager to return unused Purpose Account funds back to the owner's Peebee Wallet.
 * Spenders can NEVER withdraw Purpose Account funds to cash or Mobile Money.
 */
purposeAccountRoutes.post("/wallet/purpose-accounts/:id/return-to-funder", async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json({ error: "unauthorized" }, 401);
  if (!(await hasPurposeTables())) return c.json({ error: "migration_pending" }, 503);

  const env = await getPlatformEnvironment();
  const id = c.req.param("id");
  const access = await getPurposeAccess(id, userId, env);
  if (!access || !access.canManage) {
    return c.json({ error: "forbidden", message: "Only the account owner or manager can return unused funds." }, 403);
  }

  const body = z.object({
    amount_ugx: z.number().int().min(1_000).max(50_000_000),
    note: z.string().trim().max(160).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload" }, 400);

  const { amount_ugx, note } = body.data;
  if (access.balanceUgx < amount_ugx) {
    return c.json({ error: "insufficient_balance", message: "Purpose Account balance is too low." }, 402);
  }

  if (env === "live" && !access.environment) {
    const sandboxFunded = await db.execute({
      sql: `SELECT 1 FROM purpose_account_transactions WHERE account_id = ? AND tx_type = 'fund' AND note = 'Funded via sandbox' LIMIT 1`,
      args: [id],
    });
    if (sandboxFunded.rows.length > 0) {
      return c.json({ error: "sandbox_funds_cannot_return_live", message: "Funds added in sandbox mode cannot be returned to a live wallet." }, 403);
    }
  }

  const [{ cap }, totalOwnerBalance] = await Promise.all([
    getWalletCap(access.ownerUserId),
    getTotalCustomerWalletBalance(access.ownerUserId, env),
  ]);
  if (totalOwnerBalance + amount_ugx > cap) {
    return c.json({ error: "recipient_cap_exceeded", message: "Returning that amount would exceed the funder's wallet balance limit." }, 409);
  }

  const receiptRef = makeRef("PRET");
  const creditStmts = await primaryWalletMovementStatements({
    userId: access.ownerUserId,
    amount: amount_ugx,
    environment: env,
    type: "refund",
    note: `Returned from Purpose Account: ${access.name}`,
    actorId: userId,
    idempotencyKey: receiptRef,
  });
  if (!creditStmts) {
    return c.json({ error: "wallet_unavailable" }, 409);
  }

  try {
    await executeBatch([
      {
        sql: `UPDATE purpose_accounts SET balance_ugx = balance_ugx - ?, updated_at = datetime('now')
              WHERE id = ? AND balance_ugx >= ?`,
        args: [amount_ugx, id, amount_ugx],
      },
      requireChangedRow,
      {
        sql: `INSERT INTO purpose_account_transactions
              (id, account_id, actor_user_id, tx_type, amount_ugx, receipt_ref, note)
              VALUES (?, ?, ?, 'return_to_funder', ?, ?, ?)`,
        args: [newId("patx"), id, userId, amount_ugx, receiptRef, note ?? "Returned unused funds to funder Peebee Wallet"],
      },
      ...creditStmts,
    ]);
  } catch {
    return c.json({ error: "insufficient_balance" }, 402);
  }

  return c.json({
    ok: true,
    receipt_ref: receiptRef,
    balance_ugx: access.balanceUgx - amount_ugx,
  });
});
