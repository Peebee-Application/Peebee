import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import { SignJWT } from "jose";
import app from "./app.js";
import { signToken } from "./auth/jwt.js";
import { setD1Binding, type D1Database } from "./db/client.js";
import { splitSqlStatements } from "./db/split-sql.js";
import { resetSchemaCache } from "./lib/schema.js";
import { invalidateSettingsCache } from "./lib/settings.js";
import { signMediaToken } from "./education/learning.js";
import { readAttempt } from "./education/quiz-engine.js";
import { payWithCreditAndCash } from "./offers/credit.js";
import { releaseOffers } from "./offers/service.js";
import { refundOrderToWallet } from "./wallet/service.js";

test("Audit Wave 2 security, privacy, and financial race fixes", async (t) => {
  const client = createClient({ url: "file::memory:" });
  const prevSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "audit-wave-2-test-secret";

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

    for (const [id, phone, role, wallet] of [
      ["w2-cust", "+256700200001", "customer", 200_000],
      ["w2-req", "+256700200002", "customer", 10_000],
      ["w2-merchant", "+256700200003", "customer", 0],
      ["w2-guest", "+256700200004", "customer", 0],
    ] as const) {
      await client.execute({
        sql: "INSERT INTO users (id, phone, name, password_hash, role, wallet_balance, status) VALUES (?, ?, ?, 'hash', ?, ?, 'active')",
        args: [id, phone, id, role, wallet],
      });
      await client.execute({
        sql: "INSERT OR IGNORE INTO personal_wallets (user_id, activated_by) VALUES (?, ?)",
        args: [id, id],
      });
    }

    const custToken = await signToken({ sub: "w2-cust", role: "customer" });

    // H1 & M1: /marketplace/stores and /restaurants strip secrets and phone numbers
    await t.test("H1 & M1: public store and restaurant endpoints omit secrets, internal IDs, and phone numbers", async () => {
      await client.execute(
        `INSERT INTO merchants (id, legal_name, display_name, status, environment) VALUES ('w2-merch-1', 'Audit Merchant', 'Audit Merchant', 'active', 'live')`,
      );
      await client.execute(
        `INSERT INTO stores (id, merchant_id, name, slug, category, phone, whatsapp_number, domain_verify_token, status, environment, listed_in_app, pro_tier, plan_legacy)
         VALUES ('w2-store-1', 'w2-merch-1', 'Audit Shop', 'audit-shop', 'stores', '+256700999111', '+256700999222', 'secret-dns-token', 'active', 'live', 1, 'pro_store', 1)`,
      );
      await client.execute(
        `INSERT INTO restaurants (id, owner_id, name, phone, status, environment)
         VALUES ('w2-rest-1', 'w2-merchant', 'Audit Kitchen', '+256700999333', 'active', 'live')`,
      );
      await client.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('service_food_enabled', '1')");
      invalidateSettingsCache();

      const storesRes = await app.request("/v1/marketplace/stores");
      assert.equal(storesRes.status, 200);
      const storesBody = (await storesRes.json()) as { stores: Array<Record<string, unknown>> };
      const store = storesBody.stores.find((s) => s.id === "w2-store-1");
      assert.ok(store, "store should be listed");
      assert.equal(store.domain_verify_token, undefined, "domain_verify_token must not be exposed");
      assert.equal(store.merchant_id, undefined, "merchant_id must not be exposed");
      assert.equal(store.phone, undefined, "phone must not be exposed on public store");
      assert.equal(store.whatsapp_number, undefined, "whatsapp_number must not be exposed on public store");

      const restRes = await app.request("/v1/restaurants", { headers: { Authorization: `Bearer ${custToken}` } });
      assert.equal(restRes.status, 200);
      const restBody = (await restRes.json()) as { restaurants: Array<Record<string, unknown>> };
      const rest = restBody.restaurants.find((r) => r.id === "w2-rest-1");
      assert.ok(rest, "restaurant should be listed");
      assert.equal(rest.phone, undefined, "phone must not be exposed on customer restaurant listing");
      assert.equal(rest.owner_id, undefined, "owner_id must not be exposed on customer restaurant listing");
    });

    // H2: Revoked token cannot resume support chat
    await t.test("H2: revoked token is rejected by support-chat/resume", async () => {
      await client.execute(
        `INSERT INTO support_chats (id, secret_hash, status, user_id, user_name, user_role, app)
         VALUES ('w2-chat-1', 'initial-hash', 'ai', 'w2-cust', 'w2-cust', 'customer', 'customer')`,
      );
      const revokedToken = await signToken({ sub: "w2-cust", role: "customer" });
      const payload = JSON.parse(Buffer.from(revokedToken.split(".")[1], "base64url").toString("utf8")) as { jti: string };
      await client.execute({
        sql: "INSERT INTO revoked_sessions (jti, user_id, expires_at) VALUES (?, 'w2-cust', datetime('now', '+1 day'))",
        args: [payload.jti],
      });

      const res = await app.request("/v1/support-chat/resume", {
        method: "POST",
        headers: { Authorization: `Bearer ${revokedToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ app: "customer" }),
      });
      assert.ok(res.status === 401 || res.status === 404, "revoked token must not resume a user's support chat");
      const hashAfter = String((await client.execute("SELECT secret_hash FROM support_chats WHERE id = 'w2-chat-1'")).rows[0].secret_hash);
      assert.equal(hashAfter, "initial-hash", "revoked token must not rotate support chat secret_hash");
    });

    // H3: Guest account claim cannot overwrite an existing password
    await t.test("H3: guest account claim refuses to overwrite an already-set password", async () => {
      await client.execute("UPDATE users SET password_set_at = datetime('now') WHERE id = 'w2-guest'");
      await client.execute("INSERT INTO lists (id, customer_id, title) VALUES ('w2-glist', 'w2-guest', 'Guest Order')");
      await client.execute(
        `INSERT INTO orders (id, list_id, customer_id, stage, type, payment_rail, estimated_total, delivery_fee, environment)
         VALUES ('w2-gord', 'w2-glist', 'w2-guest', 'Match', 'parcel', 'escrow', 10000, 10000, 'live')`,
      );
      await client.execute(
        `INSERT INTO guest_orders (order_id, user_id, tracking_code, name, phone, existing_account, account_activated_at)
         VALUES ('w2-gord', 'w2-guest', 'PB-W2TEST', 'Guest User', '+256700200004', 0, NULL)`,
      );

      const res = await app.request("/v1/guest/track/PB-W2TEST/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "+256700200004", password: "NewPassword123!" }),
      });
      assert.equal(res.status, 409, "guest claim must not overwrite an account that already has password_set_at");
    });

    // H4: Education JWT helpers fail closed when JWT_SECRET is missing
    await t.test("H4: education media/quiz JWT helpers fail closed when JWT_SECRET is unset", async () => {
      const saved = process.env.JWT_SECRET;
      delete process.env.JWT_SECRET;
      try {
        await assert.rejects(() => signMediaToken("u1", "l1"), /JWT_SECRET is not configured/);
        const forged = await new SignJWT({ lid: "l1", seed: 1 })
          .setProtectedHeader({ alg: "HS256" })
          .setSubject("u1")
          .setIssuer("peebee-api")
          .setAudience("peebee-learn-attempt")
          .sign(new TextEncoder().encode(""));
        assert.equal(await readAttempt(forged), null, "forged empty-secret token must be rejected");
      } finally {
        process.env.JWT_SECRET = saved;
      }
    });

    // H6: Concurrent customer withdrawals cannot exceed daily limit
    await t.test("H6: concurrent customer withdrawals cannot bypass dailyLimit", async () => {
      await client.execute("UPDATE users SET wallet_balance_sandbox = 150000 WHERE id = 'w2-cust'");
      await client.execute(
        `INSERT OR REPLACE INTO settings (key, value) VALUES
          ('platform_environment', 'sandbox'),
          ('credit_config', '${JSON.stringify({
            enabled: true,
            withdrawal: { enabled: true, minAmount: 10000, dailyLimit: 50000, lockDays: 0, maxSharePercent: 100, reviewIfWithinDays: 0 },
          })}')`,
      );
      invalidateSettingsCache();

      const responses = await Promise.all(
        Array.from({ length: 4 }, () =>
          app.request("/v1/wallet/withdraw", {
            method: "POST",
            headers: { Authorization: `Bearer ${custToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({ amount: 40_000, msisdn: "+256700200001" }),
          }),
        ),
      );
      const succeeded = responses.filter((r) => r.status === 200 || r.status === 201 || r.status === 202);
      assert.equal(succeeded.length, 1, "at most one 40,000 withdrawal should fit inside a 50,000 dailyLimit");
      const bal = Number((await client.execute("SELECT wallet_balance_sandbox FROM users WHERE id = 'w2-cust'")).rows[0].wallet_balance_sandbox);
      assert.equal(bal, 110_000);
      await client.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('platform_environment', 'live')");
      invalidateSettingsCache();
    });

    // H7: Concurrent refundOrderToWallet credits customer exactly once
    await t.test("H7: concurrent refundOrderToWallet refunds order exactly once", async () => {
      await client.execute("UPDATE users SET wallet_balance = 10000 WHERE id = 'w2-cust'");
      await client.execute("INSERT INTO lists (id, customer_id, title) VALUES ('w2-rlist', 'w2-cust', 'Refund Order')");
      await client.execute(
        `INSERT INTO orders (id, list_id, customer_id, stage, type, payment_rail, estimated_total, delivery_fee, environment)
         VALUES ('w2-rord', 'w2-rlist', 'w2-cust', 'Cancelled', 'parcel', 'escrow', 20000, 20000, 'live')`,
      );
      await client.execute(
        `INSERT INTO payments (id, order_id, type, provider, amount, currency, status)
         VALUES ('w2-rpay', 'w2-rord', 'collection', 'wallet', 20000, 'UGX', 'successful')`,
      );

      const results = await Promise.all(
        Array.from({ length: 4 }, () =>
          refundOrderToWallet({ orderId: "w2-rord", customerId: "w2-cust", actorId: "w2-cust", environment: "live" }),
        ),
      );
      const okCount = results.filter((r) => "refunded" in r).length;
      assert.equal(okCount, 1, "only one concurrent refund call should succeed");
      const bal = Number((await client.execute("SELECT wallet_balance FROM users WHERE id = 'w2-cust'")).rows[0].wallet_balance);
      assert.equal(bal, 30_000, "customer wallet should be credited exactly once");
    });

    // H8: Concurrent wallet request /pay transfers funds exactly once
    await t.test("H8: concurrent payment request pay transfers funds exactly once", async () => {
      await client.execute("UPDATE users SET wallet_balance = 100000 WHERE id = 'w2-cust'");
      await client.execute("UPDATE users SET wallet_balance = 10000 WHERE id = 'w2-req'");
      await client.execute(
        `INSERT INTO wallet_requests (id, requester_id, payer_id, amount, status, expires_at)
         VALUES ('w2-wreq-1', 'w2-req', 'w2-cust', 25000, 'open', datetime('now', '+1 day'))`,
      );

      const responses = await Promise.all(
        Array.from({ length: 4 }, () =>
          app.request("/v1/wallet/requests/w2-wreq-1/pay", {
            method: "POST",
            headers: { Authorization: `Bearer ${custToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({}),
          }),
        ),
      );
      for (const r of responses) assert.equal(r.status, 200);
      const payerBal = Number((await client.execute("SELECT wallet_balance FROM users WHERE id = 'w2-cust'")).rows[0].wallet_balance);
      const reqBal = Number((await client.execute("SELECT wallet_balance FROM users WHERE id = 'w2-req'")).rows[0].wallet_balance);
      assert.equal(payerBal, 75_000, "payer must be debited exactly once");
      assert.equal(reqBal, 35_000, "requester must be credited exactly once");
    });

    // H9: Concurrent releaseOffers increments offer_grants.uses_left at most once
    await t.test("H9: concurrent releaseOffers does not amplify ride pack uses_left", async () => {
      await client.execute(
        `INSERT INTO offers (id, name, kind, status, funder, value, max_discount, min_fare)
         VALUES ('w2-off-1', '5-Ride Pack', 'ride_pack', 'active', 'platform', 5000, 5000, 0)`,
      );
      await client.execute(
        `INSERT INTO offer_grants (id, offer_id, user_id, uses_left, source)
         VALUES ('w2-grant-1', 'w2-off-1', 'w2-cust', 2, 'admin')`,
      );
      await client.execute(
        `INSERT INTO offer_redemptions (id, offer_id, user_id, order_id, environment, full_fare, discount, cashback, funder, used_grant, status)
         VALUES ('w2-ore-1', 'w2-off-1', 'w2-cust', 'w2-rord', 'live', 10000, 5000, 0, 'platform', 1, 'pending')`,
      );

      await Promise.all(Array.from({ length: 5 }, () => releaseOffers("w2-rord")));
      const usesLeft = Number((await client.execute("SELECT uses_left FROM offer_grants WHERE id = 'w2-grant-1'")).rows[0].uses_left);
      assert.equal(usesLeft, 3, "uses_left must increment by exactly 1 (2 -> 3), never amplified");
    });

    // H11: Failed payWithCreditAndCash rollback preserves partner_id and expires_at
    await t.test("H11: failed credit+cash payment rollback preserves partner lock and expiry", async () => {
      await client.execute("UPDATE users SET credit_balance = 6000 WHERE id = 'w2-cust'");
      await client.execute(
        `INSERT INTO credit_lots (id, user_id, amount, remaining, source, partner_id, campaign, environment, expires_at)
         VALUES ('w2-clot-1', 'w2-cust', 6000, 6000, 'promo', 'partner-abc', 'camp-9', 'live', '2027-06-01 00:00:00')`,
      );
      await client.execute(
        `INSERT OR REPLACE INTO settings (key, value) VALUES ('credit_config', '${JSON.stringify({
          enabled: true,
          partnerCreditLocked: true,
          maxSharePercent: 100,
          spendOrder: "credit_first",
          spendableModules: { ride_boda: true },
        })}')`,
      );
      invalidateSettingsCache();

      const res = await payWithCreditAndCash({
        userId: "w2-cust",
        amount: 10_000,
        env: "live",
        orderId: "w2-fail-ord",
        module: "ride_boda",
        partnerId: "partner-abc",
        cashBalance: 10_000,
        creditEligible: true,
        payCash: async () => false, // simulate cash leg failing
      });
      assert.equal(res, null);

      const restored = (await client.execute(
        "SELECT amount, remaining, partner_id, campaign, expires_at FROM credit_lots WHERE user_id = 'w2-cust' AND source = 'refund'",
      )).rows[0];
      assert.ok(restored, "rolled back credit lot should be restored");
      assert.equal(Number(restored.amount), 6_000);
      assert.equal(restored.partner_id, "partner-abc", "partner lock must be preserved on rollback");
      assert.equal(restored.expires_at, "2027-06-01 00:00:00", "original expiry must be preserved on rollback");
    });
  } finally {
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
  }
});
