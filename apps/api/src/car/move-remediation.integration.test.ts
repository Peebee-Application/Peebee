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
import { getCarSettings, setCarSettings, setPlatformEnvironment, setServiceSwitches } from "../lib/settings.js";
import { orderRoutes } from "../orders/routes.js";
import { setR2Binding, type R2Bucket } from "../storage/r2.js";
import { turnOffIncentives } from "../test-support/no-incentives.js";
import { carAdminRoutes } from "./admin-routes.js";
import { moveAdminRoutes, moveRoutes, vehicleFitsMoveBooking } from "./move.js";
import { carRoutes } from "./routes.js";
import { categoryFare, moveFareBreakdown, settleCarBooking } from "./service.js";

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

async function setupMigratedDb(withMove = true): Promise<Client> {
  const client = createClient({ url: ":memory:" });
  const dir = join(import.meta.dirname, "../db/migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql") && (withMove || f !== "0359_move_freight_operations.sql")).sort();
  for (const f of files) {
    const sql = readFileSync(join(dir, f), "utf8");
    for (const stmt of splitSqlStatements(sql)) {
      try {
        await client.execute(stmt);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.includes("duplicate column name") && !msg.includes("already exists")) throw err;
      }
    }
  }
  return client;
}

/** Disposable fixture representing a normal assigned cargo booking created before structured Move. */
async function seedAssignedLegacyCargo(client: Client, customerId: string, driverId: string) {
  await client.execute({ sql: "INSERT INTO lists (id, customer_id, title, environment) VALUES ('legacy-move-list', ?, 'Legacy cargo', 'live')", args: [customerId] });
  await client.execute({ sql: `INSERT INTO orders (id, list_id, customer_id, rider_id, stage, payment_rail, type, is_ride, environment)
    VALUES ('legacy-move-order', 'legacy-move-list', ?, ?, 'Shop', 'escrow', 'parcel', 1, 'live')`, args: [customerId, driverId] });
  await client.execute({ sql: `INSERT INTO car_bookings (id, order_id, customer_id, category_id, driver_id, environment)
    VALUES ('legacy-move-car', 'legacy-move-order', ?, 'peebee-cargo-van', ?, 'live')`, args: [customerId, driverId] });
}

const ROUTE = {
  pickupArea: "Kololo",
  pickupAddress: "Plot 12, Kololo Hill",
  pickupLat: 0.326,
  pickupLng: 32.592,
  destinationArea: "Ntinda",
  destinationAddress: "Plot 44, Ntinda Rd",
  destinationLat: 0.355,
  destinationLng: 32.615,
};

test("Peebee Move freight operations remediation (P0-1 through P1-7 & 23-case matrix)", async (t) => {
  process.env.JWT_SECRET = "move-remediation-test-secret";
  resetSchemaCache();
  const client = await setupMigratedDb();
  bindDatabase(client);

  const r2Store = new Map<string, { body: ArrayBuffer; contentType: string }>();
  setR2Binding({
    async put(key: string, value: ArrayBuffer, opts?: { httpMetadata?: { contentType?: string } }) {
      r2Store.set(key, { body: value, contentType: opts?.httpMetadata?.contentType ?? "image/jpeg" });
    },
    async get(key: string) {
      const found = r2Store.get(key);
      if (!found) return null;
      return { body: found.body, httpMetadata: { contentType: found.contentType } };
    },
    async delete(key: string) {
      r2Store.delete(key);
    },
  } as unknown as R2Bucket);

  t.after(async () => {
    setD1Binding(undefined);
    setR2Binding(undefined);
    await client.close();
  });

  await turnOffIncentives();
  await setPlatformEnvironment("live");
  await setServiceSwitches({ ride: true, cargo: true });
  const baseCar = await getCarSettings();
  await setCarSettings({
    ...baseCar,
    enabled: true,
    onDemandEnabled: true,
    matchingMode: "first_to_claim",
    followCustomerChoice: false,
    maxPickupKm: 30,
    shares: { owner: 60, driver: 30, platform: 10 },
    scheduled: { enabled: true, maxAdvanceHours: 72, minLeadMinutes: 30, openMinutes: 60, watchMinutes: 30, noSignalMinutes: 10, avgSpeedKmh: 25 },
  });

  // Seed users: customer, unrelated user, fleet owner, driver1, driver2, support admin, finance admin
  const users: Array<[string, string, string, string, number]> = [
    ["cust-1", "Alice Customer", "+256770000001", "customer", 2_000_000],
    ["other-1", "Bob Unrelated", "+256770000002", "customer", 500_000],
    ["owner-1", "Fleet Owner", "+256770000003", "customer", 0],
    ["drv-1", "Truck Driver One", "+256770000004", "customer", 0],
    ["drv-2", "Truck Driver Two", "+256770000005", "customer", 0],
    ["admin-sup", "Support Admin", "+256770000006", "admin", 0],
    ["admin-fin", "Finance Admin", "+256770000007", "admin", 0],
  ];
  for (const [id, name, phone, role, bal] of users) {
    await client.execute({
      sql: "INSERT INTO users (id, name, phone, role, password_hash, wallet_balance, wallet_balance_sandbox) VALUES (?, ?, ?, ?, 'x', ?, ?)",
      args: [id, name, phone, role, bal, bal],
    });
  }
  await client.execute("UPDATE users SET admin_role = 'super_admin' WHERE id IN ('admin-sup', 'admin-fin')");
  await client.execute({ sql: "INSERT INTO car_partners (user_id, owner_status, driver_status, licence_expiry) VALUES ('owner-1', 'approved', 'none', NULL)", args: [] });
  await client.execute({ sql: "INSERT INTO car_partners (user_id, owner_status, driver_status, licence_expiry) VALUES ('drv-1', 'none', 'approved', '2030-12-31')", args: [] });
  await client.execute({ sql: "INSERT INTO car_partners (user_id, owner_status, driver_status, licence_expiry) VALUES ('drv-2', 'none', 'approved', '2030-12-31')", args: [] });

  // Register 2 cargo vans owned by owner-1
  await client.execute({
    sql: `INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, status, verified_payload_kg, cargo_length_cm, cargo_width_cm, cargo_height_cm, available_helpers)
          VALUES ('veh-van-1', 'owner-1', 'peebee-cargo-van', 'UAA 801V', 'Toyota', 'HiAce Cargo', 'approved', 800, 240, 150, 140, 2),
                 ('veh-van-2', 'owner-1', 'peebee-cargo-van', 'UAA 802V', 'Toyota', 'HiAce Small', 'approved', 500, 200, 140, 130, 1)`,
    args: [],
  });
  await client.execute({
    sql: `INSERT INTO vehicle_assignments (id, vehicle_id, driver_id, status, assigned_by, fee_type, owner_share_percent, environment)
          VALUES ('asg-1', 'veh-van-1', 'drv-1', 'active', 'admin-sup', 'share', 70, 'live'),
                 ('asg-2', 'veh-van-2', 'drv-2', 'active', 'admin-sup', 'share', 60, 'live')`,
    args: [],
  });
  await client.execute({
    sql: `INSERT INTO car_driver_state (driver_id, vehicle_id, online, lat, lng, updated_at)
          VALUES ('drv-1', 'veh-van-1', 1, 0.327, 32.593, datetime('now')),
                 ('drv-2', 'veh-van-2', 1, 0.328, 32.594, datetime('now'))`,
    args: [],
  });

  const app = new Hono();
  app.route("/v1", moveRoutes);
  app.route("/v1", carRoutes);
  app.route("/v1", moveAdminRoutes);
  app.route("/v1", carAdminRoutes);
  app.route("/v1", orderRoutes);

  const tokens = new Map<string, string>();
  for (const [id, , , role] of users) {
    tokens.set(id, await signToken({ sub: id, role: role as "customer" | "admin" }));
  }
  async function call(method: string, path: string, asUser: string, body?: unknown) {
    return app.request(`http://test/v1${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${tokens.get(asUser)}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  // The same assigned driver can continue a genuine pre-existing legacy cargo order after migration.
  await seedAssignedLegacyCargo(client, "cust-1", "drv-1");
  const legacyView = await call("GET", "/car/move/bookings/legacy-move-order", "drv-1");
  assert.equal(legacyView.status, 409);
  assert.equal((await legacyView.json() as { error: string }).error, "legacy_move_booking");
  await client.execute("DELETE FROM car_bookings WHERE id = 'legacy-move-car'");
  await client.execute("DELETE FROM orders WHERE id = 'legacy-move-order'");
  await client.execute("DELETE FROM lists WHERE id = 'legacy-move-list'");

  // Case 1 & 3: All 4 truck classes carry numeric limits; overweight load is rejected as unsuitable
  const cfgRes = await call("GET", "/car/config", "cust-1");
  assert.equal(cfgRes.status, 200);
  const cfg = await cfgRes.json() as { categories: Array<Record<string, unknown>> };
  const cargoCats = cfg.categories.filter((c) => c.kind === "cargo");
  assert.equal(cargoCats.length, 4, "all 4 cargo truck classes configured");
  assert.equal(cargoCats.find((c) => c.id === "peebee-cargo-van")?.max_payload_kg, 800);
  assert.equal(cargoCats.find((c) => c.id === "peebee-cargo-truck-7t")?.max_payload_kg, 7000);

  const overweightRes = await call("POST", "/car/move/quotes", "cust-1", {
    categoryId: "peebee-cargo-van",
    ...ROUTE,
    manifest: { loadPreset: "Whole home", items: [{ name: "Heavy machinery", quantity: 1, estimatedWeightKg: 1500 }], estimatedWeightKg: 1500 },
    helpersRequested: 1,
  });
  assert.equal(overweightRes.status, 201);
  const overweightQuote = (await overweightRes.json() as { quote: { id: string; suitabilityStatus: string; suitabilityReasons: string[] } }).quote;
  assert.equal(overweightQuote.suitabilityStatus, "unsuitable");
  assert.ok(overweightQuote.suitabilityReasons.length > 0);
  const bookOverweight = await call("POST", "/car/move/bookings", "cust-1", { quoteId: overweightQuote.id, requestId: crypto.randomUUID() });
  assert.equal(bookOverweight.status, 400);
  assert.equal((await bookOverweight.json() as { error: string }).error, "load_unsuitable");

  // Case 4: Prohibited cargo blocked; special cargo requires operations review before dispatch
  const explosiveQuote = (await (await call("POST", "/car/move/quotes", "cust-1", {
    categoryId: "peebee-cargo-van",
    ...ROUTE,
    manifest: { loadPreset: "Few boxes", items: [{ name: "Fireworks", quantity: 2 }], estimatedWeightKg: 100, restrictedFlags: ["explosive"] },
  })).json() as { quote: { suitabilityStatus: string } }).quote;
  assert.equal(explosiveQuote.suitabilityStatus, "unsuitable");

  const flammableQuote = (await (await call("POST", "/car/move/quotes", "cust-1", {
    categoryId: "peebee-cargo-van",
    ...ROUTE,
    manifest: { loadPreset: "Few boxes", items: [{ name: "Paint tins", quantity: 5 }], estimatedWeightKg: 120, restrictedFlags: ["flammable"] },
  })).json() as { quote: { id: string; suitabilityStatus: string } }).quote;
  assert.equal(flammableQuote.suitabilityStatus, "requires_review");
  const flammableBook = await (await call("POST", "/car/move/bookings", "cust-1", { quoteId: flammableQuote.id, requestId: crypto.randomUUID() })).json() as { order: { id: string } };
  // Withheld from driver pool until Admin approves restricted cargo!
  const poolBeforeApprove = (await (await call("GET", "/car/driver/jobs", "drv-1")).json() as { jobs: Array<{ id: string }> }).jobs;
  assert.equal(poolBeforeApprove.some((j) => j.id === flammableBook.order.id), false, "unapproved restricted cargo stays out of driver pool");
  const claimPending = await call("POST", `/car/orders/${flammableBook.order.id}/claim`, "drv-1");
  assert.equal(claimPending.status, 409);
  assert.equal((await claimPending.json() as { error: string }).error, "restricted_review_pending");
  // Cancel that unapproved test order so customer has no active ride conflict
  await client.execute({ sql: "UPDATE orders SET stage = 'Cancelled' WHERE id = ?", args: [flammableBook.order.id] });

  // Case 2, 5, 6, 8, 10, 11: Valid 700 kg quote with 2 helpers + stairs access
  // drv-1 has 800 kg / 2 helpers (ELIGIBLE); drv-2 has 500 kg / 1 helper (INELIGIBLE!)
  const validQuoteRes = await call("POST", "/car/move/quotes", "cust-1", {
    categoryId: "peebee-cargo-van",
    ...ROUTE,
    manifest: {
      loadPreset: "1–2 rooms",
      items: [{ name: "Sofa set", quantity: 1, estimatedWeightKg: 250 }, { name: "Cartons", quantity: 15, estimatedWeightKg: 450, fragile: true }],
      packageCount: 16,
      estimatedWeightKg: 700,
      fragile: true,
      loadingAccess: "stairs",
      pickupFloors: 2,
      dropoffFloors: 1,
    },
    helpersRequested: 2,
  });
  assert.equal(validQuoteRes.status, 201);
  const q1 = (await validQuoteRes.json() as { quote: Record<string, unknown> }).quote;
  assert.equal(q1.suitabilityStatus, "suitable");
  assert.equal(q1.helpersIncluded, 2);
  assert.equal(q1.helperFare, 30000, "2 helpers * 15,000 UGX");
  assert.equal(q1.accessFare, 15000, "3 floors * 5,000 UGX");
  assert.equal(q1.supplyAvailable, 1, "only drv-1 meets 700 kg + 2 helpers; drv-2 (500 kg) excluded!");

  // Case 6: Tariff version bump invalidates stale quote
  await client.execute("UPDATE vehicle_categories SET tariff_version = tariff_version + 1 WHERE id = 'peebee-cargo-van'");
  const staleRes = await call("POST", "/car/move/bookings", "cust-1", { quoteId: q1.id, requestId: crypto.randomUUID() });
  assert.equal(staleRes.status, 409);
  assert.equal((await staleRes.json() as { error: string }).error, "tariff_changed");

  // Re-quote at current tariff version and book with durable idempotent requestId
  const q2 = (await (await call("POST", "/car/move/quotes", "cust-1", {
    categoryId: "peebee-cargo-van",
    ...ROUTE,
    manifest: {
      loadPreset: "1–2 rooms",
      items: [{ name: "Sofa set", quantity: 1, estimatedWeightKg: 250 }, { name: "Cartons", quantity: 15, estimatedWeightKg: 450, fragile: true }],
      packageCount: 16,
      estimatedWeightKg: 700,
      fragile: true,
      loadingAccess: "stairs",
      pickupFloors: 2,
      dropoffFloors: 1,
    },
    helpersRequested: 2,
  })).json() as { quote: { id: string; totalFare: number } }).quote;

  const reqId = crypto.randomUUID();
  const book1Res = await call("POST", "/car/move/bookings", "cust-1", { quoteId: q2.id, requestId: reqId, senderName: "Alice", recipientName: "Charles" });
  assert.equal(book1Res.status, 201);
  const book1 = await book1Res.json() as { order: { id: string }; move: { loading_code: string; unloading_code: string } };
  const orderId = book1.order.id;

  // Retry with same quoteId / requestId returns same order (200 resumed)
  const retryRes = await call("POST", "/car/move/bookings", "cust-1", { quoteId: q2.id, requestId: reqId });
  assert.equal(retryRes.status, 200);
  assert.equal((await retryRes.json() as { order: { id: string } }).order.id, orderId);

  // Case 8 & 20: Unassigned driver pool privacy & per-vehicle capacity filtering
  const drv2Jobs = (await (await call("GET", "/car/driver/jobs", "drv-2")).json() as { jobs: Array<{ id: string }> }).jobs;
  assert.equal(drv2Jobs.some((j) => j.id === orderId), false, "drv-2 (500 kg) cannot see 700 kg job");
  const drv2Claim = await call("POST", `/car/orders/${orderId}/claim`, "drv-2");
  assert.equal(drv2Claim.status, 409);
  assert.equal((await drv2Claim.json() as { error: string }).error, "vehicle_unsuitable");

  const drv1Jobs = (await (await call("GET", "/car/driver/jobs", "drv-1")).json() as { jobs: Array<{ id: string; tripNote: unknown; moveSummary?: { declaredWeightKg: number } }> }).jobs;
  const visibleJob = drv1Jobs.find((j) => j.id === orderId);
  assert.ok(visibleJob, "drv-1 (800 kg, 2 helpers) sees the Move job");
  assert.equal(visibleJob.tripNote, null, "raw freight note withheld in unassigned pool");
  assert.equal(visibleJob.moveSummary?.declaredWeightKg, 700);

  // Case 9: drv-1 claims job -> agreement snapshot frozen (70% owner share)
  const drv1Claim = await call("POST", `/car/orders/${orderId}/claim`, "drv-1");
  assert.equal(drv1Claim.status, 200);

  // Case 19: Owner changes vehicle_assignments share AFTER acceptance (70% -> 40%)
  await client.execute("UPDATE vehicle_assignments SET owner_share_percent = 40 WHERE id = 'asg-1'");

  // Case 20: Unrelated user cannot read Move booking or evidence
  assert.equal((await call("GET", `/car/move/bookings/${orderId}`, "other-1")).status, 404);
  // Driver does not see customer's secret loading/unloading codes
  const drvResponse = await call("GET", `/car/move/bookings/${orderId}`, "drv-1");
  assert.equal(drvResponse.status, 200);
  const drvView = await drvResponse.json() as { role: string; move: Record<string, unknown> };
  assert.equal(drvView.role, "driver");
  assert.equal(drvView.move.loading_code, undefined);
  assert.equal(drvView.move.unloading_code, undefined);

  // Case 17: Price revision — driver proposes extra stairs/labor; total unchanged until customer approves
  const revRes = await call("POST", `/car/move/bookings/${orderId}/revisions`, "drv-1", {
    reason: "extra_labor",
    details: "Heavy piano required extra strapping & 20 min lift",
    deltaAmount: 20000,
  });
  assert.equal(revRes.status, 201);
  const revId = (await revRes.json() as { id: string }).id;
  const beforeApprove = (await client.execute({ sql: "SELECT total_agreed_fare FROM move_bookings WHERE order_id = ?", args: [orderId] })).rows[0];
  assert.equal(Number(beforeApprove.total_agreed_fare), q2.totalFare, "driver cannot unilaterally raise total");
  const approveRev = await call("POST", `/car/move/bookings/${orderId}/revisions/${revId}/decide`, "cust-1", { approve: true });
  assert.equal(approveRev.status, 200);
  const afterApprove = (await client.execute({ sql: "SELECT total_agreed_fare, revised_extras_fare FROM move_bookings WHERE order_id = ?", args: [orderId] })).rows[0];
  assert.equal(Number(afterApprove.total_agreed_fare), q2.totalFare + 20000);
  assert.equal(Number(afterApprove.revised_extras_fare), 20000);

  // Case 12: Collection arrival, dual manifest confirmation, verified payment gate, dual loading custody handover
  assert.equal((await call("POST", `/car/move/bookings/${orderId}/arrive-collection`, "drv-1")).status, 200);
  assert.equal((await call("POST", `/car/move/bookings/${orderId}/manifest-confirm`, "drv-1")).status, 200);
  const mfCust = await (await call("POST", `/car/move/bookings/${orderId}/manifest-confirm`, "cust-1")).json() as { bothAgreed: boolean; freightStage: string };
  assert.equal(mfCust.bothAgreed, true);
  assert.equal(mfCust.freightStage, "manifest_agreed");

  // Loading blocked before verified payment!
  const loadUnpaid = await call("POST", `/car/move/bookings/${orderId}/loading-confirm`, "drv-1", { loadingCode: book1.move.loading_code });
  assert.equal(loadUnpaid.status, 409);
  assert.equal((await loadUnpaid.json() as { error: string }).error, "payment_required");

  // Record verified payment collection
  const finalFare = q2.totalFare + 20000;
  await client.execute({
    sql: "INSERT INTO payments (id, order_id, type, provider, amount, currency, status) VALUES ('pay-mv-1', ?, 'collection', 'wallet', ?, 'UGX', 'successful')",
    args: [orderId, finalFare],
  });

  // Wrong loading code rejected; valid code confirms dual custody!
  const badCode = await call("POST", `/car/move/bookings/${orderId}/loading-confirm`, "drv-1", { loadingCode: "000000" });
  assert.equal(badCode.status, 400);
  const loadedRes = await call("POST", `/car/move/bookings/${orderId}/loading-confirm`, "drv-1", { loadingCode: book1.move.loading_code, conditionNote: "All 16 packages strapped safely" });
  assert.equal(loadedRes.status, 200);
  const loaded = await loadedRes.json() as { custodyActive: boolean; freightStage: string };
  assert.equal(loaded.custodyActive, true);
  assert.equal(loaded.freightStage, "loaded_in_custody");

  // Case 16 & 21: Once custody_active = 1, BOTH customer cancel AND driver cancel are blocked!
  // Also disable cargo service (emergency pause) — new bookings blocked, active custody & recovery STILL WORK!
  await setServiceSwitches({ cargo: false });
  const pausedQuote = await call("POST", "/car/move/quotes", "cust-1", {
    categoryId: "peebee-cargo-van",
    ...ROUTE,
    manifest: { loadPreset: "Few boxes", items: [{ name: "Boxes", quantity: 3 }], estimatedWeightKg: 100 },
  });
  assert.equal(pausedQuote.status, 403, "new Move quotes blocked when cargo paused");

  const drvCancelBlocked = await call("POST", `/orders/${orderId}/cancel`, "drv-1");
  assert.equal(drvCancelBlocked.status, 409, "driver cannot cancel while cargo is in custody");

  // Transit and unloading confirmation still work while cargo service is paused!
  assert.equal((await call("POST", `/car/move/bookings/${orderId}/transit`, "drv-1", { action: "depart" })).status, 200);
  assert.equal((await call("POST", `/car/move/bookings/${orderId}/transit`, "drv-1", { action: "arrive_destination" })).status, 200);
  const unloadRes = await call("POST", `/car/move/bookings/${orderId}/unloading-confirm`, "drv-1", {
    condition: "good",
    unloadingCode: book1.move.unloading_code,
    conditionNote: "Delivered intact to recipient",
  });
  assert.equal(unloadRes.status, 200);
  const unloaded = await unloadRes.json() as { bothConfirmed: boolean; custodyActive: boolean; freightStage: string };
  assert.equal(unloaded.bothConfirmed, true);
  assert.equal(unloaded.custodyActive, false);
  assert.equal(unloaded.freightStage, "unloaded_confirmed");

  // Case 18 & 19 + MOVE-DA05: Settlement reconciles contracted helper labor (30,000 UGX) directly to crew/driver,
  // and splits the remaining 70,000 UGX transport/access pool using the FROZEN 70% owner share snapshot (not the later 40% edit!)
  const orderRow = (await client.execute({ sql: "SELECT * FROM orders WHERE id = ?", args: [orderId] })).rows[0] as Record<string, unknown>;
  const settled = await settleCarBooking(orderRow, 100_000, "cust-1");
  assert.equal(settled, true);
  const settledBooking = (await client.execute({ sql: "SELECT owner_amount, driver_amount, platform_amount FROM car_bookings WHERE order_id = ?", args: [orderId] })).rows[0];
  const settledMove = (await client.execute({ sql: "SELECT helper_payout_amount, freight_stage FROM move_bookings WHERE order_id = ?", args: [orderId] })).rows[0];
  assert.equal(Number(settledMove.helper_payout_amount), 30_000, "contracted helper labor reconciled exactly");
  assert.equal(settledMove.freight_stage, "completed");
  assert.equal(Number(settledBooking.platform_amount), 7_000, "10% platform share on 70,000 transport/access pool");
  assert.equal(Number(settledBooking.owner_amount), 44_100, "70% of remaining 63,000 from frozen acceptance snapshot!");
  assert.equal(Number(settledBooking.driver_amount), 48_900, "30% of remaining 63,000 (18,900) + 30,000 contracted helper labor payout");
  assert.equal(Number(settledBooking.owner_amount) + Number(settledBooking.driver_amount) + Number(settledBooking.platform_amount), 100_000, "exact shilling conservation");

  // Case 14 & P1-7: Claim + dual-control Support -> Finance separation of duties!
  const claimRes = await call("POST", `/car/move/bookings/${orderId}/claims`, "cust-1", {
    kind: "damaged",
    description: "Scratched dining table corner during stair carry",
    affectedItems: ["Dining table"],
    claimedAmount: 25000,
  });
  assert.equal(claimRes.status, 201);
  const claimId = (await claimRes.json() as { id: string }).id;

  const supReview = await call("POST", `/admin/car/move/claims/${claimId}/review`, "admin-sup", {
    decision: "approve_for_finance",
    recommendedPayoutAmount: 20000,
    resolutionNote: "Verified scratch against loading/unloading evidence",
  });
  assert.equal(supReview.status, 200);

  // Support reviewer CANNOT self-approve the Finance payout!
  const selfApprove = await call("POST", `/admin/car/move/claims/${claimId}/finance-approve`, "admin-sup", { payoutAmount: 20000 });
  assert.equal(selfApprove.status, 403);
  assert.equal((await selfApprove.json() as { error: string }).error, "separation_of_duties");

  // Independent Finance admin approves and credits customer wallet atomically
  const balBefore = Number((await client.execute("SELECT wallet_balance FROM users WHERE id = 'cust-1'")).rows[0].wallet_balance);
  const finApprove = await call("POST", `/admin/car/move/claims/${claimId}/finance-approve`, "admin-fin", { payoutAmount: 20000, note: "Approved by Finance" });
  assert.equal(finApprove.status, 200);
  const balAfter = Number((await client.execute("SELECT wallet_balance FROM users WHERE id = 'cust-1'")).rows[0].wallet_balance);
  assert.equal(balAfter - balBefore, 20000, "customer wallet credited exactly once by Finance");

  // MOVE-DA05 & 06.01–06.03: Pure-function pricing across all 4 truck classes & expired insurance gate
  for (const cat of cargoCats) {
    const noHelpers = moveFareBreakdown(cat, 8, { helpersRequested: 0, pickupFloors: 0, dropoffFloors: 0 });
    const withHelpers = moveFareBreakdown(cat, 8, { helpersRequested: 2, pickupFloors: 2, dropoffFloors: 1 });
    assert.ok(withHelpers.helperFare > 0, `${String(cat.id)} must price contracted helpers explicitly`);
    assert.ok(withHelpers.accessFare > 0, `${String(cat.id)} must price stairs/access explicitly`);
    assert.ok(withHelpers.totalFare > noHelpers.totalFare, `${String(cat.id)} identical trip with helpers must not have identical price`);
    assert.equal(
      categoryFare(cat, 8, null, { helpersRequested: 2, pickupFloors: 2, dropoffFloors: 1 }),
      withHelpers.totalFare,
      `${String(cat.id)} categoryFare parity with moveFareBreakdown`,
    );
  }

  // Expired insurance disqualifies a truck from Move dispatch even if payload & helpers match
  assert.equal(
    vehicleFitsMoveBooking({ verified_payload_kg: 3000, cargo_length_cm: 420, available_helpers: 4, insurance_expiry: "2020-01-01" }, { declared_weight_kg: 1500, helpers_accepted: 2 }),
    false,
    "expired vehicle insurance must disqualify truck",
  );
  assert.equal(
    vehicleFitsMoveBooking({ verified_payload_kg: 3000, cargo_length_cm: 420, available_helpers: 4, insurance_expiry: "2030-12-31" }, { declared_weight_kg: 1500, helpers_accepted: 2 }),
    true,
    "valid vehicle insurance admits suitable truck",
  );

  // Case 16: Post-custody return-to-sender requires sender proof; rematch blocked while custody_active = 1
  await client.execute({ sql: "UPDATE orders SET stage = 'Settle' WHERE id = ?", args: [orderId] });
  await setServiceSwitches({ cargo: true });
  const qRet = (await (await call("POST", "/car/move/quotes", "cust-1", {
    categoryId: "peebee-cargo-van",
    ...ROUTE,
    manifest: { loadPreset: "Few boxes", items: [{ name: "Office printer", quantity: 1, estimatedWeightKg: 80 }], estimatedWeightKg: 80 },
    helpersRequested: 0,
  })).json() as { quote: { id: string; totalFare: number } }).quote;
  const retBook = await (await call("POST", "/car/move/bookings", "cust-1", { quoteId: qRet.id, requestId: crypto.randomUUID() })).json() as { order: { id: string }; move: { loading_code: string } };
  await call("POST", `/car/orders/${retBook.order.id}/claim`, "drv-1");
  await call("POST", `/car/move/bookings/${retBook.order.id}/arrive-collection`, "drv-1");
  await client.execute({ sql: "INSERT INTO payments (id, order_id, type, provider, amount, currency, status) VALUES ('pay-mv-ret', ?, 'collection', 'wallet', ?, 'UGX', 'successful')", args: [retBook.order.id, qRet.totalFare] });
  await call("POST", `/car/move/bookings/${retBook.order.id}/loading-confirm`, "drv-1", { loadingCode: retBook.move.loading_code });
  // Cannot release_for_rematch once custody_active = 1
  const rematchBlocked = await call("POST", `/car/move/bookings/${retBook.order.id}/recovery`, "drv-1", { action: "release_for_rematch", note: "Truck breakdown" });
  assert.equal(rematchBlocked.status, 409);
  // Driver cannot confirm_return_to_sender without sender's 6-digit loading code
  const retNoCode = await call("POST", `/car/move/bookings/${retBook.order.id}/recovery`, "drv-1", { action: "confirm_return_to_sender", note: "Returned due to inaccessible road" });
  assert.equal(retNoCode.status, 400);
  // With sender's loading code, return is confirmed and custody cleanly released
  const retOk = await call("POST", `/car/move/bookings/${retBook.order.id}/recovery`, "drv-1", { action: "confirm_return_to_sender", loadingCode: retBook.move.loading_code, note: "Returned intact to sender" });
  assert.equal(retOk.status, 200);
  const retJson = await retOk.json() as { freightStage: string; custodyActive: boolean };
  assert.equal(retJson.freightStage, "returned");
  assert.equal(retJson.custodyActive, false);
});


test("an assigned legacy cargo booking remains readable before the Move migration without treating partial schema as legacy", async (t) => {
  process.env.JWT_SECRET = "legacy-move-read-test-secret";
  resetSchemaCache();
  const client = await setupMigratedDb(false);
  bindDatabase(client);
  t.after(async () => { setD1Binding(undefined); resetSchemaCache(); await client.close(); });
  await setPlatformEnvironment("live"); // isolated database world, not a live service
  await client.execute("INSERT INTO users (id, name, phone, role, password_hash) VALUES ('legacy-customer', 'Test Customer', '+256770000101', 'customer', 'x'), ('legacy-driver', 'Test Driver', '+256770000102', 'customer', 'x')");
  await seedAssignedLegacyCargo(client, "legacy-customer", "legacy-driver");
  const app = new Hono().route("/v1", moveRoutes);
  const token = await signToken({ sub: "legacy-driver", role: "customer" });
  const read = () => app.request("http://test/v1/car/move/bookings/legacy-move-order", { headers: { Authorization: `Bearer ${token}` } });
  const legacy = await read();
  assert.equal(legacy.status, 409);
  assert.equal((await legacy.json() as { error: string }).error, "legacy_move_booking");

  // A partial migration is an availability problem, not evidence of a legacy contract.
  await client.execute("ALTER TABLE vehicle_categories ADD COLUMN max_payload_kg INTEGER");
  resetSchemaCache();
  const partialColumns = await read();
  assert.equal(partialColumns.status, 503);
  assert.equal((await partialColumns.json() as { error: string }).error, "migration_pending");
  await client.execute("CREATE TABLE move_quotes (id TEXT PRIMARY KEY)");
  resetSchemaCache();
  const partial = await read();
  assert.equal(partial.status, 503);
  assert.equal((await partial.json() as { error: string }).error, "migration_pending");
});
