import {stayGate} from "../spaces/config.js";
import { Hono } from "hono";
import { z } from "zod";
import { isStayCheckoutId, type StayCheckoutTarget, type StayListingInput, type StayQuote } from "@peebee/shared";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { hasTable } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { newId } from "../lib/ids.js";
import { dateString, timeString } from "../lib/validation.js";
import { stayPayout, stayQuote } from "./engine.js";
import { getStaySettings } from "./settings.js";

export const staySelectionSchema = z.object({
  mode: z.enum(["hourly", "nightly"]), arrival: dateString, departure: dateString,
  time: timeString.optional(), hours: z.number().int().min(1).max(24).optional(),
  guests: z.number().int().min(1).max(50), extras: z.array(z.number().int().min(0).max(11)).max(12),
});

const reserveSchema = z.object({
  requestKey: z.string().uuid(),
  acceptedAmountUgx: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  selection: staySelectionSchema,
});
type CheckoutRow = {
  id: string; listing_id: string; listing_title: string; request_json: string; quote_json: string;
  currency: "UGX"; hold_until_ms: number; interval_status: "held" | "released";
};
type ListedStay = { id: string; owner_id: string; data_json: string };
const fromJoin = `FROM stay_checkout_intents b JOIN stay_intervals i ON i.id = b.id
                  WHERE b.environment = 'sandbox' AND b.guest_id = ?`;

async function enabled() {
  // Real booking model tested only in the isolated sandbox: no live payment or Practice paths.
  return !inPractice() && (await getPlatformEnvironment()) === "sandbox" && (await getStaySettings()).sandboxCheckoutEnabled &&
    await hasTable("stay_checkout_intents");
}

async function byKey(guest: string, key: string): Promise<CheckoutRow | undefined> {
  const rows = await db.execute({
    sql: `SELECT b.*, i.hold_until_ms, i.status AS interval_status ${fromJoin} AND b.request_key = ?`, args: [guest, key],
  });
  return rows.rows[0] as unknown as CheckoutRow | undefined;
}

async function byId(guest: string, id: string): Promise<CheckoutRow | undefined> {
  const rows = await db.execute({
    sql: `SELECT b.*, i.hold_until_ms, i.status AS interval_status ${fromJoin} AND b.id = ?`, args: [guest, id],
  });
  return rows.rows[0] as unknown as CheckoutRow | undefined;
}

function view(row: CheckoutRow): StayCheckoutTarget {
  return {
    kind: "stay", id: row.id, title: row.listing_title, currency: row.currency, quote: JSON.parse(row.quote_json) as StayQuote,
    holdUntil: row.hold_until_ms, status: row.interval_status === "released" ? "released" : row.hold_until_ms > Date.now() ? "held" : "expired",
    paymentAvailable: false,
  };
}

export const stayCheckoutRoutes = new Hono();

stayCheckoutRoutes.get("/checkout-capabilities", async c => c.json({ checkoutReviewEnabled: await enabled() }));

stayCheckoutRoutes.post("/listings/:id/checkout", requireAuth, requireRole("customer"), async c => {
  if (!(await enabled())) return c.json({ error: "stay_checkout_unavailable", message: "Stay checkout is not open." }, 503);
  const parsed = reserveSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_stay_checkout", message: "Check the stay details and price." }, 400);
  const guest = c.get("user").sub;
  const listingId = c.req.param("id")!;
  const { requestKey, acceptedAmountUgx, selection } = parsed.data;
  const request = JSON.stringify({ listingId, acceptedAmountUgx, selection });
  const previous = await byKey(guest, requestKey);
  if (previous) {
    if (previous.request_json !== request) return c.json({ error: "stay_checkout_request_conflict", message: "Start a new checkout for changed stay details." }, 409);
    return c.json({ checkout: view(previous) });
  }

  const listing = (await db.execute({
    sql: "SELECT id, owner_id, data_json FROM stay_listings WHERE id = ? AND environment = 'sandbox' AND status = 'published'" + await stayGate(),
    args: [listingId],
  })).rows[0] as unknown as ListedStay | undefined;
  if (!listing) return c.json({ error: "stay_not_found", message: "That stay is not available." }, 404);
  if (listing.owner_id === guest) return c.json({ error: "stay_own_listing", message: "You cannot book your own stay." }, 409);
  const data = JSON.parse(listing.data_json) as StayListingInput;
  const now = Date.now();
  const quote = stayQuote(data, selection, now);
  if (!quote) return c.json({ error: "invalid_stay", message: "Choose a valid stay window and eligible extras." }, 400);
  if (quote.totalUgx !== acceptedAmountUgx) return c.json({ error: "stay_price_changed", message: "The price changed. Check the latest quote before continuing." }, 409);

  const { hostFeeBps, checkoutHoldMinutes } = await getStaySettings();
  const { feeUgx } = stayPayout(quote.totalUgx, hostFeeBps);
  const id = newId("staybk");
  const holdUntil = Math.min(now + checkoutHoldMinutes * 60_000, quote.startsAt);
  try {
    await executeBatch([
      {
        // One open hold per guest, no stale listing revisions; the interval trigger arbitrates competing guests.
        sql: `INSERT INTO stay_intervals (id, listing_id, start_ms, end_ms, blocked_until_ms, status, hold_until_ms)
              SELECT ?, id, ?, ?, ?, 'held', ? FROM stay_listings s
              WHERE id = ? AND environment = 'sandbox' AND status = 'published' ${await stayGate()} AND data_json = ?
                AND NOT EXISTS (SELECT 1 ${fromJoin} AND i.status = 'held' AND i.hold_until_ms > ?)`,
        args: [id, quote.startsAt, quote.endsAt, quote.endsAt + data.bufferMinutes * 60_000, holdUntil, listing.id, listing.data_json, guest, now],
      },
      requireChangedRow,
      {
        sql: `INSERT INTO stay_checkout_intents (id, listing_id, guest_id, host_id, environment, request_key,
              request_json, quote_json, listing_title, currency, total_ugx, host_fee_bps, host_fee_ugx)
              VALUES (?, ?, ?, ?, 'sandbox', ?, ?, ?, ?, 'UGX', ?, ?, ?)`,
        args: [id, listing.id, guest, listing.owner_id, requestKey, request, JSON.stringify(quote), data.title, quote.totalUgx, hostFeeBps, feeUgx],
      },
    ]);
  } catch (err) {
    const raced = await byKey(guest, requestKey);
    if (raced) {
      if (raced.request_json !== request) return c.json({ error: "stay_checkout_request_conflict", message: "Start a new checkout for changed stay details." }, 409);
      return c.json({ checkout: view(raced) });
    }
    const problem = String(err);
    if (problem.includes("stay_interval_unavailable")) return c.json({ error: "stay_unavailable", message: "That time is already taken. Try another window." }, 409);
    if (problem.includes("JSON path")) return c.json({ error: "stay_checkout_changed", message: "Return to your current checkout or check the latest listing again." }, 409);
    throw err;
  }
  const created = await byId(guest, id);
  if (!created) throw new Error("Stay checkout could not be loaded after creation");
  return c.json({ checkout: view(created) }, 201);
});

stayCheckoutRoutes.get("/checkout/:id", requireAuth, requireRole("customer"), async c => {
  if (!(await enabled())) return c.json({ error: "stay_checkout_unavailable", message: "Stay checkout is not open." }, 503);
  const id = c.req.param("id")!;
  const row = isStayCheckoutId(id) ? await byId(c.get("user").sub, id) : undefined;
  if (!row) return c.json({ error: "stay_checkout_not_found", message: "This Stay checkout was not found." }, 404);
  return c.json({ checkout: view(row) });
});

stayCheckoutRoutes.delete("/checkout/:id", requireAuth, requireRole("customer"), async c => {
  if (!(await enabled())) return c.json({ error: "stay_checkout_unavailable", message: "Stay checkout is not open." }, 503);
  const id = c.req.param("id")!;
  const row = isStayCheckoutId(id) ? await byId(c.get("user").sub, id) : undefined;
  if (!row) return c.json({ error: "stay_checkout_not_found", message: "This Stay checkout was not found." }, 404);
  await db.execute({
    sql: `UPDATE stay_intervals SET status = 'released' WHERE id = ? AND status = 'held'
          AND EXISTS (SELECT 1 FROM stay_checkout_intents WHERE id = ? AND environment = 'sandbox' AND guest_id = ?)`,
    args: [id, id, c.get("user").sub],
  });
  return c.json({ ok: true });
});
