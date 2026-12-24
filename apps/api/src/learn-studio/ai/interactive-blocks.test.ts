import test from "node:test";
import assert from "node:assert/strict";
import { safeGeneratedChart } from "./text-provider.js";
test("only finite, bounded chart data with an actual supplied source or illustrative label is accepted", () => {
  const base = { type: "bar", title: "A calculation", unit: "cm", accessibleSummary: "Two lengths compared", series: [{ label: "a", value: 10 }, { label: "b", value: 20 }] };
  assert.equal(safeGeneratedChart({ ...base, isIllustrative: false, source: "https://fabricated.test" }, []), undefined);
  assert.equal(safeGeneratedChart({ ...base, isIllustrative: true, series: [{label: "a", value: Infinity}, {label: "b", value: 1}] }, []), undefined);
  assert.match(safeGeneratedChart({ ...base, isIllustrative: true }, [])!.source!, /Illustrative/);
  assert.equal(safeGeneratedChart({ ...base, isIllustrative: false, source: "https://source.test" }, ["https://source.test"])?.source, "https://source.test");
  assert.equal(safeGeneratedChart({ ...base, type: "pie", isIllustrative: true, series: [{label: "a", value: -1}, {label: "b", value: 2}] }, []), undefined);
});
