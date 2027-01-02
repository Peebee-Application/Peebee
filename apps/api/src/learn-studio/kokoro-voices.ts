export type KokoroVoiceOption = {
  id: string;
  name: string;
  accent: "US" | "UK";
  gender: "Female" | "Male";
  langCode: "a" | "b";
  warmComment: string;
  sampleText: string;
};

export const KOKORO_CURATED_VOICES: readonly KokoroVoiceOption[] = [
  {
    id: "bf_emma",
    name: "Emma",
    accent: "UK",
    gender: "Female",
    langCode: "b",
    warmComment: "Warm, articulate, and reassuring — feels like a thoughtful tutor sitting beside you.",
    sampleText: "Hey, I'm Emma, ready and excited about your learning journey. Let's get started!",
  },
  {
    id: "af_heart",
    name: "Heart",
    accent: "US",
    gender: "Female",
    langCode: "a",
    warmComment: "Clear, friendly, and naturally engaging — great for everyday courses and deep dives.",
    sampleText: "Hey, I'm Heart, ready and excited about your learning journey. Let's get started!",
  },
  {
    id: "am_michael",
    name: "Michael",
    accent: "US",
    gender: "Male",
    langCode: "a",
    warmComment: "Steady, confident, and conversational — ideal for business, tech, and practical guides.",
    sampleText: "Hey, I'm Michael, ready and excited about your learning journey. Let's get started!",
  },
  {
    id: "bm_george",
    name: "George",
    accent: "UK",
    gender: "Male",
    langCode: "b",
    warmComment: "Calm, polished, and authoritative — shines on history, finance, and exam prep.",
    sampleText: "Hey, I'm George, ready and excited about your learning journey. Let's get started!",
  },
  {
    id: "af_bella",
    name: "Bella",
    accent: "US",
    gender: "Female",
    langCode: "a",
    warmComment: "Bright, encouraging, and upbeat — keeps momentum high across bite-sized lessons.",
    sampleText: "Hey, I'm Bella, ready and excited about your learning journey. Let's get started!",
  },
  {
    id: "am_adam",
    name: "Adam",
    accent: "US",
    gender: "Male",
    langCode: "a",
    warmComment: "Relaxed, approachable, and easy to follow — great for longer listening sessions.",
    sampleText: "Hey, I'm Adam, ready and excited about your learning journey. Let's get started!",
  },
  {
    id: "bf_alice",
    name: "Alice",
    accent: "UK",
    gender: "Female",
    langCode: "b",
    warmComment: "Crisp, gentle, and easy on the ears — lovely for storytelling and cultural topics.",
    sampleText: "Hey, I'm Alice, ready and excited about your learning journey. Let's get started!",
  },
  {
    id: "bm_daniel",
    name: "Daniel",
    accent: "UK",
    gender: "Male",
    langCode: "b",
    warmComment: "Clear, measured, and composed — makes complex concepts feel effortless.",
    sampleText: "Hey, I'm Daniel, ready and excited about your learning journey. Let's get started!",
  },
] as const;

export const DEFAULT_KOKORO_VOICE_ID = "af_heart";

export function findKokoroVoice(voiceId?: string | null): KokoroVoiceOption {
  const clean = (voiceId || "").trim().toLowerCase();
  return (
    KOKORO_CURATED_VOICES.find((v) => v.id === clean) ??
    KOKORO_CURATED_VOICES.find((v) => v.id === DEFAULT_KOKORO_VOICE_ID)!
  );
}

export function kokoroLangCodeForVoice(voiceId?: string | null): "a" | "b" {
  const clean = (voiceId || "").trim().toLowerCase();
  if (clean.startsWith("bf_") || clean.startsWith("bm_")) return "b";
  return "a";
}
