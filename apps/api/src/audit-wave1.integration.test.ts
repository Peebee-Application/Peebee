import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import app from "./app.js";
import { signToken } from "./auth/jwt.js";
import { setD1Binding, type D1Database } from "./db/client.js";
import { splitSqlStatements } from "./db/split-sql.js";
import { resetSchemaCache } from "./lib/schema.js";
import { invalidateSettingsCache } from "./lib/settings.js";
import { donate, sweepCauses } from "./channels/causes.js";
import { cancelCustomerOrder } from "./orders/time-fees.js";
import { creditProviderWorkWallet, providerWorkWalletBalance } from "./wallet/provider-work-wallet.js";

test("Audit Wave 1 critical fixes", async (t) => {
  const client = createClient({ url: "file::memory:" });
  const prevSecret = process.env.JWT_SECRET;
  const prevEnv = process.env.ENVIRONMENT;
  const prevCors = process.env.CORS_ORIGINS;
  const prevYoSecret = process.env.YO_CALLBACK_SECRET;
  const prevFlwSecret = process.env.FLUTTERWAVE_WEBHOOK_SECRET;
  process.env.JWT_SECRET = "audit-wave-1-test-secret";
  process.env.YO_CALLBACK_SECRET = "yo-test-secret";
  process.env.FLUTTERWAVE_WEBHOOK_SECRET = "flw-test-hash";

  try {
    for (const file of readdirSync(join(process.cwd(), "src/db/migrations")).filter((f) => f.endsWith(".sql")).sort()) {
      for (const sql of splitSqlStatements(readFileSync(join(process.cwd(), "src/db/migrations", file), "utf8"))) {
        await client.execute(sql);
      }
    }
    resetSchemaCache();
    invalidateSettingsCache();

    const prepare = (sql: string) => ({
      sql,
      args: [] as unknown[],
      bind(...args: unknown[]) {
        this.args = args;
        return this;
      },
      async all() {
        const r = await client.execute({ sql: this.sql, args: this.args as InArgs });
        return { results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid ?? 0) } };
      },
    });
    setD1Binding({
      prepare,
      async batch(statements: ReturnType<typeof prepare>[]) {
        const queries = statements.map(({ sql, args }) => ({ sql, args: args as InArgs }));
        return (await client.batch(queries, "write")).map((r) => ({
          results: r.rows,
          success: true,
          meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid ?? 0) },
        }));
      },
    } as unknown as D1Database);

    // Seed users
    for (const [id, phone, role, wallet, credit] of [
      ["w1-customer", "+256700100001", "customer", 100_000, 0],
      ["w1-rider", "+256700100002", "rider", 0, 0],
      ["w1-owner", "+256700100003", "customer", 0, 0],
      ["w1-driver", "+256700100004", "rider", 200_000, 0],
      ["w1-donor", "+256700100005", "customer", 5_000, 0],
    ] as const) {
      await client.execute({
        sql: "INSERT INTO users (id, phone, name, password_hash, role, wallet_balance, credit_balance) VALUES (?, ?, ?, 'hash', ?, ?, ?)",
        args: [id, phone, id, role, wallet, credit],
      });
    }
    await client.execute("INSERT INTO riders (user_id, verified, wallet_balance) VALUES ('w1-rider', 1, 0), ('w1-driver', 1, 0)");

    const riderToken = await signToken({ sub: "w1-rider", role: "rider" });
    const driverToken = await signToken({ sub: "w1-driver", role: "rider" });

    // C1: Concurrent POST /v1/orders/:id/settle credits rider wallet exactly once
    await t.test("C1: concurrent order settle credits rider exactly once", async () => {
      await client.execute("INSERT INTO lists (id, customer_id, title) VALUES ('w1-list-1', 'w1-customer', 'Parcel')");
      await client.execute(
        `INSERT INTO orders (id, list_id, customer_id, rider_id, stage, type, payment_rail, estimated_total, final_total, delivery_fee, environment)
         VALUES ('w1-ord-1', 'w1-list-1', 'w1-customer', 'w1-rider', 'Handover', 'parcel', 'escrow', 15000, 15000, 15000, 'live')`,
      );
      await client.execute(
        `INSERT INTO payments (id, order_id, type, provider, amount, currency, status)
         VALUES ('w1-pay-1', 'w1-ord-1', 'collection', 'wallet', 15000, 'UGX', 'successful')`,
      );

      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          app.request("/v1/orders/w1-ord-1/settle", {
            method: "POST",
            headers: { Authorization: `Bearer ${riderToken}` },
          }),
        ),
      );
      for (const res of responses) assert.equal(res.status, 200);

      const bal = Number((await client.execute("SELECT wallet_balance FROM riders WHERE user_id = 'w1-rider'")).rows[0].wallet_balance);
      assert.equal(bal, 15_000, "rider wallet should be credited exactly once across concurrent settle calls");
    });

    // C2: Concurrent failed rider withdrawal refresh credits rider wallet exactly once
    await t.test("C2: concurrent failed withdrawal refresh refunds rider exactly once", async () => {
      await client.execute("UPDATE riders SET wallet_balance = 10000 WHERE user_id = 'w1-rider'");
      // Pick a provider_ref that deterministically hashes to FAILED in yo_mock (stableHash % 100 < 8)
      let failRef = "w1-fail-0";
      for (let i = 0; i < 500; i++) {
        const candidate = `w1-fail-${i}`;
        let h = 0;
        for (let j = 0; j < candidate.length; j++) h = (h * 31 + candidate.charCodeAt(j)) >>> 0;
        if (h % 100 < 8) {
          failRef = candidate;
          break;
        }
      }
      await client.execute({
        sql: `INSERT INTO wallet_withdrawals (id, rider_id, amount, msisdn, provider, provider_ref, status, environment, created_at)
              VALUES ('w1-wd-1', 'w1-rider', 25000, '256700100002', 'yo_mock', ?, 'pending', 'live', datetime('now', '-5 minutes'))`,
        args: [failRef],
      });
      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          app.request("/v1/riders/me/wallet/withdrawals/w1-wd-1/refresh", {
            headers: { Authorization: `Bearer ${riderToken}` },
          }),
        ),
      );
      for (const res of responses) assert.equal(res.status, 200);
      const wd = (await client.execute("SELECT status FROM wallet_withdrawals WHERE id = 'w1-wd-1'")).rows[0];
      const bal = Number((await client.execute("SELECT wallet_balance FROM riders WHERE user_id = 'w1-rider'")).rows[0].wallet_balance);
      assert.equal(wd.status, "failed", "mock withdrawal should resolve to failed");
      assert.equal(bal, 35_000, "failed withdrawal should refund rider wallet exactly once");
    });

    // C3: Cancelling an order paid with promotional credit restores credit_lots, not withdrawable cash
    await t.test("C3: cancelCustomerOrder restores promotional credit to credit_lots instead of cash wallet", async () => {
      await client.execute("UPDATE users SET wallet_balance = 50000, credit_balance = 0 WHERE id = 'w1-customer'");
      await client.execute("INSERT INTO lists (id, customer_id, title) VALUES ('w1-list-credit', 'w1-customer', 'Ride')");
      await client.execute(
        `INSERT INTO orders (id, list_id, customer_id, stage, type, payment_rail, estimated_total, delivery_fee, environment, is_ride)
         VALUES ('w1-ord-credit', 'w1-list-credit', 'w1-customer', 'Match', 'parcel', 'escrow', 10000, 10000, 'live', 1)`,
      );
      // Payment of 10,000: 7,000 from partner-locked credit + 3,000 from cash wallet
      await client.execute(
        `INSERT INTO payments (id, order_id, type, provider, amount, currency, status)
         VALUES ('w1-pay-credit', 'w1-ord-credit', 'collection', 'wallet', 10000, 'UGX', 'successful')`,
      );
      await client.execute(
        `INSERT INTO credit_lots (id, user_id, amount, remaining, source, partner_id, campaign, environment, expires_at)
         VALUES ('w1-lot-1', 'w1-customer', 7000, 0, 'promo', 'partner-xyz', 'camp-1', 'live', '2027-01-01 00:00:00')`,
      );
      await client.execute(
        `INSERT INTO credit_ledger (id, user_id, type, amount, balance_after, lot_id, order_id, note, environment)
         VALUES ('w1-cl-1', 'w1-customer', 'spend', -7000, 0, 'w1-lot-1', 'w1-ord-credit', 'Paid', 'live')`,
      );
      await client.execute(
        `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, order_id, note, environment)
         VALUES ('w1-wl-1', 'w1-customer', 'order_payment', -3000, 50000, 'w1-ord-credit', 'Paid', 'live')`,
      );

      const orderRow = (await client.execute("SELECT * FROM orders WHERE id = 'w1-ord-credit'")).rows[0] as Record<string, unknown>;
      const result = await cancelCustomerOrder(orderRow, "w1-customer", 0, { customerInitiated: true });
      assert.equal(result.error, undefined);

      const userAfter = (await client.execute("SELECT wallet_balance, credit_balance FROM users WHERE id = 'w1-customer'")).rows[0];
      assert.equal(Number(userAfter.wallet_balance), 53_000, "only the 3,000 cash portion should return to withdrawable wallet_balance");
      assert.equal(Number(userAfter.credit_balance), 7_000, "the 7,000 credit portion should return to credit_balance");

      const refundedLot = (await client.execute(
        "SELECT amount, remaining, partner_id, campaign, expires_at FROM credit_lots WHERE user_id = 'w1-customer' AND source = 'refund'",
      )).rows[0];
      assert.equal(Number(refundedLot.amount), 7_000);
      assert.equal(Number(refundedLot.remaining), 7_000);
      assert.equal(refundedLot.partner_id, "partner-xyz");
      assert.equal(refundedLot.expires_at, "2027-01-01 00:00:00");
    });

    // C4: Car rent payments across multiple periods actually debit driver and credit owner each time
    await t.test("C4: repeated car rent payments debit driver and credit owner on every period", async () => {
      await client.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('car_enabled', '1'), ('car_deals_enabled', '1')");
      invalidateSettingsCache();
      const catId = String((await client.execute("SELECT id FROM vehicle_categories LIMIT 1")).rows[0].id);
      await client.execute({
        sql: `INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, status)
              VALUES ('w1-veh-1', 'w1-owner', ?, 'UAZ 123A', 'Toyota', 'Wish', 'approved')`,
        args: [catId],
      });
      // Seed Car work wallet for driver using real helper
      await creditProviderWorkWallet({
        providerType: "car",
        providerId: "w1-driver",
        amount: 200_000,
        environment: "live",
        referenceType: "test_seed",
        referenceId: "w1-seed",
        idempotencyKey: "w1-seed-driver",
        legacyUserId: "w1-driver",
        actorId: "w1-driver",
        note: "Seed driver car wallet",
      });
      // Day 1: assigned 25 hours ago with 50,000/day rent -> 1 day (50,000) owed
      await client.execute(
        `INSERT INTO vehicle_assignments (id, vehicle_id, driver_id, status, assigned_at, fee_type, rent_amount, rent_period, rent_paid_total)
         VALUES ('w1-asgn-1', 'w1-veh-1', 'w1-driver', 'active', datetime('now', '-25 hours'), 'rent', 50000, 'day', 0)`,
      );

      const pay1 = await app.request("/v1/car/deals/rent/pay", {
        method: "POST",
        headers: { Authorization: `Bearer ${driverToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ assignmentId: "w1-asgn-1" }),
      });
      assert.equal(pay1.status, 200);

      // Advance to Day 2: assigned 50 hours ago -> another 50,000 owed
      await client.execute("UPDATE vehicle_assignments SET assigned_at = datetime('now', '-50 hours') WHERE id = 'w1-asgn-1'");

      const pay2 = await app.request("/v1/car/deals/rent/pay", {
        method: "POST",
        headers: { Authorization: `Bearer ${driverToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ assignmentId: "w1-asgn-1" }),
      });
      assert.equal(pay2.status, 200);

      const driverBal = await providerWorkWalletBalance("car", "w1-driver", "live");
      const ownerBal = await providerWorkWalletBalance("car", "w1-owner", "live");
      const rentPaid = Number((await client.execute("SELECT rent_paid_total FROM vehicle_assignments WHERE id = 'w1-asgn-1'")).rows[0].rent_paid_total);

      // 25h elapsed = 2 daily periods (100,000) on pay1; 50h elapsed = 3 daily periods (+50,000) on pay2.
      assert.equal(driverBal, 50_000, "driver should be debited on both pay1 (100,000) and pay2 (50,000)");
      assert.equal(ownerBal, 150_000, "owner should be credited on both pay1 (100,000) and pay2 (50,000)");
      assert.equal(rentPaid, 150_000);
    });

    // C5: Failed wallet donation inserts no pending row so sweepCauses() cannot refund un-debited funds
    await t.test("C5: failed wallet donation leaves no pending row for sweepCauses to refund", async () => {
      await client.execute(
        `INSERT INTO channels (id, owner_id, handle, display_name, status, environment)
         VALUES ('w1-ch-1', 'w1-owner', 'w1-cause-ch', 'W1 Channel', 'active', 'live')`,
      );
      await client.execute(
        `INSERT INTO causes (id, channel_id, owner_id, slug, title, story, goal_ugx, status, environment, ends_at)
         VALUES ('w1-cause-1', 'w1-ch-1', 'w1-owner', 'w1-cause', 'Test Cause', 'Test story', 500000, 'live', 'live', datetime('now', '+7 days'))`,
      );
      await client.execute(
        `INSERT OR REPLACE INTO settings (key, value) VALUES ('channels_config', '{"enabled":true,"causes":{"enabled":true}}')`,
      );
      invalidateSettingsCache();

      // Donor has only 5,000; donating 20,000 must fail with insufficient_wallet
      await assert.rejects(
        () => donate({ slug: "w1-cause", amountUgx: 20_000, method: "wallet", donorId: "w1-donor", requestKey: "fixture-insufficient-funds-request-0001" }),
        /insufficient_wallet|payment_not_completed/i,
      );

      const pendingCount = Number((await client.execute("SELECT COUNT(*) AS n FROM donations WHERE donor_id = 'w1-donor'")).rows[0].n);
      assert.equal(pendingCount, 0, "failed debit must not leave a pending donation row");

      const sweep = await sweepCauses();
      assert.equal(sweep.refunded, 0);
      const donorBal = Number((await client.execute("SELECT wallet_balance FROM users WHERE id = 'w1-donor'")).rows[0].wallet_balance);
      assert.equal(donorBal, 5_000, "donor balance must remain unchanged after sweepCauses");
    });

    // C6: Payment webhooks and anonymous practice sessions are not rejected by orderRoutes requireAuth
    await t.test("C6: payment webhooks and anonymous practice session bypass orderRoutes requireAuth", async () => {
      const yoRes = await app.request("/v1/payments/yo/callback?token=yo-test-secret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ external_reference: "unknown-ref" }),
      });
      assert.equal(yoRes.status, 200, "Yo! callback must succeed with valid callback token and no bearer token");

      const flwRes = await app.request("/v1/payments/flutterwave/callback", {
        method: "POST",
        headers: { "Content-Type": "application/json", "verif-hash": "flw-test-hash" },
        body: JSON.stringify({ data: { tx_ref: "unknown-ref" } }),
      });
      assert.equal(flwRes.status, 200, "Flutterwave callback must succeed with valid verif-hash and no bearer token");

      const practiceRes = await app.request("/v1/practice/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      assert.notEqual(practiceRes.status, 401, "Signed-out POST /v1/practice/session must not be blocked by requireAuth");
    });

    // C7: pharmacy.peebee.online is allowed by production CORS_ORIGINS and defaultOrigins
    await t.test("C7: pharmacy.peebee.online is allowed by production CORS", async () => {
      const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, ""));
      assert.ok(config.vars.CORS_ORIGINS.split(",").includes("https://pharmacy.peebee.online"));
      process.env.ENVIRONMENT = "production";
      process.env.CORS_ORIGINS = config.vars.CORS_ORIGINS;
      const preflight = await app.request("/v1/pharmacy/inventory", {
        method: "OPTIONS",
        headers: {
          Origin: "https://pharmacy.peebee.online",
          "Access-Control-Request-Method": "GET",
          "Access-Control-Request-Headers": "Authorization",
        },
      });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get("access-control-allow-origin"), "https://pharmacy.peebee.online");
    });
  } finally {
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
    if (prevEnv === undefined) delete process.env.ENVIRONMENT;
    else process.env.ENVIRONMENT = prevEnv;
    if (prevCors === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = prevCors;
    if (prevYoSecret === undefined) delete process.env.YO_CALLBACK_SECRET;
    else process.env.YO_CALLBACK_SECRET = prevYoSecret;
    if (prevFlwSecret === undefined) delete process.env.FLUTTERWAVE_WEBHOOK_SECRET;
    else process.env.FLUTTERWAVE_WEBHOOK_SECRET = prevFlwSecret;
  }
});
