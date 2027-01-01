/**
 * Peebee Learn template writer: picks a lesson template for each block (using the template AI guides),
 * asks the model for JSON matching that template's payload schema, validates it with zod (generated from
 * the pack's JSON Schemas), retries once with the validation errors, then falls back to the template's
 * fallbackTemplateId, and finally to a plain slide (null). It also writes short quiz checks from the
 * 45 quiz templates. Every model call goes through an injected caller, so tests run without a network.
 */
import { z, type ZodTypeAny } from "zod";
import { QUIZ_TEMPLATES, type QuizTemplateDefinition } from "@peebee/shared/learn-templates/quiz-templates";
import type { DynamicQuizData, DynamicQuizQuestion } from "@peebee/shared/learn-templates/registry";
import { LEARN_TEMPLATE_AI_GUIDES, LEARN_TEMPLATE_GLOBAL_RULES, type LearnTemplateAiGuide } from "./ai-guides.js";
import { LEARN_PAYLOAD_SCHEMAS } from "./payload-schemas.js";

export type ModelCaller = (system: string, user: string, maxTokens: number) => Promise<string>;

// ---------------------------------------------------------------------------
// JSON Schema (draft-07 subset used by the pack) -> zod
// ---------------------------------------------------------------------------

type JsonSchema = Record<string, any>;
const MAX_STRING = 4000;

function applyIfThen(t: ZodTypeAny, rules: JsonSchema[]): ZodTypeAny {
  const conditional = rules.filter((r) => r && r.if && r.then);
  if (!conditional.length) return t;
  return t.superRefine((value, ctx) => {
    if (!value || typeof value !== "object") return;
    const v = value as Record<string, unknown>;
    for (const rule of conditional) {
      const props = (rule.if.properties ?? {}) as Record<string, JsonSchema>;
      const matches = Object.entries(props).every(([k, s]) => !("const" in s) || v[k] === s.const);
      if (!matches) continue;
      for (const key of (rule.then.required ?? []) as string[]) {
        if (v[key] === undefined || v[key] === "") ctx.addIssue({ code: "custom", path: [key], message: key + " is required here" });
      }
    }
  });
}

export function jsonSchemaToZod(schema: JsonSchema, root: JsonSchema = schema, depth = 0): ZodTypeAny {
  if (!schema || typeof schema !== "object" || depth > 30) return z.unknown();
  if (typeof schema.$ref === "string") {
    const name = schema.$ref.replace(/^#\/definitions\//, "");
    return z.lazy(() => jsonSchemaToZod(root.definitions?.[name] ?? {}, root, depth + 1));
  }
  let t: ZodTypeAny;
  if ("const" in schema) t = z.literal(schema.const);
  else if (Array.isArray(schema.enum)) {
    const lits = schema.enum.map((v: string | number | boolean | null) => z.literal(v));
    t = lits.length === 1 ? lits[0] : z.union(lits as unknown as [ZodTypeAny, ZodTypeAny, ...ZodTypeAny[]]);
  } else if (Array.isArray(schema.anyOf) || Array.isArray(schema.oneOf)) {
    const opts = (schema.anyOf ?? schema.oneOf).map((s: JsonSchema) => jsonSchemaToZod(s, root, depth + 1));
    t = opts.length === 1 ? opts[0] : z.union(opts as [ZodTypeAny, ZodTypeAny, ...ZodTypeAny[]]);
  } else if (Array.isArray(schema.type)) {
    const opts = schema.type.map((ty: string) => jsonSchemaToZod({ ...schema, type: ty, allOf: undefined }, root, depth + 1));
    t = opts.length === 1 ? opts[0] : z.union(opts as [ZodTypeAny, ZodTypeAny, ...ZodTypeAny[]]);
  } else {
    const type = schema.type ?? (schema.properties ? "object" : undefined);
    switch (type) {
      case "string": {
        let s = z.string().max(typeof schema.maxLength === "number" ? schema.maxLength : MAX_STRING);
        if (typeof schema.minLength === "number") s = s.min(schema.minLength);
        if (typeof schema.pattern === "string") s = s.regex(new RegExp(schema.pattern));
        t = s;
        break;
      }
      case "number":
      case "integer": {
        let n = z.number().finite();
        if (type === "integer") n = n.int();
        if (typeof schema.minimum === "number") n = n.min(schema.minimum);
        if (typeof schema.maximum === "number") n = n.max(schema.maximum);
        t = n;
        break;
      }
      case "boolean":
        t = z.boolean();
        break;
      case "null":
        t = z.null();
        break;
      case "array": {
        let a = z.array(schema.items ? jsonSchemaToZod(schema.items, root, depth + 1) : z.unknown());
        if (typeof schema.minItems === "number") a = a.min(schema.minItems);
        a = a.max(typeof schema.maxItems === "number" ? schema.maxItems : 60);
        t = a;
        break;
      }
      case "object": {
        const props = (schema.properties ?? {}) as Record<string, JsonSchema>;
        const required = new Set<string>(schema.required ?? []);
        const ap = schema.additionalProperties;
        if (!Object.keys(props).length && ap && typeof ap === "object") {
          t = z.record(z.string().max(80), jsonSchemaToZod(ap, root, depth + 1)).refine((r) => Object.keys(r).length <= 40, "Too many entries");
          break;
        }
        const shape: Record<string, ZodTypeAny> = {};
        for (const [key, sub] of Object.entries(props)) {
          const zt = jsonSchemaToZod(sub, root, depth + 1);
          shape[key] = required.has(key) ? zt : zt.optional();
        }
        const obj = z.object(shape);
        t = ap && typeof ap === "object" ? obj.catchall(jsonSchemaToZod(ap, root, depth + 1)) : obj.strip();
        break;
      }
      default:
        t = z.unknown();
    }
  }
  if (Array.isArray(schema.allOf)) t = applyIfThen(t, schema.allOf);
  return t;
}

const schemaCache = new Map<string, ZodTypeAny>();
export function templatePayloadSchema(templateId: string): ZodTypeAny | null {
  const raw = LEARN_PAYLOAD_SCHEMAS[templateId];
  if (!raw) return null;
  let s = schemaCache.get(templateId);
  if (!s) {
    s = jsonSchemaToZod(raw as JsonSchema).refine((p) => {
      const serialized = JSON.stringify(p);
      return serialized.length <= 120_000 && !/<script\b|javascript:/i.test(serialized);
    }, "Adaptive payload must be bounded JSON without executable scripts");
    schemaCache.set(templateId, s);
  }
  return s;
}

export function templateGuide(templateId: string): LearnTemplateAiGuide | undefined {
  return LEARN_TEMPLATE_AI_GUIDES[templateId];
}

export type PayloadCheck = { success: true; data: Record<string, unknown> } | { success: false; errors: string[] };

/** Validates (after repairing image slots) a payload for a template. */
export function validateTemplatePayload(templateId: string, payload: unknown): PayloadCheck {
  const schema = templatePayloadSchema(templateId);
  if (!schema) return { success: false, errors: ["Unknown template " + templateId] };
  const repaired = repairImageSlots(templateId, payload);
  const parsed = schema.safeParse(repaired);
  if (parsed.success) return { success: true, data: parsed.data as Record<string, unknown> };
  return {
    success: false,
    errors: parsed.error.issues.slice(0, 12).map((i) => (i.path.length ? i.path.join(".") + ": " : "") + i.message),
  };
}

// ---------------------------------------------------------------------------
// Image slots
// ---------------------------------------------------------------------------

const MONEY_RE = /\b(ugx|banknote|bank note|shilling|coins?|notes? and coins|cash notes?)\b/i;
const clip = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * Makes sure every slot the template declares exists with alt text and either a prompt (AI generated)
 * or a searchQuery + licenceNote (sourced). UGX notes and coins are always sourced.
 */
export function repairImageSlots(templateId: string, payload: unknown): unknown {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return payload;
  const guide = templateGuide(templateId);
  const p = { ...(payload as Record<string, unknown>) };
  const given = p.images && typeof p.images === "object" && !Array.isArray(p.images) ? (p.images as Record<string, unknown>) : {};
  const keys = new Set<string>([...(guide?.imageSlots ?? []).map((s) => s.key), ...Object.keys(given)]);
  if (!keys.size) {
    delete p.images;
    return p;
  }
  const images: Record<string, unknown> = {};
  for (const key of [...keys].slice(0, 24)) {
    const spec = guide?.imageSlots.find((s) => s.key === key);
    const raw = (given[key] && typeof given[key] === "object" ? given[key] : {}) as Record<string, unknown>;
    const alt = clip(raw.alt, 160) || spec?.alt || clip(p.title, 160) || "Lesson image";
    let source = raw.source === "sourced" || raw.source === "ai_generated" ? raw.source : spec?.source ?? "ai_generated";
    const text = [alt, clip(raw.prompt, 600), clip(raw.searchQuery, 200)].join(" ");
    if (MONEY_RE.test(text)) source = "sourced";
    const aspectRatio = /^[0-9]+:[0-9]+$/.test(clip(raw.aspectRatio, 12)) ? clip(raw.aspectRatio, 12) : spec?.aspectRatio ?? "16:9";
    const slot: Record<string, unknown> = { kind: "image", source, aspectRatio, alt };
    if (source === "ai_generated") {
      slot.prompt = clip(raw.prompt, 600) || "Warm realistic illustration, Ugandan setting, no words in the picture: " + alt;
    } else {
      slot.searchQuery = clip(raw.searchQuery, 200) || alt;
      slot.licenceNote = clip(raw.licenceNote, 300) || "Use only openly licensed or owned images; credit the source.";
    }
    const url = clip(raw.url, 2000);
    if (url && /^https:\/\//i.test(url)) slot.url = url;
    images[key] = slot;
  }
  p.images = images;
  return p;
}

// ---------------------------------------------------------------------------
// Template choice
// ---------------------------------------------------------------------------

const QUIZ_LESSON_TEMPLATES = new Set(["quick_knowledge_check", "diagnostic_check", "exam_simulator"]);
const KEYWORD_HINTS: [RegExp, string][] = [
  [/\b(myths?|misconceptions?|wrong beliefs?|rumou?rs?)\b/i, "myth_buster"],
  [/\b(safe(ty)?|hazards?|danger|protective|accident|injur)/i, "safety_procedure"],
  [/\b(words?|terms?|vocabulary|glossary|luganda|swahili|runyankole|language)\b/i, "local_glossary"],
  [/\b(faq|questions people ask|common questions)\b/i, "faq_drawer"],
  [/\b(mistakes?|tips?|errors?|avoid)\b/i, "tips_and_mistakes"],
  [/\b(ugx|profit|costs?|budget|prices?|income|savings?|money|calculat)/i, "money_calculator"],
  [/\b(reflect|journal|think about|my plan|goals?)\b/i, "reflection_journal"],
  [/\b(story|stories|character|scenario of)\b/i, "story_panels"],
  [/\b(steps?|process|procedure|how to)\b/i, "connected_process_flow"],
  [/\b(compare|versus|vs\.?|differences?)\b/i, "side_by_side_comparison"],
  [/\b(history|timeline|years?|era)\b/i, "interactive_timeline"],
  [/\b(map|regions?|districts?|where)\b/i, "explorer_map"],
];
const WORD_RE = /[a-z]{4,}/g;

/** Lesson-block templates the writer may use: AI-selectable, not a quiz wrapper, with a guide and schema. */
export function selectableLessonTemplateIds(approved: Iterable<string>): string[] {
  return [...approved].filter((id) => !QUIZ_LESSON_TEMPLATES.has(id) && LEARN_TEMPLATE_AI_GUIDES[id] && LEARN_PAYLOAD_SCHEMAS[id]);
}

/**
 * Chooses a template for one lesson block: the writer's suggestion when allowed, else the best match
 * between the lesson text and each guide's useWhen/purpose, preferring templates not used yet.
 */
export function chooseLessonTemplate(input: {
  suggested?: string;
  text: string;
  allowed: string[];
  used?: Map<string, number>;
}): string | null {
  const allowed = input.allowed;
  if (!allowed.length) return null;
  if (input.suggested && allowed.includes(input.suggested)) return input.suggested;
  const words = new Set((input.text.toLowerCase().match(WORD_RE) ?? []).slice(0, 400));
  let best: { id: string; score: number } | null = null;
  for (const id of allowed) {
    const g = LEARN_TEMPLATE_AI_GUIDES[id];
    const guideWords = new Set(((g.useWhen + " " + g.purpose + " " + g.label).toLowerCase().match(WORD_RE) ?? []));
    let score = 0;
    for (const w of guideWords) if (words.has(w)) score += 1;
    for (const [re, tid] of KEYWORD_HINTS) if (tid === id && re.test(input.text)) score += 3;
    score -= 2.5 * (input.used?.get(id) ?? 0);
    if (!best || score > best.score) best = { id, score };
  }
  return best?.id ?? null;
}

// ---------------------------------------------------------------------------
// Prompts and writing
// ---------------------------------------------------------------------------

export interface TemplateContext {
  courseTitle: string;
  moduleTitle: string;
  lessonTitle: string;
  learnerBrief: string;
  language: string;
  localContext?: string;
  lessonNotes: string[];
}

export function buildTemplatePrompt(templateId: string, ctx: TemplateContext, errors?: string[]): { system: string; user: string } {
  const g = templateGuide(templateId);
  if (!g) throw new Error("No AI guide for " + templateId);
  const slots = g.imageSlots.length
    ? "\nIMAGE SLOTS (fill payload.images with exactly these keys)\n" +
      g.imageSlots.map((s) => "- " + s.key + ": " + s.source + ", " + s.aspectRatio + " — " + s.alt).join("\n") +
      '\nEach slot: { kind: "image", source, aspectRatio, alt, prompt } for ai_generated, or searchQuery + licenceNote instead of prompt for sourced.'
    : "\nThis template has no image slots: leave out images.";
  const system =
    "You are Peebee Learn's lesson writer. Fill the \"" + g.label + "\" lesson template for one lesson block.\n\nGLOBAL RULES\n" +
    LEARN_TEMPLATE_GLOBAL_RULES.replace(/\{\{language\}\}/g, ctx.language || "English") +
    "\n\nTEMPLATE RULES (" + templateId + ")\n" + (g.templateRules || g.rules.map((r) => "- " + r).join("\n")) +
    "\n\nOUTPUT SHAPE (" + g.payloadType + ")\n" + g.outputShape + slots;
  const user =
    "COURSE: " + ctx.courseTitle + "\nMODULE: " + ctx.moduleTitle + "\nLESSON: " + ctx.lessonTitle +
    "\nLEARNER BRIEF: " + ctx.learnerBrief.slice(0, 1200) + "\nLANGUAGE: " + (ctx.language || "English") +
    "\nLOCAL CONTEXT: " + (ctx.localContext || "Uganda") +
    "\nKEY POINTS FROM THE LESSON NOTES:\n" + ctx.lessonNotes.slice(0, 10).map((n) => "- " + n.slice(0, 300)).join("\n") +
    "\nSHAPE EXAMPLE (structure only; write new content for this lesson):\n" + JSON.stringify(g.example).slice(0, 3500) +
    "\nTEMPLATE: " + templateId +
    (errors?.length ? "\nYOUR LAST ANSWER FAILED VALIDATION. Fix these and return the full JSON again:\n" + errors.map((e) => "- " + e).join("\n") : "") +
    "\nReturn the JSON now.";
  return { system, user };
}

export function extractJson(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(candidate.slice(start, end + 1));
    throw new Error("Model response did not contain valid JSON");
  }
}

export interface TemplateBlockResult {
  templateId: string;
  requestedTemplateId: string;
  payload: Record<string, unknown>;
  attempts: number;
  usedFallback: boolean;
}

async function attempt(templateId: string, ctx: TemplateContext, call: ModelCaller, errors?: string[]): Promise<PayloadCheck> {
  try {
    const { system, user } = buildTemplatePrompt(templateId, ctx, errors);
    const text = await call(system, user, 2600);
    if (!text) return { success: false, errors: ["Empty response"] };
    return validateTemplatePayload(templateId, extractJson(text));
  } catch (err) {
    return { success: false, errors: [err instanceof Error ? err.message.slice(0, 200) : "Model call failed"] };
  }
}

/**
 * Writes one template block: try the chosen template, retry once with the validation errors, then try
 * its fallback template once (if allowed). Returns null when the lesson should stay a plain slide.
 */
export async function writeTemplateBlock(input: {
  templateId: string;
  ctx: TemplateContext;
  call: ModelCaller;
  allowed: string[];
}): Promise<TemplateBlockResult | null> {
  const first = await attempt(input.templateId, input.ctx, input.call);
  if (first.success) return { templateId: input.templateId, requestedTemplateId: input.templateId, payload: first.data, attempts: 1, usedFallback: false };
  const second = await attempt(input.templateId, input.ctx, input.call, first.errors);
  if (second.success) return { templateId: input.templateId, requestedTemplateId: input.templateId, payload: second.data, attempts: 2, usedFallback: false };
  const fallback = templateGuide(input.templateId)?.fallbackTemplateId;
  if (fallback && fallback !== input.templateId && input.allowed.includes(fallback) && templatePayloadSchema(fallback)) {
    const third = await attempt(fallback, input.ctx, input.call);
    if (third.success) return { templateId: fallback, requestedTemplateId: input.templateId, payload: third.data, attempts: 3, usedFallback: true };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Quiz checks from the quiz templates
// ---------------------------------------------------------------------------

const short = z.string().min(1).max(300);
const imageSlotSchema = z
  .object({
    kind: z.literal("image"),
    source: z.enum(["ai_generated", "sourced"]),
    aspectRatio: z.string().regex(/^[0-9]+:[0-9]+$/),
    alt: z.string().min(1).max(160),
    prompt: z.string().max(600).optional(),
    searchQuery: z.string().max(200).optional(),
    licenceNote: z.string().max(300).optional(),
    url: z.string().max(2000).optional(),
  })
  .strip();

/** zod schema for one DynamicQuizQuestion, with per-type checks so every question is gradable. */
export const dynamicQuestionSchema = z
  .object({
    id: z.string().min(1).max(60),
    type: z.enum([
      "single", "multiple", "true_false", "image_choice", "matching", "classification", "ordering", "fill_blank", "short_answer",
      "numerical", "diagram_label", "evidence_interpretation", "multi_step", "scenario_priority", "extended_response",
      "spoken_performance", "practical_portfolio",
    ]),
    prompt: z.string().min(3).max(600),
    stimulus: z.string().max(1500).optional(),
    points: z.number().int().min(1).max(100).default(1),
    hint: z.string().max(400).optional(),
    explanation: z.string().max(800).optional(),
    options: z.array(short).min(2).max(8).optional(),
    correctIndex: z.number().int().min(0).max(7).optional(),
    correctIndexes: z.array(z.number().int().min(0).max(7)).min(1).max(8).optional(),
    imageOptions: z.array(z.object({ id: z.string().min(1).max(60), label: short, imageUrl: z.string().max(2000).optional(), alt: short })).min(2).max(8).optional(),
    answerBool: z.boolean().optional(),
    accepted: z.array(short).min(1).max(10).optional(),
    allowDictation: z.boolean().optional(),
    pairs: z.array(z.object({ left: short, right: short })).min(2).max(8).optional(),
    categories: z.array(short).min(2).max(8).optional(),
    itemsToClassify: z.array(z.object({ id: z.string().min(1).max(60), label: short, correctCategory: short })).min(2).max(20).optional(),
    diagramTargets: z.array(z.object({ id: z.string().min(1).max(60), label: short, accepted: z.array(short).min(1).max(10) })).min(1).max(20).optional(),
    stepPrompts: z.array(z.object({ id: z.string().min(1).max(60), prompt: z.string().min(1).max(500), accepted: z.array(short).min(1).max(10) })).min(1).max(10).optional(),
    numericAnswer: z.number().finite().optional(),
    numericTolerance: z.number().finite().min(0).optional(),
    unit: z.string().max(40).optional(),
    minWords: z.number().int().min(0).max(5000).optional(),
    maxWords: z.number().int().min(0).max(10000).optional(),
    rubricCriteria: z.array(z.string().min(1).max(300)).max(10).optional(),
    requiresConsent: z.boolean().optional(),
    images: z.record(z.string().max(60), imageSlotSchema).optional(),
  })
  .strip()
  .superRefine((q, ctx) => {
    const need = (ok: boolean, msg: string) => {
      if (!ok) ctx.addIssue({ code: "custom", message: msg });
    };
    const optLen = q.options?.length ?? 0;
    switch (q.type) {
      case "single":
      case "evidence_interpretation":
      case "scenario_priority":
        need(optLen >= 2 && q.correctIndex !== undefined && q.correctIndex < optLen, q.type + " needs options and a valid correctIndex");
        break;
      case "image_choice":
        need((q.imageOptions?.length ?? 0) >= 2 && q.correctIndex !== undefined && q.correctIndex < (q.imageOptions?.length ?? 0), "image_choice needs imageOptions and a valid correctIndex");
        break;
      case "multiple":
        need(optLen >= 2 && Boolean(q.correctIndexes?.length) && (q.correctIndexes ?? []).every((i) => i < optLen), "multiple needs options and valid correctIndexes");
        break;
      case "true_false":
        need(typeof q.answerBool === "boolean", "true_false needs answerBool");
        break;
      case "fill_blank":
      case "short_answer":
        need(Boolean(q.accepted?.length), q.type + " needs accepted answers");
        break;
      case "ordering":
        need(optLen >= 2, "ordering needs options in the correct order");
        break;
      case "matching":
        need((q.pairs?.length ?? 0) >= 2, "matching needs pairs");
        break;
      case "classification":
        need((q.categories?.length ?? 0) >= 2 && (q.itemsToClassify ?? []).length >= 2 && (q.itemsToClassify ?? []).every((it) => q.categories!.includes(it.correctCategory)), "classification needs categories and items whose correctCategory is one of them");
        break;
      case "numerical":
        need(typeof q.numericAnswer === "number", "numerical needs numericAnswer (a plain number)");
        break;
      case "diagram_label":
        need(Boolean(q.diagramTargets?.length), "diagram_label needs diagramTargets");
        break;
      case "multi_step":
        need(Boolean(q.stepPrompts?.length), "multi_step needs stepPrompts");
        break;
      default:
        break;
    }
  });

export type QuizTemplateChoice = QuizTemplateDefinition;

/** Picks varied, auto-gradable quiz templates for a lesson check (numbers favour numerical/UGX ones). */
export function chooseQuizTemplates(text: string, count: number, seed = 0): QuizTemplateDefinition[] {
  const pool = QUIZ_TEMPLATES.filter((t) => t.autoGraded && t.questionType !== "image_choice" && t.questionType !== "diagram_label");
  const wantsNumbers = /\b(ugx|\d[\d,]*|profit|cost|price|calculat|measure|kg|litres?)\b/i.test(text);
  const byType = new Map<string, QuizTemplateDefinition[]>();
  for (const t of pool) byType.set(t.questionType, [...(byType.get(t.questionType) ?? []), t]);
  const order = ["single", "true_false", "matching", "multiple", "ordering", "classification", "fill_blank", "scenario_priority", "evidence_interpretation", "multi_step"];
  if (wantsNumbers) order.splice(1, 0, "numerical");
  const picked: QuizTemplateDefinition[] = [];
  for (let i = 0; picked.length < count && i < order.length * 2; i++) {
    const type = order[(i + seed) % order.length];
    const list = byType.get(type);
    if (!list?.length) continue;
    const t = list[(seed + i) % list.length];
    if (!picked.includes(t)) picked.push(t);
  }
  return picked.slice(0, count);
}

export function buildQuizPrompt(templates: QuizTemplateDefinition[], ctx: TemplateContext, errors?: string[]): { system: string; user: string } {
  const system =
    "You are Peebee Learn's quiz writer. Write one quiz question per listed quiz template.\n\nGLOBAL RULES\n" +
    LEARN_TEMPLATE_GLOBAL_RULES.replace(/\{\{language\}\}/g, ctx.language || "English") +
    '\n\nOUTPUT: { "questions": DynamicQuizQuestion[] } in the listed order. Each question uses the template\'s type and required fields, ids q1, q2…, points 1, a short hint and a one-sentence explanation. Answers must be checkable from the lesson notes.';
  const user =
    "COURSE: " + ctx.courseTitle + "\nLESSON: " + ctx.lessonTitle + "\nLANGUAGE: " + (ctx.language || "English") +
    "\nKEY POINTS:\n" + ctx.lessonNotes.slice(0, 10).map((n) => "- " + n.slice(0, 300)).join("\n") +
    "\nQUIZ TEMPLATES:\n" +
    templates
      .map((t, i) => (i + 1) + ". " + t.quizTemplateId + " (type " + t.questionType + "): " + t.useWhen + " Rules: " + t.generationRules.join("; ") + ". Required: " + t.requiredFields.join(", ") + ". Example: " + JSON.stringify(t.example).slice(0, 700))
      .join("\n") +
    (errors?.length ? "\nYOUR LAST ANSWER FAILED VALIDATION:\n" + errors.map((e) => "- " + e).join("\n") : "") +
    "\nReturn the JSON now.";
  return { system, user };
}

export function validateQuizQuestions(raw: unknown, templates: QuizTemplateDefinition[]): { questions: DynamicQuizQuestion[]; errors: string[] } {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { questions?: unknown }).questions) ? ((raw as { questions: unknown[] }).questions) : [];
  const questions: DynamicQuizQuestion[] = [];
  const errors: string[] = [];
  list.slice(0, templates.length + 2).forEach((q, i) => {
    const expected = templates[i]?.questionType;
    const withType = q && typeof q === "object" && expected && !(q as { type?: unknown }).type ? { ...(q as object), type: expected } : q;
    const parsed = dynamicQuestionSchema.safeParse(withType);
    if (parsed.success) questions.push({ ...(parsed.data as DynamicQuizQuestion), id: "q" + (questions.length + 1) });
    else errors.push("question " + (i + 1) + ": " + parsed.error.issues.map((x) => x.message).join("; ").slice(0, 300));
  });
  if (!list.length) errors.push("Return an object with a questions array");
  return { questions, errors };
}

/** Writes a short practice check (DynamicQuizData) for one lesson, or null when nothing valid came back. */
export async function writeQuizCheck(input: { ctx: TemplateContext; call: ModelCaller; count?: number; seed?: number }): Promise<{ quiz: DynamicQuizData; templateIds: string[] } | null> {
  const templates = chooseQuizTemplates(input.ctx.lessonNotes.join(" ") + " " + input.ctx.lessonTitle, input.count ?? 3, input.seed ?? 0);
  if (!templates.length) return null;
  let errors: string[] | undefined;
  for (let i = 0; i < 2; i++) {
    try {
      const { system, user } = buildQuizPrompt(templates, input.ctx, errors);
      const text = await input.call(system, user, 1800);
      const res = validateQuizQuestions(extractJson(text), templates);
      if (res.questions.length && res.errors.length === 0) return { quiz: quickCheck(input.ctx.lessonTitle, res.questions), templateIds: templates.map((t) => t.quizTemplateId) };
      if (i === 1 && res.questions.length) return { quiz: quickCheck(input.ctx.lessonTitle, res.questions), templateIds: templates.map((t) => t.quizTemplateId) };
      errors = res.errors;
    } catch (err) {
      errors = [err instanceof Error ? err.message.slice(0, 200) : "Model call failed"];
    }
  }
  return null;
}

export function quickCheck(lessonTitle: string, questions: DynamicQuizQuestion[]): DynamicQuizData {
  return {
    id: "check-" + lessonTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40),
    title: "Quick check",
    subtitle: lessonTitle.slice(0, 120),
    mode: "practice",
    policyVersion: "template-pack-2027.1",
    passingScorePercent: 60,
    allowHints: true,
    allowRetry: true,
    showImmediateFeedback: true,
    questions,
  };
}

/** Offline variant for the mock provider and tests: uses each template's validated example payload. */
export function exampleTemplateBlock(templateId: string): Record<string, unknown> | null {
  const g = templateGuide(templateId);
  if (!g) return null;
  const res = validateTemplatePayload(templateId, g.example);
  return res.success ? res.data : null;
}

export function exampleQuizCheck(lessonTitle: string, seed = 0): DynamicQuizData {
  const templates = chooseQuizTemplates(lessonTitle, 3, seed);
  const { questions } = validateQuizQuestions({ questions: templates.map((t) => t.example) }, templates);
  return quickCheck(lessonTitle, questions);
}
