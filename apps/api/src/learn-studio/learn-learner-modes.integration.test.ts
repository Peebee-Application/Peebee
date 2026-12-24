import test from "node:test";
import assert from "node:assert/strict";
import { addAdmin, addUser, app, freshDatabase } from "../test-support/db.js";
import { setLearnAiTestOverrides } from "./ai/index.js";
import { buildFallbackCourse } from "./ai/curriculum-fallback.js";
import { invalidateSettingsCache } from "../lib/settings.js";

test("Quick Learn is concise and Deep Learn preview uses learner intake, has bounded allowance, and never grants paid status", async (t) => {
  const database = await freshDatabase();
  invalidateSettingsCache();
  const learner = await addUser(database, "modes_learner");
  const admin = await addAdmin(database, "modes_admin");
  await admin.setOptions({ learn_studio_deep_trial_per_day: 1 });
  await admin.call("/admin/learn-settings", "PATCH", { requireCompleteNarration: false });
  const envelopes: any[] = [];
  setLearnAiTestOverrides({ text: async (prompt) => {
    const envelope = JSON.parse(prompt);
    envelopes.push(envelope);
    return buildFallbackCourse(envelope);
  } });
  t.after(() => setLearnAiTestOverrides(null));
  const generate = async (body: object) => app.request("/v1/learn/courses/generate", {
    method: "POST", headers: { Authorization: `Bearer ${learner}`, "Content-Type": "application/json" },
    body: JSON.stringify({ topic: "Small business bookkeeping", includeImages: false, includeAudio: false, ...body }),
  });
  const quick = await generate({ learnerMode: "quick", depth: "deep", audience: "University", learningGoal: "ignored" });
  assert.equal(quick.status, 201);
  const quickData = (await quick.json()) as any;
  assert.equal(quickData.course.moduleLength, "short");
  assert.equal(envelopes[0].learnerMode, "quick");
  assert.equal(envelopes[0].learningGoal, "");
  const deep = await generate({ learnerMode: "deep_trial", priorKnowledge: "I know basic arithmetic", curriculum: "General business skills", studyTime: "30 minutes daily", learningGoal: "Build a cash book" });
  assert.equal(deep.status, 201);
  const deepData = (await deep.json()) as any;
  assert.equal(deepData.course.originMode, "explorer");
  assert.equal(deepData.course.visibility, "private");
  assert.equal(deepData.course.priceAmount, 0);
  assert.equal(envelopes[1].learnerMode, "deep_trial");
  assert.equal(envelopes[1].priorKnowledge, "I know basic arithmetic");
  assert.equal(envelopes[1].curriculum, "General business skills");
  assert.equal(envelopes[1].studyTime, "30 minutes daily");
  const denied = await generate({ learnerMode: "deep_trial" });
  assert.equal(denied.status, 429);
  const legacy = await generate({depth:"deep"});
  assert.equal(legacy.status,201);
  assert.equal((await legacy.json() as any).course.moduleLength,"short","legacy calls cannot bypass tier selection");
  assert.equal((await database.execute("SELECT * FROM learn_transactions")).rows.length, 0);
});
