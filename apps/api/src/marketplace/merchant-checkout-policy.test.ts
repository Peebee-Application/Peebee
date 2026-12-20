import assert from "node:assert/strict";
import test from "node:test";
import { addMerchantStore, addUser, app, freshDatabase } from "../test-support/db.js";

test("retail quotes enforce each visible store's configured minimum and recheck acceptance before submission", async () => {
  const db = await freshDatabase();
  const first = await addMerchantStore(db, "minimum-owner");
  const second = await addMerchantStore(db, "no-minimum-owner");
  const token = await addUser(db, "merchant-policy-shopper");
  const update = (merchant: typeof first, patch: Record<string, unknown>) =>
    merchant.call("/merchants/me/store", "PUT", patch);
  assert.equal((await update(first, { min_order_amount: 12000, is_open: true })).status, 200);
  assert.equal((await update(second, { min_order_amount: 0, is_open: true })).status, 200);
  await db.execute({ sql: "UPDATE stores SET web_store_enabled = 1 WHERE id = ?", args: [second.storeId] });
  for (const [productId, storeId, unitPrice] of [
    ["first-policy-item", first.storeId, 6000],
    ["second-policy-item", second.storeId, 7000],
  ] as const) {
    await db.execute({
      sql: "INSERT INTO store_products(id, store_id, title, price, inventory_quantity) VALUES (?, ?, ?, ?, 9)",
      args: [productId, storeId, productId, unitPrice],
    });
  }
  const milk = { productId: "first-policy-item", storeId: first.storeId, title: "Milk", price: 6000, quantity: 1 };
  const eggs = { productId: "second-policy-item", storeId: second.storeId, title: "Eggs", price: 7000, quantity: 1 };
  const send = (suffix: "" | "/quote", items: (typeof milk)[], salesChannel?: string) =>
    app.request("/v1/marketplace/checkout" + suffix, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ items, salesChannel }),
    });

  const tooSmall = await send("/quote", [milk, eggs]);
  assert.equal(tooSmall.status, 400);
  const failure = await tooSmall.json() as Record<string, unknown>;
  assert.equal(failure.error, "store_minimum_not_met");
  assert.equal(failure.storeId, first.storeId);
  assert.equal(failure.shortfallUgx, 6000);
  // A disabled website channel must still reject both quote and submit, even under the store minimum.
  await db.execute({ sql: "UPDATE stores SET web_store_enabled = 0 WHERE id = ?", args: [first.storeId] });
  for (const suffix of ["/quote", ""] as const) {
    const storefront = await send(suffix, [milk], "dedicated_storefront");
    assert.equal(storefront.status, 403);
    assert.equal((await storefront.json() as Record<string, unknown>).error, "web_store_off");
  }

  const atMinimum = [ { ...milk, quantity: 2 }, eggs ];
  assert.equal((await send("/quote", atMinimum)).status, 200);
  assert.equal((await send("/quote", [eggs], "dedicated_storefront")).status, 200);

  assert.equal((await update(first, { is_open: false })).status, 200);
  assert.equal((await app.request(`/v1/marketplace/stores/${first.storeId}`)).status, 200);
  const existingCount = Number((await db.execute("SELECT COUNT(*) AS n FROM orders")).rows[0].n);
  for (const suffix of ["/quote", ""] as const) {
    const closed = await send(suffix, atMinimum);
    assert.equal(closed.status, 409);
    assert.equal((await closed.json() as Record<string, unknown>).error, "store_closed");
  }
  assert.equal((await send("/quote", [eggs])).status, 200);
  assert.equal(Number((await db.execute("SELECT COUNT(*) AS n FROM orders")).rows[0].n), existingCount);
});

test("Kampala store hours gate the quote independently of the manual switch", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-14T14:59:00Z") });
  const db = await freshDatabase();
  const merchant = await addMerchantStore(db, "hours-policy-owner");
  const token = await addUser(db, "hours-policy-buyer");
  const updated = await merchant.call("/merchants/me/store", "PUT", {
    min_order_amount: 0, is_open: true,
    opening_hours: { days: [{ open: "08:00", close: "18:00" }, null, null, null, null, null, null] },
  });
  assert.equal(updated.status, 200);
  await db.execute({
    sql: "INSERT INTO store_products(id, store_id, title, price, inventory_quantity) VALUES ('hours-item', ?, 'Milk', 6000, 9)",
    args: [merchant.storeId],
  });
  const quote = () => app.request("/v1/marketplace/checkout/quote", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ items: [{ productId: "hours-item", storeId: merchant.storeId, title: "Milk", price: 6000, quantity: 1 }] }),
  });
  assert.equal((await quote()).status, 200, "Monday 17:59 in Kampala");
  t.mock.timers.setTime(new Date("2026-12-14T15:00:00Z").getTime());
  const closed = await quote();
  assert.equal(closed.status, 409, "Monday 18:00 in Kampala");
  assert.equal((await closed.json() as Record<string, unknown>).error, "store_closed");
});
