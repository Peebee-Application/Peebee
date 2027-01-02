import { z } from "zod";

export const generateSchema = z.object({
  topic: z.string().trim().min(2).max(2000),
  requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/).optional(),
  learnerMode: z.enum(["quick", "deep_trial", "deep_paid"]).optional(),
  priorKnowledge: z.string().trim().max(400).optional(),
  curriculum: z.string().trim().max(160).optional(),
  studyTime: z.string().trim().max(120).optional(),
  audience: z.string().trim().max(200).default("Curious adult reading for themselves"),
  learningGoal: z.string().trim().max(500).optional(),
  misconceptions: z.string().trim().max(500).optional(),
  language: z.string().trim().min(1).max(60).optional(),
  voiceId: z.string().trim().min(1).max(80).optional(),
  depth: z.enum(["short", "standard", "deep"]).default("standard"),
  preset: z.enum(["mobile_default", "strict_academic"]).default("mobile_default"),
  category: z.string().trim().max(80).optional(),
  difficulty: z.string().trim().max(40).optional(),
  includeImages: z.boolean().default(true),
  includeAudio: z.boolean().default(true),
  includeVideo: z.boolean().default(false),
  useVoiceClone: z.boolean().default(false),
  wait: z.boolean().optional(),
});
