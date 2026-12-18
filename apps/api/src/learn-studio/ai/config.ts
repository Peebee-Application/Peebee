import { getOptions } from "../../lib/option-settings.js";
import { LEARN_STUDIO_OPTIONS } from "../options.js";

export type LearnStudioResolvedConfig = {
  enabled: boolean;
  marketplaceEnabled: boolean;
  textProvider: string;
  imageProvider: string;
  videoProvider: string;
  ttsPrimary: string;
  sttProvider: string;
  platformFeePct: number;
  passScorePct: number;
  meritScorePct: number;
  distinctionScorePct: number;
  maxModules: number;
  generationsPerDay: number;
  ttsRequestsPerHour: number;
  sttRequestsPerHour: number;
  minPayoutUgx: number;
};

export async function getLearnStudioOptions(): Promise<LearnStudioResolvedConfig> {
  const opts = await getOptions(LEARN_STUDIO_OPTIONS.map((o) => o.key));

  // Environment variables override admin selections for 1-line provider swaps without code changes.
  const textProvider = (process.env.AI_TEXT_PROVIDER || String(opts.learn_studio_text_provider || "gemini-2.5-flash")).trim();
  const imageProvider = (process.env.AI_IMAGE_PROVIDER || String(opts.learn_studio_image_provider || "cf-flux-schnell")).trim();
  const videoProvider = (process.env.AI_VIDEO_PROVIDER || String(opts.learn_studio_video_provider || "disabled")).trim();
  const ttsPrimary = (process.env.AI_TTS_PRIMARY || String(opts.learn_studio_tts_primary || "kokoro-onnx")).trim();
  const sttProvider = (process.env.AI_STT_PROVIDER || String(opts.learn_studio_stt_provider || "whisper-cf")).trim();

  const passScorePct = Number(opts.learn_studio_pass_score_pct ?? 60);
  const meritScorePct = Math.max(passScorePct, Number(opts.learn_studio_merit_score_pct ?? 75));
  const distinctionScorePct = Math.max(meritScorePct, Number(opts.learn_studio_distinction_score_pct ?? 90));

  return {
    enabled: Boolean(opts.learn_studio_enabled),
    marketplaceEnabled: Boolean(opts.learn_studio_marketplace_enabled),
    textProvider,
    imageProvider,
    videoProvider,
    ttsPrimary,
    sttProvider,
    platformFeePct: Number(opts.learn_studio_platform_fee_pct ?? 15),
    passScorePct,
    meritScorePct,
    distinctionScorePct,
    maxModules: Number(opts.learn_studio_max_modules ?? 8),
    generationsPerDay: Number(opts.learn_studio_generations_per_day ?? 10),
    ttsRequestsPerHour: Number(opts.learn_studio_tts_requests_per_hour ?? 60),
    sttRequestsPerHour: Number(opts.learn_studio_stt_requests_per_hour ?? 40),
    minPayoutUgx: Number(opts.learn_studio_min_payout_ugx ?? 10000),
  };
}
