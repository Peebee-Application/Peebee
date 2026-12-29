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
import { carRoutes } from "./routes.js";
import { nearbyTierCounts } from "./tiers.js";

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

test("Audit 02 Car Hailing: nearbyTierCounts enforces licence expiry, GPS freshness, and environment isolation; quotes disclose distanceBasis", async (t) => {
  process.env.JWT_SECRET = "local-car-audit02-test-secret";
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

  const catRow = await client.execute("SELECT id FROM vehicle_categories WHERE kind = 'passenger' AND service_group = 'standard' LIMIT 1");
  const catId = String(catRow.rows[0]?.id);
  assert.ok(catId);

  // Create owner + 4 drivers: valid, expired licence, stale GPS, wrong environment assignment
  const users = [
    ["own1", "rider"],
    ["cust1", "customer"],
    ["drv_ok", "rider"],
    ["drv_expired", "rider"],
    ["drv_stale", "rider"],
    ["drv_sbx", "rider"],
  ];
  for (const [id, role] of users) {
    await client.execute({
      sql: "INSERT INTO users (id, phone, name, password_hash, role) VALUES (?, ?, ?, 'h', ?)",
      args: [id, id, id, role],
    });
  }
  await client.execute("INSERT INTO car_partners (user_id, owner_status) VALUES ('own1', 'approved')");

  const setupDriver = async (
    driverId: string,
    vehicleId: string,
    assignId: string,
    opts: { licenceExpiry: string; updatedAtExpr: string; assignEnv: "live" | "sandbox" },
  ) => {
    await client.execute({
      sql: "INSERT INTO car_partners (user_id, driver_status, licence_expiry) VALUES (?, 'approved', ?)",
      args: [driverId, opts.licenceExpiry],
    });
    await client.execute({
      sql: "INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, status, service_class, accepts_convenient, seat_capacity) VALUES (?, 'own1', ?, ?, 'Toyota', 'Premio', 'approved', 'convenient', 1, 4)",
      args: [vehicleId, catId, `UBA-${vehicleId}`],
    });
    await client.execute({
      sql: "INSERT INTO vehicle_assignments (id, vehicle_id, driver_id, status, environment) VALUES (?, ?, ?, 'active', ?)",
      args: [assignId, vehicleId, driverId, opts.assignEnv],
    });
    await client.execute({
      sql: `INSERT INTO car_driver_state (driver_id, vehicle_id, online, lat, lng, updated_at) VALUES (?, ?, 1, 0.3136, 32.5811, ${opts.updatedAtExpr})`,
      args: [driverId, vehicleId],
    });
  };

  await setupDriver("drv_ok", "veh_ok", "asn_ok", {
    licenceExpiry: "2030-12-31",
    updatedAtExpr: "datetime('now')",
    assignEnv: "live",
  });
  await setupDriver("drv_expired", "veh_exp", "asn_exp", {
    licenceExpiry: "2020-01-01",
    updatedAtExpr: "datetime('now')",
    assignEnv: "live",
  });
  await setupDriver("drv_stale", "veh_stale", "asn_stale", {
    licenceExpiry: "2030-12-31",
    updatedAtExpr: "datetime('now', '-45 minutes')",
    assignEnv: "live",
  });
  await setupDriver("drv_sbx", "veh_sbx", "asn_sbx", {
    licenceExpiry: "2030-12-31",
    updatedAtExpr: "datetime('now')",
    assignEnv: "sandbox",
  });

  const counts = await nearbyTierCounts(0.3136, 32.5811, 10, 6);
  assert.equal(counts.normal.convenient, 1, "only the eligible live driver with valid licence and fresh GPS is counted");

  // CAR-DA03: /car/tier-options and /car/quote disclose distanceBasis
  const app = new Hono().route("/v1", carRoutes);
  const custToken = await signToken({ sub: "cust1", role: "customer" });

  const tierRes = await app.request(
    "/v1/car/service-options?pickupLat=0.3136&pickupLng=32.5811&destinationLat=0.3476&destinationLng=32.6",
    { headers: { Authorization: `Bearer ${custToken}` } },
  );
  assert.equal(tierRes.status, 200);
  const tierBody = (await tierRes.json()) as Record<string, unknown>;
  assert.equal(tierBody.distanceBasis, "straight_line");

  const quoteRes = await app.request("/v1/car/quote", {
    method: "POST",
    headers: { Authorization: `Bearer ${custToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      serviceTier: "convenient",
      pickupLat: 0.3136,
      pickupLng: 32.5811,
      destinationLat: 0.3476,
      destinationLng: 32.6,
    }),
  });
  assert.equal(quoteRes.status, 200);
  const quoteBody = (await quoteRes.json()) as Record<string, unknown>;
  assert.equal(quoteBody.distanceBasis, "straight_line");
});
