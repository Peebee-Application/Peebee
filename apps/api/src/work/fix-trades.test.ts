import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_FIX_TRADES, isFixQuoteJob, parseFixTrades } from "@peebee/shared";

test("fix trades: defaults cover the six trades with 2 questions each", () => {
  assert.deepEqual(DEFAULT_FIX_TRADES.map((t) => t.id), ["plumbing", "electrical", "mechanic", "carpentry", "painting", "appliances"]);
  assert.ok(DEFAULT_FIX_TRADES.every((t) => t.questions.length >= 2 && t.questions.length <= 3));
  assert.equal(DEFAULT_FIX_TRADES[0]?.popular, true);
  assert.equal(parseFixTrades(undefined)[0]?.id, "plumbing");
  assert.equal(parseFixTrades("nope")[0]?.id, "plumbing");
  const custom = parseFixTrades([{
    id: "glazing", name: "Glazing", serviceId: "wsv_fix_glazing", popular: false,
    photoPrompt: "Photo", voicePrompt: "Voice",
    questions: [
      { id: "q1", prompt: "What broke?", chips: [{ id: "pane", label: "Pane" }, { id: "frame", label: "Frame" }] },
      { id: "q2", prompt: "Where?", chips: [{ id: "in", label: "Inside" }, { id: "out", label: "Outside" }] },
    ],
  }]);
  assert.equal(custom.length, 1);
  assert.equal(custom[0]?.id, "glazing");
});

test("fix trades: only an unpaid customer-picks quote is the new flow", () => {
  assert.equal(isFixQuoteJob({ service_type: "fix", matching_mode: "customer_picks", pricing_mode: "quote", callout_fee_ugx: 0, held_ugx: 0 }), true);
  assert.equal(isFixQuoteJob({ service_type: "fix", matching_mode: "customer_picks", pricing_mode: "quote", callout_fee_ugx: 20000, held_ugx: 20000 }), false);
  assert.equal(isFixQuoteJob({ service_type: "clean", matching_mode: "customer_picks", pricing_mode: "quote", callout_fee_ugx: 0, held_ugx: 0 }), false);
});
