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
import { getCarSettings, invalidateSettingsCache, setCarSettings, setPlatformEnvironment } from "../lib/settings.js";
import { creditProviderWorkWallet } from "../wallet/provider-work-wallet.js";
import { dealRoutes } from "./deals.js";
import { endAssignment, settleCarBooking } from "./service.js";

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
      return { results: result.rows, success: true, meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) } };
    },
  });
  setD1Binding({
    prepare,
    batch: async (stmts: Array<{ sql: string; args: unknown[] }>) => {
      const results = await client.batch(stmts.map((s) => ({ sql: s.sql, args: s.args as InArgs })), "write");
      return results.map((r) => ({ results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid ?? 0) } }));
    },
  } as unknown as D1Database);
}

async function migrateMemoryDb(client: Client) {
  const dir = join(process.cwd(), "src/db/migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    const sql = readFileSync(join(dir, file), "utf8");
    for (const stmt of splitSqlStatements(sql)) {
      await client.execute(stmt);
    }
  }
}

test("Audit 09 Fleet rent accounting consistency across sandbox/live, ride settlement, and closeout (FL-DA01/02/04)", async (t) => {
  process.env.JWT_SECRET = "test-secret-fleet-audit09-key-1234567890";
  const client = createClient({ url: ":memory:" });
  await migrateMemoryDb(client);
  bindDatabase(client);
  resetSchemaCache();

  t.after(() => {
    setD1Binding(undefined);
    resetSchemaCache();
    invalidateSettingsCache();
  });

  await setPlatformEnvironment("sandbox");
  const currentCar = await getCarSettings();
  await setCarSettings({ ...currentCar, enabled: true, deals: { ...currentCar.deals, enabled: true, rentEnabled: true } });

  const ownerId = "usr-fl-owner";
  const driverId = "usr-fl-driver";
  const custId = "usr-fl-cust";
  await client.execute({
    sql: "INSERT INTO users (id, phone, name, role, password_hash, wallet_balance, wallet_balance_sandbox) VALUES (?, '+256700009001', 'Fleet Owner', 'customer', 'hash', 0, 0)",
    args: [ownerId],
  });
  await client.execute({
    sql: "INSERT INTO users (id, phone, name, role, password_hash, wallet_balance, wallet_balance_sandbox) VALUES (?, '+256700009002', 'Fleet Driver', 'customer', 'hash', 0, 50000)",
    args: [driverId],
  });
  await client.execute({
    sql: "INSERT INTO users (id, phone, name, role, password_hash, wallet_balance, wallet_balance_sandbox) VALUES (?, '+256700009003', 'Fleet Rider', 'customer', 'hash', 0, 50000)",
    args: [custId],
  });

  // Seed driver's sandbox car work wallet so closeout can settle remaining rent.
  await creditProviderWorkWallet({
    providerType: "car",
    providerId: driverId,
    amount: 50000,
    environment: "sandbox",
    referenceType: "test_seed",
    referenceId: "seed-fl-1",
    idempotencyKey: "seed-fl-1",
    actorId: driverId,
    note: "Test seed",
    legacyUserId: driverId,
  });

  const catId = String((await client.execute("SELECT id FROM vehicle_categories LIMIT 1")).rows[0]?.id ?? "vcat-fl-1");
  const vehicleId = "veh-fl-1";
  await client.execute({
    sql: "INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, status) VALUES (?, ?, ?, 'UBX 901A', 'Toyota', 'Premio', 'approved')",
    args: [vehicleId, ownerId, catId],
  });

  const asgId = "vasg-fl-sbx";
  await client.execute({
    sql: `INSERT INTO vehicle_assignments
            (id, vehicle_id, driver_id, assigned_by, status, assigned_at, fee_type, rent_amount, rent_period, rent_paid_total, rent_paid_total_sandbox, environment)
          VALUES (?, ?, ?, ?, 'active', datetime('now', '-2 hours'), 'rent', 10000, 'day', 0, 0, 'sandbox')`,
    args: [asgId, vehicleId, driverId, ownerId],
  });

  const app = new Hono();
  app.route("/v1", dealRoutes);

  const ownerTok = await signToken({ sub: ownerId, role: "customer" });
  const driverTok = await signToken({ sub: driverId, role: "customer" });

  await t.test("sandbox ride settlement updates rent_paid_total_sandbox, not live rent_paid_total", async () => {
    const orderId = "ord-fl-sbx-1";
    const listId = "lst-fl-sbx-1";
    await client.execute({
      sql: "INSERT INTO lists (id, customer_id, title) VALUES (?, ?, 'Fleet test ride')",
      args: [listId, custId],
    });
    await client.execute({
      sql: `INSERT INTO orders (id, list_id, customer_id, rider_id, type, stage, delivery_fee, environment, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'parcel', 'Deliver', 5000, 'sandbox', datetime('now'), datetime('now'))`,
      args: [orderId, listId, custId, driverId],
    });
    await client.execute({
      sql: `INSERT INTO car_bookings (order_id, customer_id, category_id, vehicle_id, owner_id, driver_id, status)
            VALUES (?, ?, ?, ?, ?, ?, 'requested')`,
      args: [orderId, custId, catId, vehicleId, ownerId, driverId],
    });

    const settled = await settleCarBooking({ id: orderId, rider_id: driverId, environment: "sandbox" }, 5000, driverId);
    assert.equal(settled, true);

    const row = (await client.execute({
      sql: "SELECT rent_paid_total, rent_paid_total_sandbox FROM vehicle_assignments WHERE id = ?",
      args: [asgId],
    })).rows[0] as Record<string, unknown>;
    assert.equal(Number(row.rent_paid_total), 0, "live rent_paid_total must remain 0 after sandbox ride");
    assert.ok(Number(row.rent_paid_total_sandbox) > 0, "sandbox rent_paid_total_sandbox must reflect rent collected");
  });

  await t.test("GET /car/deals/owner and /car/deals/my read sandbox rentPaidTotal and match rentOwed", async () => {
    const ownerRes = await app.request("/v1/car/deals/owner", {
      headers: { Authorization: `Bearer ${ownerTok}` },
    });
    assert.equal(ownerRes.status, 200);
    const ownerJson = await ownerRes.json() as {
      environment: string;
      billingPolicy: string;
      reportedAt: string;
      vehicles: Array<{ id: string; driver: { rentPaidTotal: number; rentOwed: number } | null }>;
    };
    assert.equal(ownerJson.environment, "sandbox");
    assert.equal(ownerJson.billingPolicy, "started_period");
    assert.ok(ownerJson.reportedAt);
    const v = ownerJson.vehicles.find((x) => x.id === vehicleId);
    assert.ok(v?.driver);
    assert.ok(v.driver.rentPaidTotal > 0, "owner view should reflect sandbox rent already collected");
    assert.equal(v.driver.rentPaidTotal + v.driver.rentOwed, 10000);

    const myRes = await app.request("/v1/car/deals/my", {
      headers: { Authorization: `Bearer ${driverTok}` },
    });
    assert.equal(myRes.status, 200);
    const myJson = await myRes.json() as {
      environment: string;
      billingPolicy: string;
      connections: Array<{ assignmentId: string; rentPaidTotal: number; rentOwed: number }>;
    };
    assert.equal(myJson.environment, "sandbox");
    assert.equal(myJson.billingPolicy, "started_period");
    const conn = myJson.connections.find((x) => x.assignmentId === asgId);
    assert.ok(conn);
    assert.equal(conn.rentPaidTotal, v.driver.rentPaidTotal);
    assert.equal(conn.rentOwed, v.driver.rentOwed);
  });

  await t.test("endAssignment in sandbox settles remaining rent against rent_paid_total_sandbox only", async () => {
    const ended = await endAssignment(vehicleId, driverId, ownerId);
    assert.equal(ended, true);
    const row = (await client.execute({
      sql: "SELECT status, rent_paid_total, rent_paid_total_sandbox, rent_unpaid_at_end FROM vehicle_assignments WHERE id = ?",
      args: [asgId],
    })).rows[0] as Record<string, unknown>;
    assert.equal(row.status, "ended");
    assert.equal(Number(row.rent_paid_total), 0, "live rent_paid_total must stay 0");
    assert.equal(Number(row.rent_paid_total_sandbox), 10000, "full 1-day sandbox rent collected on closeout");
    assert.equal(Number(row.rent_unpaid_at_end ?? 0), 0);
  });
});
