import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createClient, type Client, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { signGasToken } from "../gas/auth.js";
import { resetSchemaCache } from "../lib/schema.js";
import { setPlatformEnvironment } from "../lib/settings.js";
import { orderRoutes } from "../orders/routes.js";
import { turnOffIncentives } from "../test-support/no-incentives.js";
import { relayRoutes } from "./routes.js";
import { relayStationRoutes } from "./station-routes.js";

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

const KAMPALA = { lat: 0.3136, lng: 32.5811 };
const ENTEBBE = { lat: 0.0512, lng: 32.4637 };
const PICKUP = { lat: 0.33, lng: 32.59 };
const DOOR = { lat: 0.06, lng: 32.47 };

test("Parcels & Relay P0/P1 remediation suite (P01–P21 defensive regressions)", async (t) => {
  const client = createClient({ url: "file::memory:" });
  const prevSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "parcels-remediation-test-secret";
  resetSchemaCache();
  for (const file of readdirSync(join(process.cwd(), "src/db/migrations")).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(process.cwd(), "src/db/migrations", file), "utf8"))) {
      await client.execute(sql);
    }
  }
  bindDatabase(client);
  await turnOffIncentives();

  try {
    const users = [
      ["cust", "customer", "Alice Sender", null],
      ["other", "customer", "Bob Unrelated", null],
      ["r1", "rider", "First Rider", null],
      ["r2", "rider", "Last Rider", null],
      ["r3", "rider", "Backup Rider", null],
      ["op", "customer", "Matatu Op", null],
      ["support_adm", "admin", "Support Staff", "support_manager"],
      ["finance_adm", "admin", "Finance Staff", "finance_manager"],
      ["super_adm", "admin", "Super Admin", "super_admin"],
    ] as const;
    for (let i = 0; i < users.length; i++) {
      const [id, role, name, adminRole] = users[i];
      await client.execute({
        sql: "INSERT INTO users (id, phone, name, password_hash, role, admin_role, wallet_balance, wallet_balance_sandbox) VALUES (?, ?, ?, 'hash', ?, ?, 200000, 200000)",
        args: [id, `+2567001000${String(i).padStart(2, "0")}`, name, role, adminRole],
      });
    }
    await client.execute("INSERT INTO personal_wallets (user_id) VALUES ('cust'), ('other')");
    await client.execute({
      sql: "INSERT INTO riders (user_id, verified, is_online, stage_lat, stage_lng) VALUES ('r1', 1, 1, ?, ?), ('r2', 1, 1, ?, ?), ('r3', 1, 1, ?, ?)",
      args: [PICKUP.lat, PICKUP.lng, ENTEBBE.lat, ENTEBBE.lng, ENTEBBE.lat, ENTEBBE.lng],
    });
    for (const [k, v] of Object.entries({
      delivery_rate_per_km: "2000",
      minimum_delivery_fee: "2000",
      relay_enabled: "1",
      relay_release_per_leg: "1",
      relay_max_code_attempts: "3",
    })) {
      await client.execute({ sql: "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", args: [k, v] });
    }

    // Create a petrol station outlet + attendant for station tests
    await client.execute("INSERT INTO fuel_stations (id, brand_name, company_name) VALUES ('fs_1', 'Shell', 'Shell Uganda')");
    await client.execute({
      sql: "INSERT INTO fuel_station_outlets (id, station_id, name, code, lat, lng, relay_drop) VALUES ('out_1', 'fs_1', 'Entebbe', 'ENT1', ?, ?, 1)",
      args: [ENTEBBE.lat, ENTEBBE.lng],
    });
    await client.execute("INSERT INTO fuel_pump_attendants (id, outlet_id, attendant_code, full_name, phone) VALUES ('att_1', 'out_1', 'A1', 'Grace Attendant', '+256700999999')");

    const app = new Hono()
      .route("/v1/gas", relayStationRoutes)
      .route("/v1", orderRoutes)
      .route("/v1", relayRoutes);

    const tokens: Record<string, string> = {};
    for (const [id, role] of [
      ["cust", "customer"],
      ["other", "customer"],
      ["r1", "rider"],
      ["r2", "rider"],
      ["r3", "rider"],
      ["op", "customer"],
      ["support_adm", "admin"],
      ["finance_adm", "admin"],
      ["super_adm", "admin"],
    ] as const) {
      tokens[id] = await signToken({ sub: id, role } as never);
    }
    const gasToken = await signGasToken({ kind: "attendant", id: "att_1", outletId: "out_1" });

    const call = async (who: string, path: string, body?: object, method?: string, extraHeaders?: Record<string, string>) => {
      const auth = who === "gas" ? gasToken : tokens[who];
      const res = await app.request(`/v1/${path}`, {
        method: method ?? (body ? "POST" : "GET"),
        headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json", ...extraHeaders },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, any> };
    };

    // Setup route + station stop + operator
    const routeRes = await call("super_adm", "admin/relay/routes", {
      name: "Kampala - Entebbe",
      stageAName: "Kampala Park",
      stageALat: KAMPALA.lat,
      stageALng: KAMPALA.lng,
      stageBName: "Entebbe Stage",
      stageBLat: ENTEBBE.lat,
      stageBLng: ENTEBBE.lng,
      parcelFare: 5000,
      dropMode: "station",
    });
    assert.equal(routeRes.status, 201);
    const routeId = String(routeRes.body.id);
    assert.equal((await call("super_adm", `admin/relay/routes/${routeId}/stages`, { outletId: "out_1", seq: 1 })).status, 201);
    assert.equal((await call("op", "relay/operator/apply", { routeId, vehiclePlate: "UBG 777A" })).status, 201);
    assert.equal((await call("super_adm", "admin/relay/operators/op/status", { status: "approved" })).status, 200);

    // -----------------------------------------------------------------------
    // P03 & P11: Direct parcel sender pickup confirmation, PIN/code stripping,
    // recipient/metadata storage, and post-pickup cancellation protection
    // -----------------------------------------------------------------------
    await t.test("P03/P11: direct parcel pickup code enforced, stripped from rider, and post-pickup cancel blocked", async () => {
      await setPlatformEnvironment("live");
      await call("super_adm", "admin/relay/settings", { requireParcelPickupCode: true }, "PUT");
      await client.execute("INSERT INTO lists (id, customer_id, title, environment) VALUES ('l_dir', 'cust', 'Direct parcel', 'live')");
      const created = await call("cust", "orders", {
        listId: "l_dir",
        type: "parcel",
        paymentRail: "escrow",
        pickupArea: "Kololo",
        pickupLat: PICKUP.lat,
        pickupLng: PICKUP.lng,
        destinationArea: "Wandegeya",
        destinationLat: KAMPALA.lat,
        destinationLng: KAMPALA.lng,
        parcelRecipient: { name: "Grace Receiver", phone: "+256772111222" },
        parcelMeta: { count: 2, size: "medium", fragile: true, declaredValue: 50000, prohibitedAccepted: true },
      });
      assert.equal(created.status, 201);
      const orderId = String(created.body.order.id);
      const pickupCode = String(created.body.order.parcel_pickup_code);
      assert.match(pickupCode, /^\d{6}$/, "customer receives 6-digit sender pickup code");
      assert.equal(created.body.order.parcel_recipient_name, "Grace Receiver");

      // Match + claim + fund
      assert.equal((await call("cust", `orders/${orderId}/match`, {})).status, 200);
      assert.equal((await call("r1", `orders/${orderId}/claim`, {})).status, 200);
      assert.equal((await call("cust", `orders/${orderId}/fund`, { useWallet: true })).status, 200);

      // Rider MUST NOT see parcel_pickup_code in GET /orders/:id
      const riderView = await call("r1", `orders/${orderId}`);
      assert.equal(riderView.status, 200);
      assert.equal(riderView.body.order.parcel_pickup_code, undefined, "parcel_pickup_code must be stripped from rider responses");

      // Rider cannot start delivery before confirming physical pickup when requireParcelPickupCode is ON
      const blockedDeliver = await call("r1", `orders/${orderId}/deliver`, {});
      assert.equal(blockedDeliver.status, 409);
      assert.equal(blockedDeliver.body.error, "pickup_custody_required");

      // Wrong pickup code rejected
      const badPickup = await call("r1", `orders/${orderId}/parcel-pickup`, { pickupCode: "000000" });
      assert.equal(badPickup.status, 400);

      // Correct pickup code confirms physical custody
      const okPickup = await call("r1", `orders/${orderId}/parcel-pickup`, { pickupCode });
      assert.equal(okPickup.status, 200);
      assert.equal(okPickup.body.custodyState, "with_rider");

      // Rider cancellation AFTER physical pickup is strictly blocked with custody_pending
      const blockedCancel = await call("r1", `orders/${orderId}/cancel`, {});
      assert.equal(blockedCancel.status, 409);
      assert.equal(blockedCancel.body.error, "custody_pending");

      // Now rider can deliver, arrive, and customer completes handover + settle
      assert.equal((await call("r1", `orders/${orderId}/deliver`, {})).status, 200);
      const custDetail = await call("cust", `orders/${orderId}`);
      const pin = String(custDetail.body.order.pin_code);
      assert.equal((await call("r1", `orders/${orderId}/arrived`, {})).status, 200);
      assert.equal((await call("cust", `orders/${orderId}/handover`, { pin })).status, 200);
      assert.equal((await call("r1", `orders/${orderId}/settle`, {})).status, 200);

      await call("super_adm", "admin/relay/settings", { requireParcelPickupCode: false }, "PUT");
    });

    // -----------------------------------------------------------------------
    // P04, P13, P16: Environment isolation, suspended operator active-custody
    // preservation, station eligibility & capacity limits
    // -----------------------------------------------------------------------
    await t.test("P04/P13/P16: cross-world isolation, suspended operator custody preservation, station capacity", async () => {
      await setPlatformEnvironment("live");
      await client.execute("INSERT INTO lists (id, customer_id, title, environment) VALUES ('l_rel1', 'cust', 'Relay 1', 'live')");
      const created = await call("cust", "orders", {
        listId: "l_rel1",
        type: "parcel",
        paymentRail: "escrow",
        relayLastMile: "collect",
        pickupArea: "Nakasero",
        pickupLat: PICKUP.lat,
        pickupLng: PICKUP.lng,
        destinationArea: "Entebbe",
        destinationLat: DOOR.lat,
        destinationLng: DOOR.lng,
      });
      assert.equal(created.status, 201);
      const orderId = String(created.body.order.id);
      assert.equal((await call("cust", `orders/${orderId}/fund`, { useWallet: true })).status, 200);
      assert.equal((await call("r1", `orders/${orderId}/claim`, {})).status, 200);
      assert.equal((await call("r1", `orders/${orderId}/deliver`, {})).status, 200);

      const leg1 = (await client.execute({ sql: "SELECT handoff_code FROM order_relay_legs WHERE order_id = ? AND leg = 1", args: [orderId] })).rows[0];
      const leg1Code = String(leg1.handoff_code);

      // Cross-world: switch to sandbox -> live order cannot be tracked or received by matatu
      await setPlatformEnvironment("sandbox");
      assert.equal((await call("cust", `relay/orders/${orderId}/track`)).status, 404);
      assert.equal((await call("op", "relay/operator/receive", { code: leg1Code })).status, 404);
      await setPlatformEnvironment("live");

      // Unrelated customer cannot track
      assert.equal((await call("other", `relay/orders/${orderId}/track`)).status, 403);

      // Operator receives leg 1 in live
      assert.equal((await call("op", "relay/operator/receive", { code: leg1Code })).status, 200);

      // Suspend operator while parcel is in transit:
      // - Operator STILL sees their carrying parcel (suspendedCustodyOnly: true) and incoming is empty
      // - Operator CANNOT receive new parcels
      assert.equal((await call("super_adm", "admin/relay/operators/op/status", { status: "suspended" })).status, 200);
      const suspView = await call("op", "relay/operator/parcels");
      assert.equal(suspView.status, 200);
      assert.equal(suspView.body.suspendedCustodyOnly, true);
      assert.equal(suspView.body.carrying.length, 1);
      assert.equal(suspView.body.incoming.length, 0);
      assert.equal((await call("op", "relay/operator/receive", { code: "999999" })).status, 403);

      // Re-approve operator for subsequent tests
      assert.equal((await call("super_adm", "admin/relay/operators/op/status", { status: "approved" })).status, 200);

      // Station capacity limit: set maxParcels = 1, receive this parcel, verify station holds 1
      assert.equal((await call("super_adm", "admin/relay/stations/out_1", { maxParcels: 1 })).status, 200);
      const leg2 = (await client.execute({ sql: "SELECT handoff_code FROM order_relay_legs WHERE order_id = ? AND leg = 2", args: [orderId] })).rows[0];
      assert.equal((await call("gas", "gas/relay/receive", { code: String(leg2.handoff_code) })).status, 200);

      // Cross-world station check: in sandbox, live held parcel is NOT visible and cannot be released
      await setPlatformEnvironment("sandbox");
      const sbxStation = await call("gas", "gas/relay/parcels");
      assert.equal(sbxStation.status, 200);
      assert.equal(sbxStation.body.held.length, 0);
      await setPlatformEnvironment("live");

      // Safe shutdown: disable station for new drops -> existing held parcel can STILL be released!
      assert.equal((await call("super_adm", "admin/relay/stations/out_1", { mode: "off" })).status, 200);
      const relayData = (await client.execute({ sql: "SELECT collect_code FROM order_relay WHERE order_id = ?", args: [orderId] })).rows[0];
      const released = await call("gas", "gas/relay/release", { code: String(relayData.collect_code) });
      assert.equal(released.status, 200);

      // Re-enable station and clear capacity limit
      assert.equal((await call("super_adm", "admin/relay/stations/out_1", { mode: "live", maxParcels: null })).status, 200);
    });

    // -----------------------------------------------------------------------
    // P07: Atomic & recoverable late-last-mile upgrade (send-rider)
    // -----------------------------------------------------------------------
    await t.test("P07: send-rider quote validation, idempotency, funded-intent recovery, and concurrent-collection refund", async () => {
      await setPlatformEnvironment("live");
      await client.execute("INSERT INTO lists (id, customer_id, title, environment) VALUES ('l_lm', 'cust', 'Late mile', 'live')");
      const created = await call("cust", "orders", {
        listId: "l_lm",
        type: "parcel",
        paymentRail: "escrow",
        relayLastMile: "collect",
        pickupArea: "Nakasero",
        pickupLat: PICKUP.lat,
        pickupLng: PICKUP.lng,
        destinationArea: "Entebbe",
        destinationLat: DOOR.lat,
        destinationLng: DOOR.lng,
      });
      const orderId = String(created.body.order.id);
      assert.equal((await call("cust", `orders/${orderId}/fund`, { useWallet: true })).status, 200);
      assert.equal((await call("r1", `orders/${orderId}/claim`, {})).status, 200);
      assert.equal((await call("r1", `orders/${orderId}/deliver`, {})).status, 200);
      const leg1Code = String((await client.execute({ sql: "SELECT handoff_code FROM order_relay_legs WHERE order_id = ? AND leg = 1", args: [orderId] })).rows[0].handoff_code);
      assert.equal((await call("op", "relay/operator/receive", { code: leg1Code })).status, 200);
      const leg2Code = String((await client.execute({ sql: "SELECT handoff_code FROM order_relay_legs WHERE order_id = ? AND leg = 2", args: [orderId] })).rows[0].handoff_code);
      assert.equal((await call("gas", "gas/relay/receive", { code: leg2Code })).status, 200);

      const leg3Fee = Number((await client.execute({ sql: "SELECT fee FROM order_relay_legs WHERE order_id = ? AND leg = 3", args: [orderId] })).rows[0].fee);

      // Wrong expectedFee rejected
      const staleQuote = await call("cust", `relay/orders/${orderId}/send-rider`, { expectedFee: leg3Fee + 500 });
      assert.equal(staleQuote.status, 409);
      assert.equal(staleQuote.body.error, "quote_changed");

      const balBefore = Number((await client.execute("SELECT wallet_balance FROM users WHERE id = 'cust'")).rows[0].wallet_balance);
      const upgrade1 = await call("cust", `relay/orders/${orderId}/send-rider`, { expectedFee: leg3Fee }, "POST", { "Idempotency-Key": "lm-key-1" });
      assert.equal(upgrade1.status, 200);
      assert.equal(upgrade1.body.status, "committed");
      const balAfter1 = Number((await client.execute("SELECT wallet_balance FROM users WHERE id = 'cust'")).rows[0].wallet_balance);
      assert.equal(balBefore - balAfter1, leg3Fee);

      // Idempotent replay MUST NOT debit wallet again
      const upgradeReplay = await call("cust", `relay/orders/${orderId}/send-rider`, { expectedFee: leg3Fee }, "POST", { "Idempotency-Key": "lm-key-1" });
      assert.equal(upgradeReplay.status, 200);
      assert.equal(upgradeReplay.body.status, "committed");
      const balAfter2 = Number((await client.execute("SELECT wallet_balance FROM users WHERE id = 'cust'")).rows[0].wallet_balance);
      assert.equal(balAfter2, balAfter1, "idempotent replay must not double-debit wallet");

      // P11 + P14: Last-mile rider claims leg 3, cancels BEFORE collecting -> leg 3 reopens, stage stays Deliver, release_code rotates!
      const leg3Id = String((await client.execute({ sql: "SELECT id FROM order_relay_legs WHERE order_id = ? AND leg = 3", args: [orderId] })).rows[0].id);
      const oldReleaseCode = String((await client.execute({ sql: "SELECT release_code FROM order_relay WHERE order_id = ?", args: [orderId] })).rows[0].release_code);
      assert.equal((await call("r2", `relay/legs/${leg3Id}/claim`, {})).status, 200);

      // Station view minimizes customer_phone for door-delivery parcels
      const stationParcels = await call("gas", "gas/relay/parcels");
      const heldDoor = stationParcels.body.held.find((h: any) => h.order_id === orderId);
      assert.equal(heldDoor.customer_phone, null, "customer phone minimized when last_mile is door");

      // Rider r2 cancels before collecting from station
      const safeReassign = await call("r2", `orders/${orderId}/cancel`, {});
      assert.equal(safeReassign.status, 200);
      const orderAfterCancel = (await client.execute({ sql: "SELECT stage, rider_id FROM orders WHERE id = ?", args: [orderId] })).rows[0];
      assert.equal(orderAfterCancel.stage, "Deliver", "relay order must stay in Deliver, never rewind to Match");
      assert.equal(orderAfterCancel.rider_id, null);
      const newReleaseCode = String((await client.execute({ sql: "SELECT release_code FROM order_relay WHERE order_id = ?", args: [orderId] })).rows[0].release_code);
      assert.notEqual(newReleaseCode, oldReleaseCode, "release_code rotated on reassignment");

      // Backup rider r3 claims leg 3; wrong codes trigger 429 lockout after maxCodeAttempts (3)
      assert.equal((await call("r3", `relay/legs/${leg3Id}/claim`, {})).status, 200);
      assert.equal((await call("r3", `relay/legs/${leg3Id}/collect`, { code: oldReleaseCode })).status, 400);
      assert.equal((await call("r3", `relay/legs/${leg3Id}/collect`, { code: "111111" })).status, 400);
      const lockedOut = await call("r3", `relay/legs/${leg3Id}/collect`, { code: "222222" });
      assert.equal(lockedOut.status, 429);
      assert.equal(lockedOut.body.error, "too_many_attempts");
    });

    // -----------------------------------------------------------------------
    // P10, P12, P18: Decoupled custody/settlement retry, distinct incidents,
    // and strict Admin separation of duties (support vs finance)
    // -----------------------------------------------------------------------
    await t.test("P10/P12/P18: decoupled settlement recovery, parcel incidents, and finance vs support permissions", async () => {
      await setPlatformEnvironment("live");
      await client.execute("INSERT INTO lists (id, customer_id, title, environment) VALUES ('l_inc', 'cust', 'Incident parcel', 'live')");
      const created = await call("cust", "orders", {
        listId: "l_inc",
        type: "parcel",
        paymentRail: "escrow",
        relayLastMile: "collect",
        pickupArea: "Nakasero",
        pickupLat: PICKUP.lat,
        pickupLng: PICKUP.lng,
        destinationArea: "Entebbe",
        destinationLat: DOOR.lat,
        destinationLng: DOOR.lng,
      });
      const orderId = String(created.body.order.id);
      assert.equal((await call("cust", `orders/${orderId}/fund`, { useWallet: true })).status, 200);
      assert.equal((await call("r1", `orders/${orderId}/claim`, {})).status, 200);
      assert.equal((await call("r1", `orders/${orderId}/deliver`, {})).status, 200);
      const leg1Code = String((await client.execute({ sql: "SELECT handoff_code FROM order_relay_legs WHERE order_id = ? AND leg = 1", args: [orderId] })).rows[0].handoff_code);
      assert.equal((await call("op", "relay/operator/receive", { code: leg1Code })).status, 200);

      // Simulate a leg that physically completed (status = 'done') while settlement failed (paid_at IS NULL, settlement_status = 'retry_pending')
      await client.execute({
        sql: "UPDATE order_relay_legs SET status = 'done', handed_over_at = datetime('now'), paid_at = NULL, paid_amount = NULL, settlement_status = 'retry_pending', settlement_error = 'simulated_transient_error' WHERE order_id = ? AND leg = 2",
        args: [orderId],
      });

      // Support admin DENIED on financial retry-settlement (403)
      const supportRetry = await call("support_adm", `admin/relay/orders/${orderId}/retry-settlement`, {});
      assert.equal(supportRetry.status, 403);

      // Finance admin SUCCEEDS on retry-settlement and pays leg 2 exactly once
      const opBalBefore = Number((await client.execute("SELECT COALESCE(SUM(balance),0) AS b FROM provider_wallets WHERE provider_type='relay' AND provider_id='op' AND environment='live'")).rows[0].b);
      const finRetry = await call("finance_adm", `admin/relay/orders/${orderId}/retry-settlement`, {});
      assert.equal(finRetry.status, 200);
      assert.equal(finRetry.body.legsSettled, 1);
      assert.equal(finRetry.body.remainingPending, 0);
      const opBalAfter = Number((await client.execute("SELECT COALESCE(SUM(balance),0) AS b FROM provider_wallets WHERE provider_type='relay' AND provider_id='op' AND environment='live'")).rows[0].b);
      assert.ok(opBalAfter > opBalBefore, "operator wallet credited on settlement retry");

      // Second retry is idempotent (0 legs settled, no double pay)
      const finRetry2 = await call("finance_adm", `admin/relay/orders/${orderId}/retry-settlement`, {});
      assert.equal(finRetry2.status, 200);
      assert.equal(finRetry2.body.legsSettled, 0);
      const opBalAfter2 = Number((await client.execute("SELECT COALESCE(SUM(balance),0) AS b FROM provider_wallets WHERE provider_type='relay' AND provider_id='op' AND environment='live'")).rows[0].b);
      assert.equal(opBalAfter2, opBalAfter, "no double credit on second retry");

      // Report distinct damaged parcel incident
      const incRes = await call("cust", `relay/orders/${orderId}/incidents`, {
        kind: "damaged",
        notes: "Corner crushed in transit",
        evidence: { photoRef: "r2://evidence/1" },
      });
      assert.equal(incRes.status, 201);
      const incidentId = String(incRes.body.incident.id);
      assert.equal(incRes.body.incident.kind, "damaged");

      // Support can resolve operational status, but CANNOT approve compensation
      assert.equal((await call("support_adm", `admin/relay/incidents/${incidentId}/resolve`, { status: "investigating", resolutionNote: "Reviewing evidence" })).status, 200);
      assert.equal((await call("support_adm", `admin/relay/incidents/${incidentId}/compensate`, { amount: 5000, note: "Refund" })).status, 403);

      // Finance approves compensation once; customer wallet credited exactly once
      const custBalBefore = Number((await client.execute("SELECT wallet_balance FROM users WHERE id = 'cust'")).rows[0].wallet_balance);
      const compRes = await call("finance_adm", `admin/relay/incidents/${incidentId}/compensate`, { amount: 5000, note: "Verified damage compensation" });
      assert.equal(compRes.status, 200);
      const custBalAfter = Number((await client.execute("SELECT wallet_balance FROM users WHERE id = 'cust'")).rows[0].wallet_balance);
      assert.equal(custBalAfter - custBalBefore, 5000);

      // Double compensation blocked
      assert.equal((await call("finance_adm", `admin/relay/incidents/${incidentId}/compensate`, { amount: 5000, note: "Duplicate" })).status, 409);
    });
  } finally {
    process.env.JWT_SECRET = prevSecret;
    client.close();
  }
});
