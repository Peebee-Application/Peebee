import test from "node:test";
import assert from "node:assert/strict";
import { freshDatabase, addMerchantStore, addUser, addAdmin, app } from "../test-support/db.js";
import { invalidateSettingsCache } from "../lib/settings.js";
import { assessCartVehicleRequirement, findMatchingVehicleCategories } from "./delivery.js";
import { pickRandomHeroSource, resolveBuyHero } from "./hero.js";

const json = async (r: Response) => (await r.json()) as any;

async function req(token: string | null, path: string, method = "GET", body?: object) {
  return app.request(`/v1${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

test("Hardware vertical: approval/env filtering, merchant profile, admin controls, search, deals, hero fallback, bestsellers", async () => {
  const db = await freshDatabase();
  await db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('platform_environment', 'sandbox')");
  await db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('merchant_sandbox_enabled', '1')");
  invalidateSettingsCache();

  const buyerToken = await addUser(db, "hw_buyer_1");
  const admin = await addAdmin(db, "hw_admin_1");
  const adminToken = admin.token;

  // 1. Merchant registers a hardware profile (starts pending -> hidden from customer discovery)
  const hw1 = await addMerchantStore(db, "hw_store_1");
  await db.execute({ sql: "UPDATE stores SET name = 'Kampala Hardware Mart', environment = 'sandbox', lat = 0.3136, lng = 32.5811 WHERE id = ?", args: [hw1.storeId] });

  const profRes = await hw1.call("/merchants/me/store/hardware-profile", "POST", {
    subcategories: ["building-materials", "cement-aggregates"],
    deliveryVehicleTypes: ["boda", "pickup", "truck"],
    bulkyHandling: true,
    yardAddress: "Sixth Street Yard",
  });
  assert.equal(profRes.status, 200);
  const profBody = await json(profRes);
  assert.equal(profBody.approvalStatus, "pending");

  const getProfRes = await hw1.call("/merchants/me/store/hardware-profile");
  assert.equal(getProfRes.status, 200);
  assert.deepEqual((await json(getProfRes)).profile.deliveryVehicleTypes, ["boda", "pickup", "truck"]);

  // Add a deal product and a regular product
  await db.execute({
    sql: `INSERT INTO store_products (id, store_id, title, price, compare_at_price, category_name, vertical_category_id, weight_kg, size_class, requires_vehicle, status)
          VALUES ('hw_p1', ?, 'Tororo Cement 50 kg', 33000, 36000, 'Cement & aggregates', 'hw_cat_sb_cement', 50, 'bulky', 'pickup', 'active')`,
    args: [hw1.storeId],
  });
  await db.execute({
    sql: `INSERT INTO store_products (id, store_id, title, price, category_name, vertical_category_id, weight_kg, size_class, requires_vehicle, status)
          VALUES ('hw_p2', ?, 'Extension Socket', 25000, 'Electrical', 'hw_cat_sb_electrical', 0.8, 'small', 'boda', 'active')`,
    args: [hw1.storeId],
  });

  // Unapproved store MUST NOT show up in home, directory, or search
  const homePending = await json(await req(null, "/hardware/home"));
  assert.equal(homePending.stores.length, 0);
  assert.equal(homePending.deals.length, 0);

  // 2. Non-admin cannot write admin hardware settings
  const nonAdminPut = await req(buyerToken, "/admin/hardware/settings", "PUT", { directoryRadiusKm: 40 });
  assert.ok(nonAdminPut.status === 401 || nonAdminPut.status === 403);

  // 3. Admin approves hw1, updates settings, and creates a category
  const approveRes = await req(adminToken, `/admin/hardware/stores/${hw1.storeId}/approval`, "POST", { status: "approved" });
  assert.equal(approveRes.status, 200);

  const settingsRes = await req(adminToken, "/admin/hardware/settings", "PUT", {
    directoryRadiusKm: 50,
    cardBuildingLabel: "Build",
    heroSourceHardware: "on_sale",
    bestsellersWindowDays: 14,
    bestsellersTypeOrder: ["hardware", "groceries", "shops"],
  });
  assert.equal(settingsRes.status, 200);
  const updatedSettings = (await json(settingsRes)).settings;
  assert.equal(updatedSettings.cards.building.label, "Build");
  assert.equal(updatedSettings.directoryRadiusKm, 50);
  assert.equal(updatedSettings.heroSources.hardware, "on_sale");
  assert.deepEqual(updatedSettings.bestsellersTypeOrder, ["hardware", "groceries", "shops"]);

  const catRes = await req(adminToken, "/admin/hardware/categories", "POST", {
    slug: "roofing",
    label: "Roofing",
    sortOrder: 80,
    active: true,
  });
  assert.equal(catRes.status, 201);
  const catId = (await json(catRes)).id;

  // Another approved hardware store in LIVE environment MUST NOT leak into sandbox
  const hwLive = await addMerchantStore(db, "hw_store_live");
  await db.execute({ sql: "UPDATE stores SET name = 'Live Only Hardware', vertical = 'hardware', environment = 'live' WHERE id = ?", args: [hwLive.storeId] });
  await db.execute({
    sql: "INSERT INTO hardware_profiles (store_id, delivery_vehicle_types_json, approval_status, approved_by, approved_at) VALUES (?, '[\"boda\"]', 'approved', 'admin', datetime('now'))",
    args: [hwLive.storeId],
  });

  // 4. Customer discovery returns approved sandbox store, updated card, new category, deals, and hero
  const home = await json(await req(null, "/hardware/home?lat=0.3136&lng=32.5811"));
  assert.equal(home.enabled, true);
  assert.equal(home.cards[0].label, "Build");
  assert.ok(home.categories.some((c: any) => c.slug === "roofing"));
  assert.equal(home.stores.length, 1);
  assert.equal(home.stores[0].name, "Kampala Hardware Mart");
  assert.equal(home.deals.length, 1);
  assert.equal(home.deals[0].id, "hw_p1");
  assert.equal(home.hero.source, "on_sale");
  assert.equal(home.hero.items.length, 1);

  // Directory filters by radius
  const dirNear = await json(await req(null, "/hardware/directory?lat=0.3136&lng=32.5811&radius=5"));
  assert.equal(dirNear.stores.length, 1);
  const dirFar = await json(await req(null, "/hardware/directory?lat=1.5000&lng=32.5811&radius=5"));
  assert.equal(dirFar.stores.length, 0);

  // Search filters by query & category & sort
  const searchCement = await json(await req(null, "/hardware/search?q=cement&sort=price_asc"));
  assert.equal(searchCement.items.length, 1);
  assert.equal(searchCement.items[0].title, "Tororo Cement 50 kg");

  const searchCat = await json(await req(null, "/hardware/search?category=electrical"));
  assert.equal(searchCat.items.length, 1);
  assert.equal(searchCat.items[0].id, "hw_p2");

  // Delete created category
  const delCat = await req(adminToken, `/admin/hardware/categories/${catId}`, "DELETE");
  assert.equal(delCat.status, 200);

  // 5. Bestsellers endpoint (validates type & returns configured typeOrder)
  const badBs = await req(null, "/buy/bestsellers?type=invalid");
  assert.equal(badBs.status, 400);
  const hwBs = await json(await req(null, "/buy/bestsellers?type=hardware&limit=4"));
  assert.equal(hwBs.type, "hardware");
  assert.deepEqual(hwBs.typeOrder, ["hardware", "groceries", "shops"]);
  assert.ok(Array.isArray(hwBs.items));

  // 6. Hero resolver: random is deterministic with seed, empty recently_bought falls back to featured
  const pick1 = pickRandomHeroSource("session-abc");
  const pick2 = pickRandomHeroSource("session-abc");
  assert.equal(pick1, pick2);

  const fallbackHero = await resolveBuyHero({
    configuredSource: "recently_bought",
    type: "hardware",
    environment: "sandbox",
    windowDays: 30,
    userId: null,
    limit: 4,
  });
  assert.equal(fallbackHero.source, "featured");
  assert.equal(fallbackHero.fellBackToFeatured, true);
  assert.ok(fallbackHero.items.length > 0);
});

test("Bulky item vehicle gating reuses vehicle_categories and escalates correctly", async () => {
  const db = await freshDatabase();

  // Normal non-bulky cart is unrestricted
  const normal = assessCartVehicleRequirement([{ productId: "x", quantity: 2, weightKg: 2, sizeClass: "small" }]);
  assert.equal(normal.isBulkyOrRestricted, false);

  // Cement bag (50kg, bulky, pickup) -> pickup
  const cementOne = assessCartVehicleRequirement([
    { productId: "c1", quantity: 2, weightKg: 50, sizeClass: "bulky", requiresVehicle: "pickup" },
  ]);
  assert.equal(cementOne.isBulkyOrRestricted, true);
  assert.equal(cementOne.requiredVehicle, "pickup");

  // 25 bags of cement (1250kg) -> escalates to truck
  const cementMany = assessCartVehicleRequirement([
    { productId: "c1", quantity: 25, weightKg: 50, sizeClass: "bulky", requiresVehicle: "pickup" },
  ]);
  assert.equal(cementMany.requiredVehicle, "truck");

  // Oversize rebar -> truck
  const rebar = assessCartVehicleRequirement([
    { productId: "r1", quantity: 1, weightKg: 11, sizeClass: "oversize" },
  ]);
  assert.equal(rebar.isBulkyOrRestricted, true);
  assert.equal(rebar.requiredVehicle, "truck");

  // Match against vehicle_categories
  await db.execute(
    "INSERT OR REPLACE INTO vehicle_categories (id, name, kind, max_payload_kg, rate_per_km, minimum_fare, active) VALUES ('test_pickup', 'Pickup Truck', 'cargo', 1000, 3500, 20000, 1)",
  );
  await db.execute(
    "INSERT OR REPLACE INTO vehicle_categories (id, name, kind, max_payload_kg, rate_per_km, minimum_fare, active) VALUES ('test_lorry', 'Box Truck 5T', 'cargo', 5000, 7000, 60000, 1)",
  );

  const pickupMatches = await findMatchingVehicleCategories(cementOne);
  assert.ok(pickupMatches.some((v) => v.id === "test_pickup"));
  assert.ok(pickupMatches.some((v) => v.id === "test_lorry"));

  const truckMatches = await findMatchingVehicleCategories(cementMany);
  assert.ok(!truckMatches.some((v) => v.id === "test_pickup"));
  assert.ok(truckMatches.some((v) => v.id === "test_lorry"));
});
