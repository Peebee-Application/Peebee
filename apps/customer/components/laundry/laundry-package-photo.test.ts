import assert from "node:assert/strict";
import { test } from "node:test";
import { laundryPackagePhoto } from "./laundry-package-photo";

test("each wash and fold bag maps to its own photo by id and by name", () => {
  assert.deepEqual(laundryPackagePhoto({ id: "lp_single", name: "Single load" }), {
    src: "/laundry/single-load.webp",
    alt: "Single load laundry bag",
  });
  assert.deepEqual(laundryPackagePhoto({ id: "lp_couple", name: "Couple load" }), {
    src: "/laundry/couple-load.webp",
    alt: "Couple load laundry bag",
  });
  assert.deepEqual(laundryPackagePhoto({ id: "lp_family", name: "Family load" }), {
    src: "/laundry/family-load.webp",
    alt: "Family load laundry bag",
  });
});

test("spacing, case and slug forms still find the same bag", () => {
  assert.equal(laundryPackagePhoto({ id: "single-load", name: "  SINGLE   LOAD " })?.src, "/laundry/single-load.webp");
  assert.equal(laundryPackagePhoto({ id: "single_load", name: "single-load" })?.alt, "Single load laundry bag");
  assert.equal(laundryPackagePhoto({ id: "unknown", name: "Couple load" })?.src, "/laundry/couple-load.webp");
  assert.equal(laundryPackagePhoto({ id: "lp_family", name: "" })?.src, "/laundry/family-load.webp");
  assert.equal(laundryPackagePhoto({ id: "lp_single", name: "Single" })?.src, "/laundry/single-load.webp");
});

test("a conflicting id and name shows nothing, and other packages stay bare", () => {
  assert.equal(laundryPackagePhoto({ id: "lp_single", name: "Family load" }), null);
  assert.equal(laundryPackagePhoto({ id: "lp_couple", name: "Single load" }), null);
  assert.equal(laundryPackagePhoto({ id: "lp_family", name: "Couple load" }), null);
  assert.equal(laundryPackagePhoto({ id: "lp_duvet", name: "Duvet or blanket" }), null);
  assert.equal(laundryPackagePhoto({ id: "practice-laundry-bag", name: "Laundry bag" }), null);
  assert.equal(laundryPackagePhoto({ id: "nope", name: "Single" }), null);
  assert.equal(laundryPackagePhoto({ id: "", name: "" }), null);
});

test("the three photos are different files", () => {
  const srcs = ["lp_single", "lp_couple", "lp_family"].map((id) => laundryPackagePhoto({ id, name: "" })?.src);
  assert.equal(new Set(srcs).size, 3);
});

import { laundryClosedStatus } from "./laundry-closed-status";

test("closed laundry states take priority over logistics progress without asserting money arrived", () => {
  assert.equal(laundryClosedStatus("cancelled")?.title, "Laundry order cancelled");
  assert.equal(laundryClosedStatus("expired")?.title, "Laundry order expired");
  assert.equal(laundryClosedStatus("refunded")?.title, "Laundry order marked refunded");
  for (const status of ["cancelled", "expired", "refunded"]) assert.match(laundryClosedStatus(status)!.detail, /Check your Wallet/);
  for (const status of ["booked", "in_progress", "completed", "settled", "disputed"]) assert.equal(laundryClosedStatus(status), null);
});
