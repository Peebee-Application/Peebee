/** Read-only production audit: all mutations below target one disposable in-memory database.
 * This records current behaviour, including defects. It is NOT a passing release regression suite.
 * Run from apps/api: pnpm exec tsx audits/concierge.audit.ts
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createClient, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { setD1Binding, type D1Database } from "../src/db/client.js";
import { splitSqlStatements } from "../src/db/split-sql.js";
import { signToken } from "../src/auth/jwt.js";
import { invalidateSettingsCache } from "../src/lib/settings.js";
import { isModuleLive } from "../src/lib/modules.js";
import { orderRoutes } from "../src/orders/routes.js";

const client = createClient({ url: "file::memory:" });
const previousSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = "concierge-disposable-audit-only";
let migrations = 0;
try {
  for (const file of readdirSync(join(process.cwd(), "src/db/migrations")).filter(f => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(process.cwd(), "src/db/migrations", file), "utf8"))) await client.execute(sql);
    migrations++;
  }
  const prepare = (sql: string) => ({
    sql, args: [] as unknown[],
    bind(...args: unknown[]) { this.args = args; return this; },
    async all() {
      const r = await client.execute({ sql: this.sql, args: this.args as InArgs });
      return { results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid ?? 0) } };
    },
  });
  setD1Binding({ prepare, async batch(statements: ReturnType<typeof prepare>[]) {
    return (await client.batch(statements.map(({ sql, args }) => ({ sql, args: args as InArgs })), "write"))
      .map(r => ({ results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid ?? 0) } }));
  } } as unknown as D1Database);
  for (const [id, role] of [["audit-customer", "customer"], ["audit-other", "customer"], ["audit-rider", "rider"]]) {
    await client.execute({ sql: "INSERT INTO users(id,phone,name,password_hash,role,wallet_balance) VALUES(?,?,?,'audit',?,100000)", args: [id, id, id, role] });
  }
  await client.execute("INSERT INTO riders(user_id,verified) VALUES('audit-rider',1)");
  const app = new Hono().route("/v1", orderRoutes);
  const customer = await signToken({ sub: "audit-customer", role: "customer" });
  const rider = await signToken({ sub: "audit-rider", role: "rider" });
  const other = await signToken({ sub: "audit-other", role: "customer" });
  async function post(path: string, body: object, token = customer) {
    const res = await app.request(`/v1/${path}`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() as Record<string, any> };
  }
  async function order(id: string, stage = "Shop") {
    await client.execute({ sql: "INSERT INTO lists(id,customer_id,title) VALUES(?,'audit-customer','Audit groceries')", args: [`list-${id}`] });
    await client.execute({ sql: "INSERT INTO list_items(id,list_id,name,quantity,unit_price) VALUES(?,?,'Rice',1,10000)", args: [`item-${id}`, `list-${id}`] });
    await client.execute({ sql: "INSERT INTO orders(id,list_id,customer_id,rider_id,stage,type,payment_rail,estimated_total,delivery_fee,environment) VALUES(?,?,'audit-customer','audit-rider',?,'shopping','escrow',13000,3000,'live')", args: [id, `list-${id}`, stage] });
    if (stage === "Shop") await client.execute({ sql: "INSERT INTO payments(id,order_id,type,provider,amount,currency,status) VALUES(?,?,'collection','wallet',13000,'UGX','successful')", args: [`paid-${id}`, id] });
  }
  const observations: object[] = [];
  await order("repeat");
  const sub = await post("orders/repeat/substitutions", { originalName: "Rice", substituteName: "Rice B", priceDelta: 1000 }, rider);
  assert.equal(sub.status, 201);
  const first = await post(`orders/repeat/substitutions/${sub.body.substitution}/decision`, { approve: true });
  const second = await post(`orders/repeat/substitutions/${sub.body.substitution}/decision`, { approve: true });
  observations.push({ probe: "single-substitution-replay", statuses: [first.status, second.status], totals: [first.body.order?.final_total, second.body.order?.final_total] });
  await client.execute("UPDATE orders SET stage='Cancelled' WHERE id='repeat'");
  const terminal = await post(`orders/repeat/substitutions/${sub.body.substitution}/decision`, { approve: true });
  observations.push({ probe: "approval-after-cancellation", status: terminal.status, stage: terminal.body.order?.stage, total: terminal.body.order?.final_total });
  const denied = await post(`orders/repeat/substitutions/${sub.body.substitution}/decision`, { approve: true }, other);
  observations.push({ probe: "other-customer-denied", status: denied.status });

  await order("pending");
  assert.equal((await post("orders/pending/substitutions", { originalName: "Rice", substituteName: "Rice C", priceDelta: 2000 }, rider)).status, 201);
  const delivery = await post("orders/pending/deliver", {}, rider);
  const pending = (await client.execute("SELECT COUNT(*) AS n FROM substitutions WHERE order_id='pending' AND status='pending'")).rows[0].n;
  observations.push({ probe: "delivery-with-unapproved-substitution", status: delivery.status, stage: delivery.body.order?.stage, pending });

  await client.execute("INSERT INTO settings(key,value) VALUES('modules_live','{\"buy\":false}'),('service_shopping_enabled','1')");
  invalidateSettingsCache();
  await order("parent", "Create");
  const parentOn = await isModuleLive("buy.shopping");
  const created = await post("orders", { listId: "list-parent", type: "shopping" });
  observations.push({ probe: "parent-buy-off-direct-create", effectiveShoppingOn: parentOn, status: created.status });
  await client.execute("UPDATE settings SET value='0' WHERE key='service_shopping_enabled'");
  invalidateSettingsCache();
  const disabled = await post("orders", { listId: "list-parent", type: "shopping" });
  observations.push({ probe: "shopping-service-off-direct-create", status: disabled.status, error: disabled.body.error });
  await client.execute("UPDATE settings SET value='1' WHERE key='service_shopping_enabled'");
  await client.execute("UPDATE settings SET value='{}' WHERE key='modules_live'");
  invalidateSettingsCache();
  await order("duplicate", "Create");
  const duplicate = await Promise.all([post("orders", { listId: "list-duplicate", type: "shopping" }), post("orders", { listId: "list-duplicate", type: "shopping" })]);
  observations.push({ probe: "duplicate-create-same-list", statuses: duplicate.map(r => r.status), activeOrders: (await client.execute("SELECT COUNT(*) AS n FROM orders WHERE list_id='list-duplicate' AND stage!='Cancelled'")).rows[0].n, note: "One pre-existing active order plus two new requests" });

  await order("settlement", "Handover");
  await client.execute("INSERT INTO payments(id,order_id,type,provider,amount,currency,status) VALUES('audit-collection','settlement','collection','wallet',13000,'UGX','successful')");
  const balance = async () => Number((await client.execute("SELECT wallet_balance FROM riders WHERE user_id='audit-rider'")).rows[0].wallet_balance);
  const before = await balance();
  const settlements = await Promise.all([post("orders/settlement/settle", {}, rider), post("orders/settlement/settle", {}, rider)]);
  observations.push({ probe: "concurrent-legacy-settlement", statuses: settlements.map(r => r.status), errors: settlements.map(r => r.body.error ?? null), collected: 13000, riderBalanceIncrease: (await balance()) - before });
  await order("shortfall", "Handover");
  await client.execute("UPDATE orders SET final_total=15000 WHERE id='shortfall'");
  await client.execute("INSERT INTO payments(id,order_id,type,provider,amount,currency,status) VALUES('shortfall-payment','shortfall','collection','wallet',13000,'UGX','successful')");
  const shortfallBefore = await balance();
  const shortfall = await post("orders/shortfall/settle", {}, rider);
  observations.push({ probe: "legacy-shortfall-settles-without-topup", status: shortfall.status, stage: shortfall.body.order?.stage, finalTotal: shortfall.body.order?.final_total, collected: 13000, riderBalanceIncrease: (await balance()) - shortfallBefore, shortfallEvents: (await client.execute("SELECT COUNT(*) AS n FROM order_events WHERE order_id='shortfall' AND note LIKE 'Shortfall%'")).rows[0].n });
  console.log(JSON.stringify({ baseline: "376935b1b66f29a6afcfc4dea3c110bd712fefda", database: "file::memory:", migrations, node: process.version, observations }, null, 2));
} finally {
  setD1Binding(undefined);
  invalidateSettingsCache();
  client.close();
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
}
