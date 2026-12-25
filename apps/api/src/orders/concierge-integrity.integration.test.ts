import test from "node:test";
import { settingsRoutes } from "../settings/routes.js";
import { resetSchemaCache } from "../lib/schema.js";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createClient, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { signToken } from "../auth/jwt.js";
import { invalidateSettingsCache } from "../lib/settings.js";
import { isModuleLive } from "../lib/modules.js";
import { orderRoutes } from "../orders/routes.js";
import { turnOffIncentives } from "../test-support/no-incentives.js";

test("Concierge lifecycle integrity", async t => {
const client = createClient({ url: "file::memory:" });
const previousSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = "concierge-disposable-audit-only";
let migrations = 0;
try {
  for (const file of readdirSync(join(process.cwd(), "src/db/migrations")).filter(f => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(process.cwd(), "src/db/migrations", file), "utf8"))) await client.execute(sql);
    migrations++;
  }
  let injectFailure = false;
  const prepare = (sql: string) => ({
    sql, args: [] as unknown[],
    bind(...args: unknown[]) { this.args = args; return this; },
    async all() {
      const r = await client.execute({ sql: this.sql, args: this.args as InArgs });
      return { results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid ?? 0) } };
    },
  });
  setD1Binding({ prepare, async batch(statements: ReturnType<typeof prepare>[]) {
    const queries = statements.map(({ sql, args }) => ({ sql, args: args as InArgs }));
    if (injectFailure && queries.some(q => /UPDATE riders SET/.test(q.sql))) queries.push({ sql: "INSERT INTO failure_injection_missing_table VALUES(1)", args: [] });
    return (await client.batch(queries, "write"))
      .map(r => ({ results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid ?? 0) } }));
  } } as unknown as D1Database);
  // Peak-hour boost (500 UGX, weekdays 17:00–20:00) would otherwise change exact payouts when CI runs in the evening.
  await turnOffIncentives();
  for (const [id, role] of [["audit-customer", "customer"], ["audit-other", "customer"], ["audit-rider", "rider"]]) {
    await client.execute({ sql: "INSERT INTO users(id,phone,name,password_hash,role,wallet_balance) VALUES(?,?,?,'audit',?,100000)", args: [id, id, id, role] });
  }
  await client.execute("INSERT INTO riders(user_id,verified) VALUES('audit-rider',1)");
  const app = new Hono().route("/v1", orderRoutes).route("/v1", settingsRoutes);
  const customer = await signToken({ sub: "audit-customer", role: "customer" });
  const rider = await signToken({ sub: "audit-rider", role: "rider" });
  const other = await signToken({ sub: "audit-other", role: "customer" });
  async function post(path: string, body: object, token = customer) {
    const res = await app.request(`/v1/${path}`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => ({})) as Record<string, any> };
  }
  async function order(id: string, stage = "Shop") {
    await client.execute({ sql: "INSERT INTO lists(id,customer_id,title) VALUES(?,'audit-customer','Audit groceries')", args: [`list-${id}`] });
    await client.execute({ sql: "INSERT INTO list_items(id,list_id,name,quantity,unit_price) VALUES(?,?,'Rice',1,10000)", args: [`item-${id}`, `list-${id}`] });
    await client.execute({ sql: "INSERT INTO orders(id,list_id,customer_id,rider_id,stage,type,payment_rail,estimated_total,delivery_fee,environment) VALUES(?,?,'audit-customer','audit-rider',?,'shopping','escrow',13000,3000,'live')", args: [id, `list-${id}`, stage] });
    if (stage === "Shop") await client.execute({ sql: "INSERT INTO payments(id,order_id,type,provider,amount,currency,status) VALUES(?,?,'collection','wallet',13000,'UGX','successful')", args: [`paid-${id}`, id] });
  }
  const observations: object[] = [];
  await order("repeat");
  const sub = await post("orders/repeat/substitutions", { originalName: "Rice", substituteName: "Rice B", priceDelta: -1000 }, rider);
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

  await t.test("approval replay is rejected and cancellation stays terminal", async () => {
    assert.equal(first.status,200);assert.equal(first.body.order.final_total,12000);
    assert.equal(second.status,409);assert.equal(terminal.status,409);assert.equal(denied.status,403);
    assert.equal((await client.execute("SELECT stage FROM orders WHERE id='repeat'")).rows[0].stage,"Cancelled");
  });
  await t.test("pending approval blocks departure and service switches block creation", async () => {
    assert.equal(delivery.status,409);assert.equal(pending,1);
    assert.equal(parentOn,false);assert.equal(created.status,403);assert.equal(disabled.status,403);
    const decision=(await client.execute("SELECT id FROM substitutions WHERE order_id='pending'")).rows[0];
    assert.equal((await post(`orders/pending/substitutions/${decision.id}/decision`,{approve:false})).status,200);
    await client.execute("INSERT INTO settings(key,value) VALUES('delivery_default_eta_minutes','27')");invalidateSettingsCache();
    assert.equal((await post("orders/pending/deliver",{},rider)).status,200);
    const row=(await client.execute("SELECT pin_code,eta_minutes FROM orders WHERE id='pending'")).rows[0];assert.equal(row.eta_minutes,27);
    assert.equal((await post("orders/pending/handover",{pin:String(row.pin_code)})).status,200);
  });
  await t.test("duplicate creation cannot create another active order, but cancelled lists can be reused",async()=>{
    assert.deepEqual(duplicate.map(r=>r.status),[409,409]);
    assert.equal((await client.execute("SELECT COUNT(*) AS n FROM orders WHERE list_id='list-duplicate'")).rows[0].n,1);
    await client.execute("UPDATE orders SET stage='Cancelled' WHERE id='duplicate'");
    const fresh=await Promise.all([post("orders",{listId:"list-duplicate",type:"shopping"}),post("orders",{listId:"list-duplicate",type:"shopping"})]);
    assert.deepEqual(fresh.map(r=>r.status).sort(),[201,409]);
  });
  await t.test("concurrent legacy settlement pays once and the ledger balances",async()=>{
    assert.deepEqual(settlements.map(r=>r.status),[200,200]);
    const observed=observations.find((r:any)=>r.probe==='concurrent-legacy-settlement') as any;
    assert.equal(observed.riderBalanceIncrease,13000);
    const paid=await balance();assert.equal((await post("orders/settlement/settle",{},rider)).status,200);assert.equal(await balance(),paid);
    assert.equal((await client.execute("SELECT COUNT(*) AS n FROM ledger_transactions WHERE reference_id='settlement' AND kind='legacy_concierge_settled'")).rows[0].n,1);
    assert.equal((await client.execute("SELECT SUM(e.amount) AS n FROM ledger_entries e JOIN ledger_transactions t ON t.id=e.transaction_id WHERE t.reference_id='settlement'")).rows[0].n,0);
  });
  await t.test("shortfall cannot close or pay out; an approved budget reduction resolves it",async()=>{
    assert.equal(shortfall.status,409);assert.equal(await balance(),shortfallBefore);
    const proposal=await post("orders/shortfall/fee-proposals",{proposedTotal:13000},rider);assert.equal(proposal.status,201);
    assert.equal((await post(`orders/shortfall/fee-proposals/${proposal.body.proposalId}/decision`,{approve:true})).status,200);
    assert.equal((await post("orders/shortfall/settle",{},rider)).status,200);
    assert.equal(await balance()-shortfallBefore,13000);
  });
  const set = async (key:string,value:string)=> {await client.execute({sql:"INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",args:[key,value]});invalidateSettingsCache();};
  await t.test("batch approval is once-only under concurrency and rejects invalid totals and foreign items",async()=>{
    await order("batch");
    assert.equal((await post("orders/batch/substitutions",{itemId:"item-repeat",originalName:"Rice",substituteName:"Bad",priceDelta:0},rider)).status,409);
    const batch=await post("orders/batch/substitutions/batch",{changes:[{originalName:"Rice",substituteName:"A",priceDelta:-500},{originalName:"Bag",substituteName:"B",priceDelta:-500}]},rider);assert.equal(batch.status,201);
    const path=`orders/batch/substitutions/batch/${batch.body.batchId}/decision`;
    const replies=await Promise.all([post(path,{approve:true}),post(path,{approve:true})]);assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
    assert.equal((await client.execute("SELECT final_total FROM orders WHERE id='batch'")).rows[0].final_total,12000);
    await order("invalid");const sub=await post("orders/invalid/substitutions",{originalName:"Rice",substituteName:"A",priceDelta:-20000},rider);
    assert.equal((await post(`orders/invalid/substitutions/${sub.body.substitution}/decision`,{approve:true})).status,409);
    assert.equal((await post(`orders/invalid/substitutions/${sub.body.substitution}/decision`,{approve:false})).status,200);
    await order("done");const last=await post("orders/done/substitutions/batch",{changes:[{originalName:"Rice",substituteName:"A",priceDelta:0}]},rider);
    await client.execute("UPDATE orders SET stage='Settle' WHERE id='done'");
    assert.equal((await post(`orders/done/substitutions/batch/${last.body.batchId}/decision`,{approve:true})).status,409);
  });
  await t.test("paid budgets, pending collections and the Admin price-change policy are respected",async()=>{
    await order("budget");
    const sub=await post("orders/budget/substitutions",{originalName:"Rice",substituteName:"A",priceDelta:1000},rider);
    assert.equal((await post(`orders/budget/substitutions/${sub.body.substitution}/decision`,{approve:true})).status,409);
    assert.equal((await post("orders/budget/fee-proposals",{proposedTotal:14000},rider)).status,409);
    await set("concierge_price_changes","before_funding");assert.equal((await post("orders/budget/fee-proposals",{proposedTotal:12000},rider)).status,409);
    await set("concierge_price_changes","within_funded_amount");
    await client.execute("INSERT INTO payments(id,order_id,type,provider,amount,currency,status) VALUES('budget-pending','budget','collection','wallet',1000,'UGX','pending')");
    assert.equal((await post("orders/budget/fee-proposals",{proposedTotal:12000},rider)).status,409);
  });
  await t.test("failure rolls back payout, refund, ledger and terminal state; retry succeeds",async()=>{
    await order("failure","Handover");
    await client.execute("UPDATE orders SET final_total=12000 WHERE id='failure'");
    await client.execute("INSERT INTO payments(id,order_id,type,provider,amount,currency,status) VALUES('failure-paid','failure','collection','wallet',13000,'UGX','successful')");
    const before=await balance();const customerBefore=Number((await client.execute("SELECT wallet_balance FROM users WHERE id='audit-customer'")).rows[0].wallet_balance);
    injectFailure=true;try{assert.equal((await post("orders/failure/settle",{},rider)).status,500);}finally{injectFailure=false;}
    assert.equal(await balance(),before);assert.equal((await client.execute("SELECT stage FROM orders WHERE id='failure'")).rows[0].stage,"Handover");
    assert.equal((await client.execute("SELECT COUNT(*) AS n FROM ledger_transactions WHERE reference_id='failure'")).rows[0].n,0);
    assert.equal((await client.execute("SELECT wallet_balance FROM users WHERE id='audit-customer'")).rows[0].wallet_balance,customerBefore);
    assert.equal((await post("orders/failure/settle",{},rider)).status,200);assert.equal(await balance()-before,12000);
    assert.equal((await client.execute("SELECT wallet_balance FROM users WHERE id='audit-customer'")).rows[0].wallet_balance,customerBefore+1000);
  });
  await t.test("cash commission is deducted exactly once",async()=>{
    await set("monetization_delivery_commission_enabled","1");await set("monetization_delivery_commission_shopping_percent","100");
    await client.execute("UPDATE users SET created_at=datetime('now','-60 days') WHERE id='audit-rider'");
    await order("cash","Handover");await client.execute("UPDATE orders SET payment_rail='float' WHERE id='cash'");const before=await balance();
    const replies=await Promise.all([post("orders/cash/settle",{},rider),post("orders/cash/settle",{},rider)]);assert.deepEqual(replies.map(r=>r.status),[200,200]);assert.equal(await balance()-before,-3000);
    await set("monetization_delivery_commission_enabled","0");
  });
  await t.test("unused principal returns once to the original shared wallet",async()=>{
    await client.execute("INSERT INTO wallets(id,owner_id,name,balance) VALUES('refund-wallet','audit-other','Family',0)");
    await order("refund","Handover");await client.execute("UPDATE orders SET final_total=12000 WHERE id='refund'");
    await client.execute("INSERT INTO payments(id,order_id,type,provider,amount,currency,status) VALUES('refund-paid','refund','collection','wallet',13000,'UGX','successful')");
    await client.execute("INSERT INTO wallet_ledger(id,user_id,type,amount,balance_after,order_id,environment,wallet_id) VALUES('original-wallet-pay','audit-other','order_payment',-13000,0,'refund','live','refund-wallet')");
    const customerBefore=(await client.execute("SELECT wallet_balance FROM users WHERE id='audit-customer'")).rows[0].wallet_balance;
    const replies=await Promise.all([post("orders/refund/settle",{},rider),post("orders/refund/settle",{},rider)]);assert.deepEqual(replies.map(r=>r.status),[200,200]);
    assert.equal((await client.execute("SELECT balance FROM wallets WHERE id='refund-wallet'")).rows[0].balance,1000);
    assert.equal((await client.execute("SELECT wallet_balance FROM users WHERE id='audit-customer'")).rows[0].wallet_balance,customerBefore);
    assert.equal((await client.execute("SELECT SUM(amount) AS n FROM payments WHERE order_id='refund' AND type='refund'")).rows[0].n,1000);
  });
  await t.test("refunded promotional money remains restricted credit",async()=>{
    await order("credit","Handover");await client.execute("UPDATE orders SET final_total=12000 WHERE id='credit'");
    await client.execute("INSERT INTO payments(id,order_id,type,provider,amount,currency,status) VALUES('credit-paid','credit','collection','wallet',13000,'UGX','successful')");
    await client.execute("INSERT INTO credit_lots(id,user_id,amount,remaining,source,partner_id,environment) VALUES('spent-credit','audit-customer',3000,0,'bonus','partner-a','live')");
    await client.execute("INSERT INTO credit_ledger(id,user_id,type,amount,balance_after,lot_id,order_id,environment) VALUES('credit-spend','audit-customer','spend',-3000,0,'spent-credit','credit','live')");
    const before=(await client.execute("SELECT wallet_balance FROM users WHERE id='audit-customer'")).rows[0].wallet_balance;
    assert.equal((await post("orders/credit/settle",{},rider)).status,200);
    assert.equal((await client.execute("SELECT wallet_balance FROM users WHERE id='audit-customer'")).rows[0].wallet_balance,before);
    assert.equal((await client.execute("SELECT credit_balance FROM users WHERE id='audit-customer'")).rows[0].credit_balance,1000);
    assert.equal((await client.execute("SELECT remaining FROM credit_lots WHERE source='refund' AND partner_id='partner-a'")).rows[0].remaining,1000);
  });
  await t.test("new Admin controls validate, persist, appear publicly and are logged",async()=>{
    await client.execute("INSERT INTO users(id,phone,name,password_hash,role,admin_role) VALUES('audit-admin','audit-admin','Admin','h','admin','super_admin')");
    const admin=await signToken({sub:'audit-admin',role:'admin'});
    const put=async(body:object)=> {const response=await app.request('/v1/admin/settings',{method:'PUT',headers:{Authorization:`Bearer ${admin}`,'Content-Type':'application/json'},body:JSON.stringify(body)});return{status:response.status,body:await response.json() as any};};
    for(const invalid of [{maxOrderValue:0},{deliveryDefaultEtaMinutes:0},{conciergePriceChanges:'allow_debt'}])assert.equal((await put(invalid)).status,400);
    const saved=await put({maxOrderValue:20000,deliveryDefaultEtaMinutes:35,conciergePriceChanges:'before_funding'});assert.equal(saved.status,200,JSON.stringify(saved.body));
    assert.equal(saved.body.settings.maxOrderValue,20000);assert.equal(saved.body.settings.deliveryDefaultEtaMinutes,35);assert.equal(saved.body.settings.conciergePriceChanges,'before_funding');
    assert.equal((await client.execute("SELECT COUNT(*) AS n FROM admin_activity_log WHERE action='settings.update'")).rows[0].n,1);
  });

  await t.test("creation request keys replay once, reject changed input and stay scoped to the account",async()=>{
    await client.execute("INSERT INTO lists(id,customer_id,title) VALUES('key-list','audit-customer','Keyed list'),('key-other','audit-other','Other list')");
    const keyed=async(body:object,token=customer)=>{
      const response=await app.request('/v1/orders',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json','Idempotency-Key':'same-key'},body:JSON.stringify(body)});
      return{status:response.status,body:await response.json() as any};
    };
    const body={listId:'key-list',type:'shopping',estimatedTotal:10000};
    const replies=await Promise.all([keyed(body),keyed(body)]);
    assert.deepEqual(replies.map(r=>r.status).sort(),[200,201]);
    assert.equal(replies[0].body.order.id,replies[1].body.order.id);
    assert.equal((await keyed({...body,estimatedTotal:11000})).status,409);
    const otherReply=await keyed({...body,listId:'key-other'},other);
    assert.equal(otherReply.status,201);assert.notEqual(otherReply.body.order.id,replies[0].body.order.id);
  });
  await t.test("sandbox payout and refund never touch live balances",async()=>{
    await order("sandbox","Handover");await client.execute("UPDATE orders SET environment='sandbox',final_total=12000 WHERE id='sandbox'");
    await client.execute("INSERT INTO payments(id,order_id,type,provider,amount,currency,status) VALUES('sandbox-paid','sandbox','collection','wallet',13000,'UGX','successful')");
    await client.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('platform_environment', 'sandbox')");
    invalidateSettingsCache();
    try {
      const live=await balance(),userLive=(await client.execute("SELECT wallet_balance FROM users WHERE id='audit-customer'")).rows[0].wallet_balance;
      assert.equal((await post('orders/sandbox/settle',{},rider)).status,200);
      assert.equal(await balance(),live);assert.equal((await client.execute("SELECT wallet_balance FROM users WHERE id='audit-customer'")).rows[0].wallet_balance,userLive);
      assert.equal((await client.execute("SELECT wallet_balance_sandbox FROM riders WHERE user_id='audit-rider'")).rows[0].wallet_balance_sandbox,12000);
      assert.equal((await client.execute("SELECT wallet_balance_sandbox FROM users WHERE id='audit-customer'")).rows[0].wallet_balance_sandbox,1000);
    } finally {
      await client.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('platform_environment', 'live')");
      invalidateSettingsCache();
    }
  });
  await t.test("Admin maximum rejects newly created orders over the ceiling",async()=>{
    await client.execute("INSERT INTO lists(id,customer_id,title) VALUES('ceiling','audit-customer','Over the ceiling')");
    assert.equal((await post('orders',{listId:'ceiling',type:'shopping',estimatedTotal:21000})).status,400);
  });
  await t.test("missing optional accounting tables retain once-only atomic payout",async()=>{
    await client.execute("DROP TABLE ledger_entries");await client.execute("DROP TABLE ledger_transactions");await client.execute("DROP TABLE ledger_accounts");resetSchemaCache();
    await order("old-schema","Handover");await client.execute("INSERT INTO payments(id,order_id,type,provider,amount,currency,status) VALUES('old-schema-paid','old-schema','collection','wallet',13000,'UGX','successful')");
    const before=await balance();const replies=await Promise.all([post('orders/old-schema/settle',{},rider),post('orders/old-schema/settle',{},rider)]);
    assert.deepEqual(replies.map(r=>r.status),[200,200]);assert.equal(await balance()-before,13000);
  });
} finally {
  resetSchemaCache();
  setD1Binding(undefined);
  invalidateSettingsCache();
  client.close();
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
}

});
