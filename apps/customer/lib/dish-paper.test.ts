import assert from "node:assert/strict";
import test from "node:test";
import type { MenuItemOption } from "@peebee/shared";
import { findSizeOption, fitPaper, menuColumns, pillSummary, placeMenu, rubberBand, springSettled, springStep, PAPER_PULLUP_PAD, PAPER_OVERSHOOT, pullUpRange, splitPull, followPull, PAPER_MIN_PHOTO, PAPER_PEEK, PAPER_QTY_GAP, type PaperSpring } from "./dish-paper";

test("the paper follows the finger first, then resists and never passes the maximum", () => {
  assert.equal(rubberBand(0, 300), 0);
  assert.equal(rubberBand(100, 300), 100);
  const far = rubberBand(2000, 300);
  assert.ok(far < 300 && far > 250);
  assert.ok(rubberBand(400, 300) < 400);
  assert.ok(rubberBand(400, 300) > rubberBand(300, 300));
});

test("pulling down never moves the paper below rest", () => {
  assert.equal(rubberBand(-500, 300), 0);
  assert.equal(rubberBand(-10, 300), 0);
  assert.equal(rubberBand(50, 0), 0);
});

test("the spring brings a lifted paper back to rest", () => {
  let state: PaperSpring = { lift: 240, velocity: 0 };
  let frames = 0;
  while (!springSettled(state) && frames < 600) { state = springStep(state, 1 / 60); frames++; }
  assert.ok(springSettled(state));
  assert.ok(frames < 120, `settled in ${frames} frames`);
});

test("a fast flick still settles", () => {
  let state: PaperSpring = { lift: 120, velocity: 2400 };
  let frames = 0;
  while (!springSettled(state) && frames < 600) { state = springStep(state, 1 / 60); frames++; }
  assert.ok(springSettled(state));
});

const option = (name: string, choices: number, multi = 0): MenuItemOption => ({
  id: name, menu_item_id: "m", name, required: 1, multi_select: multi, sort_order: 0,
  choices: Array.from({ length: choices }, (_, i) => ({ id: `${name}-${i}`, name: `c${i}`, price_delta: i * 1000, sort_order: i })),
});

test("only a single-choice two-way Size or Portion option becomes the switch", () => {
  assert.equal(findSizeOption([option("Extras", 2, 1), option("Size", 2)])?.name, "Size");
  assert.equal(findSizeOption([option("Portion size", 2)])?.name, "Portion size");
  assert.equal(findSizeOption([option("Size", 3)]), null);
  assert.equal(findSizeOption([option("Size", 2, 1)]), null);
  assert.equal(findSizeOption([option("Sauce", 2)]), null);
  assert.equal(findSizeOption([]), null);
});

test("the paper is sized so Quantity ends above the nav bar with a small gap and a sliver of details", () => {
  const fit = fitPaper({ navTop: 748, stageTop: 74, quantityBottom: 340, stageWidth: 350 });
  assert.equal(fit.fits, true);
  // Quantity bottom = paper top + 340; the details' dashed rule sits PAPER_QTY_GAP below, and PAPER_PEEK shows above the nav.
  assert.equal(fit.paperTop + 340 + PAPER_QTY_GAP + PAPER_PEEK, 748);
  assert.equal(fit.rest, fit.paperTop + 10);
  assert.ok(fit.square >= PAPER_MIN_PHOTO);
});

test("a dish with few options gets a bigger photo, capped to the stage width and centred in the free space", () => {
  const fit = fitPaper({ navTop: 748, stageTop: 74, quantityBottom: 150, stageWidth: 350 });
  assert.equal(fit.square, 350);
  assert.ok(fit.nudge > 0);
  assert.equal(fit.paperTop + 150 + PAPER_QTY_GAP + PAPER_PEEK, 748);
});

test("with very many option groups the photo stops at its minimum instead of vanishing", () => {
  const fit = fitPaper({ navTop: 748, stageTop: 74, quantityBottom: 640, stageWidth: 350 });
  assert.equal(fit.fits, false);
  assert.equal(fit.square, PAPER_MIN_PHOTO);
  assert.equal(fit.nudge, 0);
});

test("menus with more than four options use two columns", () => {
  assert.equal(menuColumns(2), 1);
  assert.equal(menuColumns(4), 1);
  assert.equal(menuColumns(5), 2);
  assert.equal(menuColumns(20), 2);
});

test("the pill shows the pick, a count for several, Choose for a missing required pick, otherwise None", () => {
  const opt = { ...option("Extras", 3, 1), required: 0 };
  assert.deepEqual(pillSummary(opt, []), { kind: "none" });
  assert.deepEqual(pillSummary({ ...opt, required: 1 }, []), { kind: "choose" });
  assert.deepEqual(pillSummary(opt, ["Extras-1"]), { kind: "value", name: "c1", more: 0 });
  assert.deepEqual(pillSummary(opt, ["Extras-2", "Extras-0"]), { kind: "value", name: "c0", more: 1 });
});

test("a menu opens below when it fits, flips up when it does not, and is capped rather than clipped", () => {
  const bounds = { top: 80, bottom: 740 };
  assert.deepEqual(placeMenu({ pill: { top: 400, bottom: 440 }, menuHeight: 100, bounds }).dir, "down");
  const flipped = placeMenu({ pill: { top: 600, bottom: 640 }, menuHeight: 200, bounds });
  assert.equal(flipped.dir, "up");
  assert.equal(flipped.top, 600 - 6 - 200);
  const capped = placeMenu({ pill: { top: 300, bottom: 340 }, menuHeight: 900, bounds });
  assert.ok(capped.maxHeight <= 660);
  assert.ok(capped.top >= bounds.top && capped.top + capped.maxHeight <= bounds.bottom);
});

test("the fully pulled-up paper leaves 40px below the end of the content", () => {
  assert.equal(PAPER_PULLUP_PAD, 40);
  // Pilau-like: content ends at 894, nav top 748, paper top 465.
  const range = pullUpRange({ contentBottom: 894, lift: 0, navTop: 748, paperRestTop: 465, topLimit: 72 });
  assert.equal(range.paperMax, 894 - (748 - 40));
  assert.equal(range.innerMax, 0);
  // Measured mid-lift gives the same range.
  const mid = pullUpRange({ contentBottom: 894 - 60, lift: 60, navTop: 748, paperRestTop: 465, topLimit: 72 });
  assert.deepEqual(mid, range);
});

test("content that already ends above the 40px line does not lift the paper", () => {
  const range = pullUpRange({ contentBottom: 600, lift: 0, navTop: 748, paperRestTop: 465, topLimit: 72 });
  assert.deepEqual(range, { paperMax: 0, innerMax: 0 });
});

test("very long content stops the paper under the header and scrolls inside it instead", () => {
  const range = pullUpRange({ contentBottom: 1600, lift: 0, navTop: 748, paperRestTop: 465, topLimit: 72 });
  assert.equal(range.paperMax, 465 - 72);
  assert.equal(range.paperMax + range.innerMax, 1600 - (748 - 40));
  assert.deepEqual(splitPull(500, range.paperMax), { paper: range.paperMax, inner: 500 - range.paperMax });
  assert.deepEqual(splitPull(100, range.paperMax), { paper: 100, inner: 0 });
});

test("the pull follows the finger 1:1 up to the stop and only rubber-bands a little past it", () => {
  assert.equal(followPull(120, 186), 120);
  assert.equal(followPull(186, 186), 186);
  assert.ok(followPull(4000, 186) <= 186 + PAPER_OVERSHOOT);
  assert.equal(followPull(-30, 186), 0);
});
