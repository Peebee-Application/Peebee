import test from "node:test";
import assert from "node:assert/strict";
import {
  CELEBRATION_OCCASION_KEYS,
  CLARION_PRACTICE_CATALOGUE,
  DEFAULT_CHANNELS_CONFIG,
  filterEnabledPracticeDiscovery,
  mergeChannelsConfig,
  type ClarionPracticeModule,
} from "@peebee/shared";

test("Clarion Practice catalogue covers every celebration occasion (public + private) and all modules", () => {
  for (const occasion of CELEBRATION_OCCASION_KEYS) {
    const publicItem = CLARION_PRACTICE_CATALOGUE.find(
      (i) => i.module === "celebrations" && i.subtype === occasion && i.visibility === "public",
    );
    const privateItem = CLARION_PRACTICE_CATALOGUE.find(
      (i) => i.module === "celebrations" && i.subtype === occasion && i.visibility === "private",
    );
    assert.ok(publicItem, `Missing public celebration example for occasion: ${occasion}`);
    assert.ok(privateItem, `Missing private celebration example for occasion: ${occasion}`);
  }

  // User-requested specific scenarios:
  assert.ok(CLARION_PRACTICE_CATALOGUE.some((i) => i.id === "birthday-private"), "Missing birthday party invite");
  assert.ok(CLARION_PRACTICE_CATALOGUE.some((i) => i.id === "birthday-gifts"), "Missing birthday accepting gifts");
  assert.ok(CLARION_PRACTICE_CATALOGUE.some((i) => i.id === "birthday-campaign"), "Missing birthday with attached campaign");
  assert.ok(CLARION_PRACTICE_CATALOGUE.some((i) => i.id === "wedding-ceremony-plan"), "Missing wedding ceremony project plan");
  assert.ok(CLARION_PRACTICE_CATALOGUE.some((i) => i.id === "family-medical-private"), "Missing private fundraising campaign");

  const modules: ClarionPracticeModule[] = ["celebrations", "campaigns", "projects", "petitions", "groups", "circles"];
  for (const mod of modules) {
    const items = CLARION_PRACTICE_CATALOGUE.filter((i) => i.module === mod);
    assert.ok(items.length >= 2, `Module ${mod} must have at least 2 examples (found ${items.length})`);
    for (const item of items) {
      assert.equal(item.isDemo, true);
      assert.equal(item.classification, "practice_example");
      assert.ok(item.practiceHref.includes("practice=ui"), `${item.id} must link directly into Practice Mode`);
      assert.ok(item.practiceHref.includes("open="), `${item.id} must deep-link to its detail page`);
    }
  }
});

test("Private examples expose only generic teasers in live discovery", () => {
  const publicList = filterEnabledPracticeDiscovery({ enabled: true, disabledIds: [] });
  const privateItems = publicList.filter((i) => i.visibility === "private");
  assert.ok(privateItems.length >= 10, "Expected private celebrations, private campaign, wedding plan, and private circles");
  for (const item of privateItems) {
    assert.equal(item.isDemo, true);
    assert.equal(item.classification, "practice_example");
    // Private circles must never expose member rosters or balances in live discovery.
    if (item.module === "circles") {
      assert.ok(!item.summary.includes("UGX 120,000") && !item.summary.includes("UGX 200,000"));
      assert.ok(item.area.toLowerCase().includes("private"));
    }
    // Private celebrations and private campaigns must never expose specific venue addresses.
    if (item.module === "celebrations" || item.module === "campaigns") {
      assert.ok(item.area.toLowerCase().includes("verification"));
    }
  }
});

test("Admin can independently disable live Practice discovery or individual examples without altering live module flags", () => {
  assert.equal(DEFAULT_CHANNELS_CONFIG.practiceDiscovery.enabled, true);
  assert.deepEqual(DEFAULT_CHANNELS_CONFIG.practiceDiscovery.disabledExamples, []);

  // Disabling a single example removes only that example.
  const partial = mergeChannelsConfig(DEFAULT_CHANNELS_CONFIG, {
    practiceDiscovery: { enabled: true, disabledExamples: ["birthday-private", "katabi"] },
  });
  const filtered = filterEnabledPracticeDiscovery({
    enabled: partial.practiceDiscovery.enabled,
    disabledIds: partial.practiceDiscovery.disabledExamples,
  });
  assert.equal(filtered.some((i) => i.id === "birthday-private"), false);
  assert.equal(filtered.some((i) => i.id === "katabi"), false);
  assert.equal(filtered.some((i) => i.id === "birthday-public"), true);
  assert.equal(filtered.some((i) => i.id === "kitoro"), true);
  // Live module switches remain untouched (still safe default false).
  assert.equal(partial.celebrations.enabled, false);
  assert.equal(partial.causes.enabled, false);

  // Turning off the master switch hides all live discovery examples.
  const off = mergeChannelsConfig(DEFAULT_CHANNELS_CONFIG, {
    practiceDiscovery: { enabled: false, disabledExamples: [] },
  });
  assert.deepEqual(
    filterEnabledPracticeDiscovery({
      enabled: off.practiceDiscovery.enabled,
      disabledIds: off.practiceDiscovery.disabledExamples,
    }),
    [],
  );
});

test("HTTP /public/clarion/practice-discovery enforces server-side classification, admin toggles, and live isolation", async () => {
  const { setup } = await import("./test-harness.js");
  const t = await setup();
  const admin = await t.mkUser("admin-pd", "admin");
  const customer = await t.mkUser("viewer-pd");

  const initial = await t.call("/public/clarion/practice-discovery");
  assert.equal(initial.status, 200);
  assert.equal(initial.json.enabled, true);
  assert.equal(initial.json.isDemo, true);
  assert.equal(initial.json.classification, "practice_example");
  assert.ok(initial.json.examples.length >= 25);

  // Module filter works server-side.
  const celebs = await t.call("/public/clarion/practice-discovery?module=celebrations");
  assert.equal(celebs.status, 200);
  assert.ok(celebs.json.examples.every((e: { module: string; isDemo: boolean }) => e.module === "celebrations" && e.isDemo === true));
  assert.equal(celebs.json.examples.length, 18);

  // Live public causes remain completely isolated (503 while disabled by default; 0 causes even when enabled).
  const liveCausesOff = await t.call("/public/causes");
  assert.equal(liveCausesOff.status, 503);
  await t.call("/admin/channels/config", { method: "PUT", token: admin, body: { enabled: true, causes: { enabled: true } } });
  const liveCausesOn = await t.call("/public/causes");
  assert.equal(liveCausesOn.status, 200);
  assert.deepEqual(liveCausesOn.json.causes, []);

  // Customer cannot change practiceDiscovery config.
  const forbidden = await t.call("/admin/channels/config", {
    method: "PUT",
    token: customer,
    body: { practiceDiscovery: { enabled: false, disabledExamples: [] } },
  });
  assert.equal(forbidden.status, 403);

  // Admin can disable an individual example and it is logged & immediately hidden.
  const updated = await t.call("/admin/channels/config", {
    method: "PUT",
    token: admin,
    body: { practiceDiscovery: { enabled: true, disabledExamples: ["birthday-private", "family-medical-private"] } },
  });
  assert.equal(updated.status, 200);
  const afterOne = await t.call("/public/clarion/practice-discovery");
  assert.equal(afterOne.json.examples.some((e: { id: string }) => e.id === "birthday-private"), false);
  assert.equal(afterOne.json.examples.some((e: { id: string }) => e.id === "family-medical-private"), false);
  assert.equal(afterOne.json.examples.some((e: { id: string }) => e.id === "birthday-public"), true);

  // Admin can turn off the entire live Practice discovery collection.
  const turnedOff = await t.call("/admin/channels/config", {
    method: "PUT",
    token: admin,
    body: { practiceDiscovery: { enabled: false, disabledExamples: [] } },
  });
  assert.equal(turnedOff.status, 200);
  const afterOff = await t.call("/public/clarion/practice-discovery");
  assert.equal(afterOff.json.enabled, false);
  assert.deepEqual(afterOff.json.examples, []);
});
