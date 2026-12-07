import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_FIX_TRADES,
  DEFAULT_HIRE_CATEGORY_GUIDES,
  DEFAULT_TRADE_BLUEPRINTS,
  computeFixReadinessScore,
  guideForTalentCategory,
  isFixQuoteJob,
  parseFixTrades,
  parseHireRoleGuides,
  parseQuoteBreakdown,
  sumQuoteItems,
  ugandaVehicleCatalogFor,
} from "@peebee/shared";

test("fix trades: defaults cover the 9 Ugandan trades with market price guides and 2–6 questions", () => {
  assert.deepEqual(
    DEFAULT_FIX_TRADES.map((t) => t.id),
    ["plumbing", "electrical", "mechanic", "solar-power", "ac-cooling", "appliances", "carpentry", "welding", "painting"],
  );
  assert.ok(DEFAULT_FIX_TRADES.every((t) => t.questions.length >= 2 && t.questions.length <= 6));
  assert.ok(DEFAULT_FIX_TRADES.every((t) => (t.guideMinUgx ?? 0) > 0 && (t.guideAvgUgx ?? 0) >= (t.guideMinUgx ?? 0)));
  assert.equal(DEFAULT_FIX_TRADES[0]?.popular, true);
  assert.equal(parseFixTrades(undefined)[0]?.id, "plumbing");
  assert.equal(parseFixTrades("nope")[0]?.id, "plumbing");
  const custom = parseFixTrades([{
    id: "glazing", name: "Glazing", serviceId: "wsv_fix_glazing", popular: false,
    photoPrompt: "Photo", voicePrompt: "Voice", guideMinUgx: 30000, guideAvgUgx: 50000, guideMaxUgx: 90000,
    questions: [
      { id: "q1", prompt: "What broke?", chips: [{ id: "pane", label: "Pane" }, { id: "frame", label: "Frame" }] },
      { id: "q2", prompt: "Where?", chips: [{ id: "in", label: "Inside" }, { id: "out", label: "Outside" }] },
    ],
  }]);
  assert.equal(custom.length, 1);
  assert.equal(custom[0]?.id, "glazing");
  assert.equal(custom[0]?.guideAvgUgx, 50000);
});

test("fix trades: unpaid, callout-guaranteed, or express-bonus Fix quotes use the Fix quote flow while legacy callout bookings do not", () => {
  assert.equal(isFixQuoteJob({ service_type: "fix", matching_mode: "customer_picks", pricing_mode: "quote", callout_fee_ugx: 0, held_ugx: 0 }), true);
  assert.equal(isFixQuoteJob({ service_type: "fix", matching_mode: "customer_picks", pricing_mode: "quote", callout_fee_ugx: 20000, held_ugx: 20000 }), false);
  assert.equal(isFixQuoteJob({ service_type: "fix", matching_mode: "customer_picks", pricing_mode: "quote", callout_fee_ugx: 20000, held_ugx: 20000, callout_guaranteed: 1 }), true);
  assert.equal(isFixQuoteJob({ service_type: "fix", matching_mode: "customer_picks", pricing_mode: "quote", callout_fee_ugx: 0, held_ugx: 10000, urgent_bonus_ugx: 10000 }), true);
  assert.equal(isFixQuoteJob({ service_type: "clean", matching_mode: "customer_picks", pricing_mode: "quote", callout_fee_ugx: 0, held_ugx: 0 }), false);
});

test("work blueprints: Mobile Mechanic splits roadside vs planned subservices, vehicles, itemised quotes & Hire guides", () => {
  const mech = DEFAULT_TRADE_BLUEPRINTS.mechanic!;
  assert.ok(mech.subservices.some((s) => s.group === "roadside" && s.id === "dead-battery"));
  assert.ok(mech.subservices.some((s) => s.group === "planned" && s.id === "oil-service"));
  assert.ok(ugandaVehicleCatalogFor("saloon").some((m) => m.make === "Toyota" && m.models.includes("Premio")));
  assert.ok(ugandaVehicleCatalogFor("boda").some((m) => m.make === "Bajaj" && m.models.includes("Boxer BM100")));

  const qb = parseQuoteBreakdown({
    items: [
      { label: "Brake pad fitting", kind: "labour", qty: 1, unitUgx: 35000 },
      { label: "Front ceramic brake pads", kind: "parts", qty: 1, unitUgx: 95000 },
    ],
    includes: ["Road test", "Brake fluid top-up"],
    warrantyDays: 30,
  });
  assert.ok(qb);
  assert.equal(sumQuoteItems(qb.items), 130000);

  const guides = parseHireRoleGuides({ "building-trades": { dailyMinUgx: 40000, dailyAvgUgx: 55000, dailyMaxUgx: 80000, monthlyAvgUgx: 1200000 } });
  assert.equal(guideForTalentCategory("thr_building-trades__plumber", guides)?.dailyAvgUgx, 55000);
  assert.equal(guideForTalentCategory("tcat_cleaning", DEFAULT_HIRE_CATEGORY_GUIDES)?.dailyAvgUgx, 25000);

  const ready = computeFixReadinessScore({
    hasSubservice: true, answersCount: 2, needsVehicle: true, hasVehicle: true, hasPhoto: true, hasVoice: false, noteLength: 25, hasPin: true,
  });
  assert.equal(ready.tier, "Quote-Ready");
  assert.ok(ready.score >= 85);
});
