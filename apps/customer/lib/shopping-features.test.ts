import assert from "node:assert/strict";
import test from "node:test";
import "./retail-directory.test";
import { DEFAULT_SHOPPING_FEATURES, resolveShoppingFeatures } from "@peebee/shared";

test("shopping features stay off and drop blank slides", () => {
  const features = resolveShoppingFeatures({
    heroEnabled: true,
    heroSlides: [
      { id: "", title: "  ", subtitle: "", href: "https://evil.example", imageUrl: "" },
      { id: "milk", title: "Fresh milk", subtitle: "Today", href: "/groceries", imageUrl: "/products/farm-fresh-milk.jpg" },
    ],
  });
  assert.equal(features.cameraSearchEnabled, false);
  assert.equal(features.memberBadgeEnabled, false);
  assert.equal(features.heroSlides.length, 1);
  assert.equal(features.productReviewsEnabled, true);
  assert.equal(resolveShoppingFeatures({ savedProductsEnabled: false }).savedProductsEnabled, false);
  assert.equal(resolveShoppingFeatures({ moreFromStoreEnabled: false }).moreFromStoreEnabled, false);
  assert.equal(features.heroSlides[0]?.href, "/groceries");
  assert.equal(resolveShoppingFeatures({ membershipBannerHref: "https://evil.example" }).membershipBannerHref, "/account");
  const defaults = resolveShoppingFeatures(null);
  assert.equal(defaults.membershipBannerHref, DEFAULT_SHOPPING_FEATURES.membershipBannerHref);
  for (const href of [defaults.membershipBannerHref, "/shopping"]) {
    assert.equal(["/groceries", "/stores", "/pharmacy"].includes(href), false);
  }
});


import { pharmacyQuoteDisclosure } from "./pharmacy-quote";
test("pharmacy quote separates recorded medicine subtotal and unbooked delivery estimate", () => {
  const quote={quotedItems:[{quantity:3,unitPrice:4000},{quantity:2,unitPrice:1500}],quotedTotalUgx:15000,deliveryAddress:"sample",deliveryFeeUgx:5000};
  assert.deepEqual(pharmacyQuoteDisclosure(quote),{medicineSubtotal:15000,deliveryRequested:true,deliveryEstimate:5000});
  assert.deepEqual(pharmacyQuoteDisclosure({...quote,deliveryAddress:""}),{medicineSubtotal:15000,deliveryRequested:false,deliveryEstimate:null});
  assert.equal(pharmacyQuoteDisclosure({...quote,deliveryFeeUgx:0}).deliveryEstimate,0);
  for(const invalid of [-1,NaN,Infinity,1.5,"5000",null]) assert.equal(pharmacyQuoteDisclosure({...quote,deliveryFeeUgx:invalid}).deliveryEstimate,null);
  assert.equal(pharmacyQuoteDisclosure({...quote,quotedTotalUgx:15001}).medicineSubtotal,null);
  assert.equal(pharmacyQuoteDisclosure({...quote,quotedItems:[]}).medicineSubtotal,null);
  assert.equal(pharmacyQuoteDisclosure({...quote,quotedItems:[{quantity:1,unitPrice:0}],quotedTotalUgx:0}).medicineSubtotal,0);
  for(const item of [{quantity:0,unitPrice:1},{quantity:101,unitPrice:1},{quantity:1,unitPrice:-1},{quantity:1,unitPrice:10000001}]) assert.equal(pharmacyQuoteDisclosure({...quote,quotedItems:[item]}).medicineSubtotal,null);
});
