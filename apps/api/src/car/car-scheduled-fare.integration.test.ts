import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createClient, type Client, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { DEFAULT_PRICING_CONFIG } from "@peebee/shared";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { getCarSettings, setCarSettings, setPlatformEnvironment, setSetting } from "../lib/settings.js";
import { turnOffIncentives } from "../test-support/no-incentives.js";
import { orderRoutes } from "../orders/routes.js";
import { carRoutes } from "./routes.js";

function bindDatabase(client: Client) {
  const prepare = (sql: string) => ({
    sql, args: [] as unknown[],
    bind(...args: unknown[]) { this.args = args; return this; },
    async all() {
      const result = await client.execute({ sql: this.sql, args: this.args as InArgs });
      return { results: result.rows, success: true, meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) } };
    },
  });
  setD1Binding({
    prepare,
    async batch(statements: ReturnType<typeof prepare>[]) {
      const results = await client.batch(statements.map(({ sql, args }) => ({ sql, args: args as InArgs })), "write");
      return results.map((result) => ({ results: result.rows, success: true, meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) } }));
    },
  } as unknown as D1Database);
}

test("a scheduled standard Car review includes the effective adjustment and the order uses the re-reviewed total", async () => {
  // Ordinary synthetic customer and pricing fixture in a fully migrated disposable database. No payment.
  process.env.JWT_SECRET = "scheduled-car-fare-test-secret";
  resetSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const migrations = join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) await client.execute(sql);
  }
  bindDatabase(client);
  await turnOffIncentives();
  await setPlatformEnvironment("live");
  await setCarSettings({
    ...(await getCarSettings()),
    enabled: true, onDemandEnabled: true,
    scheduled: { enabled: true, maxAdvanceHours: 72, minLeadMinutes: 30, openMinutes: 60, watchMinutes: 30, noSignalMinutes: 10, avgSpeedKmh: 25 },
  });
  await client.execute("INSERT INTO users (id, phone, name, password_hash, role) VALUES ('fare-customer', 'fare-customer', 'Test customer', 'h', 'customer')");
  await client.execute("INSERT INTO personal_wallets (user_id) VALUES ('fare-customer')");
  await client.execute("INSERT INTO vehicle_categories (id, kind, name, seats, rate_per_km, minimum_fare, active, sort, service_group) VALUES ('fare-car', 'passenger', 'Test saloon', 4, 5000, 10000, 1, -100, 'standard')");
  const setFee = (amount: number) => setSetting("pricing_config", JSON.stringify({
    ...DEFAULT_PRICING_CONFIG, fees: { ...DEFAULT_PRICING_CONFIG.fees, scheduledFee: { enabled: true, amount } },
  }));
  await setFee(2_000);
  const trip = { pickupLat: 0.3, pickupLng: 32.58, destinationLat: 0.33, destinationLng: 32.58 };
  const scheduledFor = new Date(Math.floor((Date.now() + 3 * 3_600_000) / 60_000) * 60_000).toISOString();
  const app = new Hono().route("/v1", orderRoutes).route("/v1", carRoutes);
  const token = await signToken({ sub: "fare-customer", role: "customer" });
  async function call(method: string, path: string, body?: unknown) {
    const response = await app.request(`/v1${path}`, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  }
  const options = (time?: string) => call("GET", `/car/service-options?${new URLSearchParams(Object.entries({ ...trip, ...(time ? { scheduledFor: time } : {}) }).map(([key, value]) => [key, String(value)]))}`);
  const pick = (response: Awaited<ReturnType<typeof options>>) => response.body.options.find((o: any) => o.size === "normal" && o.tier === "convenient");
  const immediate = await options();
  const later = await options(scheduledFor);
  assert.equal(immediate.status, 200, JSON.stringify(immediate.body));
  assert.equal(later.status, 200, JSON.stringify(later.body));
  assert.equal(later.body.scheduledFor, scheduledFor);
  assert.equal(immediate.body.scheduledFor, null);
  assert.equal(immediate.body.options.length, 4);
  for (const scheduled of later.body.options) {
    const now = immediate.body.options.find((o: any) => o.tier === scheduled.tier && o.size === scheduled.size);
    assert.equal(now.scheduledAdjustment, 0);
    assert.equal(scheduled.scheduledAdjustment, scheduled.fare - now.fare);
    assert.ok(scheduled.scheduledAdjustment > 0);
  }
  assert.equal(pick(later).fare - pick(immediate).fare, 2000);

  const direct = await call("POST", "/car/quote", { ...trip, serviceTier: "convenient", vehicleSize: "normal", scheduledFor });
  assert.equal(direct.status, 200);
  assert.equal(direct.body.fare, pick(later).fare);
  assert.equal(direct.body.scheduledFor, scheduledFor);

  // A normal tariff update requires the Customer to review the new total before creating the order.
  await setFee(3_000);
  const booking = { ...trip, serviceTier: "convenient", vehicleSize: "normal", scheduledFor };
  const changed = await call("POST", "/car/bookings", { ...booking, tierExpectedFare: pick(later).fare });
  assert.equal(changed.status, 409);
  assert.equal(changed.body.error, "tier_fare_changed");
  assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM orders WHERE customer_id = 'fare-customer'")).rows[0].n), 0);

  const refreshed = await options(scheduledFor);
  assert.equal(refreshed.status, 200);
  assert.equal(pick(refreshed).fare - pick(immediate).fare, 3000);
  assert.equal(changed.body.fare, pick(refreshed).fare);
  const accepted = await call("POST", "/car/bookings", { ...booking, tierExpectedFare: pick(refreshed).fare });
  assert.equal(accepted.status, 201, JSON.stringify(accepted.body));
  assert.equal(Number(accepted.body.order.estimated_total), pick(refreshed).fare);
  const row = (await client.execute({ sql: "SELECT scheduled_for FROM car_bookings WHERE order_id = ?", args: [accepted.body.order.id] })).rows[0];
  assert.equal(String(row.scheduled_for), scheduledFor.slice(0, 19).replace("T", " "));
  assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM payments")).rows[0].n), 0);
  const info = () => call("GET", `/car/bookings/${accepted.body.order.id}/info`);
  const pending = await info();
  assert.equal(pending.status, 200);
  assert.equal(pending.body.pickupWatch.status, "unassigned");
  assert.equal(pending.body.pickupWatch.etaMinutes, null);
  // Synthetic normal assigned booking and recorded driver location, without dispatch or payment.
  await client.execute("INSERT INTO users (id, phone, name, password_hash, role) VALUES ('watch-driver', 'watch-driver', 'Test driver', 'h', 'rider')");
  await client.execute({ sql: "UPDATE orders SET rider_id = 'watch-driver', stage = 'Match' WHERE id = ?", args: [accepted.body.order.id] });
  assert.equal((await info()).body.pickupWatch.status, "awaiting_watch");
  await client.execute({ sql: "UPDATE car_bookings SET scheduled_for = datetime('now', '+5 minutes') WHERE order_id = ?", args: [accepted.body.order.id] });
  await client.execute("INSERT INTO car_driver_state (driver_id, online, lat, lng, updated_at) VALUES ('watch-driver', 1, 0.327, 32.58, datetime('now'))");
  const estimate = (await info()).body.pickupWatch;
  assert.equal(estimate.status, "within_grace");
  assert.ok(estimate.etaMinutes > 5 && estimate.etaMinutes < 10);
  await client.execute("UPDATE car_driver_state SET updated_at = datetime('now', '-11 minutes') WHERE driver_id = 'watch-driver'");
  assert.equal((await info()).body.pickupWatch.status, "no_signal");
  await client.execute("UPDATE car_driver_state SET lat = 0.3, updated_at = datetime('now') WHERE driver_id = 'watch-driver'");
  assert.equal((await info()).body.pickupWatch.status, "provisional");
  await client.execute({ sql: "UPDATE car_bookings SET scheduled_for = datetime('now', '-1 minute') WHERE order_id = ?", args: [accepted.body.order.id] });
  assert.equal((await info()).body.pickupWatch.status, "overdue");
  await client.execute({ sql: "UPDATE orders SET stage = 'Arrived' WHERE id = ?", args: [accepted.body.order.id] });
  assert.equal((await info()).body.pickupWatch.status, "arrival_recorded");
  assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM payments")).rows[0].n), 0);
  client.close();
});
