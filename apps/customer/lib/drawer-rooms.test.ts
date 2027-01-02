import test from "node:test";
import assert from "node:assert/strict";
import { drawerRooms, pickRoom, searchDrawer } from "./drawer-rooms";

const labels = { ride: "Ride", shopping: "Buy", food: "Eat", learn: "Learn", hive: "Work" };
const all = drawerRooms({ labels, spaces: { enabled: true, label: "Spaces" }, isEnabled: () => true });

test("rooms follow the drawer order with Ride first and Care after Spaces", () => {
  assert.deepEqual(all.map(r => r.id), ["ride", "buy", "eat", "learn", "work", "clarion", "studio", "spaces", "care"]);
});

test("switched-off modules and sections drop out", () => {
  const rooms = drawerRooms({ labels, spaces: { enabled: false, label: "Spaces" }, isEnabled: m => m !== "learn" && m !== "ride.luxury" });
  assert.ok(!rooms.some(r => r.id === "learn" || r.id === "spaces"));
  assert.ok(!rooms.find(r => r.id === "ride")!.links.some(l => l.id === "luxury"));

  const spacesHiddenByModule = drawerRooms({ labels, spaces: { enabled: true, label: "Spaces" }, isEnabled: m => m !== "spaces" });
  assert.ok(!spacesHiddenByModule.some(r => r.id === "spaces"));

  const stayHiddenByModule = drawerRooms({ labels, spaces: { enabled: true, label: "Spaces" }, isEnabled: m => m !== "spaces.stay" });
  const spacesRoom = stayHiddenByModule.find(r => r.id === "spaces");
  assert.ok(spacesRoom && !spacesRoom.links.some(l => l.id === "stay"));
});

test("reopens the last room, falling back to the first", () => {
  assert.equal(pickRoom(all, "work"), "work");
  assert.equal(pickRoom(all, "gone"), "ride");
  assert.equal(pickRoom(all, null), "ride");
  assert.equal(pickRoom([], "work"), null);
});

test("search finds rooms, sections and quick words", () => {
  assert.equal(searchDrawer("ride", all)[0].href, "/ride");
  assert.equal(searchDrawer("laundry", all)[0].href, "/services/laundry");
  assert.equal(searchDrawer("petition", all)[0].href, "/clarion/petitions");
  assert.equal(searchDrawer("plumber", all)[0].href, "/services/fix");
  assert.equal(searchDrawer("settings", all)[0].href, "/settings");
  assert.equal(searchDrawer("laundy", all)[0].href, "/services/laundry");
  assert.deepEqual(searchDrawer("   ", all), []);
  assert.deepEqual(searchDrawer("zzzz", all), []);
});

test("wallet is hidden from the drawer and its search", () => {
  assert.ok(!all.some(r => (r.id as string) === "wallet"));
  for (const q of ["wallet", "top up", "balance", "accounts", "momo"]) {
    assert.ok(!searchDrawer(q, all).some(r => r.href.startsWith("/wallet")), q);
  }
});
