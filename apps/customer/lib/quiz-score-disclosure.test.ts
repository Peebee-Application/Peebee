import assert from "node:assert/strict";
import test from "node:test";
import { quizScoreDisclosure } from "./quiz-score-disclosure";

test("shows the raw point ratio beside a rounded reported grade, without determining pass/fail", () => {
  assert.equal(quizScoreDisclosure(2, 3, 67), "Rounded reported score: 67%. Your points correspond to approximately 66.67%. The recorded grading outcome is shown above.");
  assert.match(quizScoreDisclosure(1, 3, 33)!, /approximately 33\.33%/);
  assert.match(quizScoreDisclosure(2, 3, 70)!, /^Reported score: 70%/);
});

test("an incomplete points ratio is never displayed as exactly 100 percent", () => {
  assert.match(quizScoreDisclosure(99999, 100000, 100)!, /less than 100%/);
  assert.match(quizScoreDisclosure(1, 100000, 0)!, /more than 0%/);
});

test("exact and missing or invalid ratios do not add an inference", () => {
  for (const args of [[2, 4, 50], [0, 0, 100], [5, 4, 100], [NaN, 4, 0], [-1, 2, 0], [1, 2, 101]]) assert.equal(quizScoreDisclosure(...args as [number, number, number]), null);
});
