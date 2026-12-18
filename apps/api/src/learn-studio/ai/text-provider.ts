import type { TextProvider } from "@peebee/shared";
import { z } from "zod";
import { getAiBinding, isAiConfigured } from "../../ai/binding.js";
import { withFeatureKey } from "../../ai/features.js";
import { GeminiApiError } from "../../speech/ai-keys.js";
import {
  buildFallbackCourse,
  inferSafetyDisclaimer,
  toSpokenNarration,
  type GeneratedCoursePayload,
} from "./curriculum-fallback.js";
import { researchTopicForCourse, type ResearchDossier } from "./research.js";

const GEMINI_COURSE_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"] as const;

const slideSchema = z
  .object({
    id: z.string().default(() => crypto.randomUUID().replace(/-/g, "").slice(0, 10)),
    heading: z.string().min(1).max(200),
    bullets: z.array(z.string().min(1).max(400)).min(1).max(6),
    takeaway: z.string().min(1).max(400),
    visualPrompt: z.string().max(400).optional(),
    template: z
      .enum([
        "hero_cover",
        "pointers_grid",
        "process_flow",
        "split_spotlight",
        "stat_impact",
        "myth_vs_fact",
        "timeline_story",
        "interactive_poll",
        "scenario_quiz",
        "cheat_sheet",
      ])
      .optional(),
    tag: z.string().max(80).optional(),
    subtitle: z.string().max(260).optional(),
    captions: z
      .array(
        z.object({
          id: z.string().default(() => crypto.randomUUID().replace(/-/g, "").slice(0, 8)),
          text: z.string().min(1).max(320),
          highlightIndex: z.number().int().min(0).max(10).nullable().default(null),
          estSeconds: z.number().min(2).max(15).default(5),
        }),
      )
      .optional(),
  })
  .passthrough();

const questionSchema = z.object({
  topicTag: z.string().min(1).max(120).default("Core concept"),
  prompt: z.string().min(4).max(500),
  options: z.array(z.string().min(1).max(300)).min(2).max(6),
  correctIndex: z.number().int().min(0).max(5),
  explanation: z.string().min(1).max(600),
});

export const generatedCourseSchema = z.object({
  title: z.string().min(2).max(180),
  description: z.string().min(4).max(2000),
  category: z.string().min(2).max(80).default("General"),
  difficulty: z.string().min(2).max(40).default("Beginner"),
  safetyDisclaimer: z.string().max(1000).default(""),
  modules: z
    .array(
      z.object({
        title: z.string().min(2).max(180),
        summary: z.string().max(1000).default(""),
        lessons: z
          .array(
            z.object({
              title: z.string().min(2).max(180),
              lessonType: z.enum(["slides", "audio", "poll", "video", "notes"]).default("slides"),
              estimatedMinutes: z.number().int().min(1).max(120).default(6),
              slides: z.array(slideSchema).min(1).max(8),
              studyNotes: z.string().min(4).max(8000),
              poll: z
                .object({
                  question: z.string().min(2).max(400),
                  options: z.array(z.string().min(1).max(200)).min(2).max(6),
                  reflectionPrompt: z.string().max(300).optional(),
                })
                .default({
                  question: "Which concept from this lesson stood out most to you?",
                  options: ["The core mechanism", "Real-world example", "Common misconception", "Practical takeaway"],
                }),
              audioScript: z.string().min(10).max(8000),
              visualPrompt: z.string().max(400).default(""),
              videoPrompt: z.string().max(400).optional(),
              questions: z.array(questionSchema).min(1).max(8),
            }),
          )
          .min(1)
          .max(6),
      }),
    )
    .min(1)
    .max(12),
  finalExam: z.array(questionSchema).min(3).max(25),
});

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  const slice = firstBrace >= 0 && lastBrace > firstBrace ? candidate.slice(firstBrace, lastBrace + 1) : candidate;
  return JSON.parse(slice);
}

/**
 * Coerces minor LLM shape/length quirks so we NEVER discard a genuinely smart LLM course
 * over a slightly long heading or missing optional field.
 */
function coerceLlmCoursePayload(rawObj: unknown, topic: string, dossier: ResearchDossier): unknown {
  if (!rawObj || typeof rawObj !== "object") return rawObj;
  const obj = rawObj as Record<string, unknown>;
  const clamp = (v: unknown, max: number, fallback = ""): string => {
    const s = typeof v === "string" && v.trim() ? v.trim() : fallback;
    return s.length > max ? `${s.slice(0, max - 1).trim()}…` : s;
  };

  const sourcesNote =
    dossier.sources.length > 0
      ? `\n\nResearched References:\n${dossier.sources.map((s) => `• ${s.title} (${s.url})`).join("\n")}`
      : "";

  const rawModules = Array.isArray(obj.modules) ? obj.modules : [];
  const modules = rawModules.map((mRaw, mi) => {
    const m = (mRaw && typeof mRaw === "object" ? mRaw : {}) as Record<string, unknown>;
    const rawLessons = Array.isArray(m.lessons) ? m.lessons : [];
    const lessons = rawLessons.map((lRaw, li) => {
      const l = (lRaw && typeof lRaw === "object" ? lRaw : {}) as Record<string, unknown>;
      const lessonTitle = clamp(l.title, 175, `Lesson ${mi + 1}.${li + 1}`);
      const rawSlides = Array.isArray(l.slides) ? l.slides : [];
      const slides = (rawSlides.length > 0 ? rawSlides : [{ heading: lessonTitle, bullets: [lessonTitle], takeaway: lessonTitle }])
        .slice(0, 6)
        .map((sRaw, si) => {
          const s = (sRaw && typeof sRaw === "object" ? sRaw : {}) as Record<string, unknown>;
          const rawBullets = Array.isArray(s.bullets) ? s.bullets.map((b) => clamp(b, 380)).filter(Boolean) : [];
          const bullets = rawBullets.length > 0 ? rawBullets.slice(0, 5) : [lessonTitle];
          return {
            ...s,
            id: typeof s.id === "string" && s.id.trim() ? s.id : `sl-${mi}-${li}-${si}`,
            heading: clamp(s.heading, 190, lessonTitle),
            bullets,
            takeaway: clamp(s.takeaway, 380, bullets[0] || lessonTitle),
            visualPrompt: s.visualPrompt ? clamp(s.visualPrompt, 380) : undefined,
            tag: s.tag ? clamp(s.tag, 75) : undefined,
            subtitle: s.subtitle ? clamp(s.subtitle, 240) : undefined,
          };
        });

      const rawQs = Array.isArray(l.questions) ? l.questions : [];
      const questions = rawQs
        .filter((q) => q && typeof q === "object")
        .slice(0, 6)
        .map((qRaw) => {
          const q = qRaw as Record<string, unknown>;
          const opts = Array.isArray(q.options) ? q.options.map((o) => clamp(o, 280)).filter(Boolean).slice(0, 4) : [];
          while (opts.length < 4) opts.push(`Option ${opts.length + 1}`);
          const ci = typeof q.correctIndex === "number" ? Math.min(Math.max(0, Math.round(q.correctIndex)), opts.length - 1) : 0;
          return {
            topicTag: clamp(q.topicTag, 100, lessonTitle),
            prompt: clamp(q.prompt, 480, `Which statement best explains ${lessonTitle}?`),
            options: opts,
            correctIndex: ci,
            explanation: clamp(q.explanation, 580, "Review the lesson explanation for the key detail."),
          };
        });

      const baseNotes = clamp(l.studyNotes, 6500, `${lessonTitle}\n\n${slides.map((s) => `${s.heading}: ${s.bullets.join(" ")}`).join("\n")}`);
      return {
        title: lessonTitle,
        lessonType: ["slides", "audio", "poll", "video", "notes"].includes(String(l.lessonType))
          ? l.lessonType
          : "slides",
        estimatedMinutes: typeof l.estimatedMinutes === "number" ? Math.min(60, Math.max(2, Math.round(l.estimatedMinutes))) : 6,
        slides,
        studyNotes: mi === rawModules.length - 1 && li === rawLessons.length - 1 ? `${baseNotes}${sourcesNote}` : baseNotes,
        poll: l.poll && typeof l.poll === "object" ? l.poll : undefined,
        audioScript: clamp(
          l.audioScript,
          7500,
          slides.map((s) => `${s.heading}. ${s.bullets.join(". ")}. ${s.takeaway}`).join(" "),
        ),
        visualPrompt: clamp(l.visualPrompt, 380, `Authentic photograph illustrating ${lessonTitle}`),
        questions: questions.length > 0 ? questions : [
          {
            topicTag: lessonTitle,
            prompt: `Which key takeaway summarizes ${lessonTitle}?`,
            options: [slides[0]?.takeaway || lessonTitle, "Unrelated assumption", "Skipping verification", "Ignoring core principles"],
            correctIndex: 0,
            explanation: slides[0]?.takeaway || lessonTitle,
          },
        ],
      };
    });

    return {
      title: clamp(m.title, 175, `Module ${mi + 1}`),
      summary: clamp(m.summary, 950, ""),
      lessons,
    };
  });

  const rawFinal = Array.isArray(obj.finalExam) ? obj.finalExam : [];
  const finalExam = rawFinal
    .filter((q) => q && typeof q === "object")
    .slice(0, 20)
    .map((qRaw) => {
      const q = qRaw as Record<string, unknown>;
      const opts = Array.isArray(q.options) ? q.options.map((o) => clamp(o, 280)).filter(Boolean).slice(0, 4) : [];
      while (opts.length < 4) opts.push(`Option ${opts.length + 1}`);
      const ci = typeof q.correctIndex === "number" ? Math.min(Math.max(0, Math.round(q.correctIndex)), opts.length - 1) : 0;
      return {
        topicTag: clamp(q.topicTag, 100, topic),
        prompt: clamp(q.prompt, 480, `Explain a core fact about ${topic}.`),
        options: opts,
        correctIndex: ci,
        explanation: clamp(q.explanation, 580, "Review the corresponding lesson for full context."),
      };
    });

  // If LLM returned fewer than 3 finalExam questions, harvest unique lesson questions
  if (finalExam.length < 3) {
    for (const m of modules) {
      for (const l of m.lessons) {
        for (const q of l.questions) {
          if (finalExam.length < 8) finalExam.push(q);
        }
      }
    }
  }

  return {
    title: clamp(obj.title, 175, topic),
    description: clamp(obj.description, 1900, `An in-depth, research-backed course on ${topic}.`),
    category: clamp(obj.category, 75, "General"),
    difficulty: clamp(obj.difficulty, 35, "Beginner"),
    safetyDisclaimer: clamp(obj.safetyDisclaimer, 950, ""),
    modules,
    finalExam,
  };
}

function normalizeGeneratedCourse(raw: GeneratedCoursePayload, topic: string): GeneratedCoursePayload {
  return {
    ...raw,
    safetyDisclaimer: inferSafetyDisclaimer(topic, raw.safetyDisclaimer),
    modules: raw.modules.map((m) => ({
      ...m,
      lessons: m.lessons.map((l) => ({
        ...l,
        audioScript: toSpokenNarration(l.audioScript),
        questions: l.questions.map((q) => ({
          ...q,
          correctIndex: Math.min(Math.max(0, q.correctIndex), Math.max(0, q.options.length - 1)),
        })),
      })),
    })),
    finalExam: raw.finalExam.map((q) => ({
      ...q,
      correctIndex: Math.min(Math.max(0, q.correctIndex), Math.max(0, q.options.length - 1)),
    })),
  };
}

const LECTURER_SYSTEM_PROMPT = `You are a brilliant, deeply knowledgeable university lecturer and Gemini NotebookLM-style educator creating an original, research-backed course for Peebee Learn.

QUALITY STANDARDS (CRITICAL — READ CAREFULLY):
1. ZERO ROBOTIC FILLER & ZERO REPETITION:
   - NEVER write lazy generic titles like "Core Concepts & Mental Model", "Practical Guide", "Step-by-Step Daily Execution", "Action Checklist", or "Why X Matters".
   - Every module title and lesson title MUST be specific, concrete, and unique to the actual subject matter (e.g. for "The Creation of Plastics": "From Crude Oil & Naphtha to Monomers", "Cracking & Polymerization Explained", "Thermoplastics vs. Thermosets", "Injection Molding, Extrusion & Recycling Reality").
   - NEVER repeat the same sentence patterns across lessons. NEVER write "In this lesson we explore...", "Understand the core principles behind...", "Tailored for everyday learners...", or "Consistent small habits outperform guesswork".
2. NATURAL, CONVERSATIONAL LECTURER SCRIPTS (NotebookLM Quality):
   - Write each lesson's \`audioScript\` like a warm, sharp human teacher speaking directly to a curious student: open with a hook, surprising fact, or relatable everyday question; use vivid real-world analogies; explain the actual mechanism/history/numbers from the research brief; transition smoothly between ideas.
   - NO markdown symbols (*, #, _, \`), NO bullet lists, NO emojis inside \`audioScript\`.
3. GROUNDED IN REAL FACTS & RESEARCH:
   - Use the provided RESEARCH DOSSIER facts, dates, chemical/technical terms, mechanisms, and real-world numbers. Teach genuine domain substance—not vague platitudes.
   - Cite the real researched sources in the final lesson's \`studyNotes\`.
4. DISTINCT, THOUGHTFUL QUIZZES:
   - Every quiz and final exam question MUST test a real, specific fact, cause-and-effect relationship, or practical scenario from the subject—NEVER generic meta-questions like "What is the primary goal of Module 1?".
   - All 4 options must be plausible and domain-specific, with a crisp 1–2 sentence explanation.
5. CRISP VISUAL SLIDES + SYNCED CAPTIONS:
   - Keep slide headings <= 55 chars and bullets <= 85 chars (3 crisp bullets per slide).
   - Pick fitting templates ("hero_cover", "pointers_grid", "process_flow", "split_spotlight", "stat_impact", "myth_vs_fact", "timeline_story", "cheat_sheet").
   - Break narration into 3–5 short spoken \`captions[]\` (8–16 words each) with 0-based \`highlightIndex\` matching the bullet being explained.
   - Write concrete photography-style \`visualPrompt\` descriptions with NO embedded text.

STRUCTURE (4 MODULES — Hybrid 11-Stage Blueprint):
- Module 1: Orientation & Big Picture (1 focused intro/hook lesson with real context poll + 3 purpose questions)
- Module 2: Foundations & How It Works (1–2 distinct foundational lessons with real mechanisms + questions)
- Module 3: Deep Dive & Real-World Mastery (2–3 distinct applied/advanced lessons with worked examples, myths vs facts, pitfalls + questions)
- Module 4: Synthesis, Review Cheat Sheet & References (1 crisp summary lesson with key takeaways, readiness checklist, and researched citations)
- \`finalExam\`: 8–12 cumulative, domain-specific scenario & fact questions covering all modules.

Match the exact language of the user's topic prompt. Return ONLY raw valid JSON (no markdown fences, no commentary) using this exact shape:
{
  "title": string,
  "description": string,
  "category": string,
  "difficulty": string,
  "safetyDisclaimer": string,
  "modules": [{
    "title": string,
    "summary": string,
    "lessons": [{
      "title": string,
      "lessonType": "slides" | "audio" | "poll" | "notes",
      "estimatedMinutes": 6,
      "slides": [{
        "heading": string,
        "template": "split_spotlight",
        "tag": string,
        "subtitle": string,
        "bullets": [string],
        "takeaway": string,
        "visualPrompt": string,
        "captions": [{ "text": string, "highlightIndex": 0, "estSeconds": 5 }]
      }],
      "studyNotes": string,
      "poll": { "question": string, "options": [string], "reflectionPrompt": string },
      "audioScript": string,
      "visualPrompt": string,
      "questions": [{ "topicTag": string, "prompt": string, "options": [string], "correctIndex": 0, "explanation": string }]
    }]
  }],
  "finalExam": [{ "topicTag": string, "prompt": string, "options": [string], "correctIndex": 0, "explanation": string }]
}`;

export class SwappableTextProvider implements TextProvider {
  public readonly name: string;
  private readonly override?: (prompt: string, schema: unknown) => Promise<unknown>;

  constructor(
    provider: string,
    override?: (prompt: string, schema: unknown) => Promise<unknown>,
  ) {
    this.name = provider;
    this.override = override;
  }

  private async callModel(system: string, userMessage: string, maxTokens: number): Promise<string> {
    const withTimeout = <R>(promise: Promise<R>, ms: number, label: string): Promise<R> =>
      Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
        }),
      ]);

    // Primary: Google Gemini via Peebee's Admin AI Key Pool (learn_generation / shared) + GEMINI_API_KEY env fallback
    if (this.name === "gemini" || this.name === "gemini-2.5-flash") {
      for (const candidateModel of GEMINI_COURSE_MODELS) {
        try {
          const text = await withFeatureKey("learn_generation", candidateModel, async (apiKey) => {
            const res = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidateModel)}:generateContent`,
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "x-goog-api-key": apiKey,
                },
                signal: AbortSignal.timeout(45_000),
                body: JSON.stringify({
                  systemInstruction: { parts: [{ text: system }] },
                  contents: [{ role: "user", parts: [{ text: userMessage }] }],
                  generationConfig: {
                    responseMimeType: "application/json",
                    temperature: 0.7,
                    maxOutputTokens: Math.max(maxTokens, 8192),
                  },
                }),
              },
            );
            if (!res.ok) {
              const errBody = await res.text().catch(() => "");
              throw new GeminiApiError(res.status, errBody, `learn course generation (${candidateModel})`);
            }
            const data = (await res.json()) as {
              candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
            };
            return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
          });
          if (text) return text;
        } catch (err) {
          console.warn(`Learn Studio Gemini (${candidateModel}) failed, trying next model:`, err);
        }
      }

      // If no Gemini key is available or all Gemini models fail, fall through to Cloudflare Llama 3.3 70B
      if (isAiConfigured()) {
        const ai = getAiBinding();
        const res = (await withTimeout(
          ai.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
            messages: [
              { role: "system", content: system },
              { role: "user", content: userMessage },
            ],
            max_tokens: maxTokens,
            temperature: 0.65,
          }),
          42_000,
          "Workers AI Llama 3.3 fallback",
        )) as { response?: unknown };
        return typeof res.response === "string"
          ? res.response
          : res.response
            ? JSON.stringify(res.response)
            : "";
      }
      return "";
    }

    if (this.name === "cf-llama-3.3-70b" || this.name === "cf-qwen-2.5-72b") {
      if (isAiConfigured()) {
        const ai = getAiBinding();
        const model =
          this.name === "cf-qwen-2.5-72b"
            ? process.env.AI_QWEN_MODEL || "@cf/qwen/qwen2.5-coder-32b-instruct"
            : "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
        const res = (await withTimeout(
          ai.run(model, {
            messages: [
              { role: "system", content: system },
              { role: "user", content: userMessage },
            ],
            max_tokens: maxTokens,
            temperature: 0.65,
          }),
          42_000,
          `Workers AI ${model}`,
        )) as { response?: unknown };
        return typeof res.response === "string"
          ? res.response
          : res.response
            ? JSON.stringify(res.response)
            : "";
      }
    } else if (this.name === "groq-llama-3.3-70b" && process.env.GROQ_API_KEY) {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
        },
        signal: AbortSignal.timeout(40_000),
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          response_format: { type: "json_object" },
          max_tokens: maxTokens,
          temperature: 0.65,
          messages: [
            { role: "system", content: system },
            { role: "user", content: userMessage },
          ],
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        return data.choices?.[0]?.message?.content ?? "";
      }
    } else if (this.name === "openai-gpt-4o" && process.env.OPENAI_API_KEY) {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        signal: AbortSignal.timeout(40_000),
        body: JSON.stringify({
          model: "gpt-4o",
          response_format: { type: "json_object" },
          max_tokens: maxTokens,
          temperature: 0.65,
          messages: [
            { role: "system", content: system },
            { role: "user", content: userMessage },
          ],
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        return data.choices?.[0]?.message?.content ?? "";
      }
    } else if (this.name === "claude-sonnet" && process.env.ANTHROPIC_API_KEY) {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": process.env.ANTHROPIC_API_KEY,
          "anthropic-version": "2023-06-01",
        },
        signal: AbortSignal.timeout(40_000),
        body: JSON.stringify({
          model: "claude-3-7-sonnet-latest",
          max_tokens: maxTokens,
          system,
          messages: [{ role: "user", content: userMessage }],
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { content?: Array<{ text?: string }> };
        return data.content?.map((c) => c.text ?? "").join("") ?? "";
      }
    }

    return "";
  }

  async generateCourseText<T>(prompt: string, schema: unknown): Promise<T> {
    if (this.override) {
      return (await this.override(prompt, schema)) as T;
    }

    const meta = parsePromptEnvelope(prompt);
    if (this.name === "mock") {
      return buildFallbackCourse(meta) as T;
    }

    // Phase A: Live NotebookLM-style Wikipedia research pass to ground the LLM in real facts
    const dossier = await researchTopicForCourse(meta.topic);
    const enrichedUserMessage = dossier.brief
      ? `${prompt}\n\n=== LIVE RESEARCH DOSSIER (USE THESE REAL FACTS, TERMS & SOURCES) ===\n${dossier.brief}`
      : prompt;

    // Phase B: Attempt full 6000-token synthesis; if JSON truncates, retry once with tighter scope so we NEVER drop into generic filler
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const userPayload =
          attempt === 0
            ? enrichedUserMessage
            : `${enrichedUserMessage}\n\nIMPORTANT: Keep JSON compact (1 slide per lesson, 2 questions per lesson, 6 finalExam questions) so the entire valid JSON object finishes cleanly without truncation.`;

        const rawText = await this.callModel(LECTURER_SYSTEM_PROMPT, userPayload, 6000);
        if (!rawText) break;

        const rawJson = extractJsonObject(rawText);
        const coerced = coerceLlmCoursePayload(rawJson, meta.topic, dossier);
        const parsed = generatedCourseSchema.parse(coerced);
        return normalizeGeneratedCourse(parsed, meta.topic) as T;
      } catch (err) {
        console.warn(
          `Learn Studio TextProvider (${this.name}) attempt ${attempt + 1} failed:`,
          err,
        );
      }
    }

    return buildFallbackCourse(meta) as T;
  }
}

function parsePromptEnvelope(prompt: string): {
  topic: string;
  audience?: string;
  language?: string;
  depth?: "short" | "standard" | "deep";
  maxModules?: number;
} {
  try {
    const parsed = JSON.parse(prompt) as {
      topic?: string;
      audience?: string;
      language?: string;
      depth?: "short" | "standard" | "deep";
      maxModules?: number;
    };
    if (parsed && typeof parsed.topic === "string") {
      return {
        topic: parsed.topic,
        audience: parsed.audience,
        language: parsed.language,
        depth: parsed.depth,
        maxModules: parsed.maxModules,
      };
    }
  } catch {
    /* plain text prompt */
  }
  return { topic: prompt.slice(0, 200) };
}
