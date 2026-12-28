import assert from "node:assert/strict";
import test from "node:test";
import { addAdmin, addMerchantStore, addUser, app, freshDatabase } from "../test-support/db.js";
import { effectiveStoreMinimumUgx } from "./pricing.js";
import { resolveRetailDepartment } from "./routes.js";

test("RET-DA05: effectiveStoreMinimumUgx treats null/undefined/<=0 as 0 and positive as rounded integer", () => {
  assert.equal(effectiveStoreMinimumUgx(null), 0);
  assert.equal(effectiveStoreMinimumUgx(undefined), 0);
  assert.equal(effectiveStoreMinimumUgx(""), 0);
  assert.equal(effectiveStoreMinimumUgx(0), 0);
  assert.equal(effectiveStoreMinimumUgx(-500), 0);
  assert.equal(effectiveStoreMinimumUgx(10000), 10000);
  assert.equal(effectiveStoreMinimumUgx("15000"), 15000);
});

test("RET-DA01: resolveRetailDepartment maps all 4 approved retail departments accurately", () => {
  assert.equal(resolveRetailDepartment({ sub_category: "fashion-boutique" }), "fashion");
  assert.equal(resolveRetailDepartment({ sub_category: "footwear" }), "fashion");
  assert.equal(resolveRetailDepartment({ sub_category: "beauty" }), "beauty");
  assert.equal(resolveRetailDepartment({ sub_category: "electronics" }), "electronics");
  assert.equal(resolveRetailDepartment({ sub_category: "gadgets" }), "electronics");
  assert.equal(resolveRetailDepartment({ department: "home_kitchen" }), "home_kitchen");
  assert.equal(resolveRetailDepartment({ sub_category: "cookware" }), "home_kitchen");
  assert.equal(resolveRetailDepartment({ sub_category: "other" }), "general");
});

test("Audit 11 end-to-end: departments, verified malls, multi-store promos, atomic rollback, untracked stock & guest minimum", async () => {
  const db = await freshDatabase();
  const admin = await addAdmin(db, "audit11-admin");
  const adminToken = admin.token;
  const shopperToken = await addUser(db, "audit11-shopper", "customer");

  const fashionStore = await addMerchantStore(db, "audit11-fashion");
  const homeStore = await addMerchantStore(db, "audit11-home");

  await db.execute({
    sql: "UPDATE stores SET category = 'stores', sub_category = 'fashion-boutique', department = 'fashion', min_order_amount = 0, is_open = 1, listed_in_app = 1 WHERE id = ?",
    args: [fashionStore.storeId],
  });
  await db.execute({
    sql: "UPDATE stores SET category = 'stores', sub_category = 'home-kitchen', department = 'home_kitchen', min_order_amount = 15000, is_open = 1, listed_in_app = 1 WHERE id = ?",
    args: [homeStore.storeId],
  });

  // 1. RET-DA01 & 11.09: Admin creates a physical mall (candidate -> hidden; verified -> visible & links tenant store)
  const createMallRes = await app.request("/v1/admin/marketplace/malls", {
    method: "POST",
    headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Acacia Plaza", area: "Kololo", city: "Kampala", verification_status: "candidate" }),
  });
  assert.equal(createMallRes.status, 201);
  const { mall } = (await createMallRes.json()) as { mall: { id: string } };

  // Candidate mall is not publicly listed
  const publicMallsBefore = (await (await app.request("/v1/marketplace/malls")).json()) as { malls: unknown[]; groupingOnly: boolean };
  assert.equal(publicMallsBefore.groupingOnly, true);
  assert.equal(publicMallsBefore.malls.length, 0);

  // Link fashionStore to mall and verify mall
  const linkRes = await app.request(`/v1/admin/marketplace/stores/${fashionStore.storeId}/mall`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ mallId: mall.id }),
  });
  assert.equal(linkRes.status, 200);
  const verifyRes = await app.request(`/v1/admin/marketplace/malls/${mall.id}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ verification_status: "verified" }),
  });
  assert.equal(verifyRes.status, 200);

  const publicMallsAfter = (await (await app.request("/v1/marketplace/malls")).json()) as { malls: Array<{ id: string; storeCount: number }> };
  assert.equal(publicMallsAfter.malls.length, 1);
  assert.equal(publicMallsAfter.malls[0]!.id, mall.id);
  assert.equal(publicMallsAfter.malls[0]!.storeCount, 1);

  // Department filter + pagination + RET-DA05 null minimum normalized to 0
  const homeDir = (await (await app.request("/v1/marketplace/stores?category=stores&department=home_kitchen")).json()) as { stores: Array<Record<string, unknown>>; total: number };
  assert.equal(homeDir.total, 1);
  assert.equal(homeDir.stores[0]!.id, homeStore.storeId);
  assert.equal(homeDir.stores[0]!.min_order_amount, 15000);

  const page1 = (await (await app.request("/v1/marketplace/stores?category=stores&limit=1&offset=0")).json()) as { stores: Array<Record<string, unknown>>; total: number; hasMore: boolean; nextOffset: number };
  assert.equal(page1.total, 2);
  assert.equal(page1.stores.length, 1);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.nextOffset, 1);

  const fashionDir = (await (await app.request(`/v1/marketplace/stores?category=stores&mallId=${mall.id}`)).json()) as { stores: Array<Record<string, unknown>> };
  assert.equal(fashionDir.stores.length, 1);
  assert.equal(fashionDir.stores[0]!.id, fashionStore.storeId);
  assert.equal(fashionDir.stores[0]!.mall_name, "Acacia Plaza");
  assert.equal(fashionDir.stores[0]!.min_order_amount, 0, "null minimum is normalized to 0 across directory");

  // 2. RET-DA02, RET-DA03, RET-DA04: Multi-store independent offers + untracked inventory + atomic rollback
  await db.execute({
    sql: "INSERT INTO store_products (id, store_id, title, price, track_inventory, inventory_quantity, status) VALUES ('prod_dress', ?, 'Linen Dress', 10000, 1, 5, 'active')",
    args: [fashionStore.storeId],
  });
  await db.execute({
    sql: "INSERT INTO store_products (id, store_id, title, price, track_inventory, inventory_quantity, status) VALUES ('prod_pan', ?, 'Cast Iron Pan', 20000, 0, 0, 'active')",
    args: [homeStore.storeId],
  });

  // Two auto offers on fashionStore (UGX 1,000 vs UGX 2,000 -> highest-value UGX 2,000 must win)
  await db.execute({
    sql: "INSERT INTO store_discounts (id, store_id, code, title, kind, value, min_order_amount, is_automatic, status) VALUES ('disc_f_small', ?, 'F1000', 'Small Fashion Off', 'fixed', 1000, 0, 1, 'active')",
    args: [fashionStore.storeId],
  });
  await db.execute({
    sql: "INSERT INTO store_discounts (id, store_id, code, title, kind, value, min_order_amount, is_automatic, status) VALUES ('disc_f_big', ?, 'F2000', 'Big Fashion Off', 'fixed', 2000, 0, 1, 'active')",
    args: [fashionStore.storeId],
  });
  // Independent offer on homeStore (UGX 3,000)
  await db.execute({
    sql: "INSERT INTO store_discounts (id, store_id, code, title, kind, value, min_order_amount, is_automatic, status, max_uses, uses_count) VALUES ('disc_h_3000', ?, 'H3000', 'Home 3K Off', 'fixed', 3000, 15000, 1, 'active', 1, 0)",
    args: [homeStore.storeId],
  });

  const bagItems = [
    { productId: "prod_dress", storeId: fashionStore.storeId, title: "Linen Dress", price: 10000, quantity: 1 },
    { productId: "prod_pan", storeId: homeStore.storeId, title: "Cast Iron Pan", price: 20000, quantity: 1 },
  ];

  // Quote in per_store mode: UGX 2,000 + UGX 3,000 = UGX 5,000 total discount!
  const quoteRes = await app.request("/v1/marketplace/checkout/quote", {
    method: "POST",
    headers: { Authorization: `Bearer ${shopperToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ items: bagItems }),
  });
  assert.equal(quoteRes.status, 200);
  const quoteData = (await quoteRes.json()) as any;
  assert.equal(quoteData.rawItemsTotal, 30000);
  assert.equal(quoteData.discountAmount, 5000);
  assert.equal(quoteData.itemsTotal, 25000);
  assert.equal(quoteData.appliedDiscounts.length, 2);
  assert.equal(quoteData.promoPolicy.stackingMode, "per_store");
  assert.equal(quoteData.promoPolicy.autoSelectionRule, "highest_value");

  // Simulate an ordinary database write failure late in checkout, then retry the same bag.
  // All durable checkout state must remain unchanged, including promotion claims and stock.
  const counts = async () => ({
    orders: Number((await db.execute("SELECT COUNT(*) AS n FROM orders")).rows[0]!.n),
    lists: Number((await db.execute("SELECT COUNT(*) AS n FROM lists")).rows[0]!.n),
    reservations: Number((await db.execute("SELECT COUNT(*) AS n FROM store_stock_reservations")).rows[0]!.n),
    requests: Number((await db.execute("SELECT COUNT(*) AS n FROM marketplace_checkout_requests")).rows[0]!.n),
    stock: Number((await db.execute("SELECT inventory_quantity FROM store_products WHERE id = 'prod_dress'")).rows[0]!.inventory_quantity),
    promoUses: (await db.execute("SELECT id, uses_count FROM store_discounts WHERE id IN ('disc_f_big','disc_h_3000') ORDER BY id")).rows.map((row) => Number(row.uses_count)),
  });
  const before = await counts();
  await db.execute("CREATE TRIGGER fixture_reservation_write_failure BEFORE INSERT ON store_stock_reservations BEGIN SELECT RAISE(ABORT, 'fixture unavailable'); END");
  const failedCheckout = await app.request("/v1/marketplace/checkout", {
    method: "POST",
    headers: { Authorization: `Bearer ${shopperToken}`, "Content-Type": "application/json", "Idempotency-Key": "audit11-bag-retry" },
    body: JSON.stringify({ items: bagItems }),
  });
  assert.equal(failedCheckout.status, 503);
  assert.equal((await failedCheckout.json() as any).error, "checkout_not_confirmed");
  assert.deepEqual(await counts(), before);
  await db.execute("DROP TRIGGER fixture_reservation_write_failure");

  // Checkout succeeds even though prod_pan has track_inventory=0 & inventory_quantity=0!
  const checkoutRes = await app.request("/v1/marketplace/checkout", {
    method: "POST",
    headers: { Authorization: `Bearer ${shopperToken}`, "Content-Type": "application/json", "Idempotency-Key": "audit11-bag-retry" },
    body: JSON.stringify({ items: bagItems }),
  });
  assert.equal(checkoutRes.status, 201);
  const placed = (await checkoutRes.json()) as { orders: Array<{ id: string; store_id: string; applied_promo_snapshot_json?: string }> };
  assert.equal(placed.orders.length, 2);
  const after = await counts();
  const replay = await app.request("/v1/marketplace/checkout", {
    method: "POST",
    headers: { Authorization: `Bearer ${shopperToken}`, "Content-Type": "application/json", "Idempotency-Key": "audit11-bag-retry" },
    body: JSON.stringify({ items: bagItems }),
  });
  assert.equal(replay.status, 200);
  assert.deepEqual((await replay.json() as any).orders.map((order: any) => order.id), placed.orders.map(order => order.id));
  assert.deepEqual(await counts(), after);

  // Verify tracked product decremented 5 -> 4, untracked stayed 0, and both orders have promo snapshots & allocations
  const dressStock = Number((await db.execute("SELECT inventory_quantity FROM store_products WHERE id = 'prod_dress'")).rows[0]!.inventory_quantity);
  assert.equal(dressStock, 4);
  const panStock = Number((await db.execute("SELECT inventory_quantity FROM store_products WHERE id = 'prod_pan'")).rows[0]!.inventory_quantity);
  assert.equal(panStock, 0);

  for (const ord of placed.orders) {
    assert.ok(ord.applied_promo_snapshot_json, "each discounted store order persists applied_promo_snapshot_json");
    const allocs = await db.execute({ sql: "SELECT proportional_discount FROM bundle_item_discount_allocations WHERE order_id = ?", args: [ord.id] });
    assert.equal(allocs.rows.length, 1);
    const expectedDisc = ord.store_id === fashionStore.storeId ? 2000 : 3000;
    assert.equal(Number(allocs.rows[0]!.proportional_discount), expectedDisc);
  }

  // 3. RET-DA05 & 11.06: Guest checkout enforces store's actual min_order_amount (UGX 15,000 on homeStore) and blocks demo items in live mode
  await db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('platform_environment', 'live')");
  await db.execute({
    sql: "INSERT INTO store_products (id, store_id, title, price, track_inventory, inventory_quantity, status) VALUES ('prod_mug', ?, 'Ceramic Mug', 5000, 1, 10, 'active')",
    args: [homeStore.storeId],
  });
  await db.execute({ sql: "UPDATE stores SET environment = 'live' WHERE id IN (?, ?)", args: [fashionStore.storeId, homeStore.storeId] });

  const guestBelowMin = await app.request("/v1/guest/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      productId: "prod_mug",
      quantity: 1,
      name: "Guest Shopper",
      phone: "0772123456",
      address: "Kololo Road",
      lat: 0.33,
      lng: 32.58,
    }),
  });
  assert.equal(guestBelowMin.status, 400);
  const guestMinErr = (await guestBelowMin.json()) as Record<string, unknown>;
  assert.equal(guestMinErr.error, "store_minimum_not_met");
  assert.equal(guestMinErr.minOrderUgx, 15000);
  assert.equal(guestMinErr.shortfallUgx, 10000);

  // Demo product rejected by guest checkout in live mode
  const guestDemo = await app.request("/v1/guest/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      productId: "prod_pink_blazer",
      quantity: 1,
      name: "Guest Shopper",
      phone: "0772123457",
      address: "Kololo Road",
      lat: 0.33,
      lng: 32.58,
    }),
  });
  assert.equal(guestDemo.status, 404);
});
