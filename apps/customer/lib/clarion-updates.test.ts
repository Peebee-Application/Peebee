import "./fundraiser-count.test";
import test from "node:test";
import assert from "node:assert/strict";
import { clarionMilestoneCards, clarionReactionsFor, normalizeClarionMilestones } from "@peebee/shared";
import { practiceUpdatesFor } from "../components/clarion/clarion-updates-practice";

test("clarion milestones: percentages and whole amounts read as achievement cards", () => {
  const m = normalizeClarionMilestones({ mode: "both", percents: [50, 25, 50, 0, 120], amounts: [500_000, 9_000_000] }, 1_500_000)!;
  assert.deepEqual(m, { mode: "both", percents: [25, 50], amounts: [500_000] });
  const cards = clarionMilestoneCards(m, 760_000, 1_500_000);
  assert.deepEqual(cards.map(c => [c.label, c.reached]), [["25% Goal Reached", true], ["UGX 500,000 Raised", true], ["50% Goal Reached", true]]);
  assert.equal(cards[2]!.detail, "UGX 750,000 raised");
  const people = clarionMilestoneCards({ mode: "percent", percents: [50], amounts: [] }, 80, 150, { kind: "count", noun: "Signatures", verb: "Reached" });
  assert.equal(people[0]!.label, "75 Signatures Reached");
  assert.equal(people[0]!.detail, "50% of 150 signatures");
  assert.equal(normalizeClarionMilestones({ mode: "amount", percents: [50], amounts: [] }), null, "nothing left after cleaning");
});

test("clarion reactions: the core set plus emoji that match the call", () => {
  assert.deepEqual(clarionReactionsFor("Environment", "Clean up Kigungu beach").slice(-3), ["🌿", "🌊", "🐢"]);
  assert.deepEqual(clarionReactionsFor("Education", "A library for Kitoro").slice(-3), ["📚", "🎓", "✨"]);
  assert.deepEqual(clarionReactionsFor("Health", "Mosquito nets").slice(0, 6), ["👍", "❤️", "😂", "🫰", "✌️", "😢"]);
});

test("clarion practice updates are tailored to the call type", () => {
  const campaign = practiceUpdatesFor({ id: "c", kind: "campaigns", title: "Clean up Kigungu beach", tag: "Environment", update: "Saturday at 7", image: "/a.webp", updateImage: "/b.webp", raised: 800_000, goal: 1_500_000 });
  assert.equal(campaign.updates[0]!.kind, "milestone");
  assert.equal(campaign.updates[0]!.milestoneLabel, "50% Goal Reached");
  const gallery = campaign.updates.find(u => u.kind === "gallery")!;
  assert.ok(gallery.media.length >= 2 && gallery.media.some(m => m.mediaType === "video") && gallery.media.every(m => !!m.caption));
  assert.ok(campaign.updates.some(u => u.kind === "media" && u.mediaType === "video"));
  const petition = practiceUpdatesFor({ id: "p", kind: "petitions", title: "Open the library on Saturdays", tag: "Education", update: "Signatures go to the Town Clerk", supporters: 80, target: 150 });
  assert.deepEqual(petition.updates.map(u => u.kind), ["milestone", "announcement", "meeting"]);
  assert.equal(petition.updates[0]!.milestoneLabel, "75 Signatures Reached");
  assert.ok(!petition.updates.some(u => u.kind === "gallery" || u.kind === "media"));
});

test("featured Practice stories use only the listing's own media and do not label photos as video", () => {
  for (const [id, kind] of [["cleanup", "campaigns"], ["outreach", "projects"]] as const) {
    const covers = ["/clarion/example-cover.webp", "/clarion/example-update.webp"];
    const { updates } = practiceUpdatesFor({ id, kind, title: "Fictional example", update: "Team progress", image: covers[0], updateImage: covers[1] });
    const gallery = updates.find(item => item.kind === "gallery")!;
    assert.deepEqual(gallery.media.map(x => x.url), covers);
    assert.ok(gallery.media.every(x => x.mediaType === "image" && x.caption));
    assert.ok(updates.some(x => x.kind === "announcement"));
    assert.ok(!updates.some(x => x.mediaType === "video"));
  }
});

import "./project-forecast-presentation.test";
import "./project-resource-presentation.test";
import "./group-membership-disclosure.test";
