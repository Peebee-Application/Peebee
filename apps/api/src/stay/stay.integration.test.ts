import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import type { StayListingInput } from "@peebee/shared";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { runInPractice } from "../db/practice-context.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache, setSetting } from "../lib/settings.js";
import { stayPayout, stayQuote } from "./engine.js";
import { stayRoutes } from "./routes.js";

const listing: StayListingInput = {
  title: "Lake Studio", area: "Entebbe", capacity: 3, hourlyUgx: 15_000, nightlyUgx: 100_000,
  minimumHours: 3, checkIn: "14:00", checkOut: "11:00", bufferMinutes: 60,
  weeklyDiscountPercent: 10, monthlyDiscountPercent: 15,
  extras: [{ label: "Breakfast", priceUgx: 10_000, unit: "guest" }],
};
const hourly = { mode: "hourly" as const, arrival: "2030-04-05", departure: "2030-04-05", time: "12:00", hours: 3, guests: 2, extras: [0] };
const overnight = { mode: "nightly" as const, arrival: "2030-04-05", departure: "2030-04-12", guests: 2, extras: [0, 0] };

test("hourly and nightly quote in EAT; discounts and extras stay itemised, and fee is host-only", () => {
  const first = stayQuote(listing, hourly, 0)!;
  assert.equal(first.totalUgx, 65_000);
  assert.equal(first.startsAt, Date.parse("2030-04-05T09:00Z"));
  assert.equal(first.endsAt, Date.parse("2030-04-05T12:00Z"));
  const weekly = stayQuote(listing, overnight, 0)!;
  assert.deepEqual(weekly.lines.map(x => x.amountUgx), [700_000, -70_000, 20_000]);
  assert.equal(weekly.totalUgx, 650_000);
  assert.equal(weekly.endsAt, Date.parse("2030-04-12T08:00Z"));
  assert.deepEqual(stayPayout(weekly.totalUgx, 700), { hostFeeBps: 700, feeUgx: 45_500, hostNetUgx: 604_500 });
  assert.equal(stayQuote(listing, { ...hourly, hours: 2 }, 0), null);
  assert.equal(stayQuote(listing, { ...overnight, arrival: "2030-02-31" }, 0), null);
  assert.equal(stayQuote(listing, { ...hourly, extras: [12] }, 0), null);
  assert.equal(stayQuote(listing, { ...hourly, guests: 4 }, 0), null);
  assert.equal(stayQuote(listing, hourly, first.startsAt), null);
});

test("catalogue stays off until enabled, staff publish, addresses stay private, and mixed bookings cannot overlap", async () => {
  process.env.JWT_SECRET = "test-stay-only-local-signing-secret";
  const client = createClient({ url: "file::memory:" });
  const folder = new URL("../db/migrations/", import.meta.url);
  try {
    for (const file of readdirSync(folder).filter(f => f.endsWith(".sql")).sort()) {
      for (const sql of splitSqlStatements(readFileSync(new URL(file, folder), "utf8"))) await client.execute(sql);
    }
    setD1Binding({
      prepare(sql: string) {
        return { bind(...args: unknown[]) { return { async all() {
          const result = await client.execute({ sql, args: args as InArgs });
          return { results: result.rows, success: true, meta: { changes: result.rowsAffected, last_row_id: 0 } };
        } }; } };
      },
    } as D1Database);
    resetSchemaCache(); invalidateSettingsCache();
    await client.execute("INSERT INTO users (id,phone,name,password_hash,role,admin_role) VALUES ('host','stay-host','Host','h','customer',NULL),('other','stay-other','Other','h','customer',NULL),('admin','stay-admin','Admin','h','admin','super_admin')");
    const [host, other, admin] = await Promise.all([
      signToken({ sub: "host", role: "customer" }), signToken({ sub: "other", role: "customer" }), signToken({ sub: "admin", role: "admin" }),
    ]);
    const app = new Hono().route("/v1/stay", stayRoutes);
    const call = (path: string, method = "GET", token?: string, body?: unknown) => app.request(`/v1/stay${path}`, {
      method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

    assert.equal((await call("/listings")).status, 503);
    await setSetting("stay_config", JSON.stringify({ catalogueEnabled: true, hostFeeBps: 700 }));
    assert.equal((await call("/host/listings", "POST", undefined, listing)).status, 401);
    const requested = await call("/host/listings", "POST", host, { ...listing, arrivalInstructions: "Private arrival at gate 117." });
    assert.equal(requested.status, 201);
    const { listing: draft, ratePreview } = await requested.json();
    assert.equal(ratePreview.feeUgx, 7000);
    assert.equal(ratePreview.hostNetUgx, 93000);
    assert.equal(draft.status, "draft");
    assert.equal(draft.arrivalInstructions, undefined);
    assert.deepEqual(await (await call("/host/listings", "GET", other)).json(), { listings: [], hostFeeBps: 700 });
    assert.deepEqual(await (await call("/listings")).json(), { listings: [] });
    assert.equal((await call(`/admin/listings/${draft.id}`, "PATCH", other, { status: "published" })).status, 403);
    assert.equal((await call(`/admin/listings/${draft.id}`, "PATCH", admin, { status: "published" })).status, 200);
    const feed = await (await call("/listings?area=Entebbe")).text();
    assert.match(feed, /Lake Studio/); assert.doesNotMatch(feed, /gate 117|owner_id|arrivalInstructions/);
    const quote = (data: unknown) => call(`/listings/${draft.id}/quote`, "POST", undefined, data);
    assert.equal((await quote(hourly)).status, 200);

    const blockPath = `/host/listings/${draft.id}/blocks`;
    const blockInput = { startDate: hourly.arrival, startTime: "12:00", endDate: hourly.arrival, endTime: "13:00" };
    assert.equal((await call(blockPath, "POST", other, blockInput)).status, 404);
    const createdBlock = await call(blockPath, "POST", host, blockInput);
    assert.equal(createdBlock.status, 201);
    const { block } = await createdBlock.json();
    assert.equal((await quote(hourly)).status, 409);
    assert.equal((await call(`${blockPath}/${block.id}`, "DELETE", other)).status, 404);
    assert.equal((await call(`${blockPath}/${block.id}`, "DELETE", host)).status, 200);
    assert.equal((await quote(hourly)).status, 200);

    const booked = stayQuote(listing, overnight, Date.now())!;
    const reserve = (id: string, start: number, end: number, until: number, status = "confirmed", expires: number | null = null) => client.execute({
      sql: "INSERT INTO stay_intervals (id, listing_id, start_ms, end_ms, blocked_until_ms, status, hold_until_ms) VALUES (?, ?, ?, ?, ?, ?, ?)",
      args: [id, draft.id, start, end, until, status, expires],
    });
    await reserve("overnight", booked.startsAt, booked.endsAt, booked.endsAt + 3_600_000);
    assert.equal((await quote(hourly)).status, 409);
    assert.equal((await quote({ ...hourly, arrival: "2030-04-12", time: "11:00" })).status, 409);
    assert.equal((await quote({ ...hourly, arrival: "2030-04-12", time: "12:00" })).status, 200);
    await assert.rejects(reserve("conflict", booked.startsAt, booked.startsAt + 1, booked.startsAt + 1), /stay_interval_unavailable/);
    const next = booked.endsAt + 3_600_000;
    await reserve("expired", next, next + 1, next + 1, "held", 10);
    await reserve("new", next, next + 1, next + 1);
    await assert.rejects(client.execute("UPDATE stay_intervals SET status='confirmed' WHERE id='expired'"), /stay_interval_unavailable/);
    assert.equal((await runInPractice(() => call("/listings"))).status, 503);
    await setSetting("platform_environment", "sandbox");
    assert.deepEqual(await (await call("/listings")).json(), { listings: [] });
  } finally {
    setD1Binding(undefined); resetSchemaCache(); invalidateSettingsCache(); client.close();
  }
});
