import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createClient, type Client, type InArgs } from "@libsql/client/node";
import { DEFAULT_PRICING_CONFIG } from "@peebee/shared";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { clearDemandCache, currentDemandRatio, engineBodaFare } from "../costing/fares.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { setSetting } from "../lib/settings.js";
import { orderRoutes } from "./routes.js";

function bindDatabase(client: Client) {
  const prepare = (sql: string) => ({
    sql,
    args: [] as unknown[],
    bind(...args: unknown[]) {
      this.args = args;
      return this;
    },
    async all() {
      const result = await client.execute({ sql: this.sql, args: this.args as InArgs });
      return {
        results: result.rows,
        success: true,
        meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) },
      };
    },
  });
  setD1Binding({
    prepare,
    async batch(statements: ReturnType<typeof prepare>[]) {
      const results = await client.batch(statements.map(({ sql, args }) => ({ sql, args: args as InArgs })), "write");
      return results.map((result) => ({
        results: result.rows,
        success: true,
        meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) },
      }));
    },
  } as unknown as D1Database);
}

test("Audit 01 Boda remediation: fare ceiling with stops, scoped demand, environment isolation, and rider eligibility", async (t) => {
  process.env.JWT_SECRET = "local-boda-audit01-test-secret";
  resetSchemaCache();
  clearDemandCache();
  const client = createClient({ url: "file::memory:" });
  t.after(() => client.close());
  const migrations = join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) {
      await client.execute(sql);
    }
  }
  bindDatabase(client);

  await t.test("BODA-DA01: engineBodaFare honors configured maximumFare ceiling across total fare including stop fees", async () => {
    const cappedPricing = {
      ...DEFAULT_PRICING_CONFIG,
      profiles: {
        ...DEFAULT_PRICING_CONFIG.profiles,
        boda: { ...DEFAULT_PRICING_CONFIG.profiles.boda, maximumFare: 10_000 },
      },
    };
    await setSetting("pricing_config", JSON.stringify(cappedPricing));

    const quote = await engineBodaFare(
      {
        pickup: { lat: 0.3136, lng: 32.5811 },
        stops: [
          { lat: 0.33, lng: 32.59 },
          { lat: 0.345, lng: 32.605 },
        ],
        destination: { lat: 0.365, lng: 32.625 },
      },
      { ratePerKm: 2_000, minimumFare: 2_000 },
      1_000,
    );

    assert.equal(quote.stopFees, 2_000);
    assert.equal(quote.total, 10_000);
    assert.equal(quote.breakdown.total, 10_000);
    assert.equal(quote.breakdown.maximumApplied, true);
    assert.ok(quote.breakdown.lines.some((l) => l.key === "stops" && l.amount === 2_000));
    assert.ok(quote.breakdown.lines.some((l) => l.key === "maximum_cap" && l.amount < 0));

    await setSetting("pricing_config", JSON.stringify(DEFAULT_PRICING_CONFIG));
  });

  await t.test("BODA-DA02: currentDemandRatio scopes by service, environment, and pickup area", async () => {
    clearDemandCache();
    for (const [id, role] of [["cust1", "customer"], ["boda_kla", "rider"], ["boda_ebb", "rider"], ["car_kla", "rider"]]) {
      await client.execute({
        sql: "INSERT INTO users (id, phone, name, password_hash, role) VALUES (?, ?, ?, 'h', ?)",
        args: [id, id, id, role],
      });
    }
    await client.execute("INSERT INTO lists (id, customer_id, title) VALUES ('l1', 'cust1', 'ride')");

    await client.execute({
      sql: "INSERT INTO riders (user_id, verified, is_online, stage_lat, stage_lng) VALUES (?, 1, 1, ?, ?)",
      args: ["boda_kla", 0.3136, 32.5811],
    });
    await client.execute({
      sql: "INSERT INTO riders (user_id, verified, is_online, stage_lat, stage_lng) VALUES (?, 1, 1, ?, ?)",
      args: ["boda_ebb", 0.0512, 32.4637],
    });
    await client.execute("INSERT INTO car_partners (user_id, driver_status) VALUES ('car_kla', 'approved')");
    await client.execute({
      sql: "INSERT INTO car_driver_state (driver_id, online, lat, lng, updated_at) VALUES ('car_kla', 1, ?, ?, datetime('now'))",
      args: [0.314, 32.582],
    });

    for (let i = 0; i < 3; i++) {
      await client.execute({
        sql: "INSERT INTO orders (id, list_id, customer_id, type, is_ride, stage, environment, pickup_lat, pickup_lng, created_at) VALUES (?, 'l1', 'cust1', 'parcel', 1, 'Match', 'live', 0.314, 32.581, datetime('now'))",
        args: [`ord_boda_live_${i}`],
      });
    }
    const catRow = await client.execute("SELECT id FROM vehicle_categories LIMIT 1");
    const catId = String(catRow.rows[0]?.id ?? "cat_sedan");
    for (let i = 0; i < 5; i++) {
      await client.execute({
        sql: "INSERT INTO orders (id, list_id, customer_id, type, is_ride, stage, environment, pickup_lat, pickup_lng, created_at) VALUES (?, 'l1', 'cust1', 'parcel', 1, 'Match', 'live', 0.314, 32.581, datetime('now'))",
        args: [`ord_car_live_${i}`],
      });
      await client.execute({
        sql: "INSERT INTO car_bookings (id, order_id, customer_id, category_id) VALUES (?, ?, 'cust1', ?)",
        args: [`cb_live_${i}`, `ord_car_live_${i}`, catId],
      });
    }
    for (let i = 0; i < 4; i++) {
      await client.execute({
        sql: "INSERT INTO orders (id, list_id, customer_id, type, is_ride, stage, environment, pickup_lat, pickup_lng, created_at) VALUES (?, 'l1', 'cust1', 'parcel', 1, 'Match', 'sandbox', 0.314, 32.581, datetime('now'))",
        args: [`ord_boda_sbx_${i}`],
      });
    }

    const kampalaBodaLive = await currentDemandRatio({ service: "boda", pickup: { lat: 0.3136, lng: 32.5811 }, env: "live" });
    const entebbeBodaLive = await currentDemandRatio({ service: "boda", pickup: { lat: 0.0512, lng: 32.4637 }, env: "live" });
    const kampalaCarLive = await currentDemandRatio({ service: "car_convenient", pickup: { lat: 0.3136, lng: 32.5811 }, env: "live" });
    const kampalaBodaSbx = await currentDemandRatio({ service: "boda", pickup: { lat: 0.3136, lng: 32.5811 }, env: "sandbox" });
    const jinjaBodaLive = await currentDemandRatio({ service: "boda", pickup: { lat: 0.439, lng: 33.2032 }, env: "live" });

    assert.equal(kampalaBodaLive, 3);
    assert.equal(entebbeBodaLive, 0);
    assert.equal(kampalaCarLive, 5);
    assert.equal(kampalaBodaSbx, 4);
    assert.equal(jinjaBodaLive, null);
  });

  await t.test("BR-01, BR-02 & BODA-DA03: environment isolation on stops/counters, rider eligibility on counter accept, and quote basis", async () => {
    await client.execute("INSERT INTO lists (id, customer_id, title, environment) VALUES ('l_sbx', 'cust1', 'ride', 'sandbox')");
    await client.execute(
      "INSERT INTO orders (id, list_id, customer_id, rider_id, type, is_ride, stage, environment, stop_count, fare_offer, fare_offer_quote, fare_offer_expires_at) VALUES ('ord_sbx', 'l_sbx', 'cust1', 'boda_kla', 'parcel', 1, 'PickedUp', 'sandbox', 1, 5000, 5000, datetime('now', '+10 minutes'))",
    );
    await client.execute(
      "INSERT INTO order_stops (id, order_id, position, area, lat, lng, status) VALUES ('stp_1', 'ord_sbx', 1, 'Wandegeya', 0.33, 32.57, 'pending')",
    );

    await setSetting("platform_environment", "live");

    const app = new Hono().route("/v1", orderRoutes);
    const custToken = await signToken({ sub: "cust1", role: "customer" });
    const riderToken = await signToken({ sub: "boda_kla", role: "rider" });

    const quoteRes = await app.request(
      "/v1/rides/quote?pickupLat=0.3136&pickupLng=32.5811&destinationLat=0.3476&destinationLng=32.6",
      { headers: { Authorization: `Bearer ${custToken}` } },
    );
    assert.equal(quoteRes.status, 200);
    const quoteBody = (await quoteRes.json()) as Record<string, unknown>;
    assert.equal(quoteBody.distanceBasis, "straight_line");
    assert.equal(typeof quoteBody.maximumApplied, "boolean");

    const stopsRead = await app.request("/v1/orders/ord_sbx/stops", {
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(stopsRead.status, 404);

    const stopArrive = await app.request("/v1/orders/ord_sbx/stops/1/arrived", {
      method: "POST",
      headers: { Authorization: `Bearer ${riderToken}` },
    });
    assert.equal(stopArrive.status, 404);

    const stopCheck = await client.execute("SELECT status FROM order_stops WHERE id = 'stp_1'");
    assert.equal(stopCheck.rows[0]?.status, "pending");

    const countersRead = await app.request("/v1/orders/ord_sbx/fare-counters", {
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(countersRead.status, 404);

    await client.execute("INSERT INTO lists (id, customer_id, title, environment) VALUES ('l_live', 'cust1', 'ride', 'live')");
    await client.execute(
      "INSERT INTO orders (id, list_id, customer_id, type, is_ride, stage, environment, fare_offer, fare_offer_quote, fare_offer_expires_at) VALUES ('ord_live', 'l_live', 'cust1', 'parcel', 1, 'Create', 'live', 5000, 6000, datetime('now', '+10 minutes'))",
    );
    await client.execute(
      "INSERT INTO fee_proposals (id, order_id, previous_total, proposed_total, kind, rider_id, status, expires_at) VALUES ('cnt_1', 'ord_live', 5000, 6000, 'counter', 'boda_kla', 'pending', datetime('now', '+10 minutes'))",
    );
    await client.execute("UPDATE riders SET is_online = 0 WHERE user_id = 'boda_kla'");

    const acceptOffline = await app.request("/v1/orders/ord_live/fee-proposals/cnt_1/decision", {
      method: "POST",
      headers: { Authorization: `Bearer ${custToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ approve: true }),
    });
    assert.equal(acceptOffline.status, 409);
    const acceptBody = (await acceptOffline.json()) as Record<string, unknown>;
    assert.equal(acceptBody.error, "rider_unavailable");
  });
});
