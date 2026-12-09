import assert from "node:assert/strict";
import test from "node:test";
import type { MenuItemOption } from "@peebee/shared";
import { findSizeOption, rubberBand, springSettled, springStep, type PaperSpring } from "./dish-paper";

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
