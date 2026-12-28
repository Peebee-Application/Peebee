import test from "node:test";
import assert from "node:assert/strict";
import { freshDatabase, addMerchantStore, addUser, addAdmin, app } from "../test-support/db.js";
import { invalidateSettingsCache } from "../lib/settings.js";
import { settleMerchantOrderFinancials } from "../merchants/service.js";

const json = async (r: Response) => (await r.json()) as any;

async function req(token: string, path: string, method = "GET", body?: object, extraHeaders: Record<string, string> = {}) {
  return app.request(`/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...extraHeaders,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

test("Peebee Groceries P0 remediation, Step 2 (Supermarkets & Grocery Shops), and Step 3 (Market & Disputes)", async () => {
  const db = await freshDatabase();
  await db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('platform_environment', 'sandbox')");
  await db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('merchant_sandbox_enabled', '1')");
  invalidateSettingsCache();

  // 1. Online grocery checkout: atomic stock decrement, oversell block, and Idempotency-Key replay
  const seller = await addMerchantStore(db, "groc_supermarket");
  await db.execute({ sql: "UPDATE stores SET category = 'groceries', is_open = 1 WHERE id = ?", args: [seller.storeId] });
  await db.execute({
    sql: "INSERT INTO store_products (id, store_id, title, price, inventory_quantity, status) VALUES ('prod_tom', ?, 'Fresh Tomatoes 1kg', 5000, 2, 'active')",
    args: [seller.storeId],
  });
  const buyerToken = await addUser(db, "groc_buyer_1");
  const payload = {
    items: [{ productId: "prod_tom", storeId: seller.storeId, title: "Fresh Tomatoes 1kg", price: 5000, quantity: 2 }],
    destination: { area: "Entebbe", address: "Plot 1", lat: 0.051, lng: 32.463 },
  };
  const c1 = await req(buyerToken, "/marketplace/checkout", "POST", payload, { "Idempotency-Key": "chk-key-1" });
  assert.equal(c1.status, 201);
  const b1 = await json(c1);
  assert.equal(Number((await db.execute("SELECT inventory_quantity FROM store_products WHERE id = 'prod_tom'")).rows[0].inventory_quantity), 0);

  // Same Idempotency-Key replays existing order cleanly
  const cReplay = await req(buyerToken, "/marketplace/checkout", "POST", payload, { "Idempotency-Key": "chk-key-1" });
  assert.equal(cReplay.status, 200);
  assert.equal((await json(cReplay)).order.id, b1.order.id);

  // New Idempotency-Key when stock is 0 fails with 409 out_of_stock
  const cOversell = await req(buyerToken, "/marketplace/checkout", "POST", payload, { "Idempotency-Key": "chk-key-2" });
  assert.equal(cOversell.status, 409);
  assert.equal((await json(cOversell)).error, "out_of_stock");

  // Merchant incoming orders + decline restocks reserved inventory
  const incRes = await seller.call("/merchants/me/grocery-orders");
  assert.equal(incRes.status, 200);
  const incOrders = (await json(incRes)).orders;
  assert.equal(incOrders.length, 1);
  assert.ok(incOrders[0].merchant_pickup_code, "merchant_pickup_code generated");

  const decRes = await seller.call(`/merchants/me/grocery-orders/${b1.order.id}/action`, "POST", { action: "decline", note: "Out of fresh batch" });
  assert.equal(decRes.status, 200);
  assert.equal(Number((await db.execute("SELECT inventory_quantity FROM store_products WHERE id = 'prod_tom'")).rows[0].inventory_quantity), 2);

  // 2. Small / independent grocery seller onboarding & simplified KYC
  const stallToken = await addUser(db, "sarah_stall");
  const catId = "mcat_grocery_shop";
  const applyRes = await req(stallToken, "/merchants/apply", "POST", {
    legalName: "Sarah Nakato",
    displayName: "Sarah Fresh Produce Stall",
    businessKind: "personal_seller",
    categoryId: catId,
    outletName: "Kitoro Stall 14",
    lat: 0.0564,
    lng: 32.4637,
  });
  assert.equal(applyRes.status, 201);
  const stallMerchant = (await json(applyRes)).merchant;
  await db.execute({ sql: "UPDATE merchant_kyc_cases SET owner_id_key = 'id_sarah.jpg', status = 'in_review' WHERE merchant_id = ?", args: [stallMerchant.id] });
  const admin = await addAdmin(db, "adm_groc");
  const actRes = await admin.call(`/admin/merchants/${stallMerchant.id}/status`, "POST", { status: "active" });
  assert.equal(actRes.status, 200);

  // 3. Cross-merchant fund diversion blocked on store_id orders
  const storeA = await addMerchantStore(db, "mart_a");
  const storeB = await addMerchantStore(db, "mart_b");
  await db.execute({
    sql: "INSERT INTO merchant_outlets (id, merchant_id, category_id, name, code, lat, lng, status) VALUES ('oa', ?, ?, 'Branch A', 'PEEBEE-MARTA', 0.051, 32.463, 'active')",
    args: [storeA.merchantId, catId],
  });
  await db.execute({
    sql: "INSERT INTO merchant_outlets (id, merchant_id, category_id, name, code, lat, lng, status) VALUES ('ob', ?, ?, 'Branch B', 'PEEBEE-MARTB', 0.051, 32.463, 'active')",
    args: [storeB.merchantId, catId],
  });
  await db.execute({ sql: "UPDATE stores SET category = 'groceries', outlet_id = 'oa', is_open = 1 WHERE id = ?", args: [storeA.storeId] });
  await db.execute({
    sql: "INSERT INTO store_products (id, store_id, title, price, inventory_quantity, status) VALUES ('p_milk2', ?, 'Fresh Milk 1L', 4000, 10, 'active')",
    args: [storeA.storeId],
  });
  const storeBuyer = await addUser(db, "sb_1");
  await db.execute("UPDATE users SET wallet_balance_sandbox = 100000 WHERE id = 'sb_1'");
  const riderToken = await addUser(db, "r_groc_1", "rider");
  await db.execute("INSERT INTO riders (user_id, verified, is_online, stage_lat, stage_lng) VALUES ('r_groc_1', 1, 1, 0.051, 32.463)");

  const chkA = await req(storeBuyer, "/marketplace/checkout", "POST", {
    items: [{ productId: "p_milk2", storeId: storeA.storeId, title: "Fresh Milk 1L", price: 4000, quantity: 2 }],
    destination: { area: "Entebbe", address: "Plot 2", lat: 0.052, lng: 32.464 },
  });
  assert.equal(chkA.status, 201);
  const ordA = (await json(chkA)).order;
  assert.equal((await req(riderToken, `/orders/${ordA.id}/claim`, "POST", {})).status, 200);
  assert.equal((await req(storeBuyer, `/orders/${ordA.id}/fund`, "POST", { useWallet: true })).status, 200);

  // Rider tries to pay Merchant B for Store A's order — now locked to Store A's outlet, or rejected with 403
  await db.execute({ sql: "UPDATE stores SET outlet_id = NULL WHERE id = ?", args: [storeA.storeId] });
  await db.execute({ sql: "UPDATE orders SET outlet_id = NULL WHERE id = ?", args: [ordA.id] });
  const divert = await req(riderToken, "/merchant-payments", "POST", {
    orderId: ordA.id,
    outletCode: "PEEBEE-MARTB",
    amount: 8000,
    riderLat: 0.051,
    riderLng: 32.463,
    evidenceMode: "merchant_reauth_receipt",
    receiptReference: "RCPT-X",
  }, { "Idempotency-Key": "divert-block-1" });
  assert.equal(divert.status, 403);
  assert.equal((await json(divert)).error, "store_merchant_mismatch");

  // Rider verifies 4-digit merchant pickup PIN
  const pickupCode = String((await db.execute({ sql: "SELECT merchant_pickup_code FROM orders WHERE id = ?", args: [ordA.id] })).rows[0].merchant_pickup_code);
  const pinRes = await req(riderToken, `/rider/orders/${ordA.id}/verify-pickup-code`, "POST", { code: pickupCode });
  assert.equal(pinRes.status, 200);

  // 4. Market order creation, affiliated vendor enforcement, post-handover cancel block, shortfall top-up & dispute resolution
  const homeRes = await app.request("/v1/groceries/home");
  assert.equal(homeRes.status, 200);
  const homeBody = await json(homeRes);
  assert.ok(homeBody.markets.length >= 2, "seeded Kitoro & Entebbe Central markets present");

  const mktOrderRes = await req(storeBuyer, "/groceries/markets/gmkt_kitoro/orders", "POST", {
    title: "Kitoro Fresh Basket",
    items: [{ variantId: "gvar_tomatoes_kg", name: "Fresh Tomatoes (1 kg)", quantity: 1.5, unitLabel: "kg", estimatedUnitPrice: 5000 }],
    approvedBudgetUgx: 10000,
    destinationArea: "Bugonga",
    allowOutsideMarket: false,
  });
  assert.equal(mktOrderRes.status, 201);
  const mktOrder = (await json(mktOrderRes)).order;

  const rider2Token = await addUser(db, "r_groc_2", "rider");
  await db.execute("INSERT INTO riders (user_id, verified, is_online, stage_lat, stage_lng) VALUES ('r_groc_2', 1, 1, 0.0564, 32.4637)");
  assert.equal((await req(rider2Token, `/orders/${mktOrder.id}/claim`, "POST", {})).status, 200);
  assert.equal((await req(storeBuyer, `/orders/${mktOrder.id}/fund`, "POST", { useWallet: true })).status, 200);

  // Shortfall wallet top-up flow
  const sfRes = await req(rider2Token, `/groceries/orders/${mktOrder.id}/shortfall`, "POST", {
    shortfallAmount: 2000,
    reason: "Tomatoes price increased today",
    mode: "wallet_topup",
  });
  assert.equal(sfRes.status, 201);
  const sfId = (await json(sfRes)).shortfall.id;
  const sfDec = await req(storeBuyer, `/groceries/orders/${mktOrder.id}/shortfall/${sfId}/decision`, "POST", { decision: "approve" });
  assert.equal(sfDec.status, 200);
  assert.equal((await json(sfDec)).addedUgx, 2000);

  // Link stallMerchant's outlet to Kitoro Market and test vendor confirmation + post-confirm cancel block
  const stallOutlet = (await db.execute({ sql: "SELECT id, code FROM merchant_outlets WHERE merchant_id = ? LIMIT 1", args: [stallMerchant.id] })).rows[0];
  await db.execute({ sql: "UPDATE merchant_kyc_cases SET status = 'approved' WHERE merchant_id = ?", args: [stallMerchant.id] });
  assert.equal((await admin.call("/admin/groceries/markets/gmkt_kitoro/outlets", "POST", {
    merchantId: stallMerchant.id,
    outletId: String(stallOutlet.id),
    stallNumber: "14",
    status: "active",
  })).status, 201);

  const mktListItem = (await db.execute({ sql: "SELECT id FROM list_items WHERE list_id = ? LIMIT 1", args: [String(mktOrder.list_id)] })).rows[0];
  const mPay = await req(rider2Token, "/merchant-payments", "POST", {
    orderId: mktOrder.id,
    outletCode: String(stallOutlet.code),
    amount: 8000,
    items: [{ itemId: String(mktListItem.id), amount: 8000 }],
    riderLat: 0.0564,
    riderLng: 32.4637,
    evidenceMode: "merchant_reauth_receipt",
    receiptReference: "KIT-14-001",
  }, { "Idempotency-Key": "mkt-pay-1" });
  assert.equal(mPay.status, 201);
  const mPayId = (await json(mPay)).payment.id;
  assert.equal((await req(stallToken, `/merchant-payments/${mPayId}/merchant-confirm`, "POST", { amount: 8000 })).status, 200);

  // Customer CANNOT cancel after merchant confirmed goods!
  const blockedCancel = await req(storeBuyer, `/orders/${mktOrder.id}/customer-cancel`, "POST", { acceptedFee: 0 });
  assert.equal(blockedCancel.status, 409);

  // Item-level perishable dispute + Admin refund resolution
  const dspRes = await req(storeBuyer, "/groceries/disputes", "POST", {
    orderId: mktOrder.id,
    listItemId: String(mktListItem.id),
    reason: "expired_spoiled",
    isPerishable: true,
    claimedAmountUgx: 3000,
    notes: "Half the tomatoes were bruised",
  });
  assert.equal(dspRes.status, 201);
  const dspId = (await json(dspRes)).dispute.id;
  const resDsp = await admin.call(`/admin/groceries/disputes/${dspId}/resolve`, "POST", {
    status: "resolved_refund",
    resolutionNote: "Verified photo evidence; partial perishable refund issued",
    refundAmountUgx: 3000,
  });
  assert.equal(resDsp.status, 200);

  // 5. Zero-delivery-fee settlement releases rider_order_locks and closes budget
  await addUser(db, "z_b");
  await addUser(db, "z_r", "rider");
  await db.execute("INSERT INTO riders (user_id, verified, is_online) VALUES ('z_r', 1, 1)");
  await db.execute("INSERT INTO lists (id, customer_id, title, status, environment) VALUES ('l_z', 'z_b', 'Zero', 'active', 'sandbox')");
  await db.execute("INSERT INTO orders (id, list_id, customer_id, rider_id, type, stage, estimated_total, final_total, delivery_fee, funds_model, environment) VALUES ('o_z', 'l_z', 'z_b', 'z_r', 'shopping', 'Settle', 5000, 5000, 0, 'merchant_allocations_v1', 'sandbox')");
  await db.execute("INSERT INTO order_budgets (order_id, environment, principal_funded, principal_allocated, principal_refunded, status) VALUES ('o_z', 'sandbox', 5000, 5000, 0, 'fully_allocated')");
  await db.execute("INSERT INTO rider_order_locks (rider_id, order_id, environment) VALUES ('z_r', 'o_z', 'sandbox')");
  await settleMerchantOrderFinancials({ orderId: "o_z", actorId: "z_r", riderPayout: 0 });
  assert.equal(Number((await db.execute("SELECT COUNT(*) AS n FROM rider_order_locks WHERE rider_id = 'z_r'")).rows[0].n), 0);
  assert.equal(String((await db.execute("SELECT status FROM order_budgets WHERE order_id = 'o_z'")).rows[0].status), "closed");

  // 6. POS cashier outlet isolation & cross-environment outlet lookup blocked
  const branchOwner = await addMerchantStore(db, "branch_owner");
  assert.equal((await branchOwner.call("/merchants/me/store/tier", "POST", { tier: "elite" })).status, 200);
  await db.execute({ sql: "INSERT INTO merchant_outlets (id, merchant_id, category_id, name, code, lat, lng, status) VALUES ('bo_1', ?, ?, 'B1', 'PEEBEE-BO1', 0, 0, 'active')", args: [branchOwner.merchantId, catId] });
  await db.execute({ sql: "INSERT INTO merchant_outlets (id, merchant_id, category_id, name, code, lat, lng, status) VALUES ('bo_2', ?, ?, 'B2', 'PEEBEE-BO2', 0, 0, 'active')", args: [branchOwner.merchantId, catId] });
  const cashierTok = await addUser(db, "cashier_bo1");
  await db.execute({ sql: "INSERT INTO merchant_members (merchant_id, user_id, role, outlet_id, status) VALUES (?, 'cashier_bo1', 'cashier', 'bo_1', 'active')", args: [branchOwner.merchantId] });
  await db.execute({ sql: "INSERT INTO store_products (id, store_id, title, price, inventory_quantity) VALUES ('p_sug', ?, 'Sugar', 4000, 10)", args: [branchOwner.storeId] });
  await db.execute({ sql: "INSERT INTO store_outlet_inventory (id, store_id, product_id, outlet_id, quantity) VALUES ('inv_bo2', ?, 'p_sug', 'bo_2', 5)", args: [branchOwner.storeId] });

  const badPos = await req(cashierTok, "/merchants/me/pos-sales", "POST", {
    outlet_id: "bo_2",
    payment_method: "cash",
    items: [{ productId: "p_sug", title: "Sugar", unitPrice: 4000, quantity: 1 }],
  });
  assert.equal(badPos.status, 403);
  assert.equal((await json(badPos)).error, "outlet_forbidden");

  await db.execute("INSERT INTO merchants (id, legal_name, display_name, business_kind, status, environment) VALUES ('m_live_chk', 'Live Only', 'Live Only', 'business', 'active', 'live')");
  await db.execute("INSERT INTO merchant_kyc_cases (id, merchant_id, status, owner_id_key, business_document_key) VALUES ('kyc_live_chk', 'm_live_chk', 'approved', 'k1', 'k2')");
  await db.execute({ sql: "INSERT INTO merchant_outlets (id, merchant_id, category_id, name, code, lat, lng, status) VALUES ('out_live_chk', 'm_live_chk', ?, 'Live B', 'PEEBEE-LIVECHK', 0, 0, 'active')", args: [catId] });
  const crossEnvLookup = await req(riderToken, "/rider/merchant-outlets/PEEBEE-LIVECHK");
  assert.equal(crossEnvLookup.status, 404);

  // 7. v2 Directory isolation, Entebbe discovery listings, Bromah field_verification gate, Market idempotency & dispute refund cap
  const supDir = await json(await app.request("/v1/groceries/directory/supermarkets?lat=0.0564&lng=32.4637"));
  assert.equal(supDir.enabled, true);
  assert.equal(supDir.mode, "supermarkets");
  assert.ok(supDir.items.some((i: any) => i.name === "Airgate247" && i.orderingEnabled === false && i.claimStatus === "unclaimed"));
  assert.ok(!supDir.items.some((i: any) => i.name === "Bromah Supermarket"), "field_verification draft excluded from public directory");
  assert.ok(!supDir.items.some((i: any) => i.entityType !== "supermarket"), "supermarkets directory never mixes shops or markets");

  const shopDir = await json(await app.request("/v1/groceries/directory/shops?lat=0.0564&lng=32.4637"));
  assert.equal(shopDir.enabled, true);
  assert.ok(shopDir.items.some((i: any) => i.name === "KSL Stores Kitooro" && i.orderingEnabled === false));
  assert.ok(!shopDir.items.some((i: any) => i.entityType !== "grocery_shop"));

  const mktDir = await json(await app.request("/v1/groceries/directory/markets?lat=0.0564&lng=32.4637"));
  assert.equal(mktDir.enabled, true);
  assert.equal(mktDir.items.length, 2, "deduplicated Kitoro + Entebbe Central markets");
  assert.ok(mktDir.items[0].name.includes("Kitoro"), "nearest market sorted first");

  // Out-of-coverage location (e.g. Gulu) returns honest empty coverage
  const farDir = await json(await app.request("/v1/groceries/directory/markets?lat=2.7724&lng=32.2881&radiusKm=15"));
  assert.equal(farDir.items.length, 0);

  // Market order Idempotency-Key replay & conflict check + variant validation
  const idemPayload = {
    title: "Kitoro Idem Test",
    items: [{ variantId: "gvar_tomatoes_kg", name: "Fresh Tomatoes (1 kg)", quantity: 1.5, unitLabel: "kg", estimatedUnitPrice: 5000, maxUnitPrice: 6000, allowSubstitution: false }],
    approvedBudgetUgx: 9000,
    destinationArea: "Bugonga",
    allowOutsideMarket: false,
  };
  const mIdem1 = await req(storeBuyer, "/groceries/markets/gmkt_kitoro/orders", "POST", idemPayload, { "Idempotency-Key": "mkt-idem-1" });
  assert.equal(mIdem1.status, 201);
  const mIdem1Body = await json(mIdem1);
  const mIdem2 = await req(storeBuyer, "/groceries/markets/gmkt_kitoro/orders", "POST", idemPayload, { "Idempotency-Key": "mkt-idem-1" });
  assert.equal(mIdem2.status, 200);
  assert.equal((await json(mIdem2)).order.id, mIdem1Body.order.id);
  const mIdemConflict = await req(storeBuyer, "/groceries/markets/gmkt_kitoro/orders", "POST", { ...idemPayload, approvedBudgetUgx: 12000 }, { "Idempotency-Key": "mkt-idem-1" });
  assert.equal(mIdemConflict.status, 409);

  // A changed fee must be displayed and approved before an order is created.
  const previousDetail = await json(await app.request("/v1/groceries/markets/gmkt_kitoro"));
  const originalEstimate = previousDetail.feeEstimate;
  const priorDelivery = (await db.execute("SELECT value FROM settings WHERE key = 'shopping_delivery_fee'")).rows[0]?.value;
  await db.execute("INSERT OR REPLACE INTO settings (key,value) VALUES ('shopping_delivery_fee','5000')");
  await db.execute({ sql: "UPDATE grocery_markets SET default_shopping_fee = ? WHERE id = 'gmkt_kitoro'", args: [originalEstimate.shoppingFee + 1000] });
  invalidateSettingsCache();
  const changed = await json(await app.request("/v1/groceries/markets/gmkt_kitoro"));
  assert.deepEqual(changed.feeEstimate, { shoppingFee: originalEstimate.shoppingFee + 1000, deliveryFee: 5000 });
  const countBefore = Number((await db.execute("SELECT COUNT(*) AS n FROM orders")).rows[0].n);
  const refused = await req(storeBuyer, "/groceries/markets/gmkt_kitoro/orders", "POST", { ...idemPayload, expectedFees: originalEstimate }, { "Idempotency-Key": "mkt-fee-review" });
  assert.equal(refused.status, 409);
  assert.equal((await json(refused)).error, "market_fee_changed");
  assert.equal(Number((await db.execute("SELECT COUNT(*) AS n FROM orders")).rows[0].n), countBefore);
  const refreshed = await req(storeBuyer, "/groceries/markets/gmkt_kitoro/orders", "POST", { ...idemPayload, expectedFees: changed.feeEstimate }, { "Idempotency-Key": "mkt-fee-review" });
  assert.equal(refreshed.status, 201);
  const refreshedBody = await json(refreshed);
  assert.deepEqual(refreshedBody.fees, { ...changed.feeEstimate, approvedBudgetUgx: 9000, total: 9000 + changed.feeEstimate.shoppingFee + 5000 });
  // A replay uses the order's stored fees, not today's market settings.
  const earlierReplay = await req(storeBuyer, "/groceries/markets/gmkt_kitoro/orders", "POST", idemPayload, { "Idempotency-Key": "mkt-idem-1" });
  assert.equal(earlierReplay.status, 200);
  assert.deepEqual((await json(earlierReplay)).fees, mIdem1Body.fees);
  await db.execute({ sql: "UPDATE grocery_markets SET default_shopping_fee = ? WHERE id = 'gmkt_kitoro'", args: [originalEstimate.shoppingFee] });
  if (priorDelivery == null) await db.execute("DELETE FROM settings WHERE key = 'shopping_delivery_fee'");
  else await db.execute({ sql: "INSERT OR REPLACE INTO settings (key,value) VALUES ('shopping_delivery_fee', ?)", args: [String(priorDelivery)] });
  invalidateSettingsCache();

  // Admin dispute refund cap cannot exceed order total
  const dspOver = await req(storeBuyer, "/groceries/disputes", "POST", {
    orderId: mIdem1Body.order.id,
    reason: "damaged",
    isPerishable: true,
    claimedAmountUgx: 500000,
    notes: "Excessive claim test",
  });
  assert.equal(dspOver.status, 201);
  const dspOverId = (await json(dspOver)).dispute.id;
  const capReject = await admin.call(`/admin/groceries/disputes/${dspOverId}/resolve`, "POST", {
    status: "resolved_refund",
    resolutionNote: "Should reject over-cap refund",
    refundAmountUgx: 500000,
  });
  assert.equal(capReject.status, 409);
  assert.equal((await json(capReject)).error, "refund_exceeds_order_total");

  // Admin discovery management can inspect & update Bromah draft
  const adminDisc = await json(await admin.call("/admin/groceries/discovery"));
  assert.ok(adminDisc.listings.some((l: any) => l.id === "gdisc_bromah_draft" && l.status === "field_verification"));
});
