import type { TextProvider } from "@peebee/shared";
import { z } from "zod";
import { getAiBinding, isAiConfigured } from "../../ai/binding.js";
import { buildFallbackCourse, inferSafetyDisclaimer, toSpokenNarration, type GeneratedCoursePayload } from "./curriculum-fallback.js";

const slideSchema = z.object({
  id: z.string().default(() => crypto.randomUUID().replace(/-/g, "").slice(0, 10)),
  heading: z.string().min(1).max(160),
  bullets: z.array(z.string().min(1).max(400)).min(1).max(6),
  takeaway: z.string().min(1).max(400),
  visualPrompt: z.string().max(400).optional(),
});

const questionSchema = z.object({
  topicTag: z.string().min(1).max(100).default("Core concept"),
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
              studyNotes: z.string().min(4).max(6000),
              poll: z
                .object({
                  question: z.string().min(2).max(400),
                  options: z.array(z.string().min(1).max(200)).min(2).max(6),
                  reflectionPrompt: z.string().max(300).optional(),
                })
                .default({
                  question: "Which takeaway from this lesson is most useful to you?",
                  options: ["Key concept", "Practical checklist", "Safety reminder", "All of the above"],
                }),
              audioScript: z.string().min(10).max(6000),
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

  async generateCourseText<T>(prompt: string, schema: unknown): Promise<T> {
    if (this.override) {
      return (await this.override(prompt, schema)) as T;
    }

    const meta = parsePromptEnvelope(prompt);
    if (this.name === "mock") {
      return buildFallbackCourse(meta) as T;
    }

    try {
      const system =
        'You are an expert curriculum designer for Peebee Learn. Match the exact language of the user\'s topic prompt. Return ONLY raw valid JSON, no markdown fences, using this exact shape: { "title": string, "description": string, "category": string, "difficulty": string, "safetyDisclaimer": string, "modules": [{ "title": string, "summary": string, "lessons": [{ "title": string, "lessonType": "slides", "estimatedMinutes": 6, "slides": [{ "heading": string, "bullets": [string], "takeaway": string, "visualPrompt": string }], "studyNotes": string, "poll": { "question": string, "options": [string], "reflectionPrompt": string }, "audioScript": string, "visualPrompt": string, "questions": [{ "topicTag": string, "prompt": string, "options": [string], "correctIndex": 0, "explanation": string }] }] }], "finalExam": [{ "topicTag": string, "prompt": string, "options": [string], "correctIndex": 0, "explanation": string }] }. Never include markdown symbols (*, #, `) inside audioScript; include a brief safetyDisclaimer for health, medical, legal, or financial topics.';

      const withTimeout = <R>(promise: Promise<R>, ms: number, label: string): Promise<R> =>
        Promise.race([
          promise,
          new Promise<never>((_, reject) => {
            setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
          }),
        ]);

      let rawText = "";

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
                { role: "user", content: prompt },
              ],
              max_tokens: 2600,
            }),
            18_000,
            `Workers AI ${model}`,
          )) as { response?: unknown };
          rawText =
            typeof res.response === "string"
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
          signal: AbortSignal.timeout(20_000),
          body: JSON.stringify({
            model: "llama-3.3-70b-versatile",
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: system },
              { role: "user", content: prompt },
            ],
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
          rawText = data.choices?.[0]?.message?.content ?? "";
        }
      } else if (this.name === "openai-gpt-4o" && process.env.OPENAI_API_KEY) {
        const res = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
          },
          signal: AbortSignal.timeout(20_000),
          body: JSON.stringify({
            model: "gpt-4o",
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: system },
              { role: "user", content: prompt },
            ],
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
          rawText = data.choices?.[0]?.message?.content ?? "";
        }
      } else if (this.name === "claude-sonnet" && process.env.ANTHROPIC_API_KEY) {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": process.env.ANTHROPIC_API_KEY,
            "anthropic-version": "2023-06-01",
          },
          signal: AbortSignal.timeout(20_000),
          body: JSON.stringify({
            model: "claude-3-7-sonnet-latest",
            max_tokens: 2600,
            system,
            messages: [{ role: "user", content: prompt }],
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { content?: Array<{ text?: string }> };
          rawText = data.content?.map((c) => c.text ?? "").join("") ?? "";
        }
      }

      if (rawText) {
        const parsed = generatedCourseSchema.parse(extractJsonObject(rawText));
        return normalizeGeneratedCourse(parsed, meta.topic) as T;
      }
    } catch (err) {
      console.warn(`Learn Studio TextProvider (${this.name}) fell back to deterministic generator:`, err);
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
