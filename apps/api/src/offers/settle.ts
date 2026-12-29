/**
 * What happens to offers, the discount wallet and incentives when a ride is settled. One entry point, called from the
 * settle handler, that never throws: a problem here is logged and must never stop a rider being paid.
 */
import { commissionWaivePercent, discountCompensation } from "@peebee/shared";
import { db } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import type { PlatformEnvironment } from "../lib/settings.js";
import { getDiscountWalletConfig, getIncentiveConfig, getOffersConfig } from "./config.js";
import { hasTable } from "../lib/schema.js";
import { accrueDiscount, offsetCommission, type WalletHolder } from "./discount-wallet.js";
import { awardsForSettledRide, riderFacts } from "./incentives.js";
import { grantCredit } from "./credit.js";
import { offersAvailable, serviceOfOrder } from "./service.js";

type Row = Record<string, unknown>;

export type SettleOutcome = {
  /** Commission the rider is excused (holiday plus discount-wallet offset): add this to what they keep. */
  commissionRelief: number;
  /** Paid into the discount wallet for this ride. */
  compensation: number;
  notes: string[];
};

const NOTHING: SettleOutcome = { commissionRelief: 0, compensation: 0, notes: [] };

/**
 * `commission` is what Peebee takes from this ride from the rider's side (UGX). The returned `commissionRelief` is how much
 * of it the rider is excused. The caller decides where that money goes, because each payout path differs.
 */
export async function settleOffersForOrder(order: Row, commission: number): Promise<SettleOutcome> {
  try {
    if (!order.rider_id) return NOTHING;
    const now = new Date();
    const riderId = String(order.rider_id);
    const env: PlatformEnvironment = order.environment === "sandbox" ? "sandbox" : "live";
    const orderId = String(order.id);
    const meta = await serviceOfOrder(order);
    const holder: WalletHolder = meta.vehicle === "car" ? "driver" : "rider";
    const out: SettleOutcome = { commissionRelief: 0, compensation: 0, notes: [] };

    // 1. Customer offers on this ride: compensate the rider, return cashback to the customer.
    if (await offersAvailable()) {
      const held = await db.execute({ sql: "SELECT * FROM offer_redemptions WHERE order_id = ? AND status IN ('pending', 'applied')", args: [orderId] });
      const rows = held.rows as Row[];
      if (rows.length > 0) {
        const cfg = await getDiscountWalletConfig();
        const fullFare = Math.max(...rows.map((r) => Number(r.full_fare)), 0);
        const platformDiscount = rows.filter((r) => r.funder !== "rider").reduce((s, r) => s + Number(r.discount), 0);
        const riderFunded = rows.some((r) => r.funder === "rider") && platformDiscount === 0;
        const compensation = discountCompensation(cfg, {
          vehicle: meta.vehicle, fullFare, paid: Math.max(0, fullFare - platformDiscount), minimumFare: meta.minimumFare, funder: riderFunded ? "rider" : "platform",
        });
        if (compensation > 0) {
          out.compensation = await accrueDiscount({ holder, id: riderId, amount: compensation, env, orderId });
          if (out.compensation > 0) out.notes.push(`${out.compensation.toLocaleString("en-UG")} added to the rider discount wallet`);
        }
        for (const r of rows) {
          const share = compensation > 0 && platformDiscount > 0 && r.funder !== "rider" ? Math.floor((compensation * Number(r.discount)) / platformDiscount) : 0;
          await db.execute({ sql: "UPDATE offer_redemptions SET status = 'settled', rider_compensation = ?, updated_at = datetime('now') WHERE id = ?", args: [share, String(r.id)] });
          if (Number(r.cashback) > 0) {
            await grantCredit({ userId: String(r.user_id), amount: Number(r.cashback), kind: "cashback", env, orderId, note: "Ride cashback" });
          }
        }
      }
    }

    // 2. Commission: the new-rider holiday first, then the discount wallet settles what is left.
    if (commission > 0) {
      const incentives = await getIncentiveConfig();
      const facts = await riderFacts(riderId, env, now, incentives.tzOffsetMinutes);
      const waive = commissionWaivePercent(incentives, facts, now);
      const holiday = Math.floor((commission * waive) / 100);
      const offset = await offsetCommission({ holder, id: riderId, commission: commission - holiday, env, orderId });
      out.commissionRelief = holiday + offset;
      if (holiday > 0) out.notes.push(`commission holiday waived ${holiday.toLocaleString("en-UG")}`);
      if (offset > 0) out.notes.push(`discount wallet settled ${offset.toLocaleString("en-UG")} of commission`);
    }

    return out;
  } catch (err) {
    console.error("Offer settlement failed; the ride is settled without it", err);
    return NOTHING;
  }
}

/**
 * Runs once the order is marked settled, so ride counts include it: incentives this ride earns, and the reward for the
 * customer who invited this one. Never throws.
 */
export async function afterRideSettled(order: Row): Promise<void> {
  try {
    const now = new Date();
    if (order.rider_id) {
      const meta = await serviceOfOrder(order);
      await awardsForSettledRide(order, meta.vehicle, meta.vehicle === "car" ? "driver" : "rider", now);
    }
    await rewardReferrer(order);
  } catch (err) {
    console.error("Post-settlement incentives failed; the ride is settled without them", err);
  }
}

async function rewardReferrer(order: Row): Promise<void> {
  if (inPractice() || !(await hasTable("customer_offer_profiles")) || !(await hasTable("invite_reward_holds"))) return;
  const cfg=await getOffersConfig(),r=cfg.referral;
  if(!cfg.enabled||!r.rewardsEnabled||!r.monthlyBudgetUgx||!r.monthlyReferrerCapUgx||!r.pointValueUgx||!r.referrerCreditUgx)return;
  const env:PlatformEnvironment=order.environment==="sandbox"?"sandbox":"live";
  const signup=(await db.execute({sql:"SELECT invite_signup_points FROM customer_offer_profiles WHERE user_id=? AND invite_signup_environment=?",args:[String(order.customer_id),env]})).rows[0];
  const points=Math.floor(r.referrerCreditUgx/r.pointValueUgx)+Number(signup?.invite_signup_points??0);
  const amount=points*r.pointValueUgx;
  if(points<=0)return;
  // One durable pending entitlement per new invitee, released only by the maturity sweep.
  await db.execute({
    sql:`INSERT OR IGNORE INTO invite_reward_holds(invitee_id,referrer_id,order_id,environment,points,point_value_ugx,amount_ugx,release_after,expires_days)
     SELECT p.user_id,p.referred_by,o.id,o.environment,?,?,?,datetime('now',?),?
      FROM customer_offer_profiles p JOIN users u ON u.id=p.user_id JOIN users ref ON ref.id=p.referred_by
      JOIN orders o ON o.id=? AND o.customer_id=p.user_id AND o.environment=?
     WHERE p.user_id=? AND p.referred_by<>p.user_id AND p.referral_rewarded_at IS NULL
       AND o.stage='Settle' AND u.status='active' AND ref.status='active'
       AND (u.email_verified_at IS NOT NULL OR u.phone_verified_at IS NOT NULL)
       AND (ref.email_verified_at IS NOT NULL OR ref.phone_verified_at IS NOT NULL)
       AND datetime(u.created_at)>=datetime('now','-30 days')
       AND NOT EXISTS(SELECT 1 FROM invite_reward_holds h WHERE h.referrer_id=p.referred_by AND h.environment=o.environment AND h.reversed_spent_ugx>0)
       AND (SELECT COALESCE(SUM(amount),0) FROM payments WHERE order_id=o.id AND type='collection' AND status='successful')>=?
       AND NOT EXISTS(SELECT 1 FROM payments WHERE order_id=o.id AND type='refund' AND status IN ('pending','successful'))
       AND (SELECT COALESCE(SUM(amount_ugx),0) FROM invite_reward_holds WHERE environment=o.environment AND created_at>=datetime('now','+3 hours','start of month','-3 hours') AND state<>'void')+?<=?
       AND (SELECT COALESCE(SUM(amount_ugx),0) FROM invite_reward_holds WHERE referrer_id=p.referred_by AND environment=o.environment AND created_at>=datetime('now','+3 hours','start of month','-3 hours') AND state<>'void')+?<=?`,
    args:[points,r.pointValueUgx,amount,'+'+r.holdDays+' days',r.expiryDays,String(order.id),env,String(order.customer_id),r.minimumQualifyingUgx,amount,r.monthlyBudgetUgx,amount,r.monthlyReferrerCapUgx],
  });
}
