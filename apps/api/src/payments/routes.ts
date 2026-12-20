import { providerReturnUrl } from "../providers/scope.js";
import { settleTopupByReference } from "../wallet/topup-settle.js";
import { settleCustomerWithdrawalByReference } from "../wallet/customer-withdrawals.js";
import { Hono, type Context } from "hono";
import { db } from "../db/client.js";
import { requireAuth } from "../auth/middleware.js";
import { verifyWebhookSignature } from "./flutterwave/wire.js";
import { reconcileMerchantSettlement, reconcilePayment } from "./reconciliation.js";
import { isDirectCardReady } from "./flutterwave/wire.js";
import { getPaymentAdapter, paymentMethodOptions, paymentProviderErrorResponse, paymentProviderHttpStatus } from "./service.js";
import { cardContinueSchema } from "./card.js";
import { consume } from "../lib/ratelimit.js";
import { appBaseUrl } from "../verify/service.js";

export const paymentRoutes = new Hono();

type Row = Record<string, unknown>;

/**
 * Poll a payment's status against the mobile money provider (mock or live
 * Yo! Payments). Sandbox/mock testing has no public webhook target, so the
 * client polls this instead of relying solely on /payments/yo/callback.
 */
paymentRoutes.get("/payments/:id/refresh", requireAuth, async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const res = await db.execute({ sql: "SELECT * FROM payments WHERE id = ?", args: [id] });
  const payment = res.rows[0] as Row | undefined;
  if (!payment) return c.json({ error: "not_found" }, 404);

  const orderRes = await db.execute({ sql: "SELECT * FROM orders WHERE id = ?", args: [payment.order_id as string] });
  const order = orderRes.rows[0] as Row | undefined;
  if (!order) return c.json({ error: "order_not_found" }, 404);
  if (order.customer_id !== user.sub && order.rider_id !== user.sub && user.role !== "admin") {
    return c.json({ error: "forbidden" }, 403);
  }

  if (payment.status !== "pending") {
    return c.json({ payment });
  }

  try {
    await reconcilePayment(id, user.sub);
    const updated = await db.execute({ sql: "SELECT * FROM payments WHERE id = ?", args: [id] });
    return c.json({ payment: updated.rows[0] });
  } catch (err) {
    console.error("Payment status check failed:", err);
    return c.json(
      { error: "payment_status_check_failed", message: "Couldn't check the payment status just now. Please try again." },
      502,
    );
  }
});

/**
 * Real Yo! Payments webhook target (requires YO_CALLBACK_URL to be a public
 * HTTPS endpoint).
 *
 * Two rules here, and both matter:
 *
 * 1. **The caller has to prove it's Yo!.** The callback URL you register
 *    with them carries a secret (`?token=…`, or an `X-Peebee-Callback-Token`
 *    header), and anything without it is refused. Without this the endpoint
 *    is an open door for anyone who wants to move payments around or just
 *    flood the logs.
 *
 * 2. **The body is a hint, never the truth.** Even a correctly
 *    authenticated payload only tells us *which* transaction changed — the
 *    new status is then read back from Yo!'s own API. So a forged or
 *    replayed callback can at worst make us re-check a payment we already
 *    know about, which is harmless.
 */
function callbackAuthorized(c: Context): boolean {
  const expected = process.env.YO_CALLBACK_SECRET;
  // Refuse rather than wave everything through when unconfigured — an
  // endpoint that moves money shouldn't be open because a var is missing.
  if (!expected) return false;
  const provided = c.req.header("x-peebee-callback-token") ?? c.req.query("token") ?? "";
  if (provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < provided.length; i += 1) diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

async function reconcileSettlementCallback(provider: "yo" | "flutterwave", reference: string): Promise<boolean> {
  const operation = await db.execute({
    sql: `SELECT business_id FROM provider_operations
          WHERE provider = ? AND business_type = 'merchant_settlement'
            AND (provider_ref = ? OR business_id = ?)
          ORDER BY created_at DESC LIMIT 1`,
    args: [provider, reference, reference],
  });
  const settlementId = (operation.rows[0] as Row | undefined)?.business_id;
  if (!settlementId) return false;
  await reconcileMerchantSettlement(String(settlementId));
  return true;
}

paymentRoutes.post("/payments/yo/callback", async (c) => {
  if (!callbackAuthorized(c)) {
    console.warn("Rejected unauthenticated Yo! callback from", c.req.header("cf-connecting-ip") ?? "unknown");
    return c.json({ error: "unauthorized" }, 401);
  }

  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const reference = String(
    body.TransactionReference ?? body.transaction_reference ?? body.ExternalReference ?? body.external_reference ?? "",
  ).trim();
  if (!reference) return c.json({ received: true, matched: false });

  const res = await db.execute({
    sql: "SELECT * FROM payments WHERE provider_ref = ? OR id = ? LIMIT 1",
    args: [reference, reference],
  });
  const payment = res.rows[0] as Row | undefined;
  if (!payment) {
    try {
      const externalReference = String(body.ExternalReference ?? body.external_reference ?? "").trim();
      for (const candidate of new Set([reference, externalReference].filter(Boolean))) {
        if (await settleTopupByReference(candidate, "yo")) return c.json({ received: true, matched: true });
        const withdrawal = await settleCustomerWithdrawalByReference(candidate, "yo");
        if (withdrawal.matched) return c.json({ received: true, ...withdrawal });
      }
      return c.json({ received: true, matched: await reconcileSettlementCallback("yo", reference) });
    } catch (err) {
      console.error("Yo! settlement callback status check failed:", err);
      return c.json({ received: true, matched: true, changed: false });
    }
  }
  // A "failed" payment is re-checked too: it may be a timed-out one whose customer approved late.
  if (payment.status !== "pending" && payment.status !== "failed") return c.json({ received: true, matched: true, changed: false });

  try {
    const before = String(payment.status);
    const status = await reconcilePayment(String(payment.id), "yo-callback");
    return c.json({ received: true, matched: true, changed: before !== status });
  } catch (err) {
    console.error("Yo! callback status check failed:", err);
    return c.json({ received: true, matched: true, changed: false });
  }
});

/**
 * Real Flutterwave webhook target (`https://api.peebee.online/v1/payments/flutterwave/callback`
 * registered in the Flutterwave dashboard, not a request param). Same two
 * rules as the Yo! callback above: the `verif-hash` header has to match
 * the configured secret, and the body only tells us *which* transaction to
 * re-check — the status itself is always read back from Flutterwave's own
 * verify endpoint, never trusted from the webhook payload directly.
 */
paymentRoutes.post("/payments/flutterwave/callback", async (c) => {
  if (!(await verifyWebhookSignature(c.req.header("verif-hash")))) {
    console.warn("Rejected unauthenticated Flutterwave callback from", c.req.header("cf-connecting-ip") ?? "unknown");
    return c.json({ error: "unauthorized" }, 401);
  }

  const body = (await c.req.json().catch(() => ({}))) as { data?: { tx_ref?: string } };
  const reference = (body.data?.tx_ref ?? "").trim();
  if (!reference) return c.json({ received: true, matched: false });

  const res = await db.execute({
    sql: "SELECT * FROM payments WHERE provider_ref = ? OR id = ? LIMIT 1",
    args: [reference, reference],
  });
  const payment = res.rows[0] as Row | undefined;
  if (!payment) {
    try {
      // A wallet top-up (customer or rider) or customer withdrawal is settled here as well, so it finishes even if the customer never returns to the app.
      if (await settleTopupByReference(reference, "flutterwave")) return c.json({ received: true, matched: true });
      const withdrawal = await settleCustomerWithdrawalByReference(reference, "flutterwave");
      if (withdrawal.matched) return c.json({ received: true, ...withdrawal });
      return c.json({ received: true, matched: await reconcileSettlementCallback("flutterwave", reference) });
    } catch (err) {
      console.error("Flutterwave settlement callback status check failed:", err);
      return c.json({ received: true, matched: true, changed: false });
    }
  }
  // A "failed" payment is re-checked too: it may be a timed-out one whose customer approved late.
  if (payment.status !== "pending" && payment.status !== "failed") return c.json({ received: true, matched: true, changed: false });

  try {
    const before = String(payment.status);
    const status = await reconcilePayment(String(payment.id), "flutterwave-callback");
    return c.json({ received: true, matched: true, changed: before !== status });
  } catch (err) {
    console.error("Flutterwave callback status check failed:", err);
    return c.json({ received: true, matched: true, changed: false });
  }
});

/** Which payment methods the screen should offer, and whether card entry is
 * Peebee's own form (`direct`) or Flutterwave's hosted page. Read live. */
paymentRoutes.get("/payments/options", requireAuth, async (c) => c.json(await paymentMethodOptions()));

/**
 * Next step of a direct card payment that asked for more after the first
 * charge: the PIN or billing address (the card is sent again, since the
 * charge is re-submitted whole), or the one-time code. `:id` is the payment
 * (order funding) or wallet top-up the charge belongs to; only its owner may
 * continue it. Card data is used for this one request and never stored.
 */
paymentRoutes.post("/payments/:id/card/continue", requireAuth, async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  c.header("Cache-Control", "no-store");
  const rawBody = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const parsed = cardContinueSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: "invalid_card", message: parsed.error.issues[0]?.message ?? "Check the card details and try again." }, 400);
  }

  // Both tables are keyed by the same reference Flutterwave knows as tx_ref.
  const paymentRow = (await db.execute({
    sql: `SELECT p.id, p.order_id, p.provider, p.status, p.amount, p.currency, p.created_at, o.customer_id AS owner_id
          FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.id = ?`,
    args: [id],
  })).rows[0] as Row | undefined;
  const topupRow = paymentRow ? undefined : (await db.execute({
    sql: "SELECT id, provider, status, amount, 'UGX' AS currency, created_at, user_id AS owner_id FROM wallet_topups WHERE id = ?",
    args: [id],
  })).rows[0] as Row | undefined;
  const record = paymentRow ?? topupRow;
  if (!record || record.owner_id !== user.sub) return c.json({ error: "not_found" }, 404);
  if (record.status !== "pending") return c.json({ status: record.status });

  const adapter = getPaymentAdapter(String(record.provider));
  // A simulated payment has no real card step to continue.
  if (!adapter || String(record.provider).endsWith("_mock")) return c.json({ status: "pending" });

  // The admin switched Peebee's card form off mid-payment: this one can't be finished here.
  if (!(await isDirectCardReady())) {
    return c.json({ error: "card_direct_unavailable", message: "Card payments in the app are unavailable right now. Please start the payment again." }, 409);
  }

  const limit = await consume(`card:${user.sub}`, 12, 600);
  if (!limit.allowed) {
    return c.json({ error: "too_many_attempts", message: "Too many card attempts. Please wait a few minutes and try again." }, 429);
  }

  try {
    let result;
    if ("otp" in parsed.data) {
      if (!adapter.submitCardOtp) return c.json({ error: "unsupported", message: "This payment can't take a one-time code." }, 400);
      result = await adapter.submitCardOtp({
        flowRef: parsed.data.flowRef,
        otp: parsed.data.otp,
        referenceId: id,
        createdAt: String(record.created_at),
      });
    } else {
      const profile = (await db.execute({ sql: "SELECT name, email FROM users WHERE id = ?", args: [user.sub] })).rows[0] as Row | undefined;
      // Where the bank's 3-D Secure page sends the customer back: this app only.
      const base = appBaseUrl("customer");
      const requested = typeof rawBody.returnUrl === "string" ? rawBody.returnUrl : "";
      const providerBase = providerReturnUrl("/", "");
      const returnUrl = requested.startsWith(`${base}/`) || (providerBase !== "" && requested.startsWith(providerBase))
        ? requested
        : paymentRow ? `${base}/orders/${String(paymentRow.order_id)}/pay?payment_return=1` : providerReturnUrl(`/wallet?topup_return=${id}`, `${base}/wallet?topup_return=${id}`);
      result = await adapter.depositFunds({
        referenceId: id,
        returnUrl,
        amount: Number(record.amount),
        currency: String(record.currency ?? "UGX"),
        name: profile?.name ? String(profile.name) : user.name,
        email: profile?.email ? String(profile.email) : undefined,
        narrative: "Peebee card payment",
        method: "card",
        card: parsed.data.card,
        cardAuthorization: parsed.data.authorization,
      });
    }
    return c.json({ status: "pending", redirectUrl: result.redirectUrl ?? null, nextAction: result.nextAction ?? null });
  } catch (err) {
    console.error("Direct card continuation failed", { id, provider: record.provider, error: err instanceof Error ? err.message : String(err) });
    return c.json(
      paymentProviderErrorResponse(err, "Couldn't process that card just now. Please try again."),
      paymentProviderHttpStatus(err),
    );
  }
});
