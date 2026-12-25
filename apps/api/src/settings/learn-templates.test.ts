import assert from "node:assert/strict";
import test from "node:test";
import {
  learnTemplatesConfigSchema,
  resolveEffectiveSelectableTemplates,
  resolveLearnTemplatesConfig,
} from "./learn-templates.js";

const ALL_GATES = {
  schemaValidated: true,
  visualChecked: true,
  a11yChecked: true,
  educatorReviewed: true,
};

test("learnTemplatesConfigSchema rejects promoting a beta template without all 4 release gates", () => {
  const missingGates = learnTemplatesConfigSchema.safeParse({
    overrides: {
      interactive_timeline: { releaseStatus: "released", aiSelectable: true },
    },
  });
  assert.equal(missingGates.success, false);

  const partialGates = learnTemplatesConfigSchema.safeParse({
    overrides: {
      interactive_timeline: {
        releaseStatus: "released",
        aiSelectable: true,
        releaseGates: { ...ALL_GATES, educatorReviewed: false },
      },
    },
  });
  assert.equal(partialGates.success, false);

  const completeGates = learnTemplatesConfigSchema.safeParse({
    overrides: {
      interactive_timeline: {
        releaseStatus: "released",
        aiSelectable: true,
        pinnedVersion: "1.0.0",
        releaseGates: ALL_GATES,
      },
    },
  });
  assert.equal(completeGates.success, true);

  const invalid = learnTemplatesConfigSchema.safeParse({
    overrides: {
      invented_ai_template: { releaseStatus: "released", aiSelectable: true, releaseGates: ALL_GATES },
    },
  });
  assert.equal(invalid.success, false);
});

test("safety rail forces aiSelectable=false when releaseStatus is beta or disabled", () => {
  const parsed = resolveLearnTemplatesConfig({
    overrides: {
      interactive_timeline: { releaseStatus: "beta", aiSelectable: true },
      explorer_map: { releaseStatus: "disabled", aiSelectable: true },
    },
  });
  assert.equal(parsed.overrides.interactive_timeline?.aiSelectable, false);
  assert.equal(parsed.overrides.explorer_map?.aiSelectable, false);
});

test("resolveEffectiveSelectableTemplates applies Admin approvals and rollbacks live", () => {
  const baseline = resolveEffectiveSelectableTemplates({ overrides: {} });
  assert.ok(baseline.some((t) => t.templateId === "explorer_map"));
  assert.ok(!baseline.some((t) => t.templateId === "interactive_timeline"));

  const overridden = resolveEffectiveSelectableTemplates({
    overrides: {
      interactive_timeline: { releaseStatus: "released", aiSelectable: true, releaseGates: ALL_GATES },
      explorer_map: { releaseStatus: "disabled", aiSelectable: false },
    },
  });
  assert.ok(overridden.some((t) => t.templateId === "interactive_timeline"));
  assert.ok(!overridden.some((t) => t.templateId === "explorer_map"));
});
