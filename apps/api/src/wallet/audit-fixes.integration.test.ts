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
import { setSetting } from "../lib/settings.js";
import { walletAccountRoutes } from "./accounts-routes.js";
import { withdrawalAllowance } from "./customer-withdrawals.js";
import { pruneWalletIdempotency } from "./idempotency.js";
import { walletRoutes } from "./routes.js";
import { creditWallet, debitWallet, payFromWalletWithCredit } from "./service.js";
import { walletsRoutes } from "./wallets.js";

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
      const results = await client.batch(
        statements.map(({ sql, args }) => ({ sql, args: args as InArgs })),
        "write",
      );
      return results.map((result) => ({
        results: result.rows,
        success: true,
        meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) },
      }));
    },
  } as unknown as D1Database);
  resetSchemaCache();
}

test("wallet audit fixes: idempotency, caps, secondary wallets, freeze, deleted targets, reports, and lockDays", async () => {
  process.env.JWT_SECRET = "wallet-audit-fixes-secret";
  const client = createClient({ url: "file::memory:" });
  const migrations = join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) await client.execute(sql);
  }
  bindDatabase(client);

  const app = new Hono();
  app.route("/v1", walletRoutes);
  app.route("/v1", walletAccountRoutes);
  app.route("/v1", walletsRoutes);

  await client.execute(`INSERT INTO users (id, phone, email, name, password_hash, role, wallet_balance) VALUES
    ('alice', '0772000101', 'alice@peebee.test', 'Alice', 'x', 'customer', 100000),
    ('bob', '0772000102', 'bob@peebee.test', 'Bob', 'x', 'customer', 0),
    ('carol', '0772000103', 'carol@peebee.test', 'Carol', 'x', 'customer', 0)`);
  await client.execute(`INSERT INTO personal_wallets (user_id, activated_by) VALUES ('alice', 'alice'), ('bob', 'bob')`);
  await client.execute(`INSERT INTO wallets (id, owner_id, name, balance) VALUES ('bob_sec', 'bob', 'Savings', 50000)`);
  await client.execute(`INSERT INTO wallets (id, owner_id, name, balance) VALUES ('bob_temp', 'bob', 'Temp', 0)`);

  const token = async (sub: string) => signToken({ sub, role: "customer", phone: "0772000101" });
  const call = async (who: "alice" | "bob", path: string, method = "GET", body?: unknown) => {
    const res = await app.request(`/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${await token(who)}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };

  // 1. Defense-in-depth amount validation
  await assert.rejects(() => creditWallet("alice", -500, { type: "adjustment", environment: "live" }));
  await assert.rejects(() => debitWallet("alice", 0, { type: "adjustment", environment: "live" }));
  await assert.rejects(() => debitWallet("alice", 10.5, { type: "adjustment", environment: "live" }));

  // 2. Transfer to inactive personal wallet by recipientId is rejected
  const inactive = await call("alice", "/wallet/transfer", "POST", { recipientId: "carol", amount: 1000, idempotencyKey: "inactive-target-01" });
  assert.equal(inactive.status, 404);

  // 3. Idempotency key reuse with different payload returns 409
  const first = await call("alice", "/wallet/transfer", "POST", { recipientId: "bob", amount: 5000, idempotencyKey: "same-key-diff-payload" });
  assert.equal(first.status, 201);
  const reused = await call("alice", "/wallet/transfer", "POST", { recipientId: "bob", amount: 7000, idempotencyKey: "same-key-diff-payload" });
  assert.equal(reused.status, 409);
  assert.equal(reused.body.error, "idempotency_key_reused");

  // 4. Prune expired idempotency keys using wallet_idempotency_hours
  await client.execute("UPDATE wallet_idempotency SET created_at = datetime('now', '-48 hours') WHERE idem_key = 'same-key-diff-payload'");
  const pruned = await pruneWalletIdempotency();
  assert.equal(pruned, 1);

  // 5. Secondary wallet order payment via payFromWalletWithCredit works even when primary wallet is 0
  await client.execute("UPDATE users SET wallet_balance = 0 WHERE id = 'bob'");
  await client.execute("INSERT INTO lists (id, customer_id, title) VALUES ('lst1', 'bob', 'Order')");
  await client.execute("INSERT INTO orders (id, list_id, customer_id) VALUES ('ord_sec', 'lst1', 'bob')");
  const payId = await payFromWalletWithCredit({
    userId: "bob",
    amount: 12000,
    orderId: "ord_sec",
    environment: "live",
    walletId: "bob_sec",
    creditModule: "delivery",
  });
  assert.ok(payId, "secondary wallet payment should succeed when primary balance is 0");
  const secBal = Number((await client.execute("SELECT balance AS b FROM wallets WHERE id = 'bob_sec'")).rows[0].b);
  assert.equal(secBal, 38000);

  // 6. Cap enforcement includes secondary wallets (bob has 0 primary + 38000 secondary; cap = 40000 -> +5000 exceeds cap)
  await setSetting("wallet_unverified_cap", "40000");
  const overCap = await call("alice", "/wallet/transfer", "POST", { recipientId: "bob", amount: 5000, idempotencyKey: "cap-across-wallets-01" });
  assert.equal(overCap.status, 400);
  assert.equal(overCap.body.error, "recipient_cap_exceeded");
  await setSetting("wallet_unverified_cap", "500000");

  // 7. Unfreezing an already-frozen wallet is still allowed after admin turns wallet_freeze_enabled off
  assert.equal((await call("bob", "/wallets/bob_sec", "PATCH", { frozen: true })).status, 200);
  await setSetting("wallet_freeze_enabled", "0");
  assert.equal((await call("bob", "/wallets/primary", "PATCH", { frozen: true })).status, 403, "new freezes are blocked");
  assert.equal((await call("bob", "/wallets/bob_sec", "PATCH", { frozen: false, confirm: true })).status, 200, "existing frozen wallet can still unfreeze");
  await setSetting("wallet_freeze_enabled", "1");

  // 8. Paying a request whose into_wallet_id was deleted returns 409 and does NOT debit payer
  const req = await call("bob", "/wallet/requests", "POST", { recipientId: "alice", amount: 3000, intoWalletId: "bob_temp" });
  assert.equal(req.status, 201);
  assert.equal((await call("bob", "/wallets/bob_temp", "DELETE")).status, 200);
  const aliceBefore = Number((await client.execute("SELECT wallet_balance AS b FROM users WHERE id = 'alice'")).rows[0].b);
  const payDeleted = await call("alice", `/wallet/requests/${req.body.id}/pay`, "POST", { idempotencyKey: "pay-deleted-target-01" });
  assert.equal(payDeleted.status, 409);
  assert.equal(payDeleted.body.error, "recipient_wallet_unavailable");
  const aliceAfter = Number((await client.execute("SELECT wallet_balance AS b FROM users WHERE id = 'alice'")).rows[0].b);
  assert.equal(aliceAfter, aliceBefore, "payer must not be debited when target secondary wallet was deleted");

  // 9. Report separates positive and negative adjustments into totalIn / totalOut
  await creditWallet("alice", 10000, { type: "adjustment", environment: "live", note: "Bonus adjustment" });
  await debitWallet("alice", 4000, { type: "adjustment", environment: "live", note: "Fee adjustment" });
  const report = await call("alice", "/wallets/primary/report?period=month");
  assert.equal(report.status, 200);
  assert.ok(Number(report.body.totalIn) >= 10000);
  assert.ok(Number(report.body.totalOut) >= 9000); // 5000 transfer_out + 4000 adjustment

  // 10. Incoming P2P transfer is locked for lockDays in withdrawalAllowance
  await client.execute("UPDATE users SET wallet_balance = 5000 WHERE id = 'bob'");
  const allow = await withdrawalAllowance("bob", "live");
  assert.equal(allow.locked, 5000, "recent incoming P2P transfer should count toward lockDays");

  // 11. POST /wallet/contacts enforces lookup rate limit when recipient identifier is used
  await setSetting("wallet_lookup_per_hour", "1");
  const c1 = await call("alice", "/wallet/contacts", "POST", { recipient: "0772000102" });
  assert.equal(c1.status, 201);
  const c2 = await call("alice", "/wallet/contacts", "POST", { recipient: "0772000102" });
  assert.equal(c2.status, 429);
});
