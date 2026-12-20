import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createClient, type Client, type InArgs } from "@libsql/client/node";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { resetWorkSchemaCache } from "./service.js";
import { jobView } from "./jobs.js";
import {
  cancelOpenLaundryLegs,
  confirmLaundryPickupHandover,
  createLaundryRiderLeg,
  laundryOrderFor,
  planLaundryCancel,
  planLaundrySettlement,
} from "./laundry-orders.js";

process.env.JWT_SECRET = "laundry-journeys-test-secret";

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
    async batch(statements: ReturnType<typeof prepare>[]) {
      const results = await client.batch(statements.map(({ sql, args }) => ({ sql, args: args as InArgs })), "write");
      return results.map((result) => ({ results: result.rows, success: true, meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) } }));
    },
  } as unknown as D1Database);
}

async function setup() {
  resetSchemaCache();
  resetWorkSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const migrations = join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) await client.execute(sql);
  }
  bindDatabase(client);

  await client.execute({
    sql: "INSERT INTO users (id, phone, name, role, password_hash, wallet_balance) VALUES (?, ?, ?, 'customer', 'x', 200000), (?, ?, ?, 'customer', 'x', 0), (?, ?, ?, 'customer', 'x', 0)",
    args: ["cust", "+256700000001", "Customer", "pro", "+256700000002", "Provider", "r1", "+256700000003", "Pickup rider"],
  });
  await client.execute({ sql: "INSERT INTO users (id, phone, name, role, password_hash, wallet_balance) VALUES (?, ?, ?, 'customer', 'x', 0)", args: ["r2", "+256700000004", "Return rider"] });
  await client.execute({ sql: "INSERT INTO riders (user_id, verified, is_online) VALUES ('r1', 1, 1), ('r2', 1, 1)", args: [] });
  await client.execute({
    sql: `INSERT OR IGNORE INTO work_services (id, type, category, name, description, pricing_mode, unit_label, unit_price_ugx, callout_fee_ugx, min_quantity, max_quantity, sort_order, active)
          VALUES ('wsv_laundry_order', 'laundry', 'laundry', 'Laundry', '', 'fixed', 'order', 20000, 0, 1, 1, 1, 1)`,
    args: [],
  });
  await client.execute({
    sql: `INSERT INTO work_providers (id, user_id, kind, display_name, status, address, lat, lng) VALUES ('wp1', 'pro', 'individual', 'Soap & Fold', 'approved', 'Kololo laundry', 0.33, 32.58)`,
    args: [],
  }).catch(async () => {
    // Some columns may differ; insert the required ones only.
    await client.execute({
      sql: `INSERT INTO work_providers (id, user_id, kind, display_name, status) VALUES ('wp1', 'pro', 'individual', 'Soap & Fold', 'approved')`,
      args: [],
    });
    await client.execute({ sql: "UPDATE work_providers SET address = 'Kololo laundry', lat = 0.33, lng = 32.58 WHERE id = 'wp1'", args: [] }).catch(() => undefined);
  });

  const goods = 20000;
  const ride = 4000;
  const fee = 1000;
  const held = goods + ride * 2 + fee; // customer pays both rides
  await client.execute({
    sql: `INSERT INTO work_jobs (id, customer_id, service_id, service_type, service_name, pricing_mode, matching_mode, status, address, area, lat, lng, unit_price_ugx, price_ugx, held_ugx, commission_percent, provider_id, environment)
          VALUES ('job1', 'cust', 'wsv_laundry_order', 'laundry', 'Laundry', 'fixed', 'broadcast', 'booked', 'Home in Ntinda', 'Ntinda', 0.36, 32.62, ?, ?, ?, 15, 'wp1', 'live')`,
    args: [goods, goods, held],
  });
  await client.execute({
    sql: `INSERT INTO laundry_orders (job_id, mode, pricing_mode, catalogue_total_ugx, goods_ugx, pickup_ride_ugx, delivery_ride_ugx, customer_ride_ugx, provider_ride_ugx, fee_ugx, cancel_rule)
          VALUES ('job1', 'package', 'fixed', ?, ?, ?, ?, ?, 0, ?, 'refund')`,
    args: [goods, goods, ride, ride, ride * 2, fee],
  });
  await client.execute({
    sql: "INSERT INTO laundry_order_lines (id, job_id, kind, ref_id, name, count, unit_price_ugx, line_total_ugx) VALUES ('ln1', 'job1', 'package', 'pkg_single', 'Single load', 1, ?, ?)",
    args: [goods, goods],
  });

  return { client, goods, ride, fee, held };
}

test("laundry rider legs are prepaid, paid once per completion, and cancel refunds the rest", async () => {
  const { client, goods, ride, fee, held } = await setup();

  const pickupId = await createLaundryRiderLeg({
    jobId: "job1",
    leg: "pickup",
    customerId: "cust",
    provider: { id: "wp1", name: "Soap & Fold", address: "Kololo laundry", lat: 0.33, lng: 32.58 },
    customerAddress: "Home in Ntinda",
    customerArea: "Ntinda",
    customerLat: 0.36,
    customerLng: 32.62,
    rideFeeUgx: ride,
  });
  assert.ok(pickupId);
  const pickup = (await client.execute({ sql: "SELECT payment_rail, stage, matching_mode, pin_code, laundry_leg FROM orders WHERE id = ?", args: [pickupId] })).rows[0];
  assert.equal(pickup.payment_rail, "escrow");
  assert.equal(pickup.stage, "Match");
  assert.equal(pickup.matching_mode, "first_to_claim");
  assert.equal(pickup.laundry_leg, "pickup");
  assert.match(String(pickup.pin_code), /^\d{4}$/);
  const paid = (await client.execute({ sql: "SELECT status, type, amount FROM payments WHERE order_id = ?", args: [pickupId] })).rows[0];
  assert.equal(paid.type, "collection");
  assert.equal(paid.status, "successful");
  assert.equal(Number(paid.amount), ride);

  // Creating the same leg again is idempotent.
  const again = await createLaundryRiderLeg({
    jobId: "job1",
    leg: "pickup",
    customerId: "cust",
    provider: { id: "wp1", name: "Soap & Fold", address: "Kololo laundry", lat: 0.33, lng: 32.58 },
    customerAddress: "Home in Ntinda",
    rideFeeUgx: ride,
  });
  assert.equal(again, pickupId);

  // Rider claims and arrives; laundry confirms with the code; pickup rider is paid from the held ride fee.
  await client.execute({ sql: "UPDATE orders SET rider_id = 'r1', stage = 'Arrived' WHERE id = ?", args: [pickupId] });
  const tooSoon = await confirmLaundryPickupHandover("job1", "0000", "live");
  assert.equal(tooSoon.ok, false);
  const confirmed = await confirmLaundryPickupHandover("job1", String(pickup.pin_code), "live");
  assert.equal(confirmed.ok, true);
  const pickupAfter = (await client.execute({ sql: "SELECT stage FROM orders WHERE id = ?", args: [pickupId] })).rows[0];
  assert.equal(pickupAfter.stage, "Settle");
  const r1 = Number((await client.execute({ sql: "SELECT wallet_balance AS b FROM riders WHERE user_id = 'r1'", args: [] })).rows[0].b);
  assert.equal(r1, ride);
  const order = await laundryOrderFor("job1");
  assert.ok(order);
  assert.equal(Number(order.pickup_rider_paid_ugx), ride);

  // Confirming again does not pay twice.
  const againPay = await confirmLaundryPickupHandover("job1", String(pickup.pin_code), "live");
  assert.equal(againPay.ok, true);
  const r1b = Number((await client.execute({ sql: "SELECT wallet_balance AS b FROM riders WHERE user_id = 'r1'", args: [] })).rows[0].b);
  assert.equal(r1b, ride);

  const deliveryId = await createLaundryRiderLeg({
    jobId: "job1",
    leg: "delivery",
    customerId: "cust",
    provider: { id: "wp1", name: "Soap & Fold", address: "Kololo laundry", lat: 0.33, lng: 32.58 },
    customerAddress: "Home in Ntinda",
    returnAddress: "Work in Nakasero",
    returnArea: "Nakasero",
    returnLat: 0.32,
    returnLng: 32.58,
    rideFeeUgx: ride,
  });
  assert.ok(deliveryId);
  const delivery = (await client.execute({ sql: "SELECT destination_address, laundry_leg, payment_rail FROM orders WHERE id = ?", args: [deliveryId] })).rows[0];
  assert.equal(delivery.destination_address, "Work in Nakasero");
  assert.equal(delivery.laundry_leg, "delivery");
  assert.equal(delivery.payment_rail, "escrow");

  await client.execute({ sql: "UPDATE orders SET rider_id = 'r2', stage = 'Handover' WHERE id = ?", args: [deliveryId] });
  const { payLaundryRiderForLeg } = await import("./laundry-orders.js");
  await payLaundryRiderForLeg("job1", "delivery", "live");
  const r2 = Number((await client.execute({ sql: "SELECT wallet_balance AS b FROM riders WHERE user_id = 'r2'", args: [] })).rows[0].b);
  assert.equal(r2, ride);
  const settled = (await client.execute({ sql: "SELECT stage FROM orders WHERE id = ?", args: [deliveryId] })).rows[0];
  assert.equal(settled.stage, "Settle");

  const job = (await client.execute({ sql: "SELECT * FROM work_jobs WHERE id = 'job1'", args: [] })).rows[0] as Record<string, unknown>;
  const laundry = (await laundryOrderFor("job1"))!;
  const plan = planLaundrySettlement(job, laundry, { userId: "pro" }, { refundUgx: 0, to: "settled", disputed: false });
  assert.equal(plan.riderFeeUgx, ride * 2);
  const payout = plan.money.find((m) => m.kind === "payout")?.amount ?? 0;
  const refund = plan.money.find((m) => m.kind === "refund")?.amount ?? 0;
  assert.ok(payout > 0);
  assert.ok(payout + refund + plan.platformUgx + plan.riderFeeUgx === held || payout + plan.platformUgx + plan.riderFeeUgx === held - refund);

  // Unwashed cancel after pickup was paid: the customer gets the remainder, not the already-paid rider fee.
  const cancel = planLaundryCancel({ ...job, held_ugx: held }, laundry);
  const cancelRefund = cancel.money.find((m) => m.kind === "refund")?.amount ?? 0;
  assert.equal(cancelRefund, held - ride * 2);
});

test("cancelling a laundry job closes open rider legs", async () => {
  const { client, ride } = await setup();
  // Unique ids would collide with job1 from a second setup() in the same memory DB — each setup() is a new memory DB.
  const id = await createLaundryRiderLeg({
    jobId: "job1",
    leg: "pickup",
    customerId: "cust",
    provider: { id: "wp1", name: "Soap & Fold", address: "Kololo laundry" },
    customerAddress: "Home in Ntinda",
    rideFeeUgx: ride,
  });
  assert.ok(id);
  await cancelOpenLaundryLegs("job1", "cust");
  const row = (await client.execute({ sql: "SELECT stage FROM orders WHERE id = ?", args: [id] })).rows[0];
  assert.equal(row.stage, "Cancelled");
});

test("the Laundry customer sees a distinct return address; the laundry provider does not", async () => {
  const { client } = await setup();
  await client.execute("UPDATE laundry_orders SET return_address='Work in Nakasero', return_area='Nakasero' WHERE job_id='job1'");
  const job = (await client.execute("SELECT * FROM work_jobs WHERE id='job1'")).rows[0];
  const customer = await jobView(job, "customer");
  const provider = await jobView(job, "provider", { providerId: "wp1" });
  assert.equal(customer.address, "Home in Ntinda");
  assert.equal(customer.laundry?.returnAddress, "Work in Nakasero");
  assert.equal(provider.address, "Picked up and delivered by a Peebee rider");
  assert.equal(provider.laundry?.returnAddress, null);
  assert.equal(provider.laundry?.returnArea, null);
});
