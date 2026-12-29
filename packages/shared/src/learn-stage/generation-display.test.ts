import test from "node:test";
import assert from "node:assert/strict";
import type { LearnStudioJobStatus } from "../ai/providers.js";
import { generationDisplay } from "./generation-display.js";

const job = (patch: Partial<LearnStudioJobStatus>): LearnStudioJobStatus => ({ id: "example-job", courseId: "example-course", stage: "outline", progressPct: 25, status: "running", stageLog: [], errorMessage: null, providers: {}, courseStatus: "generating", updatedAt: "2026-12-28T00:00:00Z", ...patch } as LearnStudioJobStatus);

test("queued and running generation keep their recorded stage and bounded progress", () => {
  assert.deepEqual(generationDisplay("generating", job({ status: "queued", progressPct: -1 })), { title: "Queued", detail: "Waiting for generation to start", percent: 0 });
  assert.equal(generationDisplay("generating", job({ progressPct: 140, stageLog: [{ stage: "outline", label: "Preparing lessons", at: "2026-12-28T00:00:00Z" }] })).percent, 100);
  assert.equal(generationDisplay("generating", job({ progressPct: NaN })).percent, 0);
});

test("completed generation does not represent available playback while the library is updating", () => {
  const display = generationDisplay("generating", job({ status: "completed", progressPct: 100 }));
  assert.equal(display.title, "Generation finished");
  assert.match(display.detail, /does not confirm playback/);
  assert.equal(display.percent, 100);
});

test("narration not available and needs-attention remain independently visible", () => {
  const narration = { canOpenCourse: false, phase: "preparing_narration" } as LearnStudioJobStatus["narration"];
  assert.equal(generationDisplay("generating", job({ status: "completed", narration })).title, "Preparing course for study");
  assert.match(generationDisplay("generating", job({ status: "completed", narration })).detail, /Playback is not yet available/);
  assert.equal(generationDisplay("generating", job({ status: "completed", narration: { ...narration!, phase: "needs_attention" } })).title, "Narration needs attention");
});

test("cancelled and failed states are visibly distinct", () => {
  assert.equal(generationDisplay("failed", job({ cancelled: true, status: "failed" })).title, "Generation cancelled");
  assert.equal(generationDisplay("failed", job({ status: "failed", errorMessage: "Please retry" })).detail, "Please retry");
  assert.equal(generationDisplay("generating", job({ interrupted: true })).title, "Needs attention");
});
