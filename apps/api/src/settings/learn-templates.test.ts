import assert from "node:assert/strict";
import test from "node:test";
import {
  learnTemplatesConfigSchema,
  resolveEffectiveSelectableTemplates,
  resolveLearnTemplatesConfig,
} from "./learn-templates.js";

test("learnTemplatesConfigSchema validates known IDs and rejects unknown template IDs", () => {
  const valid = learnTemplatesConfigSchema.safeParse({
    overrides: {
      interactive_timeline: { releaseStatus: "released", aiSelectable: true, pinnedVersion: "1.0.0" },
    },
  });
  assert.equal(valid.success, true);

  const invalid = learnTemplatesConfigSchema.safeParse({
    overrides: {
      invented_ai_template: { releaseStatus: "released", aiSelectable: true },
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
      interactive_timeline: { releaseStatus: "released", aiSelectable: true },
      explorer_map: { releaseStatus: "disabled", aiSelectable: false },
    },
  });
  assert.ok(overridden.some((t) => t.templateId === "interactive_timeline"));
  assert.ok(!overridden.some((t) => t.templateId === "explorer_map"));
});
