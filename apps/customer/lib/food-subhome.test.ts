import { test } from "node:test";
import assert from "node:assert/strict";
import { foodDiscoveryCategory, collectDishes, cuisineTags, dishesUnder, featuredDishes, hoursLabel, matchesQuery, menuSections, quickDishes } from "./food-subhome";

const r = (id: string, extra: object = {}) => ({ id, name: id, is_open: 1, business_type: "restaurant", cuisine: "Pizza · Italian", ...extra }) as any;
const i = (id: string, extra: object = {}) => ({ id, name: id, price: 5000, available: 1, is_featured: 0, prep_time_minutes: 20, photo_key: null, options: [], ...extra }) as any;
const menus: any = {
  a: { categories: [{ name: "Mains", items: [i("a1", { is_featured: 1 }), i("a2", { available: 0 }), i("a3", { prep_time_minutes: 10, price: 12000 })] }], uncategorizedItems: [] },
  b: { categories: [{ name: "mains ", items: [i("b1", { photo_key: "k" })] }, { name: "Drinks", items: [i("b2")] }], uncategorizedItems: [i("b3")] },
};

test("collects available dishes, open businesses first", () => {
  const d = collectDishes([r("a", { is_open: 0 }), r("b")], menus);
  assert.deepEqual(d.map((x) => x.item.id), ["b1", "b2", "b3", "a1", "a3"]);
});
test("skips businesses whose menu failed", () => assert.equal(collectDishes([r("a"), r("z")], menus).length, 2));
test("featured, quick and price filters use real fields only", () => {
  const d = collectDishes([r("a")], menus);
  assert.deepEqual(featuredDishes(d).map((x) => x.item.id), ["a1"]);
  assert.deepEqual(quickDishes(d, 15).map((x) => x.item.id), ["a3"]);
  assert.deepEqual(dishesUnder(d, 10000).map((x) => x.item.id), ["a1"]);
  assert.equal(quickDishes([{ item: i("n", { prep_time_minutes: null }), restaurant: r("a") }], 15).length, 0);
});
test("cuisine tags come from the businesses' own text", () => {
  assert.deepEqual(cuisineTags([r("a"), r("b", { cuisine: "Burgers · Street food" }), r("c", { cuisine: null })]), ["Burgers", "Italian", "Pizza"]);
});
test("menu sections merge by name and pick a photographed dish", () => {
  const s = menuSections([r("a"), r("b")], menus);
  assert.equal(s[0].name, "Mains"); assert.equal(s[0].count, 3); assert.equal(s[1].name, "Drinks");
  assert.equal(menuSections([r("b")], menus)[0].item?.id, "b1");
});
test("hours only when published; query matching", () => {
  assert.equal(hoursLabel({ open_time: "08:00", close_time: "22:00" } as any), "08:00–22:00");
  assert.equal(hoursLabel({ open_time: null, close_time: "22:00" } as any), null);
  assert.ok(matchesQuery("Chicken Pilau", " pil")); assert.ok(!matchesQuery("Rolex", "pizza")); assert.ok(matchesQuery("x", ""));
});

test("Eat home and category directories share exclusive discovery membership", () => {
  const venues = [
    r("restaurant"), r("Cafe sunrise"), r("b", { cuisine: "Coffee" }),
    r("c", { business_type: null, description: "Brunch café" }),
    r("coffee bakery", { business_type: "bakery" }),
    r("coffee kitchen", { business_type: "kitchen" }),
    r("coffee juice", { business_type: "juices" }),
    r("coffee street", { business_type: "street_food" }),
    r("legacy", { business_type: null, cuisine: null }),
  ];
  assert.deepEqual(venues.map(foodDiscoveryCategory), ["restaurant","cafe","cafe","cafe","bakery","kitchen","juices","street_food","restaurant"]);
  assert.equal(venues.filter(v => foodDiscoveryCategory(v) === "restaurant").length, 2);
  assert.equal(venues.filter(v => foodDiscoveryCategory(v) === "cafe").length, 3);
});

import { reviewedFoodTotals, foodQuoteBasis } from "./food-quote-review";
test("food quote review sends each order's own accepted total", () => {
  const split = {firstPickup:{fee:6000},addedStop:{fee:1500}};
  assert.deepEqual(reviewedFoodTotals("single",12000,0,6000,null),{current:18000,first:null});
  assert.deepEqual(reviewedFoodTotals("combined",12000,20000,7500,split),{current:13500,first:26000});
  assert.deepEqual(reviewedFoodTotals("join",12000,0,7500,split),{current:13500,first:null});
  assert.deepEqual(reviewedFoodTotals("combined",12000,20000,6000,{firstPickup:{fee:6000},addedStop:{fee:0}}),{current:12000,first:26000});
  for (const fee of [null,-1,1.5,Infinity]) assert.equal(reviewedFoodTotals("single",12000,0,fee,null),null);
  assert.equal(reviewedFoodTotals("combined",12000,20000,7500,null),null);
  assert.equal(reviewedFoodTotals("join",12000,0,7400,split),null);
  assert.equal(reviewedFoodTotals("single",Number.MAX_SAFE_INTEGER,0,1,null),null);
});
test("food quote wording does not conflate fallback with route distance", () => {
  assert.match(foodQuoteBasis(null,false), /Configured delivery fee/);
  assert.match(foodQuoteBasis(0,false), /Distance-based/);
  assert.match(foodQuoteBasis(3,true), /first pickup keeps its quoted fee/);
});


test("manual or invalid legacy hours are not advertised as a schedule", () => {
  for (const invalid of ["24:00","09:60","99:99","9:00","",null]) {
    assert.equal(hoursLabel({open_time:invalid,close_time:"18:00"} as any),null);
    assert.equal(hoursLabel({open_time:"09:00",close_time:invalid} as any),null);
  }
  assert.equal(hoursLabel({open_time:"00:00",close_time:"00:00"} as any),null);
  assert.equal(hoursLabel({open_time:"18:00",close_time:"02:00"} as any),"18:00–02:00");
});

import { foodPrepLabel, isQuickFoodPrep } from "./food-prep";
test("prep estimates are valid seller-provided minutes, not arrival guarantees", () => {
  for (const value of [null, undefined, 0, -1, 1.5, 241, Infinity, NaN, "15"]) {
    assert.equal(foodPrepLabel(value),null);
    assert.equal(isQuickFoodPrep(value,30),false);
  }
  for (const minutes of [1,15,30,240]) assert.equal(foodPrepLabel(minutes),`Est. ${minutes} min prep`);
  assert.equal(isQuickFoodPrep(30,30),true);
  assert.equal(isQuickFoodPrep(31,30),false);
  assert.equal(isQuickFoodPrep(15,NaN),false);
  const dishes = [0,-1,15,30,31,1.5,241].map((minutes)=>({item:i(String(minutes),{prep_time_minutes:minutes}),restaurant:r("a")}));
  assert.deepEqual(quickDishes(dishes,30).map(d=>d.item.id),["15","30"]);
});
