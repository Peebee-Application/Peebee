import assert from "node:assert/strict";
import test from "node:test";
import { addUser, app, freshDatabase } from "../test-support/db.js";
import { signToken } from "../auth/jwt.js";
import { setPlatformEnvironment } from "../lib/settings.js";

async function req(path: string, token: string, method = "GET", body?: object, extraHeaders?: Record<string, string>) {
  return app.request("/v1" + path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(extraHeaders ?? {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

async function seedCategoryVenue(
  db: Awaited<ReturnType<typeof freshDatabase>>,
  opts: { id: string; ownerId: string; businessType: string; premisePrivacy?: string; coarseArea?: string; address?: string },
) {
  const merchantId = `${opts.id}-mer`;
  const outletId = `${opts.id}-out`;
  await db.execute({
    sql: "INSERT INTO merchants (id, legal_name, display_name, status, environment) VALUES (?, ?, ?, 'active', 'sandbox')",
    args: [merchantId, opts.id, opts.id],
  });
  await db.execute({
    sql: "INSERT INTO merchant_outlets (id, merchant_id, category_id, name, code, status, address, lat, lng) VALUES (?, ?, 'mcat_restaurant', ?, ?, 'active', ?, 0.3136, 32.5811)",
    args: [outletId, merchantId, opts.id, `CODE-${opts.id}`, opts.address ?? "Plot 12 Kampala Road"],
  });
  await db.execute({
    sql: "INSERT INTO merchant_balances (merchant_id, environment) VALUES (?, 'sandbox')",
    args: [merchantId],
  });
  await db.execute({
    sql: `INSERT INTO restaurants (id, owner_id, name, business_type, status, is_open, environment, merchant_id, outlet_id, address, lat, lng, premise_privacy, coarse_area)
          VALUES (?, ?, ?, ?, 'active', 1, 'sandbox', ?, ?, ?, 0.3136, 32.5811, ?, ?)`,
    args: [
      opts.id,
      opts.ownerId,
      `Venue ${opts.id}`,
      opts.businessType,
      merchantId,
      outletId,
      opts.address ?? "Plot 12 Kampala Road",
      opts.premisePrivacy ?? (opts.businessType === "kitchen" ? "private_home" : "public_storefront"),
      opts.coarseArea ?? "Ntinda",
    ],
  });
  return { merchantId, outletId };
}

test("F1/F2/P0-1: all 5 food categories enforce seller accept, ready, dual-custody pickup, no post-custody cancel, and release payable on settle", async () => {
  const categories = ["restaurant", "kitchen", "street_food", "bakery", "juices"] as const;
  for (const cat of categories) {
    const db = await freshDatabase();
    await setPlatformEnvironment("sandbox");
    const owner = await addUser(db, `owner-${cat}`);
    const buyer = await addUser(db, `buyer-${cat}`);
    const rider = await addUser(db, `rider-${cat}`, "rider");
    await db.execute({ sql: "UPDATE users SET wallet_balance_sandbox = 200000 WHERE id = ?", args: [`buyer-${cat}`] });
    await db.execute({
      sql: "INSERT INTO riders (user_id, verified, is_online, stage_lat, stage_lng, wallet_balance_sandbox) VALUES (?, 1, 1, 0.3136, 32.5811, 10000)",
      args: [`rider-${cat}`],
    });

    const { merchantId } = await seedCategoryVenue(db, { id: `venue-${cat}`, ownerId: `owner-${cat}`, businessType: cat });
    const itemRes = await req("/restaurants/me/menu/items", owner, "POST", {
      name: `Dish ${cat}`,
      price: 10000,
      allergens: ["nuts"],
      allergenStatus: "declared",
      stockQuantity: 5,
    });
    assert.equal(itemRes.status, 201, await itemRes.clone().text());
    const { item } = (await itemRes.json()) as { item: { id: string } };

    const orderRes = await req(`/restaurants/venue-${cat}/order`, buyer, "POST", {
      items: [{ menuItemId: item.id, quantity: 1 }],
      destinationArea: "Kololo",
      destinationAddress: "Kololo Hill",
    });
    assert.equal(orderRes.status, 201, await orderRes.clone().text());
    const { order } = (await orderRes.json()) as { order: { id: string; estimated_total: number; delivery_fee: number } };
    const principal = Number(order.estimated_total) - Number(order.delivery_fee);

    assert.equal((await req(`/orders/${order.id}/claim`, rider, "POST", {})).status, 200);
    const quote = (await (await req(`/orders/${order.id}/checkout`, buyer)).json()) as { wallet: number };
    assert.equal((await req(`/orders/${order.id}/fund`, buyer, "POST", { paymentMethod: "wallet", useWallet: true, acceptedAmount: quote.wallet })).status, 200);

    // Rider CANNOT start delivery before seller accepts/readies/confirms pickup
    const prematureDeliver = await req(`/orders/${order.id}/deliver`, rider, "POST", { etaMinutes: 10 });
    assert.equal(prematureDeliver.status, 409, `${cat}: rider must not deliver before seller ready`);

    // Seller authentic lifecycle: accept -> preparing -> ready
    assert.equal((await req(`/restaurants/me/orders/${order.id}/accept`, owner, "POST", { prepMinutes: 15 })).status, 200);
    assert.equal((await req(`/restaurants/me/orders/${order.id}/preparing`, owner, "POST", {})).status, 200);
    const readyRes = await req(`/restaurants/me/orders/${order.id}/ready`, owner, "POST", { bagsCount: 2 });
    assert.equal(readyRes.status, 200);
    const { pickupCode } = (await readyRes.json()) as { pickupCode: string };
    assert.ok(pickupCode.length >= 4);

    // Still cannot deliver until BOTH seller and rider confirm pickup
    assert.equal((await req(`/orders/${order.id}/deliver`, rider, "POST", { etaMinutes: 10 })).status, 409);

    // Wrong pickup code rejected for rider
    assert.equal((await req(`/orders/${order.id}/food-pickup`, rider, "POST", { pickupCode: "0000" })).status, 409);

    // Both actors independently confirm custody
    assert.equal((await req(`/restaurants/me/orders/${order.id}/confirm-pickup`, owner, "POST", { pickupCode, bagsCount: 2 })).status, 200);
    const riderPickup = await req(`/orders/${order.id}/food-pickup`, rider, "POST", { pickupCode, bagsCount: 2 });
    assert.equal(riderPickup.status, 200);
    assert.equal(((await riderPickup.json()) as { dualConfirmed: boolean }).dualConfirmed, true);

    // Rider CANNOT abandon/cancel after pickup custody
    assert.equal((await req(`/orders/${order.id}/cancel`, rider, "POST", {})).status, 409);

    // Now delivery succeeds
    assert.equal((await req(`/orders/${order.id}/deliver`, rider, "POST", { etaMinutes: 10 })).status, 200);
    assert.equal((await req(`/orders/${order.id}/cancel`, rider, "POST", {})).status, 409, "Cannot cancel from Deliver");
    assert.equal((await req(`/orders/${order.id}/arrived`, rider, "POST", {})).status, 200);
    const detail = (await (await req(`/orders/${order.id}`, buyer)).json()) as { order: { pin_code: string } };
    assert.equal((await req(`/orders/${order.id}/handover`, buyer, "POST", { pin: detail.order.pin_code })).status, 200);
    assert.equal((await req(`/orders/${order.id}/settle`, rider, "POST", {})).status, 200);

    // Held principal is now released to available with real confirmation timestamps
    const bal = (await db.execute({ sql: "SELECT available, held FROM merchant_balances WHERE merchant_id = ? AND environment = 'sandbox'", args: [merchantId] })).rows[0];
    assert.equal(Number(bal.held), 0, `${cat}: held must clear after settlement`);
    assert.equal(Number(bal.available), principal, `${cat}: available must equal food principal after settlement`);
  }
});

test("F1 reject, F5 idempotency, F6 price re-quote, F7 material change, F8 stock & safety stop-sale, F9/F10 privacy, F12 collection", async () => {
  const db = await freshDatabase();
  await setPlatformEnvironment("sandbox");
  const owner = await addUser(db, "ops-owner");
  const buyer = await addUser(db, "ops-buyer");
  const rider = await addUser(db, "ops-rider", "rider");
  await db.execute("UPDATE users SET wallet_balance_sandbox = 200000 WHERE id = 'ops-buyer'");
  await db.execute("INSERT INTO riders (user_id, verified, is_online, stage_lat, stage_lng, wallet_balance_sandbox) VALUES ('ops-rider', 1, 1, 0.3136, 32.5811, 10000)");
  await db.execute("INSERT INTO users (id, phone, name, password_hash, role, admin_role) VALUES ('ops-admin', 'ops-admin', 'Ops Admin', 'h', 'admin', 'super_admin')");
  const adminToken = await signToken({ sub: "ops-admin", role: "admin" });

  await seedCategoryVenue(db, {
    id: "ops-kitchen",
    ownerId: "ops-owner",
    businessType: "kitchen",
    premisePrivacy: "private_home",
    coarseArea: "Bukoto",
    address: "House 44 Secret Lane, Bukoto",
  });

  // F8: Create item with finite stock=2 and allergens
  const itemRes = await req("/restaurants/me/menu/items", owner, "POST", {
    name: "Luwombo",
    price: 12000,
    stockQuantity: 2,
    allergens: ["peanuts"],
    allergenStatus: "declared",
  });
  assert.equal(itemRes.status, 201);
  const { item } = (await itemRes.json()) as { item: { id: string } };

  // F9 & F10: Public share redacts private home address and sends no-store/noindex in sandbox
  const shareRes = await app.request(`/v1/public/food/ops-kitchen/items/${item.id}`);
  assert.equal(shareRes.status, 200);
  assert.equal(shareRes.headers.get("Cache-Control"), "no-store");
  assert.equal(shareRes.headers.get("X-Robots-Tag"), "noindex, nofollow");
  const shareBody = (await shareRes.json()) as { restaurant: { address: string | null } };
  assert.equal(shareBody.restaurant.address, "Bukoto", "Exact private home door address must not leak in public share");

  // F8: Aggregate quantity cap blocks 2x30 = 60 units
  const overCap = await req("/restaurants/ops-kitchen/order", buyer, "POST", {
    items: [
      { menuItemId: item.id, quantity: 30 },
      { menuItemId: item.id, quantity: 30 },
    ],
  });
  assert.equal(overCap.status, 400);

  // F6: Stale expectedTotal returns 409 price_changed
  const staleQuote = await req("/restaurants/ops-kitchen/order", buyer, "POST", {
    items: [{ menuItemId: item.id, quantity: 1 }],
    fulfillmentMode: "collection",
    expectedTotal: 9999,
  });
  assert.equal(staleQuote.status, 409);

  // F5 & F12: Collection mode (delivery_fee = 0) + Idempotency-Key replay & conflict
  const body1 = { items: [{ menuItemId: item.id, quantity: 1 }], fulfillmentMode: "collection" as const };
  const firstOrderRes = await req("/restaurants/ops-kitchen/order", buyer, "POST", body1, { "Idempotency-Key": "idem-key-1" });
  assert.equal(firstOrderRes.status, 201);
  const firstOrder = ((await firstOrderRes.json()) as { order: { id: string; delivery_fee: number; pickup_area: string } }).order;
  assert.equal(Number(firstOrder.delivery_fee), 0, "Collection order has zero delivery fee");
  assert.equal(firstOrder.pickup_area, "Bukoto", "Open pickup_area uses coarse area, not exact home door address");

  const replayRes = await req("/restaurants/ops-kitchen/order", buyer, "POST", body1, { "Idempotency-Key": "idem-key-1" });
  assert.equal(replayRes.status, 200);
  const replayData = (await replayRes.json()) as { order: { id: string }; idempotentReplay: boolean };
  assert.equal(replayData.order.id, firstOrder.id);
  assert.equal(replayData.idempotentReplay, true);

  const conflictRes = await req(
    "/restaurants/ops-kitchen/order",
    buyer,
    "POST",
    { items: [{ menuItemId: item.id, quantity: 1 }], fulfillmentMode: "delivery" },
    { "Idempotency-Key": "idem-key-1" },
  );
  assert.equal(conflictRes.status, 409);

  // F8: Second order consumes last remaining unit (stock 2 -> 1 -> 0); third order fails
  const secondOrderRes = await req("/restaurants/ops-kitchen/order", buyer, "POST", {
    items: [{ menuItemId: item.id, quantity: 1 }],
    destinationArea: "Kampala",
  });
  assert.equal(secondOrderRes.status, 201);
  const secondOrder = ((await secondOrderRes.json()) as { order: { id: string } }).order;
  const thirdOrderRes = await req("/restaurants/ops-kitchen/order", buyer, "POST", {
    items: [{ menuItemId: item.id, quantity: 1 }],
  });
  assert.equal(thirdOrderRes.status, 409, "Out-of-stock item must reject further orders");

  // F1: Seller reject on funded order issues full refund and reverses merchant payable
  assert.equal((await req(`/orders/${secondOrder.id}/claim`, rider, "POST", {})).status, 200);
  const q2 = (await (await req(`/orders/${secondOrder.id}/checkout`, buyer)).json()) as { wallet: number };
  assert.equal((await req(`/orders/${secondOrder.id}/fund`, buyer, "POST", { paymentMethod: "wallet", useWallet: true, acceptedAmount: q2.wallet })).status, 200);
  assert.equal((await req(`/restaurants/me/orders/${secondOrder.id}/reject`, owner, "POST", { reason: "Ingredients finished" })).status, 200);
  const buyerBal = (await db.execute("SELECT wallet_balance_sandbox FROM users WHERE id = 'ops-buyer'")).rows[0];
  assert.equal(Number(buyerBal.wallet_balance_sandbox), 200000, "Seller reject must issue full refund");

  // F7: Material category change moves active venue back to pending_approval
  const patchRes = await req("/restaurants/me", owner, "PATCH", { businessType: "bakery" });
  assert.equal(patchRes.status, 200);
  const patched = ((await patchRes.json()) as { restaurant: { status: string; review_required_reason: string } }).restaurant;
  assert.equal(patched.status, "pending_approval");
  assert.match(patched.review_required_reason, /Category changed/);

  // F8: Admin food safety incident stop-sale suspends venue
  await db.execute("UPDATE restaurants SET status = 'active', is_open = 1 WHERE id = 'ops-kitchen'");
  const incidentRes = await req("/admin/restaurants/ops-kitchen/safety-incident", adminToken, "POST", {
    severity: "high",
    reason: "Reported contamination incident pending inspection",
    stopSale: true,
  });
  assert.equal(incidentRes.status, 201);
  const afterIncident = (await db.execute("SELECT status, is_open FROM restaurants WHERE id = 'ops-kitchen'")).rows[0];
  assert.equal(afterIncident.status, "suspended");
  assert.equal(Number(afterIncident.is_open), 0);
});
