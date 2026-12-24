import { getOptions } from "../../lib/option-settings.js";
import { LEARN_STUDIO_OPTIONS } from "../options.js";
import { getLearnAiConfig, type LearnAiConfig } from "../learning-ai-config.js";

export type LearnStudioResolvedConfig = {
  enabled: boolean;
  marketplaceEnabled: boolean;
  textProvider: string;
  outlineProvider: string;
  lessonProvider: string;
  quizProvider: string;
  imageProvider: string;
  videoProvider: string;
  ttsPrimary: string;
  sttProvider: string;
  activeLanguages: string[];
  allowOpenSourceFallback: boolean;
  learningAi: LearnAiConfig;
  platformFeePct: number;
  passScorePct: number;
  meritScorePct: number;
  distinctionScorePct: number;
  maxModules: number;
  generationsPerDay: number;
  deepTrialPerDay: number;
  ttsRequestsPerHour: number;
  sttRequestsPerHour: number;
  minPayoutUgx: number;
};

export async function getLearnStudioOptions(): Promise<LearnStudioResolvedConfig> {
  const [opts, learningAi] = await Promise.all([
    getOptions(LEARN_STUDIO_OPTIONS.map((o) => o.key)),
    getLearnAiConfig(),
  ]);

  // Dedicated Learning AIs config drives each objective (open-source defaults preserved intact).
  const outlineProvider = (process.env.AI_TEXT_PROVIDER || learningAi.objectives.research_outline.provider || "cf-llama-3.3-70b").trim();
  const lessonProvider = (process.env.AI_TEXT_PROVIDER || learningAi.objectives.lesson_writing.provider || "cf-llama-3.3-70b").trim();
  const quizProvider = (process.env.AI_TEXT_PROVIDER || learningAi.objectives.quiz_assessment.provider || "cf-llama-3.3-70b").trim();
  const textProvider = lessonProvider;
  const imageProvider = (process.env.AI_IMAGE_PROVIDER || learningAi.objectives.visuals.provider || "wikimedia-only").trim();
  const videoProvider = (process.env.AI_VIDEO_PROVIDER || String(opts.learn_studio_video_provider || "disabled")).trim();
  const ttsPrimary = (process.env.AI_TTS_PRIMARY || learningAi.objectives.narration_tts.provider || "kokoro-onnx").trim();
  const sttProvider = (process.env.AI_STT_PROVIDER || learningAi.objectives.voice_stt.provider || "whisper-cf").trim();

  const passScorePct = Number(opts.learn_studio_pass_score_pct ?? 60);
  const meritScorePct = Math.max(passScorePct, Number(opts.learn_studio_merit_score_pct ?? 75));
  const distinctionScorePct = Math.max(meritScorePct, Number(opts.learn_studio_distinction_score_pct ?? 90));

  return {
    enabled: Boolean(opts.learn_studio_enabled),
    marketplaceEnabled: Boolean(opts.learn_studio_marketplace_enabled),
    textProvider,
    outlineProvider,
    lessonProvider,
    quizProvider,
    imageProvider,
    videoProvider,
    ttsPrimary,
    sttProvider,
    activeLanguages: learningAi.activeLanguages,
    allowOpenSourceFallback: learningAi.allowOpenSourceFallback,
    learningAi,
    platformFeePct: Number(opts.learn_studio_platform_fee_pct ?? 15),
    passScorePct,
    meritScorePct,
    distinctionScorePct,
    maxModules: Number(opts.learn_studio_max_modules ?? 8),
    generationsPerDay: Number(opts.learn_studio_generations_per_day ?? 10),
    deepTrialPerDay: Number(opts.learn_studio_deep_trial_per_day ?? 1),
    ttsRequestsPerHour: Number(opts.learn_studio_tts_requests_per_hour ?? 60),
    sttRequestsPerHour: Number(opts.learn_studio_stt_requests_per_hour ?? 40),
    minPayoutUgx: Number(opts.learn_studio_min_payout_ugx ?? 10000),
  };
}
