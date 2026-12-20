import assert from "node:assert/strict";
import test from "node:test";
import { addUser, app, freshDatabase } from "../test-support/db.js";
import { getPlatformEnvironment } from "../lib/settings.js";

async function setup() {
  const db = await freshDatabase();
  const owner = await addUser(db, "audit-kitchen-owner");
  const buyer = await addUser(db, "audit-kitchen-buyer");
  const environment = await getPlatformEnvironment();
  await db.execute({
    sql: "INSERT INTO restaurants(id, owner_id, name, status, is_open, environment) VALUES ('audit-kitchen','audit-kitchen-owner','Fixture Kitchen','active',1,?)",
    args: [environment],
  });
  const send = (path: string, token: string, method = "GET", body?: object) =>
    app.request("/v1" + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  return { db, owner, buyer, send, environment };
}

test("an unchanged food choice keeps its ID; reordering and pricing updates do not replace it", async () => {
  const { owner, buyer, send } = await setup();
  const created = await send("/restaurants/me/menu/items", owner, "POST", { name: "Rice and stew", price: 8000 });
  assert.equal(created.status, 201);
  const { item: { id } } = await created.json() as { item: { id: string } };
  const route = `/restaurants/me/menu/items/${id}`;
  const save = async (options: object[]) => {
    const result = await send(route + "/options", owner, "PUT", { options });
    assert.equal(result.status, 200, await result.clone().text());
    return (await result.json() as { options: { id: string, choices: { id: string, name: string, price_delta: number }[] }[] }).options[0]!;
  };
  const initial = [{ name: "Size", required: true, choices: [
    { name: "Regular", priceDelta: 0 }, { name: "Large", priceDelta: 2000 },
  ] }];
  const first = await save(initial);
  assert.equal((await send(route, owner, "PATCH", { description: "Improved description" })).status, 200);
  const second = await save(initial);
  assert.deepEqual(second, first);
  const large = first.choices.find(choice => choice.name === "Large")!;
  const regular = first.choices.find(choice => choice.name === "Regular")!;
  const reordered = await save([{ id: first.id, name: "Size", required: true, choices: [
    { id: large.id, name: "Large", priceDelta: 2500 }, { id: regular.id, name: "Regular", priceDelta: 0 },
  ] }]);
  assert.deepEqual(reordered.choices.map(({ id, price_delta }) => [id, price_delta]), [[large.id, 2500], [regular.id, 0]]);
  await save([{ id: first.id, name: "Size", required: true, choices: [{ id: regular.id, name: "Regular", priceDelta: 0 }] }]);
  const removed = await send("/restaurants/audit-kitchen/order", buyer, "POST", { items: [{ menuItemId: id, quantity: 1, choiceIds: [large.id] }] });
  assert.equal(removed.status, 409, await removed.clone().text());
  assert.equal((await removed.json() as { error: string }).error, "menu_choice_changed");
});

test("Kampala closing boundary ignores profile edits and blocks both single and extra pickups", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-14T15:10:00Z") });
  const { db, owner, buyer, send, environment } = await setup();
  await db.execute("UPDATE restaurants SET open_time='09:00', close_time='18:00', updated_at='2026-12-14 15:05:00' WHERE id='audit-kitchen'");
  await db.execute({
    sql: "INSERT INTO restaurants(id, owner_id, name, status, is_open, environment) VALUES ('audit-other','audit-kitchen-owner','Other Kitchen','active',1,?)",
    args: [environment],
  });
  assert.equal((await send("/restaurants/audit-kitchen/delivery-quote", buyer)).status, 409);
  assert.equal((await send("/restaurants/audit-other/delivery-quote?alsoFrom=audit-kitchen", buyer)).status, 409);

  assert.equal((await send("/restaurants/me", owner, "PATCH", { isOpen: true })).status, 200);
  assert.equal((await send("/restaurants/audit-kitchen/delivery-quote", buyer)).status, 200, "manual override after closing");
  t.mock.timers.setTime(new Date("2026-12-15T06:01:00Z").getTime());
  assert.equal((await send("/restaurants/me", owner, "PATCH", { isOpen: false })).status, 200);
  assert.equal((await send("/restaurants/audit-kitchen/delivery-quote", buyer)).status, 409, "manual closure after opening");
  t.mock.timers.setTime(new Date("2026-12-16T06:01:00Z").getTime());
  assert.equal((await send("/restaurants/audit-kitchen/delivery-quote", buyer)).status, 200, "next day opening supersedes manual closure");
});
