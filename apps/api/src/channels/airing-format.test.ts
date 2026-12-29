import test from "node:test";
import assert from "node:assert/strict";
import { airingContentLabel } from "@peebee/shared/creator-studio/airing-format";

test("planned airing duration is content, not elapsed time or viewing",()=>{
  assert.equal(airingContentLabel({durationSeconds:150,loops:3,scheduledContentSeconds:450}),"Programme 2m 30s · 3 plays · Scheduled content 7m 30s");
  assert.equal(airingContentLabel({durationSeconds:1800,loops:3}),"Programme 30m · 3 plays · Scheduled content 1h 30m");
  assert.equal(airingContentLabel({durationSeconds:60,loops:1}),"Scheduled content 1m");
  assert.equal(airingContentLabel({durationSeconds:0,loops:1}),null);
});
