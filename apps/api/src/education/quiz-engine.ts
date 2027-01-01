import { SignJWT, jwtVerify } from "jose";

/**
 * Quizzes and exams. The creator's paper is stored with its answers and never leaves the server that way.
 * A learner is served a version without answers; the shuffle is derived from a seed carried in a signed token,
 * so marking needs no extra table: the server re-derives the same order and marks what came back.
 */

/** Every DynamicQuestionType the Learn quiz player supports. */
export const QUESTION_TYPES = [
  "single",
  "multiple",
  "true_false",
  "fill_blank",
  "short_answer",
  "ordering",
  "matching",
  "image_choice",
  "classification",
  "numerical",
  "diagram_label",
  "evidence_interpretation",
  "multi_step",
  "scenario_priority",
  "extended_response",
  "spoken_performance",
  "practical_portfolio",
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

/** The seven types the creator Studio quiz editor offers. */
export const CREATOR_QUESTION_TYPES = ["single", "multiple", "true_false", "fill_blank", "short_answer", "ordering", "matching"] as const;

/** Types the server marks itself. The three open-response types always go to an educator (rubric review). */
export const AUTO_GRADED_TYPES: readonly QuestionType[] = QUESTION_TYPES.filter(
  (t) => t !== "extended_response" && t !== "spoken_performance" && t !== "practical_portfolio",
);
export const REVIEW_TYPES: readonly QuestionType[] = ["extended_response", "spoken_performance", "practical_portfolio"];

/** Choice-style types: options + correctIndex, shuffled like single choice. */
const SINGLE_LIKE = new Set<QuestionType>(["single", "image_choice", "evidence_interpretation", "scenario_priority"]);

/** A question as stored. Which fields matter depends on the type. */
export interface StoredQuestion {
  id: string;
  type: QuestionType;
  question: string;
  explanation?: string;
  stimulus?: string;
  points: number;
  /** single-like, multiple: the choices. ordering: the items in the correct order. image_choice: the option labels. */
  options?: string[];
  /** single-like */
  correctIndex?: number;
  /** multiple */
  correctIndexes?: number[];
  /** true_false */
  answerBool?: boolean;
  /** fill_blank, short_answer: any of these counts as right (case and spacing ignored). */
  accepted?: string[];
  /** matching: each left side with its right side. */
  pairs?: { left: string; right: string }[];
  /** image_choice: one per option, same order as options. */
  imageOptions?: { id: string; label: string; imageUrl?: string; alt: string }[];
  /** classification */
  categories?: string[];
  itemsToClassify?: { id: string; label: string; correctCategory: string }[];
  /** diagram_label */
  diagramTargets?: { id: string; label: string; accepted: string[] }[];
  /** multi_step */
  stepPrompts?: { id: string; prompt: string; accepted: string[] }[];
  /** numerical */
  numericAnswer?: number;
  numericTolerance?: number;
  unit?: string;
  /** extended_response, spoken_performance, practical_portfolio (educator-reviewed) */
  minWords?: number;
  maxWords?: number;
  rubricCriteria?: string[];
  requiresConsent?: boolean;
}

export interface QuizSettings {
  timeLimitMinutes: number;
  /** 0 means unlimited. */
  maxAttempts: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  /** 0 means all. */
  questionsPerAttempt: number;
}

export interface StoredQuiz {
  title: string;
  passingScorePercent: number;
  questions: StoredQuestion[];
  settings: QuizSettings;
}

export const DEFAULT_QUIZ_SETTINGS: QuizSettings = { timeLimitMinutes: 0, maxAttempts: 0, shuffleQuestions: false, shuffleOptions: false, questionsPerAttempt: 0 };

const asText = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const asInt = (v: unknown, fallback: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
};
const asTextList = (v: unknown, max = 200, limit = 12) =>
  (Array.isArray(v) ? v.map((x) => asText(x, max)).filter(Boolean) : []).slice(0, limit);
const asId = (v: unknown, i: number, prefix: string) => asText(v, 60) || prefix + (i + 1);
/** Parses a learner's number the way people type it: "72,000", "UGX 72000", " 3.5 ". */
export function parseLooseNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/ugx|shs?|,|\s|_/gi, "");
  if (!cleaned || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** Reads a stored quiz of any age (including the old single-choice shape) into the current one, dropping what is unusable. */
export function parseQuiz(raw: unknown): StoredQuiz | null {
  let data: any = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== "object" || !Array.isArray(data.questions)) return null;
  const questions: StoredQuestion[] = [];
  const seen = new Set<string>();
  data.questions.forEach((q: any, i: number) => {
    const normal = normaliseQuestion(q, i);
    if (!normal) return;
    if (seen.has(normal.id)) normal.id = `${normal.id}_${i + 1}`;
    seen.add(normal.id);
    questions.push(normal);
  });
  if (!questions.length) return null;
  const s = data.settings ?? {};
  return {
    title: asText(data.title, 120),
    passingScorePercent: asInt(data.passingScorePercent, 60, 0, 100),
    questions,
    settings: {
      timeLimitMinutes: asInt(s.timeLimitMinutes, 0, 0, 600),
      maxAttempts: asInt(s.maxAttempts, 0, 0, 50),
      shuffleQuestions: s.shuffleQuestions === true,
      shuffleOptions: s.shuffleOptions === true,
      questionsPerAttempt: asInt(s.questionsPerAttempt, 0, 0, 200),
    },
  };
}

/** Accepts both the creator shape ({question}) and the Learn player shape ({prompt}). */
export function normaliseQuestion(q: any, index: number): StoredQuestion | null {
  if (!q || typeof q !== "object") return null;
  const question = asText(q.question, 500) || asText(q.prompt, 500);
  if (!question) return null;
  const type: QuestionType = QUESTION_TYPES.includes(q.type) ? q.type : "single";
  const base: StoredQuestion = {
    id: asText(q.id, 40) || `q${index + 1}`,
    type,
    question,
    points: asInt(q.points, 1, 1, 100),
    ...(asText(q.explanation, 500) ? { explanation: asText(q.explanation, 500) } : {}),
    ...(asText(q.stimulus, 2000) ? { stimulus: asText(q.stimulus, 2000) } : {}),
  };
  const options = Array.isArray(q.options) ? q.options.map((o: unknown) => asText(o, 200)).filter(Boolean) : [];
  switch (type) {
    case "single":
    case "evidence_interpretation":
    case "scenario_priority": {
      const correctIndex = Number(q.correctIndex);
      if (options.length < 2 || options.length > 8 || !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) return null;
      return { ...base, options, correctIndex };
    }
    case "image_choice": {
      const imgs = Array.isArray(q.imageOptions)
        ? q.imageOptions
            .map((o: any, i: number) => ({
              id: asId(o?.id, i, "img"),
              label: asText(o?.label, 200),
              alt: asText(o?.alt, 300) || asText(o?.label, 200),
              ...(asText(o?.imageUrl, 2000) && /^(https:\/\/|\/(?!\/))/i.test(asText(o?.imageUrl, 2000)) ? { imageUrl: asText(o?.imageUrl, 2000) } : {}),
            }))
            .filter((o: { label: string }) => o.label)
        : options.map((label: string, i: number) => ({ id: "img" + (i + 1), label, alt: label }));
      const correctIndex = Number(q.correctIndex);
      if (imgs.length < 2 || imgs.length > 8 || !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= imgs.length) return null;
      return { ...base, options: imgs.map((o: { label: string }) => o.label), imageOptions: imgs, correctIndex };
    }
    case "multiple": {
      const picks: number[] = Array.isArray(q.correctIndexes) ? [...new Set<number>(q.correctIndexes.map(Number))] : [];
      if (options.length < 2 || options.length > 8 || !picks.length || picks.some((n) => !Number.isInteger(n) || n < 0 || n >= options.length)) return null;
      return { ...base, options, correctIndexes: picks.sort((a, b) => a - b) };
    }
    case "true_false":
      return typeof q.answerBool === "boolean" ? { ...base, answerBool: q.answerBool } : null;
    case "fill_blank":
    case "short_answer": {
      const accepted = asTextList(q.accepted, 200, 10);
      return accepted.length ? { ...base, accepted } : null;
    }
    case "ordering":
      return options.length >= 2 && options.length <= 8 ? { ...base, options } : null;
    case "matching": {
      const pairs = Array.isArray(q.pairs) ? q.pairs.map((p: any) => ({ left: asText(p?.left, 200), right: asText(p?.right, 200) })).filter((p: any) => p.left && p.right) : [];
      return pairs.length >= 2 && pairs.length <= 8 ? { ...base, pairs } : null;
    }
    case "classification": {
      const categories = [...new Set(asTextList(q.categories, 120, 8))];
      const items = Array.isArray(q.itemsToClassify)
        ? q.itemsToClassify
            .map((it: any, i: number) => ({ id: asId(it?.id, i, "item"), label: asText(it?.label, 200), correctCategory: asText(it?.correctCategory, 120) }))
            .filter((it: { label: string; correctCategory: string }) => it.label && categories.includes(it.correctCategory))
        : [];
      if (categories.length < 2 || items.length < 2 || items.length > 20) return null;
      return { ...base, categories, itemsToClassify: items };
    }
    case "numerical": {
      const answer = parseLooseNumber(q.numericAnswer);
      if (answer === null) return null;
      const tol = parseLooseNumber(q.numericTolerance);
      return { ...base, numericAnswer: answer, numericTolerance: tol !== null && tol >= 0 ? tol : 0.01, ...(asText(q.unit, 40) ? { unit: asText(q.unit, 40) } : {}) };
    }
    case "diagram_label": {
      const targets = Array.isArray(q.diagramTargets)
        ? q.diagramTargets
            .map((t: any, i: number) => ({ id: asId(t?.id, i, "t"), label: asText(t?.label, 200), accepted: asTextList(t?.accepted, 120, 10) }))
            .filter((t: { label: string; accepted: string[] }) => t.label && t.accepted.length)
        : [];
      return targets.length >= 1 && targets.length <= 20 ? { ...base, diagramTargets: targets } : null;
    }
    case "multi_step": {
      const steps = Array.isArray(q.stepPrompts)
        ? q.stepPrompts
            .map((st: any, i: number) => ({ id: asId(st?.id, i, "s"), prompt: asText(st?.prompt, 500), accepted: asTextList(st?.accepted, 120, 10) }))
            .filter((st: { prompt: string; accepted: string[] }) => st.prompt && st.accepted.length)
        : [];
      return steps.length >= 1 && steps.length <= 10 ? { ...base, stepPrompts: steps } : null;
    }
    case "extended_response":
    case "spoken_performance":
    case "practical_portfolio": {
      const minWords = asInt(q.minWords, 0, 0, 5000);
      const maxWords = asInt(q.maxWords, 0, 0, 10000);
      return {
        ...base,
        ...(minWords ? { minWords } : {}),
        ...(maxWords ? { maxWords } : {}),
        rubricCriteria: asTextList(q.rubricCriteria, 300, 10),
        ...(q.requiresConsent === true ? { requiresConsent: true } : {}),
      };
    }
  }
}

// ---------------------------------------------------------------------------
// Serving: no answers, optionally shuffled
// ---------------------------------------------------------------------------

/** Small seeded generator so the same seed always gives the same shuffle. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function permutation(length: number, random: (() => number) | null): number[] {
  const order = Array.from({ length }, (_, i) => i);
  if (!random) return order;
  for (let i = length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

interface Layout {
  /** Question ids in the order served. */
  ids: string[];
  /** Per question: the permutation that maps served position -> stored index. */
  perm: Record<string, number[]>;
}

/** Decides what a given seed serves. Ordering and matching always shuffle (the stored order is the answer). */
function layout(quiz: StoredQuiz, seed: number): Layout {
  const random = rng(seed);
  let pool = quiz.questions.map((q) => q.id);
  if (quiz.settings.questionsPerAttempt > 0 && quiz.settings.questionsPerAttempt < pool.length) {
    pool = permutation(pool.length, random).slice(0, quiz.settings.questionsPerAttempt).sort((a, b) => a - b).map((i) => pool[i]);
  }
  if (quiz.settings.shuffleQuestions) pool = permutation(pool.length, random).map((i) => pool[i]);
  const perm: Record<string, number[]> = {};
  for (const id of pool) {
    const q = quiz.questions.find((x) => x.id === id)!;
    if (SINGLE_LIKE.has(q.type) || q.type === "multiple") perm[id] = permutation(q.options!.length, quiz.settings.shuffleOptions ? random : null);
    else if (q.type === "ordering") {
      let p = permutation(q.options!.length, random);
      if (p.every((v, i) => v === i)) p = [...p.slice(1), p[0]];
      perm[id] = p;
    } else if (q.type === "matching") perm[id] = permutation(q.pairs!.length, random);
  }
  return { ids: pool, perm };
}

export interface ServedQuestion {
  id: string;
  type: QuestionType;
  question: string;
  points: number;
  options?: string[];
  stimulus?: string;
  /** matching: the left side in a fixed order, and the right side to be matched against it. */
  left?: string[];
  right?: string[];
  /** image_choice: images in served order (no answers). */
  imageOptions?: { id: string; label: string; imageUrl?: string; alt: string }[];
  /** classification */
  categories?: string[];
  items?: { id: string; label: string }[];
  /** diagram_label */
  targets?: { id: string; label: string }[];
  /** multi_step */
  steps?: { id: string; prompt: string }[];
  /** numerical */
  unit?: string;
  /** educator-reviewed types */
  minWords?: number;
  maxWords?: number;
  rubricCriteria?: string[];
  requiresConsent?: boolean;
  /** True when an educator marks this question (never auto-graded). */
  needsReview?: boolean;
}

export function serveQuestions(quiz: StoredQuiz, seed: number): ServedQuestion[] {
  const lay = layout(quiz, seed);
  return lay.ids.map((id) => {
    const q = quiz.questions.find((x) => x.id === id)!;
    const out: ServedQuestion = { id: q.id, type: q.type, question: q.question, points: q.points };
    const p = lay.perm[id];
    if (q.stimulus) out.stimulus = q.stimulus;
    if (SINGLE_LIKE.has(q.type) || q.type === "multiple" || q.type === "ordering") out.options = p.map((i) => q.options![i]);
    if (q.type === "image_choice" && q.imageOptions) out.imageOptions = p.map((i) => q.imageOptions![i]);
    if (q.type === "classification") {
      out.categories = [...q.categories!];
      out.items = q.itemsToClassify!.map((it) => ({ id: it.id, label: it.label }));
    }
    if (q.type === "diagram_label") out.targets = q.diagramTargets!.map((t) => ({ id: t.id, label: t.label }));
    if (q.type === "multi_step") out.steps = q.stepPrompts!.map((st) => ({ id: st.id, prompt: st.prompt }));
    if (q.type === "numerical" && q.unit) out.unit = q.unit;
    if (REVIEW_TYPES.includes(q.type)) {
      out.needsReview = true;
      if (q.minWords) out.minWords = q.minWords;
      if (q.maxWords) out.maxWords = q.maxWords;
      if (q.rubricCriteria?.length) out.rubricCriteria = q.rubricCriteria;
      if (q.requiresConsent) out.requiresConsent = true;
    }
    if (q.type === "matching") {
      out.left = q.pairs!.map((x) => x.left);
      out.right = p.map((i) => q.pairs![i].right);
    }
    return out;
  });
}

// ---------------------------------------------------------------------------
// Marking
// ---------------------------------------------------------------------------

/** What a learner sends back for one question, in served positions. */
export type Answer =
  | number
  | number[]
  | boolean
  | string
  | Record<string, string>
  | { value: string | number; unit?: string }
  | { text: string; consented?: boolean }
  | null
  | undefined;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export interface QuestionResult {
  id: string;
  correct: boolean;
  earned: number;
  points: number;
  /** Educator-reviewed question: not auto-marked and not counted in the auto score. */
  pendingReview?: boolean;
  /** Set only when the caller chose to reveal answers. */
  reveal?: { answer: string; explanation?: string };
}

export interface Marked {
  earned: number;
  total: number;
  scorePercent: number;
  passed: boolean;
  results: QuestionResult[];
}

function describe(q: StoredQuestion): string {
  switch (q.type) {
    case "single":
    case "image_choice":
    case "evidence_interpretation":
    case "scenario_priority": return q.options![q.correctIndex!];
    case "multiple": return q.correctIndexes!.map((i) => q.options![i]).join(", ");
    case "true_false": return q.answerBool ? "True" : "False";
    case "fill_blank":
    case "short_answer": return q.accepted![0];
    case "ordering": return q.options!.join(" → ");
    case "matching": return q.pairs!.map((p) => `${p.left} — ${p.right}`).join("; ");
    case "classification": return q.itemsToClassify!.map((it) => it.label + " → " + it.correctCategory).join("; ");
    case "numerical": return String(q.numericAnswer) + (q.unit ? " " + q.unit : "");
    case "diagram_label": return q.diagramTargets!.map((t) => t.label + ": " + t.accepted[0]).join("; ");
    case "multi_step": return q.stepPrompts!.map((st, i) => "Step " + (i + 1) + ": " + st.accepted[0]).join("; ");
    case "extended_response":
    case "spoken_performance":
    case "practical_portfolio": return "Marked by an educator against the rubric.";
  }
}

const asRecord = (a: Answer): Record<string, unknown> | null =>
  a && typeof a === "object" && !Array.isArray(a) ? (a as Record<string, unknown>) : null;

function isRight(q: StoredQuestion, perm: number[] | undefined, a: Answer): boolean {
  switch (q.type) {
    case "single":
    case "image_choice":
    case "evidence_interpretation":
    case "scenario_priority": {
      if (typeof a !== "number" || !perm || !(a in perm)) return false;
      return perm[a] === q.correctIndex;
    }
    case "multiple": {
      if (!Array.isArray(a) || !perm) return false;
      const stored = [...new Set(a.map(Number))].map((n) => perm[n]).filter((n) => n !== undefined).sort((x, y) => x - y);
      return stored.length === q.correctIndexes!.length && stored.every((n, i) => n === q.correctIndexes![i]);
    }
    case "true_false":
      return typeof a === "boolean" && a === q.answerBool;
    case "fill_blank":
    case "short_answer":
      return typeof a === "string" && q.accepted!.some((x) => norm(x) === norm(a));
    case "ordering": {
      if (!Array.isArray(a) || !perm || a.length !== perm.length) return false;
      const stored = a.map((n) => perm[Number(n)]);
      return stored.every((n, i) => n === i) && new Set(a.map(Number)).size === perm.length;
    }
    case "matching": {
      if (!Array.isArray(a) || !perm || a.length !== q.pairs!.length) return false;
      // a[i] is the served position of the right side chosen for left side i; it must lead back to pair i.
      return a.every((n, i) => perm[Number(n)] === i) && new Set(a.map(Number)).size === a.length;
    }
    case "classification": {
      const map = asRecord(a);
      return Boolean(map) && q.itemsToClassify!.every((it) => typeof map![it.id] === "string" && norm(String(map![it.id])) === norm(it.correctCategory));
    }
    case "numerical": {
      const map = asRecord(a);
      const value = parseLooseNumber(map && "value" in map ? (map.value as unknown) : a);
      return value !== null && Math.abs(value - q.numericAnswer!) <= (q.numericTolerance ?? 0.01);
    }
    case "diagram_label": {
      const map = asRecord(a);
      return Boolean(map) && q.diagramTargets!.every((t) => typeof map![t.id] === "string" && t.accepted.some((x) => norm(x) === norm(String(map![t.id]))));
    }
    case "multi_step": {
      const map = asRecord(a);
      return Boolean(map) && q.stepPrompts!.every((st) => typeof map![st.id] === "string" && st.accepted.some((x) => norm(x) === norm(String(map![st.id]))));
    }
    case "extended_response":
    case "spoken_performance":
    case "practical_portfolio":
      return false;
  }
}

function hasResponse(a: Answer): boolean {
  if (typeof a === "string") return a.trim().length > 0;
  const map = asRecord(a);
  return Boolean(map && typeof map.text === "string" && map.text.trim());
}

export function mark(quiz: StoredQuiz, seed: number, answers: Record<string, Answer>, reveal: boolean): Marked {
  const lay = layout(quiz, seed);
  let earned = 0;
  let total = 0;
  const results: QuestionResult[] = lay.ids.map((id) => {
    const q = quiz.questions.find((x) => x.id === id)!;
    const review = REVIEW_TYPES.includes(q.type);
    const correct = review ? false : isRight(q, lay.perm[id], answers[id]);
    if (!review) total += q.points;
    if (correct) earned += q.points;
    return {
      id,
      correct,
      earned: correct ? q.points : 0,
      points: q.points,
      ...(review ? { pendingReview: hasResponse(answers[id]) } : {}),
      ...(reveal ? { reveal: { answer: describe(q), ...(q.explanation ? { explanation: q.explanation } : {}) } } : {}),
    };
  });
  const scorePercent = total ? Math.round((earned / total) * 100) : 0;
  return { earned, total, scorePercent, passed: scorePercent >= quiz.passingScorePercent, results };
}

// ---------------------------------------------------------------------------
// Attempt tokens
// ---------------------------------------------------------------------------

const AUDIENCE = "peebee-learn-attempt";
const key = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not configured");
  return new TextEncoder().encode(secret);
};

export interface AttemptClaims {
  userId: string;
  lessonId: string;
  seed: number;
  startedAt: number;
}

/** A started attempt. It expires after the time limit (plus a minute of grace for slow networks), or after a day with no limit. */
export async function signAttempt(userId: string, lessonId: string, seed: number, timeLimitMinutes: number): Promise<string> {
  const seconds = timeLimitMinutes > 0 ? timeLimitMinutes * 60 + 60 : 24 * 3600;
  return new SignJWT({ lid: lessonId, seed })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer("peebee-api")
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + seconds)
    .sign(key());
}

export async function readAttempt(token: string): Promise<AttemptClaims | null> {
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"], issuer: "peebee-api", audience: AUDIENCE });
    if (typeof payload.sub !== "string" || typeof payload.lid !== "string" || typeof payload.seed !== "number") return null;
    return { userId: payload.sub, lessonId: payload.lid, seed: payload.seed, startedAt: (payload.iat ?? 0) * 1000 };
  } catch {
    return null;
  }
}

export function newSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}
