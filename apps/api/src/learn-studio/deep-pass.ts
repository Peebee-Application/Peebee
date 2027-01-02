import { Hono } from "hono";
import {activeVerifiedPlayPass,playPassReserved,playPassRoutes} from "./play-pass.js";
import { z } from "zod";
import { executeBatch, requireChangedRow } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { getOptions } from "../lib/option-settings.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getPlatformEnvironment, getRawSetting } from "../lib/settings.js";
import { primaryWalletMovementStatements } from "../wallet/service.js";
import { LearnStudioError, oneRow } from "./service.js";

const keys = ["learn_studio_deep_paid_enabled", "learn_studio_deep_web_checkout_enabled", "learn_studio_deep_price_ugx", "learn_studio_deep_duration_days", "learn_studio_deep_paid_generations_per_day", "learn_studio_deep_paid_global_per_day"];
const receiptProof = `EXISTS (SELECT 1 FROM wallet_ledger w WHERE w.user_id=p.user_id
  AND w.idempotency_key=p.ledger_key AND w.environment='live' AND w.type='order_payment'
  AND w.amount=-p.amount_ugx AND w.wallet_id IS NULL)`;

const VALID_PRO_CTA_ICONS = new Set(["sparkles", "lock_open", "trophy", "rocket"]);
export type LearnProCtaIcon = "sparkles" | "lock_open" | "trophy" | "rocket";

export async function getLearnProCtaConfig(): Promise<{ label: string; icon: LearnProCtaIcon }> {
  const [rawLabel, rawIcon] = await Promise.all([
    getRawSetting("learn_pro_cta_label").catch(() => null),
    getRawSetting("learn_pro_cta_icon").catch(() => null),
  ]);
  const label = (rawLabel ?? "").trim().slice(0, 28) || "Dive deeper";
  const icon = (VALID_PRO_CTA_ICONS.has(rawIcon ?? "") ? rawIcon : "sparkles") as LearnProCtaIcon;
  return { label, icon };
}

export async function getDeepPassSettings() {
  const o = await getOptions(keys);
  return {
    enabled: !!o.learn_studio_deep_paid_enabled,
    webEnabled: !!o.learn_studio_deep_web_checkout_enabled,
    priceUgx: Number(o.learn_studio_deep_price_ugx),
    durationDays: Number(o.learn_studio_deep_duration_days),
    dailyLimit: Number(o.learn_studio_deep_paid_generations_per_day),
    globalLimit: Number(o.learn_studio_deep_paid_global_per_day),
  };
}
async function receiptReady() {
  return await hasTable("learn_deep_pass_receipts") && await hasColumn("wallet_ledger", "idempotency_key") && await hasColumn("wallet_ledger", "wallet_id");
}
function receipt(r: Record<string, unknown>) {
  return { id: String(r.id), amountUgx: Number(r.amount_ugx), durationDays: Number(r.duration_days), startsAt: String(r.starts_at), expiresAt: String(r.expires_at), status: String(r.status) };
}
export async function activeDeepPass(userId: string) {
  if (!(await receiptReady()) || await getPlatformEnvironment() !== "live") return null;
  const r = await oneRow(`SELECT p.* FROM learn_deep_pass_receipts p WHERE p.user_id=? AND p.status='active'
    AND datetime(p.starts_at)<=datetime('now') AND datetime(p.expires_at)>datetime('now') AND ${receiptProof}
    ORDER BY p.expires_at DESC LIMIT 1`, [userId]);
  return r ? {...receipt(r),source:"wallet" as const} : await activeVerifiedPlayPass(userId);
}
async function byRequest(userId: string, requestKey: string) {
  const r = await oneRow(`SELECT p.* FROM learn_deep_pass_receipts p WHERE p.user_id=? AND p.request_key=? AND ${receiptProof} LIMIT 1`, [userId, requestKey]);
  return r ? receipt(r) : null;
}
const purchaseSchema = z.object({
  requestKey: z.string().min(16).max(100).regex(/^[a-zA-Z0-9_-]+$/),
  expectedPriceUgx: z.number().int().positive(),
  expectedDurationDays: z.number().int().positive(),
  confirm: z.literal(true)
}).strict();

// This checkout is only for the independent web storefront; the Play-distributed
// app must not link to it or display its purchase controls. Origin is not an
// authentication mechanism. Actual funds move only via authenticated wallet
// debit, independently checked by the existing wallet service. Both switches
// AND the deployment readiness gate must be approved before launch.
function webChannel(origin: string | undefined) {
  return process.env.LEARN_DEEP_WEB_CHECKOUT_READY === "true" && origin === "https://learn.peebee.online";
}

export const deepPassRoutes = new Hono();
deepPassRoutes.route("/",playPassRoutes);
deepPassRoutes.get("/deep-pass", async c => {
  const user = c.get("user");
  const [settings, ready, pass, env, proCta] = await Promise.all([getDeepPassSettings(), receiptReady(), activeDeepPass(user.sub), getPlatformEnvironment(), getLearnProCtaConfig()]);
  c.header("Cache-Control", "private, no-store");
  return c.json({
    activePass: env === "live" && !user.practice ? pass : null,
    generationEnabled: env === "live" && !user.practice && settings.enabled && settings.dailyLimit > 0 && settings.globalLimit > 0 && !!pass,
    webCheckoutAvailable: !user.practice && env === "live" && ready && settings.enabled && settings.webEnabled && settings.priceUgx > 0 && settings.dailyLimit > 0 && settings.globalLimit > 0 && webChannel(c.req.header("Origin")),
    priceUgx: settings.priceUgx, durationDays: settings.durationDays, autoRenews: false,
    proCta,
  });
});
deepPassRoutes.post("/deep-pass/purchase", async c => {
  const user = c.get("user");
  const input = purchaseSchema.safeParse(await c.req.json().catch(() => null));
  if (!input.success) throw new LearnStudioError(400, "invalid_deep_pass_confirmation", "Confirm the current price and duration explicitly.");
  if (user.practice || await getPlatformEnvironment() !== "live" || !webChannel(c.req.header("Origin")) || !(await receiptReady()))
    throw new LearnStudioError(403, "deep_checkout_unavailable", "Deep Learn wallet checkout is not available here.");
  const body = input.data;
  const existing = await byRequest(user.sub, body.requestKey);
  if (existing) {
    if (existing.amountUgx !== body.expectedPriceUgx || existing.durationDays !== body.expectedDurationDays)
      throw new LearnStudioError(409, "receipt_conflict", "This request already refers to a different purchase.");
    return c.json({ receipt: existing, replay: true, autoRenews: false });
  }
  const cfg = await getDeepPassSettings();
  if (!cfg.enabled || !cfg.webEnabled || cfg.priceUgx <= 0 || cfg.dailyLimit <= 0 || cfg.globalLimit <= 0)
    throw new LearnStudioError(403, "deep_checkout_unavailable", "Deep Learn purchases are not enabled.");
  if (body.expectedPriceUgx !== cfg.priceUgx || body.expectedDurationDays !== cfg.durationDays)
    throw new LearnStudioError(409, "deep_quote_changed", "The price or duration changed. Review the new terms before paying.");
  if (await activeDeepPass(user.sub)||await playPassReserved(user.sub)) throw new LearnStudioError(409, "deep_pass_active", "You already have an active or reserved Deep Learn pass. No additional payment was taken.");
  const id = newId("ldp");
  const ledgerKey = "learn-deep:" + id;
  const debit = await primaryWalletMovementStatements({userId:user.sub,amount:cfg.priceUgx,environment:"live",type:"order_payment",note:"Peebee Deep Learn fixed-term pass",idempotencyKey:ledgerKey});
  if (!debit) throw new LearnStudioError(409, "wallet_not_active", "Activate your Peebee personal wallet before purchasing.");
  const playTable=await hasTable("learn_play_deep_pass_receipts");
  try {
    await executeBatch([
      // Reserve one active pass in the same transaction, before money moves.
      {sql: `INSERT INTO learn_deep_pass_receipts (id,user_id,request_key,ledger_key,amount_ugx,duration_days,expires_at)
        SELECT ?,?,?,?,?,?,datetime('now',?) WHERE NOT EXISTS (
          SELECT 1 FROM learn_deep_pass_receipts WHERE user_id=? AND status='active' AND datetime(expires_at)>datetime('now')
        ) ${playTable?"AND NOT EXISTS(SELECT 1 FROM learn_play_deep_pass_receipts WHERE user_id=? AND status IN ('active','pending_consumption') AND datetime(expires_at)>datetime('now'))":""}`, args:[id,user.sub,body.requestKey,ledgerKey,cfg.priceUgx,cfg.durationDays,`+${cfg.durationDays} days`,user.sub,...(playTable?[user.sub]:[])]},
      requireChangedRow,
      ...debit,
    ]);
  } catch (err) {
    const replay = await byRequest(user.sub,body.requestKey);
    if(replay && replay.amountUgx === body.expectedPriceUgx && replay.durationDays === body.expectedDurationDays) return c.json({receipt:replay,replay:true,autoRenews:false});
    if(await activeDeepPass(user.sub)||await playPassReserved(user.sub)) throw new LearnStudioError(409,"deep_pass_active","You already have an active or reserved Deep Learn pass.");
    const account = await oneRow("SELECT wallet_balance,primary_wallet_frozen_at FROM users WHERE id=?",[user.sub]);
    if(account?.primary_wallet_frozen_at || Number(account?.wallet_balance ?? 0) < cfg.priceUgx)
      throw new LearnStudioError(402,"wallet_payment_unavailable","Your wallet is frozen or has insufficient available funds. No payment was taken.");
    throw err;
  }
  const confirmed = await byRequest(user.sub,body.requestKey);
  if (!confirmed) throw new LearnStudioError(503,"receipt_confirmation_pending","Payment confirmation is pending. Retry the same request; do not start another purchase.");
  return c.json({ receipt: confirmed, replay: false, autoRenews: false }, 201);
});
