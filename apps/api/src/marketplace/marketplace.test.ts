import { setModuleFlags } from "../lib/modules.js";
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createClient, type Client, type InArgs } from "@libsql/client/node";
import app from "../app.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { signToken } from "../auth/jwt.js";
import { invalidateSettingsCache } from "../lib/settings.js";
import { allowDemoCatalog, freshDatabase } from "../test-support/db.js";
import { sweepBundleIssues } from "../orders/bundle-issues.js";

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

test("marketplace routes: public browsing is accessible without authentication", async () => {
  resetSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const migrations = existsSync(join(process.cwd(), "apps/api/src/db/migrations")) ? join(process.cwd(), "apps/api/src/db/migrations") : join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) {
      await client.execute(sql);
    }
  }
  bindDatabase(client);
  await allowDemoCatalog(client);

  // 1. Public stores list
  const storesRes = await app.request("/v1/marketplace/stores");
  assert.equal(storesRes.status, 200);
  const storesData = (await storesRes.json()) as any;
  assert.ok(Array.isArray(storesData.stores));
  assert.ok(storesData.stores.length > 0);
  // Verify demo stores have is_live = 1
  const freshMart = storesData.stores.find((s: any) => s.id === "store_demo_fresh_mart");
  assert.ok(freshMart);
  assert.equal(Number(freshMart.is_live), 1);

  // 1b. Public stores sorted nearest first when lat & lng are provided
  const nearRes = await app.request("/v1/marketplace/stores?lat=0.3353&lng=32.5857");
  assert.equal(nearRes.status, 200);
  const nearData = (await nearRes.json()) as any;
  assert.ok(Array.isArray(nearData.stores));
  assert.equal(nearData.stores[0].id, "store_demo_fresh_mart");
  assert.equal(nearData.stores[0].distance_km, 0);
  for (let i = 1; i < nearData.stores.length; i++) {
    const prev = nearData.stores[i - 1].distance_km ?? 999999;
    const curr = nearData.stores[i].distance_km ?? 999999;
    assert.ok(prev <= curr, `stores should be sorted ascending by distance: ${prev} <= ${curr}`);
  }

  // 2. Public live channels rail
  const liveRes = await app.request("/v1/marketplace/live");
  assert.equal(liveRes.status, 200);
  const liveData = (await liveRes.json()) as any;
  assert.ok(Array.isArray(liveData.liveChannels));
  assert.ok(liveData.liveChannels.length > 0);

  // 3. Public spotlight feed
  const spotRes = await app.request("/v1/marketplace/spotlight");
  assert.equal(spotRes.status, 200);
  const spotData = (await spotRes.json()) as any;
  assert.ok(Array.isArray(spotData.spotlight));
  assert.ok(spotData.spotlight.length > 0);

  // 4. Public single product detail
  const prodRes = await app.request("/v1/marketplace/products/prod_honey_glazed_chicken");
  assert.equal(prodRes.status, 200);
  const prodData = (await prodRes.json()) as any;
  assert.ok(prodData.product);
  assert.equal(prodData.product.id, "prod_honey_glazed_chicken");
  assert.equal(prodData.product.image_url, "/products/honey-glazed-chicken.jpg");
  assert.ok(prodData.store);
  assert.equal(prodData.store.id, "store_demo_fresh_mart");

  const blazerRes = await app.request("/v1/marketplace/products/prod_pink_blazer");
  assert.equal(blazerRes.status, 200);
  const blazerData = (await blazerRes.json()) as any;
  assert.ok(blazerData.product);
  assert.equal(blazerData.product.id, "prod_pink_blazer");
  assert.equal(blazerData.product.image_url, "/products/pink-blazer.jpg");

  // 5. Authenticated merchant endpoint rejects without bearer token
  const meStoreRes = await app.request("/v1/merchants/me/store");
  assert.equal(meStoreRes.status, 401);
});

test("marketplace checkout: links orders to delivery system and alerts boda riders", async () => {
  process.env.JWT_SECRET = "marketplace-tests-only";
  resetSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const migrations = existsSync(join(process.cwd(), "apps/api/src/db/migrations")) ? join(process.cwd(), "apps/api/src/db/migrations") : join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) {
      await client.execute(sql);
    }
  }
  bindDatabase(client);
  await allowDemoCatalog(client);

  // Setup user and rider
  await client.execute("INSERT INTO users (id, phone, name, password_hash, role, status) VALUES ('cust_1', '+256700111222', 'Alice Mukasa', 'hash', 'customer', 'active')");
  await client.execute("INSERT INTO users (id, phone, name, password_hash, role, status) VALUES ('rider_1', '+256700333444', 'Bob Boda', 'hash', 'rider', 'active')");
  await client.execute("INSERT INTO riders (user_id, verified, is_online, stage_lat, stage_lng, area) VALUES ('rider_1', 1, 1, 0.3353, 32.5857, 'Kololo')");

  const customerToken = await signToken({ sub: "cust_1", role: "customer" });
  const riderToken = await signToken({ sub: "rider_1", role: "rider" });

  // Customer checks out items from FreshMart Supermarket
  const checkoutRes = await app.request("/v1/marketplace/checkout", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${customerToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      items: [
        {
          productId: "prod_milk_1l",
          storeId: "store_demo_fresh_mart",
          title: "Farm Fresh Whole Milk",
          price: 3500,
          quantity: 2,
          variantTitle: "1 Litre Bottle",
        },
        {
          productId: "prod_eggs_tray",
          storeId: "store_demo_fresh_mart",
          title: "Farm Fresh Eggs",
          price: 13500,
          quantity: 1,
          variantTitle: "Full Tray (30)",
        },
      ],
      paymentMethod: "momo",
      paymentRail: "escrow",
      destinationAddress: "Acacia Mall / Kololo, Kampala",
      destinationArea: "Kololo",
      destinationLat: 0.3353,
      destinationLng: 32.5857,
    }),
  });

  assert.equal(checkoutRes.status, 201);
  const checkoutData = (await checkoutRes.json()) as any;
  assert.equal(checkoutData.ok, true);
  assert.ok(checkoutData.order);
  const orderId = checkoutData.order.id;
  assert.equal(checkoutData.order.store_id, "store_demo_fresh_mart");
  assert.equal(checkoutData.order.stage, "Create");
  assert.equal(checkoutData.order.payment_rail, "escrow");

  // Verify list and items in database
  const listItems = await client.execute({ sql: "SELECT * FROM list_items WHERE list_id = ?", args: [checkoutData.order.list_id] });
  assert.equal(listItems.rows.length, 2);

  // Rider views available jobs feed
  const availableRes = await app.request("/v1/riders/jobs/available", {
    headers: { Authorization: `Bearer ${riderToken}` },
  });
  assert.equal(availableRes.status, 200);
  const availableData = (await availableRes.json()) as any;
  const job = availableData.jobs.find((j: any) => j.id === orderId);
  assert.ok(job, "Marketplace order must appear in rider available jobs");
  assert.equal(job.store_name, "FreshMart Supermarket");
  assert.equal(job.store_category, "groceries");

  // Rider previews job shopping list
  const previewRes = await app.request(`/v1/riders/jobs/${orderId}/preview`, {
    headers: { Authorization: `Bearer ${riderToken}` },
  });
  assert.equal(previewRes.status, 200);
  const previewData = (await previewRes.json()) as any;
  assert.equal(previewData.items.length, 2);

  // Rider claims job
  const claimRes = await app.request(`/v1/orders/${orderId}/claim`, {
    method: "POST",
    headers: { Authorization: `Bearer ${riderToken}` },
  });
  assert.equal(claimRes.status, 200);

  // Check order details
  const getOrderRes = await app.request(`/v1/orders/${orderId}`, {
    headers: { Authorization: `Bearer ${riderToken}` },
  });
  assert.equal(getOrderRes.status, 200);
  const getOrderData = (await getOrderRes.json()) as any;
  assert.equal(getOrderData.order.store_name, "FreshMart Supermarket");
  assert.equal(getOrderData.order.rider_id, "rider_1");
});


for (const scenario of ["together","refund","separate","approval","support","partial","return"]) test("marketplace checkout: a bag from several stores is one delivery, priced exactly and paid once "+scenario, async () => {
  resetSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const migrations = existsSync(join(process.cwd(), "apps/api/src/db/migrations")) ? join(process.cwd(), "apps/api/src/db/migrations") : join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) await client.execute(sql);
  }
  bindDatabase(client);
  await allowDemoCatalog(client);
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "marketplace-bag-tests-only";
  try {
    await client.execute("INSERT INTO users (id, phone, name, password_hash, role, wallet_balance) VALUES ('shopper', 'shopper', 'Shopper', 'hash', 'customer', 1000000), ('boda', 'boda', 'Boda', 'hash', 'rider', 0)");
    await client.execute("INSERT INTO personal_wallets (user_id) VALUES ('shopper')");
    await client.execute("INSERT INTO riders (user_id, verified, is_online, stage_lat, stage_lng) VALUES ('boda', 1, 1, 0.3353, 32.5857)");
    await client.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('delivery_rate_per_km', '1000'), ('minimum_delivery_fee', '2000')");
    // The rider balance assertions measure settlement and explicit bundle waiting pay,
    // not the separate incentives (such as the time-of-day peak boost).
    await client.execute({
      sql: "INSERT OR REPLACE INTO settings (key, value) VALUES ('incentives_config', ?)",
      args: [JSON.stringify({ enabled: false })],
    });
    invalidateSettingsCache();
    const shopper = await signToken({ sub: "shopper", role: "customer" });
    const boda = await signToken({ sub: "boda", role: "rider" });
    const post = (path: string, token: string, body: object) => app.request(`/v1${path}`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const items = [
      { productId: "prod_avocados_pack", storeId: "store_demo_fresh_mart", title: "Hass Avocados (Pack of 3)", price: 5000, quantity: 1 },
      { productId: "prod_retro_high_top", storeId: "store_demo_sneaker_hub", title: "Air Retro", price: 185000, quantity: 1 },
    ];
    if(scenario==="partial") items[0].quantity=2;
    const destination = { destinationLat: 0.3476, destinationLng: 32.5825 };

    const quote = (await (await post("/marketplace/checkout/quote", shopper, { items, ...destination })).json()) as {
      itemsTotal: number; deliveryFee: number; total: number; stores: { deliveryFee: number }[];
    };
    assert.equal(quote.itemsTotal, scenario==="partial"?195000:190000);
    assert.ok(quote.deliveryFee >= 2000);
    assert.equal(quote.stores.reduce((sum, store) => sum + store.deliveryFee, 0), quote.deliveryFee);
    assert.equal(quote.total, quote.itemsTotal + quote.deliveryFee);

    const res = await post("/marketplace/checkout", shopper, { items, paymentRail: "escrow", destinationArea: "Kololo", ...destination });
    assert.equal(res.status, 201);
    const { orders } = (await res.json()) as { orders: { id: string; estimated_total: number; delivery_fee: number; delivery_bundle_id: string }[] };
    assert.equal(orders.length, 2);
    assert.ok(orders.every((order) => order.delivery_bundle_id === orders[0].id), "both stores are one delivery");
    const savedAllocations = (await client.execute("SELECT gross_amount,proportional_discount,specific_discount FROM bundle_item_discount_allocations ORDER BY gross_amount")).rows;
    assert.deepEqual(savedAllocations.map((row) => [row.gross_amount, row.proportional_discount, row.specific_discount]), [[scenario==="partial"?10000:5000, 0, 0], [185000, 0, 0]]);
    // Pickups are visited in the order that makes the trip shortest, not the cart's order.
    assert.deepEqual(orders.map((order) => order.estimated_total - order.delivery_fee).sort((x, y) => x - y), [scenario==="partial"?10000:5000, 185000], "items are not reduced by the delivery fee");
    assert.equal(orders.reduce((sum, order) => sum + order.estimated_total, 0), quote.total, "the orders charge exactly the quote");

    await client.execute("UPDATE orders SET matching_mode = 'first_to_claim', updated_at = datetime('now', '-1 hour')");
    assert.equal((await post(`/orders/${orders[0].id}/claim`, boda, {})).status, 200);
    const fund = await post(`/orders/${orders[0].id}/fund`, shopper, { paymentMethod: "wallet", useWallet: true, acceptedAmount: quote.total });
    assert.equal(fund.status, 200);
    const stages = (await client.execute("SELECT stage, rider_id FROM orders ORDER BY created_at")).rows;
    assert.deepEqual(stages.map((row) => [row.stage, row.rider_id]), [["Shop", "boda"], ["Shop", "boda"]], "one rider, one payment for both stores");
    assert.equal(Number((await client.execute("SELECT wallet_balance FROM users WHERE id = 'shopper'")).rows[0].wallet_balance), 1000000 - quote.total);

    if(scenario!=="together" && scenario!=="return"){
      const partial=scenario==="partial", split=["separate","approval","support"].includes(scenario);
      const affected=partial?orders.find(o=>o.estimated_total-o.delivery_fee===10000)!:orders[0];
      const ready=orders.find(o=>o!==affected)!;
      const line=(await client.execute({sql:"SELECT li.id FROM list_items li JOIN orders o ON o.list_id=li.list_id WHERE o.id=?",args:[affected.id]})).rows[0];
      const report=await post('/orders/'+affected.id+'/bundle-issue',boda,partial?{kind:"unavailable",detail:"One left",itemId:line.id,quantity:1}:{kind:"delay",detail:"Not ready"});
      assert.equal(report.status,201);
      const reportedId=(await report.json() as {issueId:string}).issueId;
      const url='/orders/'+ready.id+'/bundle-issue/'+reportedId+'/decision';
      if(scenario==="refund") await client.execute({sql:"UPDATE bundle_delivery_issues SET created_at=datetime('now','-3 minutes') WHERE id=?",args:[reportedId]});
      const amount=split?0:partial?5000:affected.estimated_total-affected.delivery_fee;
      const body={decision:split?"separate":"refund",amount,charge:0};
      if(scenario==="support"){
        await client.execute("INSERT OR REPLACE INTO settings(key,value) VALUES ('bundle_shortfall_policy','support')");
        await client.execute("INSERT INTO users(id,phone,name,password_hash,role,admin_role) VALUES('staff','staff','Staff','hash','admin','super_admin')");
        const staff=await signToken({sub:"staff",role:"admin"});
        assert.equal((await post(url,shopper,body)).status,409);
        const review="/admin/settings/bundle-issues/"+reportedId;
        assert.equal((await post(review,shopper,{action:"platform"})).status,403);
        const result=await post(review,staff,{action:"platform"});
        assert.equal(result.status,200,await result.text());
      }
      if(scenario==="approval"){
        await client.execute("INSERT OR REPLACE INTO settings(key,value) VALUES ('bundle_shortfall_policy','customer_approval')");
        assert.equal((await post(url,shopper,body)).status,409);
        body.charge=quote.deliveryFee;
      }
      if(!split){
        await client.execute("CREATE TRIGGER fail_refund BEFORE INSERT ON wallet_ledger WHEN NEW.type='refund' BEGIN SELECT RAISE(ABORT,'test refund failure'); END");
        assert.equal((await post(url,shopper,body)).status,409);
        assert.equal((await client.execute("SELECT wallet_balance FROM users WHERE id='shopper'")).rows[0].wallet_balance,1000000-quote.total);
        await client.execute("DROP TRIGGER fail_refund");
      }
      const decision=await post(url,shopper,body);
      assert.equal(decision.status,200,await decision.text());
      assert.equal((await post(url,shopper,body)).status,409);
      assert.equal((await client.execute("SELECT wallet_balance FROM users WHERE id='shopper'")).rows[0].wallet_balance,1000000-quote.total+amount-body.charge);
      assert.equal((await post('/orders/'+ready.id+'/confirm-pickup',boda,{})).status,200);
      if(partial){
        assert.equal((await post('/orders/'+ready.id+'/deliver',boda,{})).status,409);
        assert.equal((await post('/orders/'+affected.id+'/confirm-pickup',boda,{})).status,200);
      }
      const second=await signToken({sub:"second",role:"rider"});
      if(split){
        await client.execute("INSERT INTO users(id,phone,name,password_hash,role) VALUES('second','second','Second rider','hash','rider')");
        await client.execute("INSERT INTO riders(user_id,verified,is_online,stage_lat,stage_lng) VALUES('second',1,1,0.3353,32.5857)");
        await client.execute({sql:"UPDATE orders SET updated_at=datetime('now','-1 hour') WHERE id=?",args:[affected.id]});
        const feed=await app.request("/v1/riders/jobs/available",{headers:{Authorization:"Bearer "+second}});
        assert.equal(feed.status,200);
        const job=(await feed.json() as any).jobs.find((j:any)=>j.id===affected.id);
        assert.equal(job?.delivery_fee,quote.deliveryFee,"second rider sees the protected fare");
        const claim=await post('/orders/'+affected.id+'/claim',second,{});
        assert.equal(claim.status,200,await claim.text());
        assert.equal((await post('/orders/'+affected.id+'/confirm-pickup',second,{})).status,200);
      }
      for(const stop of [ready,...(partial||split?[affected]:[])]){
        const path='/orders/'+stop.id;
        const courier=split&&stop===affected?second:boda;
        const depart=await post(path+'/deliver',courier,{});
        assert.equal(depart.status,200,await depart.text());
        const pin=(await client.execute({sql:"SELECT pin_code FROM orders WHERE id=?",args:[stop.id]})).rows[0].pin_code;
        assert.equal((await post(path+'/handover',shopper,{pin})).status,200);
        const settle=await post(path+'/settle',courier,{});
        assert.equal(settle.status,200,await settle.text());
      }
      const payout=Number((await client.execute("SELECT SUM(wallet_balance) AS wallet_balance FROM riders WHERE user_id IN ('boda','second')")).rows[0].wallet_balance);
      assert.equal(payout,quote.total-amount+(split?quote.deliveryFee:0));
      if(scenario==="refund"){
        await sweepBundleIssues();
        await sweepBundleIssues();
        assert.equal((await client.execute("SELECT wallet_balance FROM riders WHERE user_id='boda'")).rows[0].wallet_balance,payout+300,"waiting paid once on top of the protected fare");
      }
      assert.equal((await client.execute("SELECT COALESCE(SUM(e.amount),0) n FROM ledger_entries e JOIN ledger_accounts a ON a.id=e.account_id WHERE a.purpose='bundle_delivery_reserve'")).rows[0].n,0);
      assert.equal((await client.execute("SELECT COUNT(*) n FROM (SELECT transaction_id FROM ledger_entries GROUP BY transaction_id HAVING SUM(amount)!=0)")).rows[0].n,0);
      return;
    }
    const premature = await post(`/orders/${orders[0].id}/deliver`, boda, {});
    assert.equal(premature.status, 409, "a delivery cannot start before its pickups are confirmed");
    assert.equal((await premature.json() as { error: string }).error, "pickups_incomplete");
    assert.equal((await post(`/orders/${orders[0].id}/confirm-pickup`, boda, {})).status, 200);
    const heldCancellation = await post(`/orders/${orders[1].id}/cancel`, boda, {});
    assert.equal(heldCancellation.status, 409);
    assert.equal((await heldCancellation.json() as { error: string }).error, "custody_pending", "the rider cannot abandon the bundle while holding another store's item");
    assert.equal((await client.execute({ sql: "SELECT COUNT(*) AS n FROM order_rider_exclusions WHERE order_id=? AND rider_id='boda'", args: [orders[1].id] })).rows[0].n, 0, "a blocked cancellation does not exclude the current rider");
    assert.equal((await post(`/orders/${orders[0].id}/deliver`, boda, {})).status, 409, "the second pickup is still outstanding");
    const delay = await post(`/orders/${orders[1].id}/bundle-issue`, boda, { kind: "delay", detail: "The store needs more time" });
    assert.equal(delay.status, 201);
    const { issueId } = await delay.json() as { issueId: string };
    const firstStoreId = String((await client.execute({ sql: "SELECT store_id FROM orders WHERE id=?", args: [orders[0].id] })).rows[0].store_id);
    await client.execute("INSERT INTO users (id,phone,name,password_hash,role) VALUES ('store-owner','store-owner','Store owner','hash','customer')");
    await client.execute("INSERT INTO merchants (id,legal_name,display_name,status) VALUES ('custody-merchant','Store','Store','active')");
    await client.execute("INSERT INTO merchant_members (merchant_id,user_id,role) VALUES ('custody-merchant','store-owner','owner')");
    await client.execute({ sql: "UPDATE stores SET merchant_id='custody-merchant' WHERE id=?", args: [firstStoreId] });
    const storeOwner = await signToken({ sub: "store-owner", role: "customer" });
    const returnRequest = await post(`/orders/${orders[0].id}/bundle-return`, boda, {});
    assert.equal(returnRequest.status, 201);
    const returnHandoff = await returnRequest.json() as { id: string; code: string };
    assert.equal((await post(`/merchants/me/bundle-returns/${returnHandoff.id}/receive`, shopper, { code: returnHandoff.code })).status, 409, "only the original store can receive the return");
    assert.equal((await post(`/merchants/me/bundle-returns/${returnHandoff.id}/receive`, storeOwner, { code: "xxxx" })).status, 409);
    assert.equal((await post(`/merchants/me/bundle-returns/${returnHandoff.id}/receive`, storeOwner, { code: returnHandoff.code })).status, 200);
    assert.equal((await client.execute({ sql: "SELECT COUNT(*) AS n FROM bundle_pickup_confirmations WHERE order_id=?", args: [orders[0].id] })).rows[0].n, 0, "custody leaves the rider only after the store confirms receipt");
    assert.equal((await post(`/orders/${orders[1].id}/confirm-pickup`, boda, {})).status, 409);
    assert.equal((await post(`/orders/${orders[1].id}/bundle-issue`, boda, { kind: "delay", detail: "Still delayed" })).status, 409);
    assert.equal((await post(`/orders/${orders[1].id}/bundle-issue/${issueId}/resolved`, boda, {})).status, 409, "the rider cannot close a delay while the customer is deciding");
    assert.equal((await post(`/orders/${orders[0].id}/bundle-issue/${issueId}/wait`, shopper, {})).status, 200);
    assert.equal((await post(`/orders/${orders[0].id}/bundle-issue/${issueId}/wait`, shopper, {})).status, 409);
    assert.equal((await post(`/orders/${orders[1].id}/confirm-pickup`, boda, {})).status, 409, "the store is still delayed after the customer chooses to wait");
    assert.equal((await post(`/orders/${orders[1].id}/bundle-issue/${issueId}/resolved`, boda, {})).status, 200);
    assert.equal((await post(`/orders/${orders[0].id}/confirm-pickup`, boda, {})).status, 200, "the returned item can be collected again");
    assert.equal((await post(`/merchants/me/bundle-returns/${returnHandoff.id}/receive`, storeOwner, { code: returnHandoff.code })).status, 409, "retrying a return cannot remove a later pickup confirmation");
    assert.equal((await client.execute({ sql: "SELECT COUNT(*) AS n FROM bundle_pickup_confirmations WHERE order_id=?", args: [orders[0].id] })).rows[0].n, 1);
    assert.equal((await client.execute({ sql: "SELECT COUNT(*) AS n FROM order_events WHERE order_id=? AND note='Store confirmed the item was returned'", args: [orders[0].id] })).rows[0].n, 1);
    const unanswered = await post(`/orders/${orders[1].id}/bundle-issue`, boda, { kind: "delay", detail: "Awaiting the store" });
    assert.equal(unanswered.status, 201);
    const unansweredId = (await unanswered.json() as { issueId: string }).issueId;
    await client.execute({ sql: "UPDATE bundle_delivery_issues SET created_at=datetime('now','-1 day') WHERE id=?", args: [unansweredId] });
    assert.equal(await sweepBundleIssues(), 1);
    assert.equal((await client.execute({ sql: "SELECT no_response_action FROM bundle_delivery_issues WHERE id=?", args: [unansweredId] })).rows[0].no_response_action, "return_store");
    assert.equal(await sweepBundleIssues(), 0, "the timeout action is recorded only once");
    assert.equal((await post(`/orders/${orders[0].id}/bundle-issue/${unansweredId}/wait`, shopper, {})).status, 409);
    if(scenario==="return"){
      const handoff=await (await post('/orders/'+orders[0].id+'/bundle-return',boda,{})).json() as any;
      await client.execute("CREATE TRIGGER fail_return BEFORE UPDATE OF wallet_balance ON riders BEGIN SELECT RAISE(ABORT,'test return failure'); END");
      assert.equal((await post('/merchants/me/bundle-returns/'+handoff.id+'/receive',storeOwner,{code:handoff.code})).status,200);
      assert.equal((await client.execute("SELECT COUNT(*) n FROM bundle_return_payments")).rows[0].n,0);
      await client.execute("DROP TRIGGER fail_return");
      await sweepBundleIssues();
      await sweepBundleIssues();
      assert.equal((await client.execute("SELECT wallet_balance FROM riders WHERE user_id='boda'")).rows[0].wallet_balance,3000);
      assert.equal((await client.execute("SELECT COUNT(*) n FROM orders WHERE rider_id IS NOT NULL")).rows[0].n,0);
      assert.equal((await client.execute("SELECT wallet_balance FROM users WHERE id='shopper'")).rows[0].wallet_balance,1000000-quote.total);
      assert.equal((await post('/orders/'+orders[0].id+'/bundle-issue/'+unansweredId+'/resume',shopper,{})).status,200);
      assert.equal((await client.execute("SELECT COUNT(*) n FROM orders WHERE stage='Match'")).rows[0].n,2);
      return;
    }
    await client.execute({ sql: "UPDATE bundle_delivery_issues SET status='resolved' WHERE id=?", args: [unansweredId] });
    const delayedItem = (await client.execute({ sql: "SELECT li.id,li.name,li.quantity,li.unit_price FROM list_items li JOIN orders o ON o.list_id=li.list_id WHERE o.id=? LIMIT 1", args: [orders[1].id] })).rows[0];
    assert.equal((await post(`/orders/${orders[1].id}/bundle-issue`, boda, { kind: "unavailable", detail: "Out of stock" })).status, 400);
    assert.equal((await post(`/orders/${orders[1].id}/bundle-issue`, boda, { kind: "unavailable", detail: "Out of stock", itemId: String(delayedItem.id), quantity: Number(delayedItem.quantity) + 1 })).status, 400);
    const unavailable = await post(`/orders/${orders[1].id}/bundle-issue`, boda, { kind: "unavailable", detail: "Out of stock", itemId: String(delayedItem.id), quantity: 1 });
    assert.equal(unavailable.status, 201);
    const unavailableId = (await unavailable.json() as { issueId: string }).issueId;
    const issueRow = (await client.execute({ sql: "SELECT item_id,unavailable_quantity FROM bundle_delivery_issues WHERE id=?", args: [unavailableId] })).rows[0];
    assert.deepEqual([issueRow.item_id, issueRow.unavailable_quantity], [delayedItem.id, 1]);
    const quoteResponse = await app.request(`/v1/orders/${orders[0].id}/bundle-issue/${unavailableId}/refund-quote`, { headers: { Authorization: `Bearer ${shopper}` } });
    assert.equal(quoteResponse.status, 200);
    assert.deepEqual(await quoteResponse.json(), { amount: delayedItem.unit_price });
    await client.execute({ sql: "UPDATE list_items SET quantity=quantity+1 WHERE id=?", args: [String(delayedItem.id)] });
    const changedQuote = await app.request(`/v1/orders/${orders[0].id}/bundle-issue/${unavailableId}/refund-quote`, { headers: { Authorization: `Bearer ${shopper}` } });
    assert.equal((await changedQuote.json() as { support?: boolean }).support, true, "changed items require review before quoting a refund");
    await client.execute({ sql: "UPDATE list_items SET quantity=quantity-1 WHERE id=?", args: [String(delayedItem.id)] });
    const riderQuote = await app.request(`/v1/orders/${orders[0].id}/bundle-issue/${unavailableId}/refund-quote`, { headers: { Authorization: `Bearer ${boda}` } });
    assert.equal(riderQuote.status, 403);
    await client.execute({ sql: "UPDATE bundle_delivery_issues SET status='resolved' WHERE id=?", args: [unavailableId] });
    const missingItem = await post(`/orders/${orders[1].id}/substitutions`, boda, { originalName: String(delayedItem.name), substituteName: "Not available", priceDelta: 0 });
    assert.equal(missingItem.status, 201);
    const { substitution } = await missingItem.json() as { substitution: string };
    assert.equal((await post(`/orders/${orders[1].id}/confirm-pickup`, boda, {})).status, 409, "an unresolved unavailable item blocks its pickup");
    assert.equal((await post(`/orders/${orders[0].id}/deliver`, boda, {})).status, 409, "an unresolved item blocks the combined delivery");
    assert.equal((await post(`/orders/${orders[1].id}/substitutions/${substitution}/decision`, shopper, { approve: true })).status, 200);
    assert.equal((await post(`/orders/${orders[1].id}/confirm-pickup`, boda, {})).status, 200);
    const changedAfterPickup = await post(`/orders/${orders[0].id}/substitutions`, boda, { originalName: "Item", substituteName: "Replacement", priceDelta: 0 });
    assert.equal(changedAfterPickup.status, 201);
    assert.equal((await post(`/orders/${orders[0].id}/deliver`, boda, {})).status, 409, "a new unresolved change blocks the whole delivery");
    const laterSubstitution = await changedAfterPickup.json() as { substitution: string };
    assert.equal((await post(`/orders/${orders[0].id}/substitutions/${laterSubstitution.substitution}/decision`, shopper, { approve: true })).status, 200);
    assert.equal((await post(`/orders/${orders[0].id}/deliver`, boda, {})).status, 409, "the changed pickup must be confirmed again");
    assert.equal((await post(`/orders/${orders[0].id}/confirm-pickup`, boda, {})).status, 200);
    assert.equal((await post(`/orders/${orders[0].id}/deliver`, boda, {})).status, 200);

    await client.execute("INSERT INTO store_discounts(id,store_id,code,title,kind,is_automatic) VALUES ('bogo-test','store_demo_fresh_mart','BOGO','Buy one get one','bogo',1)");
    const discounted = await post("/marketplace/checkout", shopper, {
      items: [items[0], { productId: "prod_rice_5kg", storeId: "store_demo_fresh_mart", title: "Rice", price: 28000, quantity: 1 }],
      paymentRail: "escrow", destinationArea: "Kololo", ...destination,
    });
    assert.equal(discounted.status, 201, await discounted.clone().text());
    const discountedOrder = (await discounted.json() as { order: { id: string } }).order;
    const discounts = (await client.execute({ sql: "SELECT gross_amount,proportional_discount,specific_discount FROM bundle_item_discount_allocations WHERE order_id=? ORDER BY gross_amount", args: [discountedOrder.id] })).rows;
    assert.deepEqual(discounts.map((row) => [row.gross_amount, row.proportional_discount, row.specific_discount]), [[5000, 757, 5000], [28000, 4243, 0]]);
  } finally {
    process.env.JWT_SECRET = previousSecret;
    client.close();
  }
});

test("marketplace checkout: a long delivery from one store is relayed by matatu", async () => {
  resetSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const migrations = existsSync(join(process.cwd(), "apps/api/src/db/migrations")) ? join(process.cwd(), "apps/api/src/db/migrations") : join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) await client.execute(sql);
  }
  bindDatabase(client);
  await allowDemoCatalog(client);
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "marketplace-relay-tests-only";
  try {
    await client.execute("INSERT INTO users (id, phone, name, password_hash, role) VALUES ('shopper', 'shopper', 'Shopper', 'hash', 'customer')");
    await client.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('delivery_rate_per_km', '2000'), ('minimum_delivery_fee', '2000'), ('relay_enabled', '1')");
    // FreshMart is at Acacia Mall, Kololo; the customer is in Entebbe.
    await client.execute(`INSERT INTO relay_routes (id, name, stage_a_name, stage_a_lat, stage_a_lng, stage_b_name, stage_b_lat, stage_b_lng, parcel_fare, drop_mode)
                          VALUES ('r', 'Kampala - Entebbe', 'Kampala taxi park', 0.3136, 32.5811, 'Entebbe stage', 0.0512, 32.4637, 5000, 'stage')`);
    const shopper = await signToken({ sub: "shopper", role: "customer" });
    const post = (path: string, body: object) => app.request(`/v1${path}`, {
      method: "POST", headers: { Authorization: `Bearer ${shopper}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const items = [{ productId: "prod_avocados_pack", storeId: "store_demo_fresh_mart", title: "Hass Avocados", price: 5000, quantity: 1 }];
    const destination = { destinationLat: 0.06, destinationLng: 32.47 };
    const quote = (await (await post("/marketplace/checkout/quote", { items, ...destination })).json()) as {
      deliveryFee: number; relay: { legs: { kind: string; fee: number }[]; doorTotal: number } | null;
    };
    assert.ok(quote.relay, "relayed");
    assert.deepEqual(quote.relay!.legs.map((leg) => leg.kind), ["boda", "matatu", "boda"]);
    assert.equal(quote.deliveryFee, quote.relay!.doorTotal);
    await client.execute(`INSERT INTO store_discounts (id, store_id, code, title, kind, value, max_uses, is_automatic)
      VALUES ('relay-promo', 'store_demo_fresh_mart', 'RELAY500', 'UGX 500 off', 'fixed', 500, 1, 1)`);
    const promoCount = async () => Number((await client.execute("SELECT uses_count FROM store_discounts WHERE id = 'relay-promo'")).rows[0].uses_count);
    const rejected = await post("/marketplace/checkout", { items, paymentMethod: "cod", ...destination });
    assert.equal(rejected.status, 409);
    assert.equal((await rejected.json() as { error: string }).error, "relay_requires_prepay");
    assert.equal(await promoCount(), 0, "a delivery refused before checkout must not consume the limited promotion");
    const res = await post("/marketplace/checkout", { items, paymentRail: "escrow", ...destination });
    assert.equal(res.status, 201, await res.clone().text());
    assert.equal(await promoCount(), 1, "the accepted checkout should claim the promotion once");
    const { order } = (await res.json()) as { order: { id: string; delivery_fee: number; estimated_total: number } };
    assert.equal(order.delivery_fee, quote.deliveryFee);
    assert.equal(order.estimated_total, 4500 + quote.deliveryFee);
    assert.equal((await client.execute({ sql: "SELECT COUNT(*) AS n FROM order_relay_legs WHERE order_id = ?", args: [order.id] })).rows[0].n, 3);
  } finally {
    process.env.JWT_SECRET = previousSecret;
    client.close();
  }
});

test("merchant elite tier: upgrades to elite, manages Store 2.0 theme, smart collections, discounts, multi-outlet stock, B2B draft orders, and P&L analytics", async () => {
  resetSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const migrations = existsSync(join(process.cwd(), "apps/api/src/db/migrations")) ? join(process.cwd(), "apps/api/src/db/migrations") : join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) await client.execute(sql);
  }
  bindDatabase(client);
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "marketplace-elite-tests-only";
  try {
    await client.execute("INSERT INTO users (id, phone, name, password_hash, role, status) VALUES ('merch_elite_1', '+256700999888', 'Kampala Boutique Owner', 'hash', 'customer', 'active')");
    await client.execute("INSERT INTO personal_wallets (user_id) VALUES ('merch_elite_1')");
    await client.execute("INSERT INTO merchants (id, legal_name, display_name, business_kind, status, environment) VALUES ('m_elite_1', 'Kampala Boutique Ltd', 'Kampala Boutique', 'business', 'active', 'sandbox')");
    await client.execute("INSERT INTO merchant_members (merchant_id, user_id, role, status) VALUES ('m_elite_1', 'merch_elite_1', 'owner', 'active')");
    const catRow = await client.execute("SELECT id FROM merchant_categories LIMIT 1");
    const catId = String(catRow.rows[0]?.id ?? "cat_retail");
    await client.execute({
      sql: "INSERT INTO merchant_outlets (id, merchant_id, category_id, name, code, address, status) VALUES ('out_acacia', 'm_elite_1', ?, 'Acacia Mall Flagship', 'PEEBEE-9988-01', 'Acacia Avenue', 'active'), ('out_arena', 'm_elite_1', ?, 'Arena Mall Branch', 'PEEBEE-9988-02', 'Nsambya', 'active')",
      args: [catId, catId],
    });

    const merchantToken = await signToken({ sub: "merch_elite_1", role: "customer" });
    const req = (path: string, method = "GET", body?: object) =>
      app.request(`/v1${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${merchantToken}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });

    // 1. Tier 1: Merchant Code only (no online store yet)
    const getStoreRes = await req("/merchants/me/store");
    assert.equal(getStoreRes.status, 200);
    const initialStoreData = (await getStoreRes.json()) as any;
    assert.equal(initialStoreData.store, null);
    assert.ok(initialStoreData.settings);
    assert.equal(initialStoreData.settings.eliteEnabled, true);

    // 1b. Tier 2: Launch Marketplace Store (Pro)
    const createStoreRes = await req("/merchants/me/store", "POST", {
      name: "Kampala Boutique",
      category: "stores",
      sub_category: "fashion",
      address: "Acacia Mall, Kololo",
    });
    assert.equal(createStoreRes.status, 200);
    const createdStoreData = (await createStoreRes.json()) as any;
    assert.ok(createdStoreData.store);
    assert.equal(createdStoreData.store.pro_tier, "pro_live");

    // 2. Tier 3: Upgrade store to Advanced Marketplace (Elite)
    const upgradeRes = await req("/merchants/me/store/tier", "POST", { tier: "elite", billingCycle: "monthly" });
    assert.equal(upgradeRes.status, 200);
    const upgradeData = (await upgradeRes.json()) as any;
    assert.equal(upgradeData.ok, true);
    assert.equal(upgradeData.tier, "elite");
    assert.equal(upgradeData.store.pro_tier, "elite");
    assert.equal(Number(upgradeData.store.elite_tier), 1);

    // 3. Customize Store 2.0 theme, custom domain, loyalty, and B2B wholesale
    await client.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('storefront_domain_mode', 'subdomain_plus_verified_custom_domains')");
    invalidateSettingsCache();
    const updateStoreRes = await req("/merchants/me/store", "PUT", {
      name: "Kampala Boutique Elite",
      theme_layout: "editorial",
      theme_accent: "gold",
      custom_domain: "shop.kampalaboutique.ug",
      hero_headline: "New Resort Collection",
      hero_subheadline: "Same-hour boda delivery across Kampala",
      hero_cta_text: "Shop Runway",
      loyalty_enabled: true,
      loyalty_cashback_percent: 5,
      b2b_wholesale_enabled: true,
      b2b_min_order_amount: 500000,
    });
    assert.equal(updateStoreRes.status, 200);
    const updatedStore = ((await updateStoreRes.json()) as any).store;
    assert.equal(updatedStore.pro_tier, "elite");
    assert.equal(updatedStore.theme_layout, "editorial");
    assert.equal(updatedStore.custom_domain, "shop.kampalaboutique.ug");
    await client.execute({ sql: "UPDATE stores SET domain_verified = 1 WHERE id = ?", args: [updatedStore.id] }); // the DNS check is covered in security/storefront.test.ts
    assert.equal(Number(updatedStore.loyalty_enabled), 1);
    assert.equal(Number(updatedStore.loyalty_cashback_percent), 5);
    assert.equal(Number(updatedStore.b2b_wholesale_enabled), 1);

    // 4. Create a product with COGS
    const prodRes = await req("/merchants/me/products", "POST", {
      title: "Silk Evening Blazer",
      price: 180000,
      compare_at_price: 220000,
      cost_price: 95000,
      inventory_quantity: 10,
      category_name: "Fashion",
      badge: "VIP",
    });
    assert.equal(prodRes.status, 200);
    const prodBody = (await prodRes.json()) as any;
    assert.ok(prodBody.productId);

    // 5. Create a Smart Collection matching category Fashion
    const colRes = await req("/merchants/me/collections", "POST", {
      title: "VIP Fashion Edit",
      kind: "smart",
      rule_field: "category",
      rule_value: "Fashion",
      pinned: true,
    });
    assert.equal(colRes.status, 201);
    const colListRes = await req("/merchants/me/collections");
    const colList = (await colListRes.json()) as any;
    assert.equal(colList.collections.length, 1);
    assert.equal(colList.collections[0].matching_products_count, 1);

    // 6. Create an Elite Discount Code
    const discRes = await req("/merchants/me/discounts", "POST", {
      code: "KAMPALA20",
      title: "20% Off VIP Launch",
      kind: "percent",
      value: 20,
      min_order_amount: 100000,
      is_automatic: false,
    });
    assert.equal(discRes.status, 201);
    const discListRes = await req("/merchants/me/discounts");
    const discList = (await discListRes.json()) as any;
    assert.equal(discList.discounts.length, 1);
    assert.equal(discList.discounts[0].code, "KAMPALA20");

    // 7. Update Multi-Outlet Inventory across Acacia & Arena branches and verify total syncs
    const invUpdateRes = await req("/merchants/me/outlet-inventory", "PUT", {
      productId: prodBody.productId,
      outletId: "out_acacia",
      quantity: 14,
      lowStockThreshold: 3,
    });
    assert.equal(invUpdateRes.status, 200);
    const invUpdateRes2 = await req("/merchants/me/outlet-inventory", "PUT", {
      productId: prodBody.productId,
      outletId: "out_arena",
      quantity: 8,
      lowStockThreshold: 3,
    });
    assert.equal(invUpdateRes2.status, 200);
    assert.equal(((await invUpdateRes2.json()) as any).totalQuantity, 22);

    // 8. Create a B2B Wholesale Draft Order
    const b2bRes = await req("/merchants/me/draft-orders", "POST", {
      customer_name: "Serena Boutique Partner",
      customer_phone: "+256772123456",
      customer_company: "Serena Retail Group",
      payment_terms: "net_14",
      discount_amount: 50000,
      items: [
        {
          productId: prodBody.productId,
          title: "Silk Evening Blazer",
          unitPrice: 150000,
          quantity: 5,
        },
      ],
    });
    assert.equal(b2bRes.status, 201);
    const draftBody = (await b2bRes.json()) as any;
    assert.equal(draftBody.total, 700000);

    // 9. Verify Executive P&L Analytics
    const analyticsRes = await req("/merchants/me/elite-analytics");
    assert.equal(analyticsRes.status, 200);
    const analytics = ((await analyticsRes.json()) as any).analytics;
    assert.equal(analytics.b2bPipelineUgx, 700000);
    assert.equal(analytics.openDraftOrdersCount, 1);
    assert.equal(analytics.activeDiscountsCount, 1);
    assert.equal(analytics.activeCollectionsCount, 1);

    // 10. Dedicated Storefront auto-sync: resolves by custom_domain and returns dual-channel URLs + collections + discounts + outlets
    const storefrontRes = await app.request("/v1/marketplace/stores/shop.kampalaboutique.ug");
    assert.equal(storefrontRes.status, 200);
    const storefrontData = (await storefrontRes.json()) as any;
    // Customers never see a store's plan; the details sheet data rides along, empty until the merchant fills it in.
    assert.equal(storefrontData.store.pro_tier, undefined);
    assert.equal(storefrontData.store.elite_tier, undefined);
    assert.equal(storefrontData.details.sheet, true);
    assert.equal(storefrontData.details.opening_hours, null);
    assert.equal(storefrontData.details.rating, null);
    assert.equal(storefrontData.store.theme_layout, "editorial");
    assert.equal(storefrontData.channels.dedicatedStorefrontUrl, `https://${updatedStore.slug}.peebee.online`);
    assert.equal(storefrontData.channels.customerAppUrl, `https://app.peebee.online/store/${updatedStore.slug}`);
    assert.equal(storefrontData.channels.customDomainUrl, "https://shop.kampalaboutique.ug");
    assert.equal(storefrontData.collections.length, 1);
    assert.equal(storefrontData.discounts.length, 0, "a private promo code is not published; only automatic offers are");
    assert.equal(storefrontData.outlets.length, 2);

    // 11. Public B2B Wholesale Inquiry from Dedicated Storefront ([store-name].peebee.online)
    const publicB2bRes = await app.request("/v1/marketplace/stores/shop.kampalaboutique.ug/b2b-inquiry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customer_name: "Acacia Corporate Buyer",
        customer_phone: "+256701223344",
        customer_company: "Acacia Hospitality Ltd",
        payment_terms: "net_30",
        items: [
          {
            productId: prodBody.productId,
            title: "Silk Evening Blazer",
            unitPrice: 180000,
            quantity: 4,
          },
        ],
      }),
    });
    assert.equal(publicB2bRes.status, 201);
    const publicB2bData = (await publicB2bRes.json()) as any;
    assert.equal(publicB2bData.total, 720000);

    // 12. Checkout Quote auto-syncs Promo Code (KAMPALA20 = 20% off) + VIP Loyalty Cashback (5%)
    const quoteRes = await req("/marketplace/checkout/quote", "POST", {
      items: [
        {
          productId: prodBody.productId,
          storeId: String(updatedStore.id),
          title: "Silk Evening Blazer",
          price: 180000,
          quantity: 1,
        },
      ],
      promoCode: "KAMPALA20",
      salesChannel: "dedicated_storefront",
    });
    assert.equal(quoteRes.status, 200);
    const quoteData = (await quoteRes.json()) as any;
    assert.equal(quoteData.rawItemsTotal, 180000);
    assert.equal(quoteData.discountAmount, 36000);
    assert.equal(quoteData.itemsTotal, 144000);
    assert.equal(quoteData.appliedDiscount.code, "KAMPALA20");
    assert.equal(quoteData.loyaltyCashbackUgx, 7200);

    // 13. Branch-to-Branch Stock Transfer (Acacia 14 -> 10, Arena 8 -> 12)
    const transferRes = await req("/merchants/me/stock-transfers", "POST", {
      productId: prodBody.productId,
      fromOutletId: "out_acacia",
      toOutletId: "out_arena",
      quantity: 4,
      note: "Weekend restock for Arena Mall",
    });
    assert.equal(transferRes.status, 201);
    const transferData = (await transferRes.json()) as any;
    assert.equal(transferData.fromQuantityAfter, 10);
    assert.equal(transferData.toQuantityAfter, 12);

    const transferListRes = await req("/merchants/me/stock-transfers");
    assert.equal(transferListRes.status, 200);
    const transferList = (await transferListRes.json()) as any;
    assert.equal(transferList.transfers.length, 1);
    assert.equal(transferList.transfers[0].quantity, 4);

    // 14. Omnichannel Walk-In POS Register Sale (deducts stock + credits 5% VIP loyalty points)
    const posSale1Res = await req("/merchants/me/pos-sales", "POST", {
      outlet_id: "out_acacia",
      customer_phone: "+256777000111",
      customer_name: "Grace Nakato",
      payment_method: "peebee_code",
      items: [
        {
          productId: prodBody.productId,
          title: "Silk Evening Blazer",
          unitPrice: 180000,
          quantity: 2,
        },
      ],
    });
    assert.equal(posSale1Res.status, 201);
    const posSale1 = (await posSale1Res.json()) as any;
    assert.equal(posSale1.total, 360000);
    assert.equal(posSale1.loyaltyEarnedUgx, 18000); // 5% of 360,000
    assert.equal(posSale1.loyaltyBalanceAfterUgx, 18000);
    assert.ok(String(posSale1.receiptCode).startsWith("POS-"));

    // Second POS sale for same VIP shopper redeeming 8,000 UGX of loyalty points
    const posSale2Res = await req("/merchants/me/pos-sales", "POST", {
      outlet_id: "out_acacia",
      customer_phone: "+256777000111",
      customer_name: "Grace Nakato",
      payment_method: "momo",
      redeem_loyalty_ugx: 8000,
      items: [
        {
          productId: prodBody.productId,
          title: "Silk Evening Blazer",
          unitPrice: 180000,
          quantity: 1,
        },
      ],
    });
    assert.equal(posSale2Res.status, 201);
    const posSale2 = (await posSale2Res.json()) as any;
    assert.equal(posSale2.loyaltyRedeemedUgx, 8000);
    assert.equal(posSale2.total, 172000);
    assert.equal(posSale2.loyaltyEarnedUgx, 8600); // 5% of 172,000
    assert.equal(posSale2.loyaltyBalanceAfterUgx, 18600); // 18,000 - 8,000 + 8,600

    // 15. Verify VIP Customer CRM & Loyalty Directory
    const crmRes = await req("/merchants/me/crm-customers");
    assert.equal(crmRes.status, 200);
    const crmData = (await crmRes.json()) as any;
    assert.equal(crmData.summary.totalCustomers, 1);
    assert.equal(crmData.summary.vipCount, 1);
    assert.equal(crmData.customers[0].tier, "vip");
    assert.equal(crmData.customers[0].orders_count, 2);
    assert.equal(crmData.customers[0].total_spent_ugx, 532000);
    assert.equal(crmData.customers[0].points_balance_ugx, 18600);

    // The detail preview is bounded; headline balances and tiers include every stored customer.
    await client.execute({
      sql: `WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n < 249)
        INSERT INTO store_customer_loyalty (id, store_id, customer_phone, points_balance_ugx, total_spent_ugx, tier)
        SELECT 'crm-fixture-' || n, ?, 'fixture-' || n, 1000, n,
          CASE n % 4 WHEN 1 THEN 'repeat' WHEN 2 THEN 'vip' WHEN 3 THEN 'b2b' ELSE 'standard' END FROM seq`,
      args: [String(updatedStore.id)],
    });
    const fullCrmRes = await req("/merchants/me/crm-customers");
    assert.equal(fullCrmRes.status, 200);
    const fullCrm = (await fullCrmRes.json()) as any;
    assert.equal(fullCrm.customers.length, 200);
    assert.deepEqual(fullCrm.pagination, { offset: 0, limit: 200, hasMore: true });
    const secondRes = await req("/merchants/me/crm-customers?offset=200&limit=200");
    assert.equal(secondRes.status, 200);
    const second = (await secondRes.json()) as any;
    assert.equal(second.customers.length, 50);
    assert.deepEqual(second.pagination, { offset: 200, limit: 200, hasMore: false });
    assert.deepEqual(second.summary, fullCrm.summary);
    assert.equal(new Set([...fullCrm.customers, ...second.customers].map((row: any) => row.id)).size, 250);
    assert.equal((await req("/merchants/me/crm-customers?offset=-1&limit=50")).status, 400);
    assert.equal((await req("/merchants/me/crm-customers?limit=201")).status, 400);
    assert.deepEqual(fullCrm.summary, {
      totalCustomers: 250, vipCount: 63, repeatCount: 63, b2bCount: 62, totalLoyaltyBalanceUgx: 267600,
    });
    await client.execute({
      sql: "DELETE FROM store_customer_loyalty WHERE store_id = ? AND id LIKE 'crm-fixture-%'",
      args: [String(updatedStore.id)],
    });

    // 16. Supplier Directory (Phase 4)
    const supRes = await req("/merchants/me/suppliers", "POST", {
      name: "Mukwano Wholesalers Ltd",
      contact_person: "Patrick Mukwano",
      phone: "+256772123456",
      email: "orders@mukwano.ug",
      address: "Plot 14 6th Street Industrial Area",
    });
    assert.equal(supRes.status, 200);
    const supData = (await supRes.json()) as any;
    assert.ok(supData.id);

    const supListRes = await req("/merchants/me/suppliers");
    assert.equal(supListRes.status, 200);
    const supList = (await supListRes.json()) as any;
    assert.equal(supList.suppliers.length, 1);
    assert.equal(supList.suppliers[0].name, "Mukwano Wholesalers Ltd");

    // 17. Draft Purchase Order & 1-Tap Stock Receiving (Phase 4)
    const poCreateRes = await req("/merchants/me/purchase-orders", "POST", {
      supplier_id: supData.id,
      outlet_id: "out_acacia",
      items: [
        {
          productId: prodBody.productId,
          title: "Silk Evening Blazer",
          quantity: 25,
          unitCost: 110000,
        },
      ],
      notes: "Urgent restocking for acacia mall outlet",
    });
    assert.equal(poCreateRes.status, 200);
    const poCreate = (await poCreateRes.json()) as any;
    assert.equal(poCreate.totalCost, 2750000);
    assert.ok(String(poCreate.poNumber).startsWith("PO-"));

    // Explicitly reviewed, atomic full stock receiving.
    const receivePath = `/merchants/me/purchase-orders/${poCreate.id}/receive`;
    const actual = {receivedItems:[{productId:prodBody.productId,quantity:25}]};
    assert.equal((await req(receivePath,"POST",{})).status,409);
    assert.equal((await req(receivePath,"POST",{receivedItems:[{productId:prodBody.productId,quantity:20}]})).status,409);
    const beforeQty = Number((await client.execute({sql:"SELECT quantity FROM store_outlet_inventory WHERE outlet_id='out_acacia' AND product_id=?",args:[prodBody.productId]})).rows[0].quantity);
    const beforeMaster = Number((await client.execute({sql:"SELECT inventory_quantity FROM store_products WHERE id=?",args:[prodBody.productId]})).rows[0].inventory_quantity);
    await client.execute("CREATE TRIGGER po_fixture_inventory_unavailable BEFORE UPDATE ON store_outlet_inventory BEGIN SELECT RAISE(ABORT, 'synthetic inventory write unavailable'); END");
    assert.equal((await req(receivePath,"POST",actual)).status,409);
    await client.execute("DROP TRIGGER po_fixture_inventory_unavailable");
    assert.equal((await client.execute({sql:"SELECT status FROM store_purchase_orders WHERE id=?",args:[poCreate.id]})).rows[0].status,"draft");
    assert.equal(Number((await client.execute({sql:"SELECT quantity FROM store_outlet_inventory WHERE outlet_id='out_acacia' AND product_id=?",args:[prodBody.productId]})).rows[0].quantity),beforeQty);
    assert.equal(Number((await client.execute({sql:"SELECT inventory_quantity FROM store_products WHERE id=?",args:[prodBody.productId]})).rows[0].inventory_quantity),beforeMaster);
    const poReceiveRes = await req(receivePath, "POST", actual);
    assert.equal(poReceiveRes.status, 200);
    const poReceive = (await poReceiveRes.json()) as any;
    assert.equal(poReceive.status, "received");
    assert.equal(poReceive.itemsReceivedCount, 1);
    const repeatedReceipt = await req(receivePath,"POST",actual);
    assert.equal(repeatedReceipt.status,200);
    assert.equal(((await repeatedReceipt.json()) as any).itemsReceivedCount,0);
    assert.equal(Number((await client.execute({sql:"SELECT inventory_quantity FROM store_products WHERE id=?",args:[prodBody.productId]})).rows[0].inventory_quantity),beforeMaster+25);

    // Verify outlet inventory was credited with 25 new units
    const invAfterPoRes = await req("/merchants/me/outlet-inventory?outlet_id=out_acacia");
    const invAfterPo = (await invAfterPoRes.json()) as any;
    const acaciaProdInv = invAfterPo.inventory.find((r: any) => r.product_id === prodBody.productId);
    // Was 12 after transfer - 3 via POS = 9, now + 25 = 34
    assert.equal(acaciaProdInv.quantity, 32);

    // 18. Product Bundles & Kits (Phase 4)
    const bundleCreateRes = await req("/merchants/me/bundles", "POST", {
      title: "VIP Executive Hamper",
      description: "Silk blazer plus luxury accessories combo",
      price: 220000,
      compare_at_price: 260000,
      items: [
        {
          productId: prodBody.productId,
          title: "Silk Evening Blazer",
          quantity: 1,
        },
      ],
    });
    assert.equal(bundleCreateRes.status, 200);
    const bundleCreate = (await bundleCreateRes.json()) as any;
    assert.ok(bundleCreate.id);

    const bundleListRes = await req("/merchants/me/bundles");
    assert.equal(bundleListRes.status, 200);
    const bundleList = (await bundleListRes.json()) as any;
    assert.equal(bundleList.bundles.length, 1);
    assert.equal(bundleList.bundles[0].title, "VIP Executive Hamper");
    assert.equal(bundleList.bundles[0].price, 220000);

    // Public store returns bundles
    const publicStoreRes = await req(`/marketplace/stores/${upgradeData.store.id}`);
    assert.equal(publicStoreRes.status, 200);
    const publicStoreData = (await publicStoreRes.json()) as any;
    assert.equal(publicStoreData.bundles.length, 1);
    assert.equal(publicStoreData.bundles[0].title, "VIP Executive Hamper");

    // 19. Customer Win-Back Campaigns (Phase 4)
    const winbackRes = await req("/merchants/me/winback-campaigns", "POST", {
      customer_phone: "+256777000111",
      customer_name: "Grace Nakato",
      discount_code: "WELCOMEBACK20",
      channel: "whatsapp",
      message: "Hello Grace! We miss you at Elite Boutique. Enjoy 20% off your next order today!",
    });
    assert.equal(winbackRes.status, 200);
    const winbackData = (await winbackRes.json()) as any;
    assert.ok(winbackData.campaignId);
    assert.ok(winbackData.whatsappUrl.includes("wa.me/256777000111"));

    const winbackListRes = await req("/merchants/me/winback-campaigns");
    assert.equal(winbackListRes.status, 200);
    const winbackList = (await winbackListRes.json()) as any;
    assert.equal(winbackList.campaigns.length, 1);
    assert.equal(winbackList.campaigns[0].customer_phone, "256777000111");

    // 20. Store 2.0 Visual Section Page Builder
    const sectionsRes = await req("/merchants/me/storefront-sections");
    assert.equal(sectionsRes.status, 200);
    const sectionsData = (await sectionsRes.json()) as any;
    assert.ok(Array.isArray(sectionsData.sections));
    assert.ok(sectionsData.sections.length >= 7);

    // Reorder and update sections
    const reorderedSections = [
      { id: "sec_hero", type: "hero", title: "Kampala Flagship Store", enabled: true, order: 1 },
      { id: "sec_bundles", type: "bundles", title: "Luxury Hamper Packages", enabled: true, order: 2 },
      { id: "sec_reviews", type: "testimonials", title: "VIP Client Reviews", enabled: false, order: 3 },
    ];
    const updateSecRes = await req("/merchants/me/storefront-sections", "PUT", {
      sections: reorderedSections,
    });
    assert.equal(updateSecRes.status, 200);
    const updateSec = (await updateSecRes.json()) as any;
    assert.equal(updateSec.ok, true);
    assert.equal(updateSec.sections.length, 3);
    assert.equal(updateSec.sections[0].id, "sec_hero");

    // Public store returns updated sections
    const publicStoreWithSecRes = await req(`/marketplace/stores/${upgradeData.store.id}`);
    assert.equal(publicStoreWithSecRes.status, 200);
    const publicStoreWithSec = (await publicStoreWithSecRes.json()) as any;
    assert.equal(publicStoreWithSec.sections.length, 3);
    assert.equal(publicStoreWithSec.sections[0].title, "Kampala Flagship Store");

    // 21. Automated SMS Receipts & Order Alerts
    const sendSmsRes = await req("/merchants/me/send-sms", "POST", {
      recipient_phone: "+256701445889",
      recipient_name: "Dr. Julian M.",
      message_type: "pos_receipt",
      body: "Thank you for shopping at Elite Boutique! Receipt code: #POS-9901. Total: UGX 220,000.",
    });
    assert.equal(sendSmsRes.status, 200);
    const sendSmsData = (await sendSmsRes.json()) as any;
    assert.equal(sendSmsData.ok, true);
    assert.equal(sendSmsData.status, "simulated", "no SMS provider is connected, so nothing was really sent");
    assert.equal(sendSmsData.costUgx, 0);
    assert.ok(sendSmsData.logId);
    assert.ok(sendSmsData.whatsappShareUrl.includes("wa.me/256701445889"));

    const smsLogsRes = await req("/merchants/me/sms-logs");
    assert.equal(smsLogsRes.status, 200);
    const smsLogsData = (await smsLogsRes.json()) as any;
    assert.equal(smsLogsData.logs.length, 1);
    assert.equal(smsLogsData.logs[0].recipient_phone, "+256701445889");
    assert.equal(smsLogsData.logs[0].message_type, "pos_receipt");
  } finally {
    process.env.JWT_SECRET = previousSecret;
    client.close();
  }
});



test("a store whose module is switched off is in no list, page, product, live rail or spotlight feed", async () => {
  resetSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const migrations = existsSync(join(process.cwd(), "apps/api/src/db/migrations")) ? join(process.cwd(), "apps/api/src/db/migrations") : join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) await client.execute(sql);
  }
  bindDatabase(client);
  await allowDemoCatalog(client);
  const json = async (path: string) => { const res = await app.request(path); return { status: res.status, body: (await res.json()) as any }; };

  const before = await json("/v1/marketplace/stores");
  const groceries = before.body.stores.filter((s: any) => s.category === "groceries").length;
  assert.ok(before.body.stores.length > groceries, "demo has stores beyond groceries");
  assert.equal((await json("/v1/marketplace/stores/store_demo_fresh_mart")).status, 200);

  await setModuleFlags({ live: { "buy.marketplace": false } });
  const off = await json("/v1/marketplace/stores");
  assert.ok(off.body.stores.every((s: any) => s.category === "groceries" || s.category === "pharmacy"), "only the other modules' stores remain");
  const storeCategory = before.body.stores.find((s: any) => s.id === "store_demo_fresh_mart").category;
  if (storeCategory !== "groceries" && storeCategory !== "pharmacy") {
    assert.equal((await json("/v1/marketplace/stores/store_demo_fresh_mart")).status, 404);
    assert.deepEqual((await json("/v1/marketplace/stores/store_demo_fresh_mart/products")).body.products, []);
    assert.equal((await json("/v1/marketplace/products/prod_honey_glazed_chicken")).status, 404);
  }
  assert.ok((await json("/v1/marketplace/spotlight")).body.spotlight.every((i: any) => i.store_category === "groceries" || i.store_category === "pharmacy"));

  await setModuleFlags({ live: { "buy.marketplace": true, "buy.shopping": false, "buy.pharmacy": false } });
  assert.ok((await json("/v1/marketplace/stores")).body.stores.every((s: any) => s.category !== "groceries" && s.category !== "pharmacy"));

  await setModuleFlags({ live: { "buy": false } });
  assert.deepEqual((await json("/v1/marketplace/stores")).body.stores, []);
  assert.deepEqual((await json("/v1/marketplace/spotlight")).body.spotlight, []);
  assert.deepEqual((await json("/v1/marketplace/live")).body.liveChannels, []);
});

test("a live platform builds the spotlight from real stores, and admin can switch it off", async () => {
  const client = await freshDatabase();
  invalidateSettingsCache();
  const json = async (path: string) => {
    const res = await app.request(path);
    return { status: res.status, body: (await res.json()) as any };
  };
  try {
    await client.execute("INSERT INTO merchants (id, legal_name, display_name, status, environment) VALUES ('m_spot', 'Spot Ltd', 'Spot', 'active', 'live')");
    await client.execute(`INSERT INTO stores (id, merchant_id, name, slug, category, logo_url, banner_url, description, is_live, live_channel_title, live_stream_url, live_viewer_count, status, environment) VALUES
      ('store_live', 'm_spot', 'Live Grocers', 'live-grocers', 'groceries', '/logo-live.jpg', '/banner-live.jpg', 'Morning shop', 1, 'Morning market', '/live/morning.mp4', 42, 'active', 'live'),
      ('store_quiet', 'm_spot', 'Quiet Boutique', 'quiet-boutique', 'stores', '/logo-quiet.jpg', '/banner-quiet.jpg', 'Clothes', 0, NULL, NULL, 0, 'active', 'live'),
      ('store_hidden', 'm_spot', 'Hidden Shop', 'hidden-shop', 'stores', NULL, '/banner-hidden.jpg', '', 0, NULL, NULL, 0, 'active', 'live'),
      ('store_paused', 'm_spot', 'Paused Shop', 'paused-shop', 'stores', NULL, '/banner-paused.jpg', '', 0, NULL, NULL, 0, 'suspended', 'live'),
      ('store_sandbox', 'm_spot', 'Sandbox Shop', 'sandbox-shop', 'groceries', NULL, '/banner-sandbox.jpg', '', 1, 'Not this world', NULL, 9, 'active', 'sandbox'),
      ('store_draft_only', 'm_spot', 'Draft Only', 'draft-only', 'stores', NULL, '/banner-draft.jpg', '', 0, NULL, NULL, 0, 'active', 'live')`);
    await client.execute("UPDATE stores SET listed_in_app = 0 WHERE id = 'store_hidden'");
    await client.execute(`INSERT INTO store_products (id, store_id, title, price, compare_at_price, badge, image_url, status, sort_order) VALUES
      ('prod_milk', 'store_live', 'Milk', 3500, NULL, NULL, '/milk.jpg', 'active', 0),
      ('prod_eggs', 'store_live', 'Eggs', 12000, 15000, NULL, '/eggs.jpg', 'active', 5),
      ('prod_shirt', 'store_quiet', 'Plain shirt', 20000, NULL, NULL, '/shirt.jpg', 'active', 0),
      ('prod_tee', 'store_quiet', 'Market tee', 25000, NULL, 'New', '/tee.jpg', 'active', 9),
      ('prod_hidden', 'store_hidden', 'Secret', 1000, NULL, 'Shh', '/secret.jpg', 'active', 0),
      ('prod_paused', 'store_paused', 'Paused item', 1000, NULL, NULL, '/paused.jpg', 'active', 0),
      ('prod_sandbox', 'store_sandbox', 'Sandbox item', 1000, 2000, NULL, '/sandbox.jpg', 'active', 0),
      ('prod_draft', 'store_draft_only', 'Unpublished', 1000, 2000, 'Soon', '/draft.jpg', 'draft', 0)`);

    await client.execute("UPDATE stores SET pro_tier='pro_live' WHERE merchant_id='m_spot'");
    const feed = await json("/v1/marketplace/spotlight");
    assert.equal(feed.status, 200);
    const ids = feed.body.spotlight.map((item: any) => item.store_id);
    assert.deepEqual(ids, ["store_live", "store_quiet"]);
    const live = feed.body.spotlight[0];
    assert.equal(live.type, "live");
    assert.equal(live.poster_url, "/banner-live.jpg");
    assert.equal(live.title, "Morning market");
    assert.equal(live.viewer_count, 42);
    assert.equal(live.media_url, "/live/morning.mp4");
    assert.equal(live.store_category, "groceries");
    assert.equal(live.product.id, "prod_eggs");
    assert.equal(live.product.compare_at_price, 15000);
    const quiet = feed.body.spotlight[1];
    assert.equal(quiet.type, "image");
    assert.equal(quiet.product.id, "prod_tee");
    assert.equal(quiet.product.badge, "New");
    assert.equal(quiet.title, "Market tee");

    const liveOnly = await json("/v1/marketplace/spotlight?category=live");
    assert.deepEqual(liveOnly.body.spotlight.map((item: any) => item.store_id), ["store_live"]);
    const groceries = await json("/v1/marketplace/spotlight?category=groceries");
    assert.deepEqual(groceries.body.spotlight.map((item: any) => item.store_id), ["store_live"]);
    const storesOnly = await json("/v1/marketplace/spotlight?category=stores");
    assert.deepEqual(storesOnly.body.spotlight.map((item: any) => item.store_id), ["store_quiet"]);

    await setModuleFlags({ live: { "buy.shopping": false } });
    assert.deepEqual((await json("/v1/marketplace/spotlight")).body.spotlight.map((item: any) => item.store_id), ["store_quiet"]);
    await setModuleFlags({ live: { "buy.shopping": true, "buy.marketplace.live": false } });
    const noLive = await json("/v1/marketplace/spotlight");
    assert.ok(noLive.body.spotlight.every((item: any) => item.type !== "live"));
    assert.deepEqual(noLive.body.spotlight.map((item: any) => item.store_id), ["store_quiet"]);
    await setModuleFlags({ live: { "buy.marketplace.live": true, "buy.shopping": true, "buy.marketplace": true } });

    await client.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('marketplace_spotlight_enabled', '0')");
    invalidateSettingsCache();
    assert.deepEqual((await json("/v1/marketplace/spotlight")).body.spotlight, []);

    await allowDemoCatalog(client);
    const demo = await json("/v1/marketplace/spotlight");
    assert.ok(demo.body.spotlight.some((item: any) => item.id === "spot_live_fresh_harvest"));
  } finally {
    await setModuleFlags({ live: { "buy.shopping": true, "buy.marketplace": true, "buy.marketplace.live": true } }).catch(() => undefined);
    invalidateSettingsCache();
    client.close();
  }
});
