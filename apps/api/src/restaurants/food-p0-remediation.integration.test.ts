import assert from "node:assert/strict";
import test from "node:test";
import { addUser, app, freshDatabase } from "../test-support/db.js";
import { signToken } from "../auth/jwt.js";
import { setPlatformEnvironment, setServiceSwitches } from "../lib/settings.js";

async function req(path: string, token: string, method = "GET", body?: object) {
  return app.request("/v1" + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

async function seedFoodBusiness(db: Awaited<ReturnType<typeof freshDatabase>>, opts: {
  id: string;
  ownerId: string;
  environment: "sandbox" | "live";
  restaurantStatus?: string;
  merchantStatus?: string;
  outletStatus?: string;
}) {
  const merchantId = `${opts.id}-mer`;
  const outletId = `${opts.id}-out`;
  await db.execute({
    sql: "INSERT INTO merchants (id, legal_name, display_name, status, environment) VALUES (?, ?, ?, ?, ?)",
    args: [merchantId, opts.id, opts.id, opts.merchantStatus ?? "active", opts.environment],
  });
  await db.execute({
    sql: "INSERT INTO merchant_outlets (id, merchant_id, category_id, name, code, status, address, lat, lng) VALUES (?, ?, 'mcat_restaurant', ?, ?, ?, 'Kampala Road', 0.3136, 32.5811)",
    args: [outletId, merchantId, opts.id, `CODE-${opts.id}`, opts.outletStatus ?? "active"],
  });
  await db.execute({
    sql: "INSERT INTO merchant_balances (merchant_id, environment) VALUES (?, ?)",
    args: [merchantId, opts.environment],
  });
  await db.execute({
    sql: "INSERT INTO restaurants (id, owner_id, name, status, is_open, environment, merchant_id, outlet_id, address, lat, lng) VALUES (?, ?, ?, ?, 1, ?, ?, ?, 'Kampala Road', 0.3136, 32.5811)",
    args: [opts.id, opts.ownerId, `Venue ${opts.id}`, opts.restaurantStatus ?? "active", opts.environment, merchantId, outletId],
  });
  return { merchantId, outletId };
}

test("P0-1: funding holds seller principal without fabricated confirmations and full cancellation reverses payable", async () => {
  const db = await freshDatabase();
  await setPlatformEnvironment("sandbox");
  const owner = await addUser(db, "p01-owner");
  const buyer = await addUser(db, "p01-buyer");
  const rider = await addUser(db, "p01-rider", "rider");
  await db.execute("UPDATE users SET wallet_balance_sandbox = 100000 WHERE id = 'p01-buyer'");
  await db.execute("INSERT INTO riders (user_id, verified, is_online, stage_lat, stage_lng, wallet_balance_sandbox) VALUES ('p01-rider', 1, 1, 0.3136, 32.5811, 0)");

  const { merchantId } = await seedFoodBusiness(db, { id: "p01-street", ownerId: "p01-owner", environment: "sandbox" });
  const itemRes = await req("/restaurants/me/menu/items", owner, "POST", { name: "Rolex", price: 8000 });
  assert.equal(itemRes.status, 201, await itemRes.clone().text());
  const { item } = await itemRes.json() as { item: { id: string } };

  const orderRes = await req("/restaurants/p01-street/order", buyer, "POST", {
    items: [{ menuItemId: item.id, quantity: 1 }],
    destinationArea: "Kampala",
    destinationAddress: "Kampala Central",
  });
  assert.equal(orderRes.status, 201, await orderRes.clone().text());
  const { order } = await orderRes.json() as { order: { id: string; estimated_total: number; delivery_fee: number } };
  const principal = Number(order.estimated_total) - Number(order.delivery_fee);

  assert.equal((await req(`/orders/${order.id}/claim`, rider, "POST", {})).status, 200);
  const quote = await (await req(`/orders/${order.id}/checkout`, buyer)).json() as { wallet: number };
  const fundRes = await req(`/orders/${order.id}/fund`, buyer, "POST", {
    paymentMethod: "wallet",
    useWallet: true,
    acceptedAmount: quote.wallet,
  });
  assert.equal(fundRes.status, 200, await fundRes.clone().text());

  // Assert no premature available balance and no fabricated confirmations
  const mpay = (await db.execute({ sql: "SELECT status, rider_confirmed_at, merchant_confirmed_at, risk_reason FROM merchant_payments WHERE order_id = ?", args: [order.id] })).rows[0];
  assert.equal(mpay.status, "held");
  assert.equal(mpay.rider_confirmed_at, null);
  assert.equal(mpay.merchant_confirmed_at, null);
  assert.notEqual(mpay.risk_reason, "restaurant_order_confirmed");

  const balBefore = (await db.execute({ sql: "SELECT available, held FROM merchant_balances WHERE merchant_id = ? AND environment = 'sandbox'", args: [merchantId] })).rows[0];
  assert.equal(Number(balBefore.available), 0);
  assert.equal(Number(balBefore.held), principal);

  // Cancel with full refund
  const cancelRes = await req(`/orders/${order.id}/customer-cancel`, buyer, "POST", { acceptedFee: 0 });
  assert.equal(cancelRes.status, 200, await cancelRes.clone().text());

  const buyerAfter = (await db.execute("SELECT wallet_balance_sandbox FROM users WHERE id = 'p01-buyer'")).rows[0];
  assert.equal(Number(buyerAfter.wallet_balance_sandbox), 100000, "Buyer receives full refund");

  const mpayAfter = (await db.execute({ sql: "SELECT status FROM merchant_payments WHERE order_id = ?", args: [order.id] })).rows[0];
  assert.equal(mpayAfter.status, "reversed", "Merchant allocation must be reversed on full refund");

  const balAfter = (await db.execute({ sql: "SELECT available, held FROM merchant_balances WHERE merchant_id = ? AND environment = 'sandbox'", args: [merchantId] })).rows[0];
  assert.equal(Number(balAfter.available), 0, "No available payable survives cancellation");
  assert.equal(Number(balAfter.held), 0, "No held payable survives cancellation");
});

test("P0-2: environment isolation blocks unscoped owner, admin directory, status mutation, and direct order access across worlds", async () => {
  const db = await freshDatabase();
  const owner = await addUser(db, "p02-owner");
  const buyer = await addUser(db, "p02-buyer");
  const rider = await addUser(db, "p02-rider", "rider");
  await db.execute("INSERT INTO users (id, phone, name, password_hash, role, admin_role) VALUES ('p02-admin', 'p02-admin', 'Admin', 'h', 'admin', 'super_admin')");
  const adminToken = await signToken({ sub: "p02-admin", role: "admin" });

  await setPlatformEnvironment("sandbox");
  await seedFoodBusiness(db, { id: "p02-sbx", ownerId: "p02-owner", environment: "sandbox" });
  const listId = "p02-list";
  await db.execute("INSERT INTO lists (id, customer_id, title, status, environment) VALUES ('p02-list', 'p02-buyer', 'Live order', 'active', 'live')");
  await db.execute("INSERT INTO orders (id, list_id, customer_id, rider_id, stage, type, payment_rail, estimated_total, delivery_fee, environment) VALUES ('p02-live-ord', 'p02-list', 'p02-buyer', 'p02-rider', 'Shop', 'shopping', 'escrow', 10000, 3000, 'live')");

  // While in sandbox, non-admin buyer and rider cannot read/deliver live order
  assert.equal((await req("/orders/p02-live-ord", buyer)).status, 404);
  assert.equal((await req("/orders/p02-live-ord/deliver", rider, "POST", { etaMinutes: 10 })).status, 404);

  // Switch platform to live: sandbox venue must disappear from owner and admin views
  await setPlatformEnvironment("live");
  assert.equal((await req("/restaurants/me", owner)).status, 404);
  assert.equal((await req("/restaurants/me/menu", owner)).status, 404);
  assert.equal((await req("/restaurants/me/menu/categories", owner, "POST", { name: "Sneaky" })).status, 404);

  const dir = await (await req("/admin/restaurants", adminToken)).json() as { restaurants: Array<{ id: string }> };
  assert.equal(dir.restaurants.some((r) => r.id === "p02-sbx"), false, "Admin live directory must exclude sandbox venue");
  assert.equal((await req("/admin/restaurants/p02-sbx/status", adminToken, "POST", { status: "suspended" })).status, 404);
});

test("F14: chat blocks cross-world access, suspended writes, unrelated customer lookup, and unsolicited seller messages", async () => {
  const db = await freshDatabase();
  const owner = await addUser(db, "f14-owner");
  const buyer = await addUser(db, "f14-buyer");
  const stranger = await addUser(db, "f14-stranger");

  await setPlatformEnvironment("sandbox");
  await seedFoodBusiness(db, { id: "f14-susp", ownerId: "f14-owner", environment: "sandbox", restaurantStatus: "suspended" });
  await seedFoodBusiness(db, { id: "f14-live", ownerId: "f14-owner", environment: "live", restaurantStatus: "active" });

  // Switch to live: sandbox suspended kitchen must be unreachable for chat
  await setPlatformEnvironment("live");
  assert.equal((await req("/restaurants/f14-susp/chat", buyer)).status, 404);
  assert.equal((await req("/restaurants/f14-susp/chat", buyer, "POST", { body: "Hi" })).status, 404);

  // Unrelated customer lookup and unsolicited seller message denied
  assert.equal((await req("/restaurants/me/chat/f14-stranger", owner)).status, 404);
  assert.equal((await req("/restaurants/me/chat/f14-stranger", owner, "POST", { body: "Buy now!" })).status, 403);

  // Legitimate customer pre-order inquiry and seller reply in active live venue succeed
  assert.equal((await req("/restaurants/f14-live/chat", buyer, "POST", { body: "Are you open?" })).status, 201);
  assert.equal((await req("/restaurants/me/chat/f14-buyer", owner)).status, 200);
  assert.equal((await req("/restaurants/me/chat/f14-buyer", owner, "POST", { body: "Yes, welcome!" })).status, 201);
});

test("F3 & F4: suspended restaurant cannot fund unpaid order; support_manager cannot settle", async () => {
  const db = await freshDatabase();
  await setPlatformEnvironment("sandbox");
  const owner = await addUser(db, "f34-owner");
  const buyer = await addUser(db, "f34-buyer");
  const rider = await addUser(db, "f34-rider", "rider");
  await db.execute("UPDATE users SET wallet_balance_sandbox = 100000 WHERE id = 'f34-buyer'");
  await db.execute("INSERT INTO riders (user_id, verified, is_online, stage_lat, stage_lng, wallet_balance_sandbox) VALUES ('f34-rider', 1, 1, 0.3136, 32.5811, 0)");
  await db.execute("INSERT INTO users (id, phone, name, password_hash, role, admin_role) VALUES ('f34-support', 'f34-support', 'Support', 'h', 'admin', 'support_manager')");
  const supportToken = await signToken({ sub: "f34-support", role: "admin" });

  await seedFoodBusiness(db, { id: "f34-bakery", ownerId: "f34-owner", environment: "sandbox" });
  const itemRes = await req("/restaurants/me/menu/items", owner, "POST", { name: "Croissant", price: 5000 });
  const { item } = await itemRes.json() as { item: { id: string } };
  const orderRes = await req("/restaurants/f34-bakery/order", buyer, "POST", { items: [{ menuItemId: item.id, quantity: 1 }] });
  const { order } = await orderRes.json() as { order: { id: string } };
  assert.equal((await req(`/orders/${order.id}/claim`, rider, "POST", {})).status, 200);

  // Suspend restaurant before funding
  await db.execute("UPDATE restaurants SET status = 'suspended' WHERE id = 'f34-bakery'");
  const fundRes = await req(`/orders/${order.id}/fund`, buyer, "POST", { paymentMethod: "wallet", useWallet: true });
  assert.equal(fundRes.status, 409, "Suspended restaurant must reject new funding");

  // Re-enable restaurant, disable food service
  await db.execute("UPDATE restaurants SET status = 'active' WHERE id = 'f34-bakery'");
  await setServiceSwitches({ food: false });
  assert.equal((await req(`/orders/${order.id}/fund`, buyer, "POST", { paymentMethod: "wallet", useWallet: true })).status, 403);
  await setServiceSwitches({ food: true });

  // Support manager without payments.manage cannot settle
  await db.execute({ sql: "UPDATE orders SET stage = 'Handover' WHERE id = ?", args: [order.id] });
  assert.equal((await req(`/orders/${order.id}/settle`, supportToken, "POST", {})).status, 403);
});
