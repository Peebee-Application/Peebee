import test from "node:test";
import assert from "node:assert/strict";
import { advanceModuleTrail, moduleForPath, normalizePath, resolveNavUp } from "./nav-up";
import { STUDIO_TABS, studioSection } from "./studio-nav";

/** Replay a sequence of visits, returning the trail. */
function visit(...paths: string[]): string[] {
  return paths.reduce<string[]>((trail, p) => advanceModuleTrail(trail, moduleForPath(p)), []);
}
/** Press Back: returns [destination, trail after]. */
function back(path: string, trail: string[], orderGroup?: "ride" | "shopping" | null): [string, string[]] {
  const r = resolveNavUp(path, trail, orderGroup);
  return [r.href, r.trail];
}

test("paths map to their modules", () => {
  assert.equal(moduleForPath("/"), "home");
  for (const p of ["/food", "/restaurants", "/restaurants/abc", "/restaurants/abc/items/x", "/kitchens", "/streetfood", "/juices", "/bakeries", "/cafes"]) assert.equal(moduleForPath(p), "eat", p);
  for (const p of ["/shopping", "/shopping/deals", "/groceries", "/stores", "/store/s1", "/product/p1", "/shoplist", "/orders", "/orders/history", "/cart"]) assert.equal(moduleForPath(p), "buy", p);
  for (const p of ["/ride", "/ride/boda", "/ride/taxipress/tickets", "/rent", "/carpool", "/move"]) assert.equal(moduleForPath(p), "ride", p);
  assert.equal(moduleForPath("/deliver/parcel"), "send");
  assert.equal(moduleForPath("/pharmacy"), "pharmacy");
  assert.equal(moduleForPath("/pharmacy/rx"), "pharmacy");
  assert.equal(moduleForPath("/services"), "work");
  assert.equal(moduleForPath("/services/laundry/book"), "laundry");
  assert.equal(moduleForPath("/services/clean"), "clean");
  assert.equal(moduleForPath("/services/fix"), "fix");
  assert.equal(moduleForPath("/services/hire/workers/w1"), "hire");
  assert.equal(moduleForPath("/clarion/circles"), "clarion");
  assert.equal(moduleForPath("/learn/course/1"), "learn");
  assert.equal(moduleForPath("/account"), "neutral");
});

test("order pages follow the order's own module", () => {
  assert.equal(moduleForPath("/orders/o1", "ride"), "ride");
  assert.equal(moduleForPath("/orders/o1/pay", "ride"), "ride");
  assert.equal(moduleForPath("/orders/o1", "shopping"), "buy");
  assert.equal(moduleForPath("/orders/history", "ride"), "buy");
});

test("Android static export paths normalise", () => {
  assert.equal(normalizePath("/kitchens/"), "/kitchens");
  assert.equal(normalizePath("/restaurants/index.html"), "/restaurants");
  assert.equal(normalizePath("/food?practice=ui"), "/food");
  assert.equal(normalizePath("/"), "/");
  assert.equal(moduleForPath("/kitchens/"), "eat");
  assert.deepEqual(back("/kitchens/", visit("/", "/food", "/kitchens/")), ["/food", ["eat"]]);
});

test("trail collapses consecutive visits to the same module", () => {
  assert.deepEqual(visit("/", "/food", "/restaurants", "/kitchens", "/restaurants/a", "/kitchens"), ["eat"]);
  assert.deepEqual(visit("/", "/food", "/shopping", "/food"), ["eat", "buy", "eat"]);
  assert.deepEqual(visit("/", "/food", "/"), []);
  assert.deepEqual(visit("/", "/food", "/account", "/shopping"), ["eat", "buy"]);
});

test("Home > Eat > restaurant > kitchens > restaurant > kitchens: back lands on Eat home, then Home", () => {
  const trail = visit("/", "/food", "/restaurants", "/restaurants/a", "/kitchens", "/restaurants/b", "/kitchens");
  const [d1, t1] = back("/kitchens", trail);
  assert.equal(d1, "/food");
  const [d2] = back("/food", t1);
  assert.equal(d2, "/");
});

test("Home > Rides > Rides sub-screen: back goes to Rides home, then Home", () => {
  const trail = visit("/", "/ride", "/ride/boda");
  const [d1, t1] = back("/ride/boda", trail);
  assert.equal(d1, "/ride");
  assert.equal(back("/ride", t1)[0], "/");
});

test("Home > Eat > Buy > Buy product: back goes to Buy home, then Eat home, then Home", () => {
  const trail = visit("/", "/food", "/shopping", "/product/p1");
  const [d1, t1] = back("/product/p1", trail);
  assert.equal(d1, "/shopping");
  const [d2, t2] = back("/shopping", t1);
  assert.equal(d2, "/food");
  assert.deepEqual(t2, ["eat"]);
  assert.equal(back("/food", t2)[0], "/");
});

test("bouncing between modules keeps the module entered before", () => {
  const trail = visit("/", "/food", "/shopping", "/food", "/kitchens");
  const [d1, t1] = back("/kitchens", trail);
  assert.equal(d1, "/food");
  const [d2, t2] = back("/food", t1);
  assert.equal(d2, "/shopping");
  assert.equal(back("/shopping", t2)[0], "/food");
});

test("deep link straight into a module screen goes to the module home, then Home", () => {
  const [d1, t1] = back("/restaurants/a", []);
  assert.equal(d1, "/food");
  assert.equal(back("/food", t1)[0], "/");
});

test("Work sections are their own modules", () => {
  const trail = visit("/", "/services", "/services/laundry", "/services/laundry/book");
  const [d1, t1] = back("/services/laundry/book", trail);
  assert.equal(d1, "/services/laundry");
  const [d2] = back("/services/laundry", t1);
  assert.equal(d2, "/services");
});

test("neutral screens return to the last module's home", () => {
  assert.equal(back("/account", visit("/", "/food", "/account"))[0], "/food");
  assert.equal(back("/account", [])[0], "/");
});

test("Studio: Back inside the Studio goes up to Studio home, then to the module before it", () => {
  for (const p of ["/studio", "/studio/posts", "/studio/broadcast", "/studio/money", "/studio/withdraw", "/studio/members", "/studio/causes", "/studio/profile", "/studio/new", "/live"]) assert.equal(moduleForPath(p), "studio", p);
  // Tabs inside the Studio never retrace each other.
  const inside = visit("/", "/studio", "/studio/posts", "/studio/money", "/studio/members");
  assert.deepEqual(back("/studio/members", inside), ["/studio", ["studio"]]);
  assert.deepEqual(back("/live", inside), ["/studio", ["studio"]]);
  // From Studio home: the previous module's home, or Home.
  assert.deepEqual(back("/studio", visit("/", "/clarion", "/studio")), ["/clarion", ["clarion"]]);
  assert.deepEqual(back("/studio", visit("/", "/studio")), ["/", []]);
});

test("Studio tabs keep the approved order", () => {
  assert.deepEqual(STUDIO_TABS.map((t) => t.label), ["Home", "Post", "Broadcast", "Go Live", "Channel", "Members", "Content"]);
});

test("Studio paths pick their tab and header title", () => {
  assert.deepEqual(studioSection("/studio"), { tab: "home", title: "Studio" });
  assert.deepEqual(studioSection("/studio/"), { tab: "home", title: "Studio" });
  assert.deepEqual(studioSection("/studio/posts"), { tab: "content", title: "Content" });
  assert.deepEqual(studioSection("/studio/broadcast/"), { tab: "broadcast", title: "Broadcast" });
  assert.deepEqual(studioSection("/studio/profile"), { tab: "channel", title: "Channel" });
  assert.deepEqual(studioSection("/studio/members"), { tab: "members", title: "Members" });
  assert.deepEqual(studioSection("/studio/money"), { tab: "", title: "Money" });
  assert.deepEqual(studioSection("/studio/withdraw"), { tab: "", title: "Withdraw" });
  assert.deepEqual(studioSection("/studio/new"), { tab: "post", title: "Post" });
  assert.deepEqual(studioSection("/live"), { tab: "live", title: "Go Live" });
});
