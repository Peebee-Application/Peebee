import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createClient, type Client, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { getCarSettings, setCarSettings, setSetting } from "../lib/settings.js";
import { estimateTripDurationMinutes } from "./carpool.js";
import { rideshareRouteRoutes } from "./rideshare-routes.js";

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

test("Audit 03 RideShare: RS-DA04 separates active commitments from 7d booking cohort and RS-DA02 accounts for stop dwell", async (t) => {
  process.env.JWT_SECRET = "local-rideshare-audit03-test-secret";
  resetSchemaCache();
  const client = createClient({ url: "file::memory:" });
  t.after(() => client.close());
  const migrations = join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) {
      await client.execute(sql);
    }
  }
  bindDatabase(client);
  await setSetting("platform_environment", "live");
  await setCarSettings({ ...(await getCarSettings()), enabled: true });

  // RS-DA02: stop dwell minutes included while preserving 0-stop baseline
  assert.equal(estimateTripDurationMinutes(90), 120);
  assert.equal(estimateTripDurationMinutes(90, 3), 135);
  assert.equal(estimateTripDurationMinutes(5, 0), 45);
  assert.equal(estimateTripDurationMinutes(5, 2), 45);

  // RS-DA04: a seat booked 9 days ago for a trip departing today stays in activeSeats & heldActive,
  // appears in departingTodaySeats, and is excluded from the 7-day new-booking cohort (bookedSeatsWeek/grossWeek)
  for (const [id, role] of [["drv1", "rider"], ["pass1", "customer"]]) {
    await client.execute({
      sql: "INSERT INTO users (id, phone, name, password_hash, role) VALUES (?, ?, ?, 'h', ?)",
      args: [id, id, id, role],
    });
  }
  const catRow = await client.execute("SELECT id FROM vehicle_categories LIMIT 1");
  const catId = String(catRow.rows[0]?.id);
  await client.execute("INSERT INTO car_partners (user_id, owner_status, driver_status) VALUES ('drv1', 'approved', 'approved')");
  await client.execute({
    sql: "INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, status, service_class, accepts_convenient, seat_capacity) VALUES ('veh1', 'drv1', ?, 'UBA-RS03', 'Toyota', 'Wish', 'approved', 'convenient', 1, 6)",
    args: [catId],
  });
  await client.execute("INSERT INTO lists (id, customer_id, title, environment) VALUES ('l1', 'pass1', 'carpool', 'live')");
  await client.execute({
    sql: "INSERT INTO rideshare_routes (id, driver_id, vehicle_id, category_id, environment, origin_label, origin_lat, origin_lng, dest_label, dest_lat, dest_lng, days_mask, depart_time, seats, seat_price, status) VALUES ('rt1', 'drv1', 'veh1', ?, 'live', 'Entebbe', 0.05, 32.46, 'Kampala', 0.31, 32.58, 127, '08:00', 4, 15000, 'live')",
    args: [catId],
  });
  await client.execute({
    sql: "INSERT INTO carpool_trips (id, driver_id, vehicle_id, category_id, environment, route_id, origin_label, origin_lat, origin_lng, dest_label, dest_lat, dest_lng, depart_at, seats_total, seats_taken, seat_price, status) VALUES ('trp1', 'drv1', 'veh1', ?, 'live', 'rt1', 'Entebbe', 0.05, 32.46, 'Kampala', 0.31, 32.58, datetime('now', '+1 hour'), 4, 2, 15000, 'open')",
    args: [catId],
  });
  await client.execute(
    "INSERT INTO orders (id, list_id, customer_id, rider_id, type, is_ride, stage, environment, estimated_total) VALUES ('ord_old', 'l1', 'pass1', 'drv1', 'parcel', 1, 'Deliver', 'live', 30000)",
  );
  await client.execute(
    "INSERT INTO payments (id, order_id, type, status, amount) VALUES ('pay_old', 'ord_old', 'collection', 'successful', 30000)",
  );
  await client.execute(
    "INSERT INTO carpool_seats (id, trip_id, order_id, passenger_id, seats, amount, status, created_at) VALUES ('seat_old', 'trp1', 'ord_old', 'pass1', 2, 30000, 'booked', datetime('now', '-9 days'))",
  );

  const app = new Hono().route("/v1", rideshareRouteRoutes);
  const drvToken = await signToken({ sub: "drv1", role: "rider" });
  const res = await app.request("/v1/car/rideshare/my-routes", {
    headers: { Authorization: `Bearer ${drvToken}` },
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    routes: Array<{ departingTodaySeats: number; bookedToday: number }>;
    stats: {
      seatsBooked: number;
      activeSeats: number;
      bookedSeatsWeek: number;
      heldWeek: number;
      heldActive: number;
      grossWeek: number;
      reportedAt: string;
      kampalaDate: string;
    };
  };

  assert.equal(body.routes.length, 1);
  assert.equal(body.routes[0]!.departingTodaySeats, 2);
  assert.equal(body.stats.activeSeats, 2);
  assert.equal(body.stats.seatsBooked, 2);
  assert.equal(body.stats.heldActive, 30_000);
  assert.equal(body.stats.heldWeek, 30_000);
  assert.equal(body.stats.bookedSeatsWeek, 0);
  assert.equal(body.stats.grossWeek, 0);
  assert.match(body.stats.kampalaDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(Date.parse(body.stats.reportedAt) > 0);
});
