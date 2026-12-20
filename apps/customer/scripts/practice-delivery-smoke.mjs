import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const origin = process.env.PRACTICE_URL ?? "http://localhost:3110";
const browser = await chromium.launch({ ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH } : {}) });
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const network = [], errors = [];
await context.route("**/*", (route) => {
  const url = new URL(route.request().url());
  if (url.origin !== origin || url.pathname.startsWith("/v1/")) { network.push(url.href); return route.abort(); }
  return route.continue();
});
const page = await context.newPage();
let phase = "booking";
page.setDefaultTimeout(60000);
page.on("pageerror", (error) => { errors.push(error.message); console.error(phase, error.stack); });
const screenshots = process.env.PRACTICE_SCREENSHOT_DIR;
if (screenshots) await mkdir(screenshots, { recursive: true });
const screenshot = async (name) => { if (screenshots) { await page.waitForTimeout(250); await page.screenshot({ path: `${screenshots}/${name}.png`, fullPage: true }); } };
async function call(path, method = "GET", body) {
  return page.evaluate(async ({ path, method, body }) => {
    const response = await window.__peebeePracticeSession.respond(`${location.origin}/v1${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, data: await response.json() };
  }, { path, method, body });
}
const orderPath = "/orders/practice-order";
let practiceTime = Date.now();
const order = async () => (await call(orderPath)).data;
async function refresh() { await page.evaluate(() => window.dispatchEvent(new Event("peebee:data-updated"))); }
async function advance(ms) { practiceTime += ms; await page.clock.setFixedTime(practiceTime); await refresh(); }

try {
  await page.goto(`${origin}/deliver/parcel?practice=ui`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.getByRole("button", { name: /^Work/ }).click();
  await page.getByRole("button", { name: "Confirm pickup & delivery", exact: true }).click();
  await page.getByRole("button", { name: /^Payment/ }).click();
  phase = "payment";
  await page.waitForURL(/\/orders\/practice-order\/pay/, { timeout: 60000 });
  const beforePayment = await order();
  assert.equal(beforePayment.order.pickup_lat, 0.061);
  assert.equal(beforePayment.order.destination_lat, 0.055);
  assert.equal(beforePayment.items.length, 0, "A parcel must not contain the default shopping list");
  await page.getByRole("button", { name: /Slide to confirm/ }).press("Enter");
  await page.waitForURL((url) => url.pathname === orderPath, { timeout: 60000 });
  await page.getByRole("heading", { name: "Collecting your parcel" }).waitFor();
  practiceTime = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(practiceTime);
  assert.equal((await call(`${orderPath}/handover`, "POST", { pin: "2468" })).status, 409, "Cannot receive a parcel before arrival");
  const initial = await order();
  phase = "collection";
  assert.equal(initial.order.rider_lat, initial.order.pickup_lat);
  assert.equal(initial.order.rider_lng, initial.order.pickup_lng);
  await page.getByText("Simulated location", { exact: true }).waitFor();
  await screenshot("parcel-collection-mobile");
  const settings = (await call("/settings")).data.settings;
  const legMs = settings.deliveryDefaultEtaMinutes * 1000;

  // GPS, remaining ETA, stage events and the map share the same accelerated clock.
  await advance(legMs);
  phase = "tracking";
  await page.getByRole("heading", { name: "Your order is on the way" }).waitFor();
  const departing = await order();
  await advance(legMs / 3);
  const moving = await order();
  assert.notDeepEqual([moving.order.rider_lat, moving.order.rider_lng], [departing.order.rider_lat, departing.order.rider_lng]);
  assert.ok(moving.order.eta_minutes < departing.order.eta_minutes);
  assert.equal(moving.events.find((event) => event.stage === "Deliver").created_at, departing.events.find((event) => event.stage === "Deliver").created_at);
  assert.equal(moving.order.created_at, initial.order.created_at);
  await screenshot("parcel-tracking-mobile");
  phase = "resize";
  await page.setViewportSize({ width: 1440, height: 1000 });
  await screenshot("parcel-tracking-desktop");
  await page.setViewportSize({ width: 390, height: 844 });

  // Exercise the ordinary rider conversation, not a practice-only chat screen.
  phase = "chat";
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await page.getByPlaceholder("Message…").fill("Please meet me at the gate.");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await page.getByText(/Thanks for the directions|I’m here at your delivery point/).waitFor();
  await page.getByRole("dialog", { name: "Conversation", exact: true }).getByRole("button", { name: "Back", exact: true }).click();
  await advance(legMs);
  phase = "arrival";
  const arrival = page.getByRole("dialog", { name: "Your rider has arrived" });
  await arrival.waitFor();
  await screenshot("parcel-arrival-mobile");
  await arrival.getByRole("button", { name: "I’m coming", exact: true }).click();
  const arrived = await order();
  assert.equal(arrived.order.rider_lat, arrived.order.destination_lat);
  assert.equal(arrived.order.rider_lng, arrived.order.destination_lng);
  assert.equal((await call(`${orderPath}/handover`, "POST", { pin: "0000" })).status, 409);
  await page.getByRole("slider", { name: /confirm.*received/i }).press("Enter");
  await page.getByRole("heading", { name: "Delivery complete" }).waitFor();
  await page.getByRole("button", { name: "5 stars", exact: true }).click();
  await page.getByPlaceholder("Add a comment (optional)").fill("Great practice delivery");
  await page.getByRole("button", { name: "Submit rating", exact: true }).click();
  await advance(4000);
  assert.equal((await order()).rating.comment, "Great practice delivery", "Rating must survive a poll");
  const settled = await order();
  assert.equal((await call("/orders/active")).data.activeOrder, null);
  await advance(4000);
  assert.equal((await order()).order.updated_at, settled.order.updated_at, "Delivery time must stay fixed after completion");
  await screenshot("parcel-complete-mobile");

  // A store delivery after the parcel starts a fresh journey and charges its wallet once.
  phase = "store";
  const store = await call("/marketplace/checkout", "POST", { items: [{ storeId: "pe_lakeside_mart", productId: "pe_lm_3", quantity: 2 }], destinationLat: 0.055, destinationLng: 32.469, destinationAddress: "Lakeside Gardens" });
  assert.equal(store.status, 201);
  const walletBefore = (await call("/wallet")).data.balance;
  await call(`${orderPath}/fund`, "POST", { paymentMethod: "wallet" });
  const walletAfter = (await call("/wallet")).data.balance;
  await call(`${orderPath}/fund`, "POST", { paymentMethod: "wallet" });
  assert.equal((await call("/wallet")).data.balance, walletAfter, "Retrying a payment must not charge twice");
  assert.equal(walletBefore - walletAfter, store.data.order.estimated_total);
  const storeDetail = await order();
  assert.equal(storeDetail.rating, null);
  assert.notEqual(storeDetail.order.created_at, settled.order.created_at);
  const breakdown = await call(`${orderPath}/breakdown`);
  assert.equal(breakdown.status, 200);
  assert.equal(breakdown.data.items[0].price, 18_000, "the receipt line is two bags at UGX 9,000");
  assert.equal(breakdown.data.total, store.data.order.estimated_total);
  await refresh();
  await page.getByRole("heading", { name: "Shopping for your order" }).waitFor();
  await advance(legMs * 2);
  await arrival.waitFor();
  await arrival.getByRole("button", { name: "Back to order", exact: true }).click();
  await page.getByRole("slider", { name: /confirm.*received/i }).press("Enter");
  await page.getByRole("heading", { name: "Delivery complete" }).waitFor();

  // Food uses its actual kitchen and menu prices, then the same delivery journey.
  phase = "food";
  const restaurants = (await call("/restaurants")).data.restaurants;
  const restaurant = restaurants[0];
  const menu = (await call(`/restaurants/${restaurant.id}/menu`)).data;
  const dish = menu.categories.flatMap((category) => category.items)[0] ?? menu.uncategorizedItems[0];
  const food = await call(`/restaurants/${restaurant.id}/order`, "POST", { items: [{ menuItemId: dish.id, quantity: 1 }], destinationLat: 0.055, destinationLng: 32.469 });
  assert.equal(food.status, 201);
  await call(`${orderPath}/fund`, "POST", { paymentMethod: "cash" });
  await refresh();
  await page.getByRole("heading", { name: "Your food is being prepared" }).waitFor();
  assert.equal((await order()).order.restaurant_name, restaurant.name);
  await advance(legMs * 2);
  await arrival.waitFor();
  await arrival.getByRole("button", { name: "Back to order", exact: true }).click();
  await page.getByRole("slider", { name: /confirm.*received/i }).press("Enter");
  await page.getByRole("heading", { name: "Delivery complete" }).waitFor();
  assert.equal((await order()).order.stage, "Settle");
  assert.deepEqual(network, [], "No API or provider request may escape practice");
  assert.deepEqual(errors, [], "No browser errors during any delivery");
  console.log("PASS: parcel booking/payment, collection, moving map/ETA, rider chat, arrival, PIN, rating, store/food delivery, repeat payments and isolation");
} catch (error) {
  console.error("Browser errors:", errors);
  console.error("Page:", (await page.locator("body").innerText()).slice(-1800));
  await screenshot("delivery-failure");
  throw error;
} finally {
  await browser.close();
}
