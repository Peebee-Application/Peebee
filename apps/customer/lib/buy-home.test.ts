import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_SHOPPING_UNIT_SETTINGS as S } from "@peebee/shared";
import {
  BUY_DEALS_HREF, BUY_NEARBY_HREF, buyCategoryNames, buyFeaturedSpots, buyHeroSlidesFromCatalog,
  cleanVoiceSearchQuery, extractImageFilenameQuery, filterAndSortBuyProducts, matchPrice,
  parseListPhrase, parseListText, spotlightPullDecision, unitLabel,
} from "./buy-home";

test("parses leading quantity with unit", () => {
  const it = parseListPhrase("2kg tomatoes", S)!;
  assert.equal(it.name, "Tomatoes"); assert.equal(it.quantity, "2"); assert.equal(it.unit, "kg");
});
test("parses unit-first phrase", () => {
  const it = parseListPhrase("tray of eggs", S)!;
  assert.equal(it.name, "Eggs"); assert.equal(it.unit, "other"); assert.equal(it.customUnit, "tray"); assert.equal(unitLabel(it), "1 tray");
});
test("parses trailing number", () => {
  const it = parseListPhrase("basmati 5", S)!;
  assert.equal(it.name, "Basmati"); assert.equal(it.quantity, "5");
});
test("parses plain names and counts", () => {
  assert.equal(parseListPhrase("sourdough", S)!.quantity, "1");
  const a = parseListPhrase("3 avocados", S)!; assert.equal(a.name, "Avocados"); assert.equal(a.quantity, "3");
  const m = parseListPhrase("1L fresh milk", S)!; assert.equal(m.name, "Fresh milk"); assert.equal(m.unit, "l"); assert.equal(unitLabel(m), "1 L");
});
test("splits lists on commas, newlines and 'and'", () => {
  const items = parseListText("2kg tomatoes, tray of eggs and 1L milk\nsugar", S);
  assert.deepEqual(items.map((i) => i.name), ["Tomatoes", "Eggs", "Milk", "Sugar"]);
  assert.deepEqual(parseListText(" , ,", S), []);
});
test("matches prices by name", () => {
  const p = [{ title: "Farm Fresh Eggs", price: 3200 }, { title: "Fresh Milk 1L", price: 3500 }];
  assert.equal(matchPrice("Eggs", p), 3200);
  assert.equal(matchPrice("Fresh milk", p), 3500);
  assert.equal(matchPrice("Tomatoes", p), null);
});

test("spotlight pull commits only past the threshold", () => {
  assert.equal(spotlightPullDecision(0), "idle");
  assert.equal(spotlightPullDecision(-20), "idle");
  assert.equal(spotlightPullDecision(95), "pulling");
  assert.equal(spotlightPullDecision(96), "commit");
});

test("collection headers stay inside Buy", () => {
  assert.equal(BUY_DEALS_HREF, "/shopping/deals");
  assert.equal(BUY_NEARBY_HREF, "/shopping/nearby");
  for (const href of [BUY_DEALS_HREF, BUY_NEARBY_HREF]) {
    assert.equal(href.startsWith("/groceries") || href.startsWith("/stores") || href.startsWith("/pharmacy"), false);
  }
});

test("category pills come from product data, live spots lead the hero", () => {
  assert.deepEqual(buyCategoryNames([
    { category_name: "Dairy & Eggs" },
    { category_name: " Dairy & Eggs " },
    { category_name: "  " },
    { category_name: null },
    { category_name: "Fresh Produce" },
  ]), ["Dairy & Eggs", "Fresh Produce"]);
  assert.deepEqual(buyFeaturedSpots([
    { type: "video", id: "a" },
    { type: "live", id: "b" },
    { type: "image", id: "c" },
  ]).map((s) => s.id), ["b", "a", "c"]);
  assert.equal(buyFeaturedSpots([{ type: "image" }, { type: "video" }, { type: "carousel" }, { type: "live" }, { type: "image" }, { type: "video" }], 5).length, 5);
});

test("an empty spotlight still builds hero slides from loaded shops", () => {
  assert.deepEqual(buyHeroSlidesFromCatalog([], []), []);
  const slides = buyHeroSlidesFromCatalog(
    [
      { id: "quiet", name: "Quiet Boutique", banner_url: "/banner-quiet.jpg", is_live: 0 },
      { id: "live", name: "Morning Market", banner_url: "/banner-live.jpg", is_live: 1, live_channel_title: "Unpacking the harvest", live_viewer_count: 12 },
      { id: "bare", name: "Bare Shelves", is_live: false },
    ],
    [
      { id: "plain", store_id: "quiet", title: "Plain shirt", price: 20000 },
      { id: "badge", store_id: "quiet", title: "Market tee", price: 25000, badge: "New" },
      { id: "milk", store_id: "live", title: "Milk", price: 3500 },
      { id: "eggs", store_id: "live", title: "Eggs", price: 12000, compare_at_price: 15000 },
    ],
  );
  assert.deepEqual(slides.map((s) => s.store_id), ["live", "quiet", "bare"]);
  assert.equal(slides[0]?.type, "live");
  assert.equal(slides[0]?.title, "Unpacking the harvest");
  assert.equal(slides[0]?.poster_url, "/banner-live.jpg");
  assert.equal(slides[0]?.viewer_count, 12);
  assert.equal(slides[0]?.product?.id, "eggs");
  assert.equal(slides[1]?.product?.id, "badge");
  assert.equal(slides[2]?.product, undefined);
  assert.equal(slides[2]?.title, "Bare Shelves");
  assert.equal(buyHeroSlidesFromCatalog(
    Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, name: `Shop ${i}` })),
    [],
    5,
  ).length, 5);
});

test("cleans spoken transcripts into concise search prompts", () => {
  assert.equal(cleanVoiceSearchQuery("  Search for fresh tomatoes. "), "fresh tomatoes");
  assert.equal(cleanVoiceSearchQuery("I want to buy wireless earphones!"), "wireless earphones");
  assert.equal(cleanVoiceSearchQuery("Show me red sneakers?"), "red sneakers");
  assert.equal(cleanVoiceSearchQuery("avocados"), "avocados");
});

test("extracts product keywords from descriptive image filenames and ignores generic camera names", () => {
  assert.equal(extractImageFilenameQuery("running-sneakers.jpg"), "running sneakers");
  assert.equal(extractImageFilenameQuery("fresh_avocados_2.png"), "fresh avocados");
  assert.equal(extractImageFilenameQuery("image.png"), "");
  assert.equal(extractImageFilenameQuery("IMG_20261205_1234.jpg"), "");
  assert.equal(extractImageFilenameQuery("Screenshot 2026-12-05.png"), "");
});

test("filters and sorts products by category tab and search relevance", () => {
  const catalog = [
    { id: "1", title: "Zebra Socks", price: 10000, category_name: "Fashion", store_name: "City Wear" },
    { id: "2", title: "Cotton Shirt", price: 20000, compare_at_price: 30000, category_name: "Fashion", store_name: "City Wear" },
    { id: "3", title: "Ankle Boots", price: 65000, category_name: "Fashion", store_name: "City Wear", badge: "New" },
    { id: "4", title: "Fresh Tomatoes", price: 6000, category_name: "Produce", store_name: "Green Market" },
    { id: "5", title: "Cherry Tomatoes Pack", price: 9000, compare_at_price: 12000, category_name: "Produce", store_name: "Green Market" },
  ];
  const discountOf = (p: (typeof catalog)[number]) =>
    p.compare_at_price && p.compare_at_price > p.price ? Math.round(((p.compare_at_price - p.price) / p.compare_at_price) * 100) : 0;

  // Clicking a category tab filters to that category and sorts: deals -> badged -> alphabetical.
  const fashion = filterAndSortBuyProducts(catalog, "Fashion", "", discountOf);
  assert.deepEqual(fashion.map((p) => p.id), ["2", "3", "1"]);

  // Searching filters and ranks by relevance then discount.
  const tomatoes = filterAndSortBuyProducts(catalog, "All", "I need tomatoes", discountOf);
  assert.deepEqual(tomatoes.map((p) => p.id), ["5", "4"]);

  // Category + query combined.
  assert.deepEqual(filterAndSortBuyProducts(catalog, "Fashion", "tomatoes", discountOf), []);
});

test("store-name matches do not outrank products that match the query themselves", () => {
  const catalog = [
    { id: "m", title: "Whole Milk 1L", price: 3500, category_name: "Dairy", store_name: "Nakasero Fresh Market" },
    { id: "e", title: "Tray of Eggs", price: 12000, category_name: "Dairy", store_name: "Nakasero Fresh Market" },
    { id: "t", title: "Roma Tomatoes", price: 5000, category_name: "Produce", store_name: "Green Market" },
  ];
  const result = filterAndSortBuyProducts(catalog, "All", "fresh tomatoes", () => 0);
  assert.deepEqual(result.map((p) => p.id), ["t"]);
  // With no direct hit, store-name matches still surface.
  assert.deepEqual(filterAndSortBuyProducts(catalog, "All", "nakasero", () => 0).map((p) => p.id).sort(), ["e", "m"]);
});


test("groceries landing avoids delivery promises and invented minimums", () => {
  const page = readFileSync(new URL("../app/groceries/page.tsx", import.meta.url), "utf8");
  const directory = readFileSync(new URL("../components/groceries/GroceryDirectoryPage.tsx", import.meta.url), "utf8");
  const buy = readFileSync(new URL("../components/buy/BuyHome.tsx", import.meta.url), "utf8");
  assert.match(page, /GroceryServiceCards/);
  assert.doesNotMatch(page + directory, /Free delivery over|20-30 mins|See the delivery fee for your address before you order/);
  assert.match(directory, /item\.orderingEnabled/);
  assert.doesNotMatch(buy, /min_order_amount \?\? 5000/);
  assert.match(buy, /s\.min_order_amount \? <span/);
});

test("grocery directory and store failures can be retried, with store-scoped pins", () => {
  const directory = readFileSync(new URL("../components/groceries/GroceryDirectoryPage.tsx", import.meta.url), "utf8");
  const store = readFileSync(new URL("../app/store/[id]/page.tsx", import.meta.url), "utf8");
  assert.match(directory, /role="alert"[\s\S]*setReloadTick\(\(n\) => n \+ 1\)/);
  assert.match(store, /getMarketplaceStoreProducts\(storeId\)/);
  assert.doesNotMatch(store, /getMarketplaceStoreProducts\(storeId\)\.catch/);
  assert.match(store, /role=\{error \? "alert" : undefined\}/);
  assert.match(store, /setRetryTick\(\(n\) => n \+ 1\)/);
  assert.match(store, /promoProduct = products\.find/);
});
