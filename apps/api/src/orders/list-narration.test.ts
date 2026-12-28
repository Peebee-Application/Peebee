import assert from "node:assert/strict";
import test from "node:test";
import { buildLugandaListNarration, listAudioTextHash } from "./list-narration.js";
import { numberToLuganda } from "../speech/luganda-numbers.js";
import { translateListToLuganda } from "../speech/gemini.js";

type Call = { model: string; prompt: string };

/** A pretend Google: answers list requests (JSON array) and single-phrase requests. */
function fakeGoogle(opts: { listAnswer?: (n: number) => string } = {}) {
  const calls: Call[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const prompt: string = body.contents[0].parts[0].text;
    calls.push({ model: String(url).split("/models/")[1]?.split(":")[0] ?? "", prompt });
    const isList = body.generationConfig?.responseMimeType === "application/json";
    let text: string;
    if (isList) {
      const phrases = JSON.parse(prompt.slice(prompt.indexOf("["))) as string[];
      text = opts.listAnswer ? opts.listAnswer(phrases.length) : JSON.stringify(phrases.map((p) => `LUG(${p})`));
    } else {
      text = `LUG(${prompt.split("\n\n").pop()})`;
    }
    return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = real) };
}

const items = [
  { name: "tomatoes", quantity: 1, unit_price: 2000 },
  { name: "rice", quantity: 2, unit_price: 5000 },
  { name: "milk", quantity: 1, unit_price: null },
];

test("whole list: one request for the lot, item by item: one per item", async () => {
  process.env.GEMINI_API_KEY = "test-key-padding-padding-padding";
  const g = fakeGoogle();
  try {
    const whole = await buildLugandaListNarration(items, "whole_list");
    assert.equal(g.calls.length, 1, "the whole list in a single request");
    const perItem = await buildLugandaListNarration(items, "per_item");
    assert.equal(g.calls.length, 1 + 3, "three more, one per item");
    assert.equal(whole, perItem, "same narration either way");
    assert.match(whole, /LUG\(tomatoes\)/);
    assert.match(whole, /2 LUG\(rice\)/);
    assert.doesNotMatch(whole, /Omugatte gwonna/, "one price is missing");
  } finally {
    g.restore();
  }
});

test("per item is the default", async () => {
  process.env.GEMINI_API_KEY = "test-key-padding-padding-padding";
  const g = fakeGoogle();
  try {
    await buildLugandaListNarration(items);
    assert.equal(g.calls.length, 3);
  } finally {
    g.restore();
  }
});

test("whole list falls back to item by item if Google's answer doesn't line up", async () => {
  process.env.GEMINI_API_KEY = "test-key-padding-padding-padding";
  for (const bad of [(n: number) => JSON.stringify(Array(n - 1).fill("x")), () => "not json at all", () => JSON.stringify(["a", "", "c"])]) {
    const g = fakeGoogle({ listAnswer: bad });
    try {
      const out = await buildLugandaListNarration(items, "whole_list");
      assert.equal(g.calls.length, 1 + 3, "one failed list request, then each item");
      assert.match(out, /LUG\(tomatoes\)/);
    } finally {
      g.restore();
    }
  }
});

test("a one-item list doesn't need the list request", async () => {
  process.env.GEMINI_API_KEY = "test-key-padding-padding-padding";
  const g = fakeGoogle();
  try {
    await buildLugandaListNarration([items[0]], "whole_list");
    assert.equal(g.calls.length, 1);
    assert.ok(!g.calls[0].prompt.includes("JSON array"));
  } finally {
    g.restore();
  }
});

test("list translation accepts a fenced JSON answer and rejects wrong-length ones", async () => {
  process.env.GEMINI_API_KEY = "test-key-padding-padding-padding";
  const fenced = fakeGoogle({ listAnswer: () => '```json\n["a","b"]\n```' });
  try {
    assert.deepEqual(await translateListToLuganda(["x", "y"]), ["a", "b"]);
    await assert.rejects(() => translateListToLuganda(["x", "y", "z"]), /did not return 3/);
  } finally {
    fenced.restore();
  }
});

test("decimal quantities and units are deterministic and incomplete prices do not imply a total", async () => {
  process.env.GEMINI_API_KEY = "test-key-padding-padding-padding";
  const g = fakeGoogle();
  try {
    const measured = [
      { id: "a", name: "rice", quantity: 1, quantity_decimal: 0.5, unit_label: "kg", unit_price: 4000 },
      { id: "b", name: "flour", quantity: 2, quantity_decimal: 1.5, unit_label: "kg", unit_price: 5001 },
    ];
    const out = await buildLugandaListNarration(measured, "whole_list");
    assert.match(out, /0\.5 kg LUG\(rice\)/);
    assert.match(out, /1\.5 kg LUG\(flour\)/);
    assert.ok(out.includes(`Ssiringi ${numberToLuganda(2000)} awamu`));
    assert.ok(out.includes(`Ssiringi ${numberToLuganda(7502)} awamu`));
    assert.ok(out.includes(`Omugatte gwonna: Ssiringi ${numberToLuganda(9502)}`));
    assert.ok(!g.calls[0].prompt.includes("0.5 kg"));
    assert.doesNotMatch(await buildLugandaListNarration(measured, "whole_list", true), /Omugatte gwonna/, "market budget and fees are separate from guide prices");
    assert.doesNotMatch(await buildLugandaListNarration([...measured, { name: "beans", quantity: 1, unit_price: null }]), /Omugatte gwonna/);
    const invalid = await buildLugandaListNarration([{ name: "rice", quantity: 2, quantity_decimal: 0, unit_price: 4000 }]);
    assert.doesNotMatch(invalid, /2 LUG|Ssiringi|Omugatte gwonna/);
    const large = await buildLugandaListNarration([{ name: "rice", quantity: 2, unit_price: 1_000_000 }, { name: "bag", quantity: 1, unit_price: 0 }]);
    assert.match(large, /Ssiringi 1000000 buli emu/);
    assert.match(large, /Ssiringi 2000000 awamu/);
    assert.match(large, /Ssiringi 0\./);
    assert.doesNotMatch(large, /undefined/);
  } finally {
    g.restore();
  }
});

test("list-audio cache is versioned and changes with measured quantity, unit and context", () => {
  const item = { id: "a", name: "rice", quantity: 1, quantity_decimal: 0.5, unit_label: "kg", unit_price: 4000, catalog_variant_id: "v1", note: "fresh" };
  const original = listAudioTextHash([item], "voice", "per_item", false);
  assert.equal(original, listAudioTextHash([{ ...item }], "voice", "per_item", false));
  for (const patch of [{ quantity_decimal: 0.75 }, { unit_label: "bag" }, { unit_price: 4500 }, { catalog_variant_id: "v2" }, { note: "dry" }]) {
    assert.notEqual(original, listAudioTextHash([{ ...item, ...patch }], "voice", "per_item", false));
  }
  assert.notEqual(original, listAudioTextHash([item], "voice", "whole_list", false));
  assert.notEqual(original, listAudioTextHash([item], "other", "per_item", false));
  assert.notEqual(original, listAudioTextHash([item], "voice", "per_item", true));
});
