/**
 * Joint Family Care Accounts (formerly single-sponsor Family Care Wallets).
 *
 * Features:
 *  - Joint contributions: multiple contributors can fund one shared medical Care Account
 *  - Multi-spender controls: managers authorize one or more users to spend ONLY at verified
 *    medical facilities / pharmacies
 *  - Enforced monthly spending limit (`monthly_limit_ugx`)
 *  - Real-money funding via Peebee wallet (`debitWallet`) or Mobile Money / Card (`initiateCollection`)
 *  - Manager-approved beneficiary leeway: managers can grant a beneficiary time- & amount-bounded
 *    approval to transfer funds to their Peebee wallet or withdraw to MTN MoMo / Airtel Money
 *  - Privacy-first financial-only receipts (zero clinical/treatment details ever exposed)
 */

import { Hono, type Context } from "hono";
import { z } from "zod";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { requireAuth } from "../auth/middleware.js";
import { newId } from "../lib/ids.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getPlatformEnvironment, getPurposeAccountSettings, getRawSetting } from "../lib/settings.js";
import { creditWallet, debitWallet, resolveCustomerByIdentifier } from "../wallet/service.js";
import { creditPurposeAccountFromCareRelease } from "../wallet/purpose-accounts.js";
import { initiateCollection, initiateDisbursement, paymentProviderErrorResponse, paymentProviderHttpStatus } from "../payments/service.js";

export const careFamilyAccountPolicyKey = "care_family_accounts_v1";

export const careFamilyAccountPolicySchema = z
  .object({
    defaultMonthlyLimitUgx: z.number().int().min(10_000).max(50_000_000).default(500_000),
    maxMonthlyLimitUgx: z.number().int().min(100_000).max(100_000_000).default(20_000_000),
    maxMembersPerAccount: z.number().int().min(2).max(100).default(20),
    maxLeewayAmountUgx: z.number().int().min(1_000).max(50_000_000).default(2_000_000),
    defaultLeewayExpiryHours: z.number().int().min(1).max(720).default(72),
    allowBeneficiaryLeeway: z.boolean().default(true),
    requireRealFundingInLive: z.boolean().default(true),
    allowSandboxSimulatedTopup: z.boolean().default(true),
  })
  .strict();

export type CareFamilyAccountPolicy = z.infer<typeof careFamilyAccountPolicySchema>;

export async function getCareFamilyAccountPolicy(): Promise<CareFamilyAccountPolicy> {
  const raw = await getRawSetting(careFamilyAccountPolicyKey);
  if (!raw) return careFamilyAccountPolicySchema.parse({});
  try {
    return careFamilyAccountPolicySchema.parse(JSON.parse(raw));
  } catch {
    return careFamilyAccountPolicySchema.parse({});
  }
}

function getUserId(c: Context): string {
  const u = c.get("user") as { sub?: string; id?: string } | undefined;
  return u?.sub ?? u?.id ?? "";
}

function makeRef(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${rand}`;
}

async function hasV2Tables(): Promise<boolean> {
  return (
    (await hasTable("care_family_account_members")) &&
    (await hasTable("care_family_account_leeway")) &&
    (await hasTable("care_family_account_funding")) &&
    (await hasTable("care_family_account_movements"))
  );
}

export const CARE_FAMILY_WITHDRAWAL_MODES = [
  "medical_only",
  "approval_required",
  "free_withdraw",
  "purpose_account_only",
] as const;

export type CareFamilyWithdrawalMode = (typeof CARE_FAMILY_WITHDRAWAL_MODES)[number];

const withdrawalModeSchema = z.enum(CARE_FAMILY_WITHDRAWAL_MODES);

type AccessInfo = {
  accountId: string;
  sponsorUserId: string;
  beneficiaryUserId: string | null;
  beneficiaryLabel: string;
  balanceUgx: number;
  monthlyLimitUgx: number;
  withdrawalMode: CareFamilyWithdrawalMode;
  directWithdrawLimitUgx: number | null;
  status: string;
  role: "manager" | "contributor" | "beneficiary";
  canContribute: boolean;
  canSpend: boolean;
};

async function getMemberAccess(accountId: string, userId: string): Promise<AccessInfo | null> {
  const hasPresetCols = await hasColumn("care_family_wallets", "withdrawal_mode");
  const accRes = await db.execute({
    sql: `SELECT id, sponsor_user_id, beneficiary_user_id, beneficiary_label, balance_ugx, monthly_limit_ugx, status
                 ${hasPresetCols ? ", withdrawal_mode, direct_withdraw_limit_ugx" : ""}
          FROM care_family_wallets WHERE id = ?`,
    args: [accountId],
  });
  const acc = accRes.rows[0];
  if (!acc) return null;

  const rawMode = hasPresetCols && acc.withdrawal_mode ? String(acc.withdrawal_mode) : "approval_required";
  const withdrawalMode = ((CARE_FAMILY_WITHDRAWAL_MODES as readonly string[]).includes(rawMode)
    ? rawMode
    : "approval_required") as CareFamilyWithdrawalMode;

  const base = {
    accountId: String(acc.id),
    sponsorUserId: String(acc.sponsor_user_id),
    beneficiaryUserId: acc.beneficiary_user_id ? String(acc.beneficiary_user_id) : null,
    beneficiaryLabel: String(acc.beneficiary_label),
    balanceUgx: Number(acc.balance_ugx ?? 0),
    monthlyLimitUgx: Number(acc.monthly_limit_ugx ?? 500_000),
    withdrawalMode,
    directWithdrawLimitUgx:
      hasPresetCols && acc.direct_withdraw_limit_ugx != null ? Number(acc.direct_withdraw_limit_ugx) : null,
    status: String(acc.status),
  };

  if (base.sponsorUserId === userId) {
    return { ...base, role: "manager", canContribute: true, canSpend: true };
  }

  if (await hasTable("care_family_account_members")) {
    const mRes = await db.execute({
      sql: `SELECT role, can_contribute, can_spend FROM care_family_account_members
            WHERE account_id = ? AND user_id = ? AND status = 'active'`,
      args: [accountId, userId],
    });
    const m = mRes.rows[0];
    if (m) {
      const role = String(m.role) as "manager" | "contributor" | "beneficiary";
      return {
        ...base,
        role,
        canContribute: Number(m.can_contribute) === 1 || role === "manager",
        canSpend: Number(m.can_spend) === 1 || role === "manager",
      };
    }
  }

  if (base.beneficiaryUserId === userId) {
    return { ...base, role: "beneficiary", canContribute: false, canSpend: true };
  }
  return null;
}

async function getSpentThisMonth(accountId: string): Promise<number> {
  const res = await db.execute({
    sql: `SELECT COALESCE(SUM(amount_ugx), 0) AS total
          FROM care_family_wallet_ledger
          WHERE wallet_id = ?
            AND entry_type = 'facility_settlement'
            AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')`,
    args: [accountId],
  });
  return Number(res.rows[0]?.total ?? 0);
}

async function notifyManagers(accountId: string, sponsorUserId: string, title: string, message: string, receiptRef: string) {
  const managerIds = new Set<string>([sponsorUserId]);
  if (await hasTable("care_family_account_members")) {
    const res = await db.execute({
      sql: `SELECT user_id FROM care_family_account_members WHERE account_id = ? AND role = 'manager' AND status = 'active'`,
      args: [accountId],
    });
    for (const r of res.rows) managerIds.add(String(r.user_id));
  }
  for (const recipient of managerIds) {
    await db.execute({
      sql: `INSERT INTO care_notifications (id, recipient_user_id, channel, notification_type, title, message, discreet_ref, status)
            VALUES (?, ?, 'in_app', 'family_wallet_receipt', ?, ?, ?, 'sent')`,
      args: [newId("care"), recipient, title, message, receiptRef],
    });
  }
}

export function buildFamilyAccountsRoutes(): Hono {
  const router = new Hono();

  // 1. LIST ACCOUNTS (where user is sponsor, beneficiary, or active joint member)
  router.get("/", requireAuth, async (c) => {
    if (!(await hasTable("care_family_wallets"))) {
      return c.json({ accounts: [], wallets: [], ledger: [] });
    }
    const userId = getUserId(c);
    const v2 = await hasV2Tables();

    const wRes = v2
      ? await db.execute({
          sql: `SELECT DISTINCT w.*
                FROM care_family_wallets w
                LEFT JOIN care_family_account_members m
                  ON m.account_id = w.id AND m.user_id = ? AND m.status = 'active'
                WHERE w.sponsor_user_id = ? OR w.beneficiary_user_id = ? OR m.user_id IS NOT NULL
                ORDER BY w.created_at DESC`,
          args: [userId, userId, userId],
        })
      : await db.execute({
          sql: `SELECT * FROM care_family_wallets WHERE sponsor_user_id = ? OR beneficiary_user_id = ? ORDER BY created_at DESC`,
          args: [userId, userId],
        });

    const accounts = await Promise.all(
      wRes.rows.map(async (row) => {
        const accountId = String(row.id);
        const monthlyLimit = Number(row.monthly_limit_ugx ?? 500_000);
        const [spentThisMonth, access] = await Promise.all([
          getSpentThisMonth(accountId),
          getMemberAccess(accountId, userId),
        ]);

        let members: Record<string, unknown>[] = [];
        let activeLeeways: Record<string, unknown>[] = [];
        let withdrawalRequests: Record<string, unknown>[] = [];
        if (v2) {
          const [hasReqTable, hasPurposeCol] = await Promise.all([
            hasTable("care_family_account_withdrawal_requests"),
            hasColumn("care_family_account_leeway", "allow_purpose_account"),
          ]);
          const [mRes, lRes, rRes] = await Promise.all([
            db.execute({
              sql: `SELECT m.user_id, u.name, m.role, m.can_contribute, m.can_spend, m.created_at
                    FROM care_family_account_members m
                    LEFT JOIN users u ON u.id = m.user_id
                    WHERE m.account_id = ? AND m.status = 'active'
                    ORDER BY m.created_at ASC`,
              args: [accountId],
            }),
            db.execute({
              sql: `SELECT l.id, l.beneficiary_user_id, u.name AS beneficiary_name, l.granted_by_user_id,
                           l.max_amount_ugx, l.used_amount_ugx, l.allow_wallet_transfer, l.allow_momo_withdraw,
                           ${hasPurposeCol ? "l.allow_purpose_account" : "1 AS allow_purpose_account"},
                           l.reason, l.status, l.expires_at, l.created_at
                    FROM care_family_account_leeway l
                    LEFT JOIN users u ON u.id = l.beneficiary_user_id
                    WHERE l.account_id = ? AND l.status = 'active' AND l.expires_at > datetime('now')
                    ORDER BY l.created_at DESC`,
              args: [accountId],
            }),
            hasReqTable
              ? db.execute({
                  sql: `SELECT r.id, r.beneficiary_user_id, u.name AS beneficiary_name, r.requested_amount_ugx,
                               r.approved_amount_ugx, r.reason, r.status, r.decided_by_user_id, r.decision_note,
                               r.leeway_id, r.created_at, r.decided_at
                        FROM care_family_account_withdrawal_requests r
                        LEFT JOIN users u ON u.id = r.beneficiary_user_id
                        WHERE r.account_id = ?
                        ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.created_at DESC
                        LIMIT 20`,
                  args: [accountId],
                })
              : Promise.resolve({ rows: [] }),
          ]);
          members = mRes.rows as Record<string, unknown>[];
          activeLeeways = lRes.rows as Record<string, unknown>[];
          withdrawalRequests = rRes.rows as Record<string, unknown>[];
        }

        return {
          ...row,
          withdrawal_mode: access?.withdrawalMode ?? "approval_required",
          direct_withdraw_limit_ugx: access?.directWithdrawLimitUgx ?? null,
          spent_this_month_ugx: spentThisMonth,
          remaining_monthly_ugx: Math.max(0, monthlyLimit - spentThisMonth),
          my_role: access?.role ?? "beneficiary",
          can_contribute: access?.canContribute ?? false,
          can_spend: access?.canSpend ?? false,
          members,
          active_leeways: activeLeeways,
          withdrawal_requests: withdrawalRequests,
        };
      }),
    );

    const accountIds = accounts.map((a) => String((a as Record<string, unknown>).id));
    let ledger: Record<string, unknown>[] = [];
    if (accountIds.length > 0) {
      const placeholders = accountIds.map(() => "?").join(",");
      const lRes = await db.execute({
        sql: `SELECT id, wallet_id, wallet_id AS account_id, entry_type, amount_ugx, facility_id, facility_name, receipt_ref, created_at
              FROM care_family_wallet_ledger
              WHERE wallet_id IN (${placeholders})
              ORDER BY created_at DESC LIMIT 50`,
        args: accountIds,
      });
      ledger = lRes.rows as Record<string, unknown>[];
    }

    const purposeSettings = await getPurposeAccountSettings();
    return c.json({
      accounts,
      wallets: accounts,
      ledger,
      approvers_control_destination: purposeSettings.careFamilyApproversControlDestination,
      purpose_accounts_enabled: purposeSettings.enabled,
      allowed_withdrawal_modes: purposeSettings.careFamilyAllowedWithdrawalModes,
    });
  });

  // 2. CREATE JOINT CARE ACCOUNT (with per-account preset operating mode)
  router.post("/", requireAuth, async (c) => {
    if (!(await hasTable("care_family_wallets"))) {
      return c.json({ error: "Family Care Accounts require migration 0364." }, 503);
    }
    const [policy, purposeSettings] = await Promise.all([
      getCareFamilyAccountPolicy(),
      getPurposeAccountSettings(),
    ]);
    const parsed = z
      .object({
        beneficiary_label: z.string().trim().min(2).max(120),
        beneficiary_user_id: z.string().optional(),
        beneficiary_identifier: z.string().trim().optional(),
        dependant_id: z.string().optional(),
        monthly_limit_ugx: z.number().int().min(10_000).max(policy.maxMonthlyLimitUgx).optional(),
        withdrawal_mode: withdrawalModeSchema.default("approval_required"),
        direct_withdraw_limit_ugx: z.number().int().min(1_000).max(policy.maxMonthlyLimitUgx).nullable().optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);

    const body = parsed.data;
    if (!purposeSettings.careFamilyAllowedWithdrawalModes.includes(body.withdrawal_mode)) {
      return c.json({ error: "mode_not_allowed", message: `Preset "${body.withdrawal_mode}" is disabled by Admin.` }, 403);
    }

    const creatorId = getUserId(c);
    let beneficiaryUserId = body.beneficiary_user_id ?? null;
    if (!beneficiaryUserId && body.beneficiary_identifier) {
      const resolved = await resolveCustomerByIdentifier(body.beneficiary_identifier);
      if (!resolved) return c.json({ error: "beneficiary_not_found", message: "Could not find a Peebee user with that identifier." }, 404);
      beneficiaryUserId = resolved.id;
    }

    const id = newId("care");
    const monthlyLimit = body.monthly_limit_ugx ?? policy.defaultMonthlyLimitUgx;
    const hasPresetCols = await hasColumn("care_family_wallets", "withdrawal_mode");

    if (hasPresetCols) {
      await db.execute({
        sql: `INSERT INTO care_family_wallets (id, sponsor_user_id, beneficiary_label, beneficiary_user_id, dependant_id, balance_ugx, monthly_limit_ugx, withdrawal_mode, direct_withdraw_limit_ugx, status)
              VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, 'active')`,
        args: [
          id,
          creatorId,
          body.beneficiary_label,
          beneficiaryUserId,
          body.dependant_id ?? null,
          monthlyLimit,
          body.withdrawal_mode,
          body.direct_withdraw_limit_ugx ?? null,
        ],
      });
    } else {
      await db.execute({
        sql: `INSERT INTO care_family_wallets (id, sponsor_user_id, beneficiary_label, beneficiary_user_id, dependant_id, balance_ugx, monthly_limit_ugx, status)
              VALUES (?, ?, ?, ?, ?, 0, ?, 'active')`,
        args: [id, creatorId, body.beneficiary_label, beneficiaryUserId, body.dependant_id ?? null, monthlyLimit],
      });
    }

    if (await hasTable("care_family_account_members")) {
      await db.execute({
        sql: `INSERT OR IGNORE INTO care_family_account_members (account_id, user_id, role, can_contribute, can_spend, status, added_by)
              VALUES (?, ?, 'manager', 1, 1, 'active', ?)`,
        args: [id, creatorId, creatorId],
      });
      if (beneficiaryUserId && beneficiaryUserId !== creatorId) {
        await db.execute({
          sql: `INSERT OR IGNORE INTO care_family_account_members (account_id, user_id, role, can_contribute, can_spend, status, added_by)
                VALUES (?, ?, 'beneficiary', 0, 1, 'active', ?)`,
          args: [id, beneficiaryUserId, creatorId],
        });
      }
    }

    return c.json({
      id,
      balance_ugx: 0,
      monthly_limit_ugx: monthlyLimit,
      withdrawal_mode: hasPresetCols ? body.withdrawal_mode : "approval_required",
      direct_withdraw_limit_ugx: body.direct_withdraw_limit_ugx ?? null,
      status: "active",
    }, 201);
  });

  // 2b. UPDATE ACCOUNT PRESET OPERATING MODE & LIMITS (manager-only)
  router.patch("/:id/policy", requireAuth, async (c) => {
    const accountId = c.req.param("id") ?? "";
    const actorId = getUserId(c);
    const access = await getMemberAccess(accountId, actorId);
    if (!access || access.status !== "active" || access.role !== "manager") {
      return c.json({ error: "forbidden", message: "Only an active account manager can update account presets." }, 403);
    }

    const [policy, purposeSettings] = await Promise.all([
      getCareFamilyAccountPolicy(),
      getPurposeAccountSettings(),
    ]);
    const parsed = z
      .object({
        withdrawal_mode: withdrawalModeSchema.optional(),
        monthly_limit_ugx: z.number().int().min(10_000).max(policy.maxMonthlyLimitUgx).optional(),
        direct_withdraw_limit_ugx: z.number().int().min(1_000).max(policy.maxMonthlyLimitUgx).nullable().optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);

    const nextMode = parsed.data.withdrawal_mode ?? access.withdrawalMode;
    if (!purposeSettings.careFamilyAllowedWithdrawalModes.includes(nextMode)) {
      return c.json({ error: "mode_not_allowed", message: `Preset "${nextMode}" is disabled by Admin.` }, 403);
    }

    const nextMonthly = parsed.data.monthly_limit_ugx ?? access.monthlyLimitUgx;
    const nextDirectLimit =
      parsed.data.direct_withdraw_limit_ugx !== undefined
        ? parsed.data.direct_withdraw_limit_ugx
        : access.directWithdrawLimitUgx;

    const hasPresetCols = await hasColumn("care_family_wallets", "withdrawal_mode");
    if (hasPresetCols) {
      await db.execute({
        sql: `UPDATE care_family_wallets
              SET withdrawal_mode = ?, monthly_limit_ugx = ?, direct_withdraw_limit_ugx = ?, updated_at = datetime('now')
              WHERE id = ?`,
        args: [nextMode, nextMonthly, nextDirectLimit, accountId],
      });
    } else {
      await db.execute({
        sql: `UPDATE care_family_wallets SET monthly_limit_ugx = ?, updated_at = datetime('now') WHERE id = ?`,
        args: [nextMonthly, accountId],
      });
    }

    return c.json({
      ok: true,
      id: accountId,
      withdrawal_mode: hasPresetCols ? nextMode : "approval_required",
      monthly_limit_ugx: nextMonthly,
      direct_withdraw_limit_ugx: nextDirectLimit,
    });
  });

  // 3. ADD OR UPDATE JOINT ACCOUNT MEMBER (manager, contributor, or beneficiary/spender)
  router.post("/:id/members", requireAuth, async (c) => {
    if (!(await hasTable("care_family_account_members"))) {
      return c.json({ error: "migration_pending", message: "Apply migration 0367_care_family_accounts_v2.sql first." }, 503);
    }
    const accountId = c.req.param("id") ?? "";
    const actorId = getUserId(c);
    const access = await getMemberAccess(accountId, actorId);
    if (!access || access.status !== "active" || access.role !== "manager") {
      return c.json({ error: "forbidden", message: "Only an active account manager can manage members." }, 403);
    }

    const parsed = z
      .object({
        user_id: z.string().trim().min(1).optional(),
        identifier: z.string().trim().min(2).optional(),
        role: z.enum(["manager", "contributor", "beneficiary"]),
        can_contribute: z.boolean().optional(),
        can_spend: z.boolean().optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success || (!parsed.data.user_id && !parsed.data.identifier)) {
      return c.json({ error: "invalid", message: "Provide a user_id or phone/email/username identifier and role." }, 400);
    }

    let targetUserId = parsed.data.user_id ?? "";
    let targetName = "";
    if (!targetUserId && parsed.data.identifier) {
      const resolved = await resolveCustomerByIdentifier(parsed.data.identifier);
      if (!resolved) {
        return c.json({ error: "user_not_found", message: "No Peebee user matched that identifier." }, 404);
      }
      targetUserId = resolved.id;
      targetName = resolved.name;
    }

    const policy = await getCareFamilyAccountPolicy();
    const countRes = await db.execute({
      sql: `SELECT COUNT(*) AS n FROM care_family_account_members WHERE account_id = ? AND status = 'active'`,
      args: [accountId],
    });
    if (Number(countRes.rows[0]?.n ?? 0) >= policy.maxMembersPerAccount) {
      return c.json({ error: "member_limit_reached", message: `Maximum ${policy.maxMembersPerAccount} members per account.` }, 409);
    }

    const role = parsed.data.role;
    const canContribute = parsed.data.can_contribute ?? (role === "manager" || role === "contributor");
    const canSpend = parsed.data.can_spend ?? (role === "manager" || role === "beneficiary");

    await db.execute({
      sql: `INSERT INTO care_family_account_members (account_id, user_id, role, can_contribute, can_spend, status, added_by)
            VALUES (?, ?, ?, ?, ?, 'active', ?)
            ON CONFLICT(account_id, user_id) DO UPDATE SET
              role = excluded.role,
              can_contribute = excluded.can_contribute,
              can_spend = excluded.can_spend,
              status = 'active',
              updated_at = datetime('now')`,
      args: [accountId, targetUserId, role, canContribute ? 1 : 0, canSpend ? 1 : 0, actorId],
    });

    return c.json({
      ok: true,
      account_id: accountId,
      user_id: targetUserId,
      name: targetName || undefined,
      role,
      can_contribute: canContribute,
      can_spend: canSpend,
    }, 201);
  });

  // 4. REMOVE MEMBER
  router.delete("/:id/members/:userId", requireAuth, async (c) => {
    if (!(await hasTable("care_family_account_members"))) {
      return c.json({ error: "migration_pending" }, 503);
    }
    const accountId = c.req.param("id") ?? "";
    const targetUserId = c.req.param("userId") ?? "";
    const actorId = getUserId(c);
    const access = await getMemberAccess(accountId, actorId);
    if (!access || access.role !== "manager") {
      return c.json({ error: "forbidden", message: "Only an account manager can remove members." }, 403);
    }
    if (targetUserId === access.sponsorUserId) {
      return c.json({ error: "cannot_remove_owner", message: "The primary account creator cannot be removed." }, 400);
    }
    await db.execute({
      sql: `UPDATE care_family_account_members SET status = 'removed', updated_at = datetime('now') WHERE account_id = ? AND user_id = ?`,
      args: [accountId, targetUserId],
    });
    return c.json({ ok: true });
  });

  // 5. CONTRIBUTE / TOP UP (supports multiple contributors + real money via wallet / mobile_money / card)
  const handleContribution = async (c: Context) => {
    const accountId = c.req.param("id") ?? "";
    const userId = getUserId(c);
    const parsed = z
      .object({
        amount_ugx: z.number().int().min(1000),
        funding_source: z.enum(["wallet", "mobile_money", "card", "sandbox_simulated"]).optional(),
        msisdn: z.string().trim().min(9).max(20).optional(),
        return_url: z.string().url().optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);

    const access = await getMemberAccess(accountId, userId);
    if (!access || access.status !== "active" || !access.canContribute) {
      return c.json({ error: "forbidden", message: "You are not authorized to contribute to this Care Account." }, 403);
    }

    const [env, policy] = await Promise.all([getPlatformEnvironment(), getCareFamilyAccountPolicy()]);
    const { amount_ugx, msisdn, return_url } = parsed.data;
    const requestedSource = parsed.data.funding_source;

    // Determine effective funding source: in live mode, ALWAYS require real money.
    const source: "wallet" | "mobile_money" | "card" | "sandbox_simulated" =
      requestedSource ?? (env === "sandbox" && policy.allowSandboxSimulatedTopup ? "sandbox_simulated" : "wallet");

    if (source === "sandbox_simulated" && (env === "live" && policy.requireRealFundingInLive || !policy.allowSandboxSimulatedTopup)) {
      return c.json(
        { error: "real_funding_required", message: "Live Care Account contributions must be funded from your Peebee wallet, mobile money, or card." },
        400,
      );
    }

    const receiptRef = makeRef("CARE-TOPUP");
    const v2 = await hasV2Tables();

    if (source === "wallet") {
      const remaining = await debitWallet(userId, amount_ugx, {
        type: "transfer_out",
        environment: env,
        note: `Care Account contribution (${access.beneficiaryLabel})`,
        actorId: userId,
        idempotencyKey: receiptRef,
      });
      if (remaining === null) {
        return c.json({ error: "insufficient_wallet_balance", message: "Insufficient balance in your Peebee wallet." }, 400);
      }
    } else if (source === "mobile_money" || source === "card") {
      if (source === "mobile_money" && !msisdn) {
        return c.json({ error: "msisdn_required", message: "Provide an MTN or Airtel phone number for mobile money funding." }, 400);
      }
      try {
        const pay = await initiateCollection({
          referenceId: receiptRef,
          msisdn,
          amount: amount_ugx,
          narrative: `Peebee Care Account: ${access.beneficiaryLabel}`,
          method: source,
          returnUrl: return_url,
          forceMock: env === "sandbox",
        });
        if (pay.redirectUrl) {
          if (v2) {
            await db.execute({
              sql: `INSERT INTO care_family_account_funding (id, account_id, contributor_user_id, amount_ugx, funding_source, payment_ref, status)
                    VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
              args: [newId("care"), accountId, userId, amount_ugx, source, pay.providerRef ?? receiptRef],
            });
          }
          return c.json({
            id: accountId,
            status: "pending",
            receipt_ref: receiptRef,
            payment_ref: pay.providerRef ?? receiptRef,
            redirect_url: pay.redirectUrl,
          }, 202);
        }
      } catch (err) {
        return c.json(paymentProviderErrorResponse(err, "Could not initiate payment for this contribution."), paymentProviderHttpStatus(err));
      }
    }

    const contributorRow = (
      await db.execute({ sql: "SELECT name FROM users WHERE id = ?", args: [userId] })
    ).rows[0];
    const contributorLabel = contributorRow?.name ? `Contribution · ${String(contributorRow.name)}` : "Account Contribution";

    await executeBatch([
      {
        sql: `UPDATE care_family_wallets SET balance_ugx = balance_ugx + ?, updated_at = datetime('now') WHERE id = ? AND status = 'active'`,
        args: [amount_ugx, accountId],
      },
      requireChangedRow,
      {
        sql: `INSERT INTO care_family_wallet_ledger (id, wallet_id, entry_type, amount_ugx, facility_name, receipt_ref)
              VALUES (?, ?, 'topup', ?, ?, ?)`,
        args: [newId("care"), accountId, amount_ugx, contributorLabel, receiptRef],
      },
    ]);

    if (v2) {
      await executeBatch([
        {
          sql: `INSERT INTO care_family_account_funding (id, account_id, contributor_user_id, amount_ugx, funding_source, payment_ref, status, settled_at)
                VALUES (?, ?, ?, ?, ?, ?, 'succeeded', datetime('now'))`,
          args: [newId("care"), accountId, userId, amount_ugx, source, receiptRef],
        },
        {
          sql: `INSERT INTO care_family_account_movements (id, account_id, actor_user_id, movement_type, amount_ugx, counterparty_label, receipt_ref)
                VALUES (?, ?, ?, 'contribution', ?, ?, ?)`,
          args: [newId("care"), accountId, userId, amount_ugx, contributorLabel, receiptRef],
        },
      ]);
    }

    return c.json({
      id: accountId,
      receipt_ref: receiptRef,
      funding_source: source,
      balance_ugx: access.balanceUgx + amount_ugx,
    });
  };

  router.post("/:id/contribute", requireAuth, handleContribution);
  router.post("/:id/topup", requireAuth, handleContribution);

  // 6. SETTLE AT VERIFIED MEDICAL FACILITY / PHARMACY (ENFORCES MONTHLY LIMIT!)
  router.post("/:id/settle", requireAuth, async (c) => {
    const accountId = c.req.param("id") ?? "";
    const userId = getUserId(c);
    const parsed = z
      .object({
        facility_id: z.string().min(1),
        amount_ugx: z.number().int().min(1000),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);

    const { facility_id, amount_ugx } = parsed.data;
    const facRes = await db.execute({
      sql: `SELECT id, name FROM care_facilities WHERE id = ? AND verification_status = 'verified'`,
      args: [facility_id],
    });
    if (!facRes.rows.length) {
      return c.json({ error: "Verified medical facility or pharmacy not found." }, 404);
    }

    const access = await getMemberAccess(accountId, userId);
    if (!access || access.status !== "active" || !access.canSpend) {
      return c.json({ error: "Authorized Care Account not found." }, 403);
    }

    // ENFORCE MONTHLY LIMIT
    const spentThisMonth = await getSpentThisMonth(accountId);
    if (spentThisMonth + amount_ugx > access.monthlyLimitUgx) {
      const remainingMonthly = Math.max(0, access.monthlyLimitUgx - spentThisMonth);
      return c.json(
        {
          error: "monthly_limit_exceeded",
          message: `This payment exceeds the monthly Care Account limit of UGX ${access.monthlyLimitUgx.toLocaleString()} (remaining this month: UGX ${remainingMonthly.toLocaleString()}).`,
          monthly_limit_ugx: access.monthlyLimitUgx,
          spent_this_month_ugx: spentThisMonth,
          remaining_monthly_ugx: remainingMonthly,
        },
        400,
      );
    }

    if (access.balanceUgx < amount_ugx) {
      return c.json({ error: "Insufficient Care Account balance." }, 400);
    }

    const receiptRef = makeRef("CARE-PAY");
    const facilityName = String(facRes.rows[0].name);

    try {
      await executeBatch([
        {
          sql: `UPDATE care_family_wallets SET balance_ugx = balance_ugx - ?, updated_at = datetime('now')
                WHERE id = ? AND status = 'active' AND balance_ugx >= ?`,
          args: [amount_ugx, accountId, amount_ugx],
        },
        requireChangedRow,
        {
          sql: `INSERT INTO care_family_wallet_ledger (id, wallet_id, entry_type, amount_ugx, facility_id, facility_name, receipt_ref)
                VALUES (?, ?, 'facility_settlement', ?, ?, ?, ?)`,
          args: [newId("care"), accountId, amount_ugx, facility_id, facilityName, receiptRef],
        },
      ]);
    } catch {
      return c.json({ error: "Insufficient Care Account balance." }, 400);
    }

    if (await hasTable("care_family_account_movements")) {
      await db.execute({
        sql: `INSERT INTO care_family_account_movements (id, account_id, actor_user_id, movement_type, amount_ugx, counterparty_label, facility_id, receipt_ref)
              VALUES (?, ?, ?, 'facility_settlement', ?, ?, ?, ?)`,
        args: [newId("care"), accountId, userId, amount_ugx, facilityName, facility_id, receiptRef],
      });
    }

    // Financial-only receipt to all account managers — NEVER exposes clinical info
    await notifyManagers(
      accountId,
      access.sponsorUserId,
      "Family Care Account payment receipt",
      `UGX ${amount_ugx.toLocaleString()} paid to verified facility ${facilityName}. Receipt: ${receiptRef}.`,
      receiptRef,
    );

    return c.json({
      id: accountId,
      receipt_ref: receiptRef,
      facility_name: facilityName,
      remaining_balance_ugx: access.balanceUgx - amount_ugx,
      spent_this_month_ugx: spentThisMonth + amount_ugx,
      remaining_monthly_ugx: Math.max(0, access.monthlyLimitUgx - (spentThisMonth + amount_ugx)),
    });
  });

  // 7. GRANT MANAGER-APPROVED BENEFICIARY LEEWAY (transfer to wallet / withdraw to MoMo or Airtel)
  router.post("/:id/leeway", requireAuth, async (c) => {
    if (!(await hasTable("care_family_account_leeway"))) {
      return c.json({ error: "migration_pending", message: "Apply migration 0367_care_family_accounts_v2.sql first." }, 503);
    }
    const policy = await getCareFamilyAccountPolicy();
    if (!policy.allowBeneficiaryLeeway) {
      return c.json({ error: "disabled", message: "Beneficiary leeway transfers are currently disabled by Peebee." }, 403);
    }
    const accountId = c.req.param("id") ?? "";
    const managerId = getUserId(c);
    const access = await getMemberAccess(accountId, managerId);
    if (!access || access.status !== "active" || access.role !== "manager") {
      return c.json({ error: "forbidden", message: "Only an account manager can grant beneficiary leeway." }, 403);
    }

    const parsed = z
      .object({
        beneficiary_user_id: z.string().trim().min(1),
        max_amount_ugx: z.number().int().min(1000).max(policy.maxLeewayAmountUgx),
        allow_wallet_transfer: z.boolean().optional(),
        allow_momo_withdraw: z.boolean().optional(),
        allow_purpose_account: z.boolean().optional(),
        expires_in_hours: z.number().int().min(1).max(720).optional(),
        reason: z.string().trim().max(240).default(""),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: "invalid", message: "Specify beneficiary and approved amount." }, 400);
    }

    const { beneficiary_user_id, max_amount_ugx, reason } = parsed.data;
    const beneficiaryAccess = await getMemberAccess(accountId, beneficiary_user_id);
    if (!beneficiaryAccess) {
      return c.json({ error: "not_a_member", message: "Target user must be a member or beneficiary of this Care Account." }, 400);
    }

    const purposeSettings = await getPurposeAccountSettings();
    const approverControls = purposeSettings.careFamilyApproversControlDestination;
    const allowWallet = approverControls ? (parsed.data.allow_wallet_transfer ?? true) : true;
    const allowMomo = approverControls ? (parsed.data.allow_momo_withdraw ?? true) : true;
    const allowPurpose = approverControls ? (parsed.data.allow_purpose_account ?? true) : true;
    if (!allowWallet && !allowMomo && !allowPurpose) {
      return c.json({ error: "destination_required", message: "Allow at least one destination (Wallet, Mobile Money, or Purpose Account)." }, 400);
    }

    const hours = parsed.data.expires_in_hours ?? policy.defaultLeewayExpiryHours;
    const expiresAt = new Date(Date.now() + hours * 3600_000).toISOString().replace("T", " ").slice(0, 19);
    const leewayId = newId("care");
    const hasPurposeCol = await hasColumn("care_family_account_leeway", "allow_purpose_account");

    if (hasPurposeCol) {
      await db.execute({
        sql: `INSERT INTO care_family_account_leeway (
                id, account_id, beneficiary_user_id, granted_by_user_id,
                max_amount_ugx, used_amount_ugx, allow_wallet_transfer, allow_momo_withdraw, allow_purpose_account,
                reason, status, expires_at
              ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 'active', ?)`,
        args: [
          leewayId, accountId, beneficiary_user_id, managerId, max_amount_ugx,
          allowWallet ? 1 : 0, allowMomo ? 1 : 0, allowPurpose ? 1 : 0,
          reason, expiresAt,
        ],
      });
    } else {
      await db.execute({
        sql: `INSERT INTO care_family_account_leeway (
                id, account_id, beneficiary_user_id, granted_by_user_id,
                max_amount_ugx, used_amount_ugx, allow_wallet_transfer, allow_momo_withdraw,
                reason, status, expires_at
              ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, 'active', ?)`,
        args: [
          leewayId, accountId, beneficiary_user_id, managerId, max_amount_ugx,
          allowWallet ? 1 : 0, allowMomo ? 1 : 0,
          reason, expiresAt,
        ],
      });
    }

    return c.json({
      id: leewayId,
      account_id: accountId,
      beneficiary_user_id,
      max_amount_ugx,
      allow_wallet_transfer: allowWallet,
      allow_momo_withdraw: allowMomo,
      allow_purpose_account: allowPurpose,
      expires_at: expiresAt,
      status: "active",
    }, 201);
  });

  // 7b. BENEFICIARY REQUESTS A WITHDRAWAL (managers approve amount; beneficiary chooses destination)
  router.post("/:id/withdrawal-requests", requireAuth, async (c) => {
    if (!(await hasTable("care_family_account_withdrawal_requests"))) {
      return c.json({ error: "migration_pending", message: "Apply migration 0369_care_family_account_requests.sql first." }, 503);
    }
    const policy = await getCareFamilyAccountPolicy();
    if (!policy.allowBeneficiaryLeeway) {
      return c.json({ error: "disabled", message: "Beneficiary withdrawal requests are currently disabled by Peebee." }, 403);
    }
    const accountId = c.req.param("id") ?? "";
    const userId = getUserId(c);
    const access = await getMemberAccess(accountId, userId);
    if (!access || access.status !== "active") {
      return c.json({ error: "forbidden", message: "Active Care Account not found." }, 403);
    }
    if (access.withdrawalMode === "medical_only") {
      return c.json({ error: "withdrawals_disabled", message: "This Care Account is preset to Medical Facilities Only." }, 403);
    }
    if (access.withdrawalMode === "free_withdraw" || access.withdrawalMode === "purpose_account_only") {
      return c.json({
        error: "no_request_needed",
        message: "This Care Account allows direct withdrawals without manager approval. Release funds directly.",
      }, 400);
    }

    const parsed = z
      .object({
        requested_amount_ugx: z.number().int().min(1000).max(policy.maxLeewayAmountUgx),
        reason: z.string().trim().max(240).default(""),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: "invalid", issues: parsed.error.issues }, 400);
    }

    const { requested_amount_ugx, reason } = parsed.data;
    if (requested_amount_ugx > access.balanceUgx) {
      return c.json({ error: "insufficient_balance", message: "Requested amount exceeds the Care Account balance." }, 400);
    }

    const reqId = newId("care");
    const reqRef = makeRef("CARE-REQ");
    await db.execute({
      sql: `INSERT INTO care_family_account_withdrawal_requests (
              id, account_id, beneficiary_user_id, requested_amount_ugx, reason, status
            ) VALUES (?, ?, ?, ?, ?, 'pending')`,
      args: [reqId, accountId, userId, requested_amount_ugx, reason],
    });

    const userRow = (await db.execute({ sql: "SELECT name FROM users WHERE id = ?", args: [userId] })).rows[0];
    const requesterName = userRow?.name ? String(userRow.name) : "Beneficiary";
    await notifyManagers(
      accountId,
      access.sponsorUserId,
      "Family Care Account withdrawal request",
      `${requesterName} requested approval to withdraw UGX ${requested_amount_ugx.toLocaleString()} from ${access.beneficiaryLabel}.`,
      reqRef,
    );

    return c.json({
      id: reqId,
      account_id: accountId,
      beneficiary_user_id: userId,
      requested_amount_ugx,
      reason,
      status: "pending",
    }, 201);
  });

  // 7c. MANAGER APPROVES OR DECLINES A BENEFICIARY WITHDRAWAL REQUEST
  router.post("/:id/withdrawal-requests/:requestId/decide", requireAuth, async (c) => {
    if (!(await hasTable("care_family_account_withdrawal_requests")) || !(await hasTable("care_family_account_leeway"))) {
      return c.json({ error: "migration_pending", message: "Apply migrations 0367 and 0369 first." }, 503);
    }
    const accountId = c.req.param("id") ?? "";
    const requestId = c.req.param("requestId") ?? "";
    const managerId = getUserId(c);
    const access = await getMemberAccess(accountId, managerId);
    if (!access || access.status !== "active" || access.role !== "manager") {
      return c.json({ error: "forbidden", message: "Only an account manager can approve or decline withdrawal requests." }, 403);
    }

    const policy = await getCareFamilyAccountPolicy();
    const parsed = z
      .object({
        action: z.enum(["approve", "decline"]),
        approved_amount_ugx: z.number().int().min(1000).max(policy.maxLeewayAmountUgx).optional(),
        allow_wallet_transfer: z.boolean().optional(),
        allow_momo_withdraw: z.boolean().optional(),
        allow_purpose_account: z.boolean().optional(),
        expires_in_hours: z.number().int().min(1).max(720).optional(),
        note: z.string().trim().max(240).default(""),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);

    const reqRes = await db.execute({
      sql: `SELECT * FROM care_family_account_withdrawal_requests WHERE id = ? AND account_id = ? AND status = 'pending'`,
      args: [requestId, accountId],
    });
    const reqRow = reqRes.rows[0];
    if (!reqRow) {
      return c.json({ error: "not_found", message: "Pending withdrawal request not found." }, 404);
    }

    const beneficiaryUserId = String(reqRow.beneficiary_user_id);
    const { action, note } = parsed.data;

    if (action === "decline") {
      await db.execute({
        sql: `UPDATE care_family_account_withdrawal_requests
              SET status = 'declined', decided_by_user_id = ?, decision_note = ?, decided_at = datetime('now')
              WHERE id = ? AND status = 'pending'`,
        args: [managerId, note, requestId],
      });
      await db.execute({
        sql: `INSERT INTO care_notifications (id, recipient_user_id, channel, notification_type, title, message, discreet_ref, status)
              VALUES (?, ?, 'in_app', 'family_wallet_receipt', 'Care Account withdrawal declined', ?, ?, 'sent')`,
        args: [
          newId("care"),
          beneficiaryUserId,
          `Your request for UGX ${Number(reqRow.requested_amount_ugx).toLocaleString()} from ${access.beneficiaryLabel} was declined.${note ? ` Note: ${note}` : ""}`,
          makeRef("CARE-DEC"),
        ],
      });
      return c.json({ ok: true, id: requestId, status: "declined" });
    }

    const purposeSettings = await getPurposeAccountSettings();
    const approverControls = purposeSettings.careFamilyApproversControlDestination;
    const allowWallet = approverControls ? (parsed.data.allow_wallet_transfer ?? true) : true;
    const allowMomo = approverControls ? (parsed.data.allow_momo_withdraw ?? true) : true;
    const allowPurpose = approverControls ? (parsed.data.allow_purpose_account ?? true) : true;
    if (!allowWallet && !allowMomo && !allowPurpose) {
      return c.json({ error: "destination_required", message: "Allow at least one destination (Wallet, Mobile Money, or Purpose Account)." }, 400);
    }

    const approvedAmount = parsed.data.approved_amount_ugx ?? Number(reqRow.requested_amount_ugx);
    const hours = parsed.data.expires_in_hours ?? policy.defaultLeewayExpiryHours;
    const expiresAt = new Date(Date.now() + hours * 3600_000).toISOString().replace("T", " ").slice(0, 19);
    const leewayId = newId("care");
    const hasPurposeCol = await hasColumn("care_family_account_leeway", "allow_purpose_account");

    await executeBatch([
      hasPurposeCol
        ? {
            sql: `INSERT INTO care_family_account_leeway (
                    id, account_id, beneficiary_user_id, granted_by_user_id,
                    max_amount_ugx, used_amount_ugx, allow_wallet_transfer, allow_momo_withdraw, allow_purpose_account,
                    reason, status, expires_at
                  ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 'active', ?)`,
            args: [
              leewayId, accountId, beneficiaryUserId, managerId, approvedAmount,
              allowWallet ? 1 : 0, allowMomo ? 1 : 0, allowPurpose ? 1 : 0,
              String(reqRow.reason ?? ""), expiresAt,
            ],
          }
        : {
            sql: `INSERT INTO care_family_account_leeway (
                    id, account_id, beneficiary_user_id, granted_by_user_id,
                    max_amount_ugx, used_amount_ugx, allow_wallet_transfer, allow_momo_withdraw,
                    reason, status, expires_at
                  ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, 'active', ?)`,
            args: [
              leewayId, accountId, beneficiaryUserId, managerId, approvedAmount,
              allowWallet ? 1 : 0, allowMomo ? 1 : 0,
              String(reqRow.reason ?? ""), expiresAt,
            ],
          },
      {
        sql: `UPDATE care_family_account_withdrawal_requests
              SET status = 'approved', approved_amount_ugx = ?, decided_by_user_id = ?, decision_note = ?, leeway_id = ?, decided_at = datetime('now')
              WHERE id = ? AND status = 'pending'`,
        args: [approvedAmount, managerId, note, leewayId, requestId],
      },
      requireChangedRow,
    ]);

    await db.execute({
      sql: `INSERT INTO care_notifications (id, recipient_user_id, channel, notification_type, title, message, discreet_ref, status)
            VALUES (?, ?, 'in_app', 'family_wallet_receipt', 'Care Account withdrawal approved', ?, ?, 'sent')`,
      args: [
        newId("care"),
        beneficiaryUserId,
        `Approved up to UGX ${approvedAmount.toLocaleString()} from ${access.beneficiaryLabel}.`,
        makeRef("CARE-APR"),
      ],
    });

    return c.json({
      ok: true,
      id: requestId,
      status: "approved",
      approved_amount_ugx: approvedAmount,
      allow_wallet_transfer: allowWallet,
      allow_momo_withdraw: allowMomo,
      allow_purpose_account: allowPurpose,
      leeway_id: leewayId,
      expires_at: expiresAt,
    });
  });

  // 8. REVOKE LEEWAY
  router.post("/:id/leeway/:leewayId/revoke", requireAuth, async (c) => {
    if (!(await hasTable("care_family_account_leeway"))) return c.json({ error: "migration_pending" }, 503);
    const accountId = c.req.param("id") ?? "";
    const leewayId = c.req.param("leewayId") ?? "";
    const access = await getMemberAccess(accountId, getUserId(c));
    if (!access || access.role !== "manager") {
      return c.json({ error: "forbidden", message: "Only an account manager can revoke leeway." }, 403);
    }
    await db.execute({
      sql: `UPDATE care_family_account_leeway SET status = 'revoked', updated_at = datetime('now')
            WHERE id = ? AND account_id = ? AND status = 'active'`,
      args: [leewayId, accountId],
    });
    return c.json({ ok: true });
  });

  // 9. BENEFICIARY RELEASE FUNDS (direct under free_withdraw/purpose_account_only presets, or via manager-approved leeway)
  router.post("/:id/release", requireAuth, async (c) => {
    if (!(await hasV2Tables())) {
      return c.json({ error: "migration_pending", message: "Apply migration 0367_care_family_accounts_v2.sql first." }, 503);
    }
    const accountId = c.req.param("id") ?? "";
    const userId = getUserId(c);
    const parsed = z
      .object({
        leeway_id: z.string().trim().min(1).optional(),
        destination: z.enum(["wallet", "mtn_momo", "airtel_money", "purpose_account"]),
        amount_ugx: z.number().int().min(1000),
        msisdn: z.string().trim().min(9).max(20).optional(),
        purpose_account_id: z.string().trim().min(1).optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);

    const { leeway_id, destination, amount_ugx, msisdn, purpose_account_id } = parsed.data;
    if ((destination === "mtn_momo" || destination === "airtel_money") && !msisdn) {
      return c.json({ error: "msisdn_required", message: "Provide an MTN or Airtel phone number for mobile money withdrawal." }, 400);
    }

    const access = await getMemberAccess(accountId, userId);
    if (!access || access.status !== "active") {
      return c.json({ error: "forbidden", message: "Active Care Account not found." }, 403);
    }

    if (access.withdrawalMode === "medical_only") {
      return c.json({ error: "withdrawals_disabled", message: "This Care Account is preset to Medical Facilities Only." }, 403);
    }

    const purposeSettings = await getPurposeAccountSettings();
    if (destination === "purpose_account" && !purposeSettings.enabled) {
      return c.json({ error: "purpose_accounts_disabled", message: "Purpose Accounts are currently disabled by Admin." }, 403);
    }

    const isDirectPreset = access.withdrawalMode === "free_withdraw" || access.withdrawalMode === "purpose_account_only";
    if (access.withdrawalMode === "purpose_account_only" && destination !== "purpose_account") {
      return c.json({
        error: "destination_not_allowed",
        message: "This Care Account is preset to Purpose Account Only (no direct cash or Mobile Money withdrawals).",
      }, 403);
    }

    let lw: Record<string, unknown> | null = null;
    let maxAmt = 0;
    let usedAmt = 0;
    let nextUsed = 0;
    let nextLeewayStatus = "active";

    if (isDirectPreset && !leeway_id) {
      const directCap = access.directWithdrawLimitUgx ?? access.monthlyLimitUgx;
      if (amount_ugx > directCap) {
        return c.json({
          error: "direct_limit_exceeded",
          message: `Direct withdrawal limit is UGX ${directCap.toLocaleString()} for this Care Account.`,
        }, 400);
      }
    } else {
      if (!leeway_id) {
        return c.json({ error: "leeway_required", message: "Manager approval is required for withdrawals on this Care Account." }, 403);
      }
      const lwRes = await db.execute({
        sql: `SELECT * FROM care_family_account_leeway
              WHERE id = ? AND account_id = ? AND beneficiary_user_id = ? AND status = 'active' AND expires_at > datetime('now')`,
        args: [leeway_id, accountId, userId],
      });
      lw = (lwRes.rows[0] as Record<string, unknown> | undefined) ?? null;
      if (!lw) {
        return c.json({ error: "leeway_not_approved", message: "No active manager approval found for this transfer or withdrawal." }, 403);
      }
      if (purposeSettings.careFamilyApproversControlDestination) {
        if (destination === "wallet" && Number(lw.allow_wallet_transfer ?? 1) !== 1) {
          return c.json({ error: "destination_not_allowed", message: "Approvers did not allow Peebee Wallet transfers on this approval." }, 403);
        }
        if ((destination === "mtn_momo" || destination === "airtel_money") && Number(lw.allow_momo_withdraw ?? 1) !== 1) {
          return c.json({ error: "destination_not_allowed", message: "Approvers did not allow Mobile Money withdrawals on this approval." }, 403);
        }
        if (destination === "purpose_account" && Number(lw.allow_purpose_account ?? 1) !== 1) {
          return c.json({ error: "destination_not_allowed", message: "Approvers did not allow Purpose Account transfers on this approval." }, 403);
        }
      }
      maxAmt = Number(lw.max_amount_ugx);
      usedAmt = Number(lw.used_amount_ugx);
      if (usedAmt + amount_ugx > maxAmt) {
        return c.json(
          { error: "leeway_limit_exceeded", message: `Approved leeway remaining is UGX ${(maxAmt - usedAmt).toLocaleString()}.` },
          400,
        );
      }
      nextUsed = usedAmt + amount_ugx;
      nextLeewayStatus = nextUsed >= maxAmt ? "used" : "active";
    }

    if (access.balanceUgx < amount_ugx) {
      return c.json({ error: "insufficient_balance", message: "Insufficient Care Account balance." }, 400);
    }

    const receiptRef = makeRef("CARE-REL");
    const env = await getPlatformEnvironment();

    // Atomically reserve funds on Care Account (& consume leeway if used)
    try {
      const reserveBatch: Array<{ sql: string; args?: unknown[] }> = [
        {
          sql: `UPDATE care_family_wallets SET balance_ugx = balance_ugx - ?, updated_at = datetime('now')
                WHERE id = ? AND status = 'active' AND balance_ugx >= ?`,
          args: [amount_ugx, accountId, amount_ugx],
        },
        requireChangedRow,
      ];
      if (lw && leeway_id) {
        reserveBatch.push(
          {
            sql: `UPDATE care_family_account_leeway
                  SET used_amount_ugx = used_amount_ugx + ?, status = ?, updated_at = datetime('now')
                  WHERE id = ? AND status = 'active' AND (used_amount_ugx + ?) <= max_amount_ugx`,
            args: [amount_ugx, nextLeewayStatus, leeway_id, amount_ugx],
          },
          requireChangedRow,
        );
      }
      await executeBatch(reserveBatch);
    } catch {
      return c.json({ error: "release_conflict", message: "Could not reserve funds. Check balance and limits." }, 409);
    }

    let payoutRef: string | null = null;
    let purposeAccountResult: { purposeAccountId: string; purposeAccountName: string; created: boolean } | null = null;
    try {
      if (destination === "wallet") {
        await creditWallet(userId, amount_ugx, {
          type: "transfer_in",
          environment: env,
          note: `Transfer from Care Account (${access.beneficiaryLabel})`,
          actorId: userId,
          idempotencyKey: receiptRef,
        });
      } else if (destination === "purpose_account") {
        const mgrRes = await db.execute({
          sql: `SELECT user_id FROM care_family_account_members WHERE account_id = ? AND role = 'manager' AND status = 'active'`,
          args: [accountId],
        });
        const managerIds = Array.from(new Set([access.sponsorUserId, ...mgrRes.rows.map((r) => String(r.user_id))]));
        purposeAccountResult = await creditPurposeAccountFromCareRelease({
          beneficiaryUserId: userId,
          actorUserId: userId,
          sourceFamilyAccountId: accountId,
          sourceAccountLabel: access.beneficiaryLabel,
          managerUserIds: managerIds,
          amountUgx: amount_ugx,
          receiptRef,
          purposeAccountId: purpose_account_id,
        });
      } else {
        const res = await initiateDisbursement({
          referenceId: receiptRef,
          msisdn,
          amount: amount_ugx,
          narrative: `Peebee Care Account payout (${access.beneficiaryLabel})`,
          forceMock: env === "sandbox",
        });
        payoutRef = res.providerRef ?? receiptRef;
      }
    } catch (err) {
      const rollbackBatch: Array<{ sql: string; args?: unknown[] }> = [
        {
          sql: `UPDATE care_family_wallets SET balance_ugx = balance_ugx + ?, updated_at = datetime('now') WHERE id = ?`,
          args: [amount_ugx, accountId],
        },
      ];
      if (lw && leeway_id) {
        rollbackBatch.push({
          sql: `UPDATE care_family_account_leeway SET used_amount_ugx = used_amount_ugx - ?, status = 'active', updated_at = datetime('now') WHERE id = ?`,
          args: [amount_ugx, leeway_id],
        });
      }
      await executeBatch(rollbackBatch);
      return c.json(paymentProviderErrorResponse(err, "Could not complete release."), paymentProviderHttpStatus(err));
    }

    const label =
      destination === "wallet"
        ? "Beneficiary Wallet Transfer"
        : destination === "purpose_account"
          ? `Purpose Account Transfer (${purposeAccountResult?.purposeAccountName ?? "Purpose Account"})`
          : destination === "mtn_momo"
            ? "Beneficiary MTN MoMo Withdrawal"
            : "Beneficiary Airtel Money Withdrawal";

    await executeBatch([
      {
        sql: `INSERT INTO care_family_account_movements (id, account_id, actor_user_id, movement_type, amount_ugx, counterparty_label, leeway_id, receipt_ref)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          newId("care"),
          accountId,
          userId,
          destination === "wallet" || destination === "purpose_account" ? "beneficiary_wallet_transfer" : "beneficiary_momo_withdrawal",
          amount_ugx,
          label,
          leeway_id ?? null,
          receiptRef,
        ],
      },
      {
        sql: `INSERT INTO care_family_wallet_ledger (id, wallet_id, entry_type, amount_ugx, facility_name, receipt_ref)
              VALUES (?, ?, 'refund', ?, ?, ?)`,
        args: [newId("care"), accountId, amount_ugx, label, receiptRef],
      },
    ]);

    await notifyManagers(
      accountId,
      access.sponsorUserId,
      "Family Care Account release",
      `UGX ${amount_ugx.toLocaleString()} released via ${label}. Receipt: ${receiptRef}.`,
      receiptRef,
    );

    return c.json({
      id: accountId,
      receipt_ref: receiptRef,
      payout_ref: payoutRef,
      destination,
      amount_ugx,
      withdrawal_mode: access.withdrawalMode,
      purpose_account_id: purposeAccountResult?.purposeAccountId ?? null,
      purpose_account_name: purposeAccountResult?.purposeAccountName ?? null,
      remaining_balance_ugx: access.balanceUgx - amount_ugx,
      remaining_leeway_ugx: lw ? Math.max(0, maxAmt - nextUsed) : null,
    });
  });

  return router;
}
