import {stayGate} from "../spaces/config.js";
import { Hono } from "hono";
import { z } from "zod";
import { STAY_AREAS, type HostStayListing, type StayListing, type StayListingInput } from "@peebee/shared";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { migrationPending } from "../lib/guards.js";
import { newId } from "../lib/ids.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { dateString, eatInstant, timeString } from "../lib/validation.js";
import { stayPayout, stayQuote } from "./engine.js";
import { getStaySettings } from "./settings.js";
import { stayCheckoutRoutes, staySelectionSchema } from "./checkout.js";

const amount = z.number().int().min(1).max(10_000_000);
// Public labels aren't a channel for sharing contact or arrival details.
const publicLabel = z.string().trim().min(2).max(70).regex(/^[\p{L}\p{M} '&.-]+$/u).refine(s => !/\b(?:whatsapp|telegram|https?|www)\b|\.[a-z]{2,}(?:\s|$)/i.test(s));
const draftSchema = z.object({
  title: publicLabel, area: z.enum(STAY_AREAS), capacity: z.number().int().min(1).max(50),
  hourlyUgx: amount.nullable(), nightlyUgx: amount.nullable(),
  minimumHours: z.number().int().min(1).max(24), checkIn: timeString, checkOut: timeString,
  bufferMinutes: z.number().int().min(0).max(1440),
  weeklyDiscountPercent: z.number().int().min(0).max(99),
  monthlyDiscountPercent: z.number().int().min(0).max(99),
  extras: z.array(z.object({ label: publicLabel, unit: z.enum(["booking", "hour", "night", "guest"]), priceUgx: amount })).max(12),
  arrivalInstructions: z.string().trim().min(5).max(1200),
}).refine(d => (d.hourlyUgx !== null || d.nightlyUgx !== null) && d.checkOut <= d.checkIn);
type ListingRow = { id: string; data_json: string; status: HostStayListing["status"] };
const publicView = (row: ListingRow): StayListing => ({ ...(JSON.parse(row.data_json) as StayListingInput), id: row.id });
const hostView = (row: ListingRow): HostStayListing => ({ ...publicView(row), status: row.status });
export const stayRoutes = new Hono();
stayRoutes.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  if (inPractice() || (!(await getStaySettings()).catalogueEnabled && !/\/stay\/checkout\/[^/]+$/.test(c.req.path))) return c.json({ error: "stay_unavailable", message: "Stay is not open yet." }, 503);
  const pending = await migrationPending(c, "0199_spaces_stay.sql", "stay_listings", "stay_intervals");
  if (pending) return pending;
  await next();
});

stayRoutes.route("/", stayCheckoutRoutes);

stayRoutes.get("/listings", async c => {
  const area = c.req.query("area");
  const environment = await getPlatformEnvironment();
  const result = await db.execute({
    sql: `SELECT id, data_json FROM stay_listings WHERE environment = ? AND status = 'published' ${await stayGate()}
          ${area ? "AND json_extract(data_json, '$.area') = ?" : ""} ORDER BY created_at DESC, id DESC LIMIT 60`,
    args: area ? [environment, area] : [environment],
  });
  return c.json({ listings: (result.rows as unknown as ListingRow[]).map(publicView) });
});

stayRoutes.post("/listings/:id/quote", async c => {
  const selection = staySelectionSchema.safeParse(await c.req.json().catch(() => null));
  if (!selection.success) return c.json({ error: "invalid_stay", message: "Check your dates, times and guest count." }, 400);
  const row = (await db.execute({
    sql: "SELECT id, data_json FROM stay_listings WHERE id = ? AND environment = ? AND status = 'published'" + await stayGate(),
    args: [c.req.param("id"), await getPlatformEnvironment()],
  })).rows[0] as unknown as ListingRow | undefined;
  if (!row) return c.json({ error: "stay_not_found", message: "This stay isn't available." }, 404);
  const listing = publicView(row);
  const now = Date.now();
  const quote = stayQuote(listing, selection.data, now);
  if (!quote) return c.json({ error: "invalid_stay", message: "Choose a valid stay window and eligible extras." }, 400);

  const conflict = await db.execute({
    sql: `SELECT 1 FROM stay_intervals WHERE listing_id = ? AND start_ms < ? AND blocked_until_ms > ?
           AND (status IN ('confirmed', 'blocked') OR (status = 'held' AND hold_until_ms > ?)) LIMIT 1`,
    args: [listing.id, quote.endsAt + listing.bufferMinutes * 60_000, quote.startsAt, now],
  });
  if (conflict.rows.length) return c.json({ error: "stay_unavailable", message: "That time is already taken. Try another window." }, 409);
  return c.json({ quote });
});

stayRoutes.get("/host/listings", requireAuth, async c => {
  const result = await db.execute({
    sql: "SELECT id, data_json, status FROM stay_listings WHERE owner_id = ? AND environment = ? ORDER BY created_at DESC, id DESC LIMIT 60",
    args: [c.get("user").sub, await getPlatformEnvironment()],
  });
  const { hostFeeBps } = await getStaySettings();
  return c.json({ hostFeeBps, listings: (result.rows as unknown as ListingRow[]).map(hostView) });
});

stayRoutes.post("/host/listings", requireAuth, async c => {
  const parsed = draftSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_listing", message: "Check the title, arrival details, rates and hours. At least one rate is required, and nightly check-out must be no later than check-in." }, 400);
  const { arrivalInstructions, ...listing } = parsed.data;
  const id = newId("sty");
  await db.execute({
    sql: "INSERT INTO stay_listings (id, owner_id, environment, data_json, arrival_instructions) VALUES (?, ?, ?, ?, ?)",
    args: [id, c.get("user").sub, await getPlatformEnvironment(), JSON.stringify(listing), arrivalInstructions],
  });
  const { hostFeeBps } = await getStaySettings();
  const base = listing.nightlyUgx ?? listing.hourlyUgx!;
  return c.json({ listing: { ...listing, id, status: "draft" as const }, ratePreview: { ...stayPayout(base, hostFeeBps), base, unit: listing.nightlyUgx == null ? "hour" as const : "night" as const } }, 201);
});

const blockSchema = z.object({ startDate: dateString, startTime: timeString, endDate: dateString, endTime: timeString });

async function ownStay(id: string, owner: string) {
  return (await db.execute({ sql: "SELECT 1 FROM stay_listings WHERE id = ? AND owner_id = ? AND environment = ?", args: [id, owner, await getPlatformEnvironment()] })).rows.length > 0;
}

stayRoutes.get("/host/listings/:id/blocks", requireAuth, async c => {
  const id = c.req.param("id")!;
  if (!await ownStay(id, c.get("user").sub)) return c.json({ error: "stay_not_found" }, 404);
  const result = await db.execute({
    sql: "SELECT id, start_ms AS startsAt, end_ms AS endsAt FROM stay_intervals WHERE listing_id = ? AND status = 'blocked' AND end_ms > ? ORDER BY start_ms LIMIT 100",
    args: [id, Date.now()],
  });
  return c.json({ blocks: result.rows });
});

stayRoutes.post("/host/listings/:id/blocks", requireAuth, async c => {
  const id = c.req.param("id")!;
  if (!await ownStay(id, c.get("user").sub)) return c.json({ error: "stay_not_found" }, 404);
  const parsed = blockSchema.safeParse(await c.req.json().catch(() => null));
  const data = parsed.success ? parsed.data : null;
  const startsAt = data && eatInstant(data.startDate, data.startTime);
  const endsAt = data && eatInstant(data.endDate, data.endTime);
  if (startsAt == null || endsAt == null || startsAt < Date.now() || endsAt <= startsAt) {
    return c.json({ error: "invalid_stay_block", message: "Choose a future start and an end after it." }, 400);
  }
  const blockId = newId("stb");
  try {
    await db.execute({
      sql: "INSERT INTO stay_intervals (id, listing_id, start_ms, end_ms, blocked_until_ms, status) VALUES (?, ?, ?, ?, ?, 'blocked')",
      args: [blockId, id, startsAt, endsAt, endsAt],
    });
  } catch (err) {
    if (!String(err).includes("stay_interval_unavailable")) throw err;
    return c.json({ error: "stay_block_conflict", message: "This window overlaps an existing block or booking." }, 409);
  }
  return c.json({ block: { id: blockId, startsAt, endsAt } }, 201);
});

stayRoutes.delete("/host/listings/:id/blocks/:blockId", requireAuth, async c => {
  const id = c.req.param("id")!;
  if (!await ownStay(id, c.get("user").sub)) return c.json({ error: "stay_not_found" }, 404);
  const changed = await db.execute({
    sql: "UPDATE stay_intervals SET status = 'released' WHERE id = ? AND listing_id = ? AND status = 'blocked'",
    args: [c.req.param("blockId")!, id],
  });
  if (!changed.rowsAffected) return c.json({ error: "stay_block_not_found" }, 404);
  return c.json({ ok: true });
});

const adminOnly = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;

stayRoutes.get("/admin/listings", ...adminOnly, async c => {
  const result = await db.execute({
    sql: "SELECT id, data_json, status FROM stay_listings WHERE environment = ? ORDER BY created_at DESC, id DESC LIMIT 100",
    args: [await getPlatformEnvironment()],
  });
  return c.json({ listings: (result.rows as unknown as ListingRow[]).map(hostView) });
});

stayRoutes.patch("/admin/listings/:id", ...adminOnly, async c => {
  const parsed = z.object({ status: z.enum(["draft", "published"]) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_status" }, 400);
  const id = c.req.param("id")!;
  const environment = await getPlatformEnvironment();
  const status = parsed.data.status;
  // Publishing must satisfy the same verification boundary as the public catalogue.
  const publishGate = status === "published" ? await stayGate() : "";
  const changed = await db.execute({
    sql: "UPDATE stay_listings SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE environment = ? AND id = ? AND status <> ?" + publishGate,
    args: [status, environment, id, status],
  });
  if (changed.rowsAffected) {
    await logActivity({ actor: c.get("user"), action: "stay.listing.status", entityType: "stay_listing", entityId: id, summary: `Updated Stay listing to ${status}`, after: { status } });
  } else {
    const listing = { sql: "SELECT 1 FROM stay_listings WHERE id = ? AND environment = ?", args: [id, environment] };
    if (!(await db.execute(listing)).rows.length) return c.json({ error: "stay_not_found" }, 404);
    if (publishGate && !(await db.execute({ ...listing, sql: listing.sql + publishGate })).rows.length) {
      return c.json({ error: "stay_verification_required", message: "Complete this property’s verification in Spaces → Verification and booking before publishing it." }, 409);
    }
  }
  return c.json({ status });
});
