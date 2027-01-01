import assert from "node:assert/strict";
import { test } from "node:test";
import { AUTO_GRADED_TYPES, QUESTION_TYPES, REVIEW_TYPES, mark, parseQuiz, serveQuestions, type Answer } from "./quiz-engine.js";

const quiz = parseQuiz({
  title: "All types",
  passingScorePercent: 50,
  questions: [
    { id: "single", type: "single", question: "2+2?", options: ["3", "4"], correctIndex: 1 },
    { id: "multiple", type: "multiple", question: "Even?", options: ["2", "3", "4"], correctIndexes: [0, 2] },
    { id: "tf", type: "true_false", question: "Kampala is in Uganda", answerBool: true },
    { id: "fill", type: "fill_blank", question: "Capital?", accepted: ["Kampala"] },
    { id: "short", type: "short_answer", prompt: "Currency code?", accepted: ["UGX"] },
    { id: "order", type: "ordering", question: "Order", options: ["a", "b", "c"] },
    { id: "match", type: "matching", question: "Match", pairs: [{ left: "1", right: "one" }, { left: "2", right: "two" }] },
    { id: "img", type: "image_choice", question: "Which is a 1,000 note?", imageOptions: [{ id: "n1", label: "UGX 1,000" }, { id: "n2", label: "UGX 5,000" }], correctIndex: 0 },
    { id: "cls", type: "classification", question: "Sort", categories: ["Need", "Want"], itemsToClassify: [{ id: "i1", label: "Rent", correctCategory: "Need" }, { id: "i2", label: "Soda", correctCategory: "Want" }] },
    { id: "num", type: "numerical", question: "Fee on 10,000 at 1%?", numericAnswer: 100, numericTolerance: 0, unit: "UGX" },
    { id: "dia", type: "diagram_label", question: "Label", diagramTargets: [{ id: "t1", label: "A", accepted: ["Screen"] }] },
    { id: "ev", type: "evidence_interpretation", question: "What does the chart show?", stimulus: "Sales rose", options: ["Up", "Down"], correctIndex: 0 },
    { id: "ms", type: "multi_step", question: "Work it out", stepPrompts: [{ id: "s1", prompt: "Step 1", accepted: ["10"] }, { id: "s2", prompt: "Step 2", accepted: ["20"] }] },
    { id: "pri", type: "scenario_priority", question: "First?", options: ["Call help", "Wait"], correctIndex: 0 },
    { id: "ext", type: "extended_response", question: "Explain", minWords: 5 },
    { id: "spk", type: "spoken_performance", question: "Say it" },
    { id: "port", type: "practical_portfolio", question: "Show your work" },
  ],
})!;

function sheet(seed: number, right: boolean): Record<string, Answer> {
  const served = serveQuestions(quiz, seed);
  const by = Object.fromEntries(served.map((q) => [q.id, q]));
  const idx = (id: string, label: string) => by[id].options!.indexOf(label);
  return {
    single: idx("single", right ? "4" : "3"),
    multiple: right ? [idx("multiple", "2"), idx("multiple", "4")] : [idx("multiple", "3")],
    tf: right,
    fill: right ? " kampala " : "Entebbe",
    short: right ? "ugx" : "usd",
    order: (right ? ["a", "b", "c"] : ["c", "b", "a"]).map((t) => idx("order", t)),
    match: (right ? ["one", "two"] : ["two", "one"]).map((t) => by.match.right!.indexOf(t)),
    img: idx("img", right ? "UGX 1,000" : "UGX 5,000"),
    cls: right ? { i1: "Need", i2: "Want" } : { i1: "Want", i2: "Need" },
    num: right ? { value: "UGX 100", unit: "UGX" } : "1,000",
    dia: right ? { t1: "screen" } : { t1: "keypad" },
    ev: idx("ev", right ? "Up" : "Down"),
    ms: right ? { s1: "10", s2: "20" } : { s1: "10", s2: "30" },
    pri: idx("pri", right ? "Call help" : "Wait"),
    ext: { text: "This is my long written answer here", consented: true },
    spk: "",
    port: "My notes",
  };
}

test("all 17 question types parse and none are dropped", () => {
  assert.equal(QUESTION_TYPES.length, 17);
  assert.equal(quiz.questions.length, 17);
  assert.deepEqual(new Set(quiz.questions.map((q) => q.type)), new Set(QUESTION_TYPES));
});

test("served papers never leak answers for any type", () => {
  const text = JSON.stringify(serveQuestions(quiz, 3));
  for (const leak of ["correctIndex", "accepted", "answerBool", "numericAnswer", "correctCategory"]) assert.ok(!text.includes(leak), leak);
});

test("every auto-graded type marks right answers right and wrong answers wrong", () => {
  for (const seed of [1, 2, 99]) {
    const good = mark(quiz, seed, sheet(seed, true), false);
    const bad = mark(quiz, seed, sheet(seed, false), false);
    for (const r of good.results) {
      const type = quiz.questions.find((q) => q.id === r.id)!.type;
      if (AUTO_GRADED_TYPES.includes(type)) assert.equal(r.correct, true, "right " + type);
    }
    for (const r of bad.results) assert.equal(r.correct, false, "wrong " + r.id);
    assert.equal(good.total, AUTO_GRADED_TYPES.length);
    assert.equal(good.earned, good.total);
    assert.equal(good.scorePercent, 100);
    assert.equal(bad.earned, 0);
  }
});

test("open-response types go to review and are left out of the auto score", () => {
  const m = mark(quiz, 5, sheet(5, true), false);
  for (const type of REVIEW_TYPES) {
    const r = m.results.find((x) => quiz.questions.find((q) => q.id === x.id)!.type === type)!;
    assert.equal(r.correct, false);
    assert.equal(r.earned, 0);
  }
  assert.equal(m.results.find((r) => r.id === "ext")!.pendingReview, true);
  assert.equal(m.results.find((r) => r.id === "spk")!.pendingReview, false);
});
