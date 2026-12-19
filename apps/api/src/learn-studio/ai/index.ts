import type { ImageProvider, STTService, TTSService, TextProvider, VideoProvider } from "@peebee/shared";
import { getLearnStudioOptions, type LearnStudioResolvedConfig } from "./config.js";
import { SwappableImageProvider } from "./image-provider.js";
import { SwappableSTTService, type SttTestHook } from "./stt-service.js";
import { SwappableTextProvider } from "./text-provider.js";
import { FourTierTTSService, type TtsTestHook } from "./tts-service.js";
import { SwappableVideoProvider } from "./video-provider.js";

export type LearnAiTestOverrides = {
  text?: (prompt: string, schema: unknown) => Promise<unknown>;
  image?: (prompt: string) => Promise<{ url: string; providerUsed: string }>;
  video?: (prompt: string) => Promise<{ url: string | null; providerUsed: string }>;
  tts?: TtsTestHook;
  ttsTimeoutMs?: number;
  stt?: SttTestHook;
};

let testOverrides: LearnAiTestOverrides | null = null;

/** Test-only hook for deterministic unit & integration testing. Never exposed to requests. */
export function setLearnAiTestOverrides(overrides: LearnAiTestOverrides | null): void {
  testOverrides = overrides;
}

export async function createLearnAiSuite(courseId?: string): Promise<{
  config: LearnStudioResolvedConfig;
  text: TextProvider;
  image: ImageProvider;
  video: VideoProvider;
  tts: FourTierTTSService;
  stt: STTService;
}> {
  const config = await getLearnStudioOptions();
  return {
    config,
    text: new SwappableTextProvider(config.textProvider, testOverrides?.text),
    image: new SwappableImageProvider(config.imageProvider, testOverrides?.image),
    video: new SwappableVideoProvider(config.videoProvider, testOverrides?.video),
    tts: new FourTierTTSService({
      primary: config.ttsPrimary,
      courseId,
      testHook: testOverrides?.tts,
      perProviderTimeoutMs: testOverrides?.ttsTimeoutMs,
    }),
    stt: new SwappableSTTService({
      provider: config.sttProvider,
      testHook: testOverrides?.stt,
    }),
  };
}
