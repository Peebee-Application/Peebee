import type { SettingDef } from "../lib/option-registry.js";

const bool = (
  key: string,
  label: string,
  description: string,
  value = false,
): SettingDef => ({
  key,
  label,
  description,
  module: "lms",
  kind: "bool",
  default: value,
});

const integer = (
  key: string,
  label: string,
  description: string,
  value: number,
  min: number,
  max: number,
  unit?: string,
): SettingDef => ({
  key,
  label,
  description,
  module: "lms",
  kind: "int",
  default: value,
  min,
  max,
  ...(unit ? { unit } : {}),
});

export const LEARN_STUDIO_OPTIONS: SettingDef[] = [
  integer("learn_studio_visual_search_per_day","Licensed visual searches per provider","Per-account lookup limit for public image collections in Studio.",80,1,500),
  integer("learn_studio_open_images_per_day","Studio open visual generation allowance","Per-provider daily open visual requests across Studio routes, including each variant. Zero disables generation.",25,0,200),
  bool("learn_studio_deep_paid_enabled","Paid Deep Learn generation","Off until verified purchase and entitlement acceptance; free previews continue independently.",false),
  bool("learn_studio_deep_web_checkout_enabled","Deep Learn standalone web wallet checkout","Off until checkout, refunds and the Google Play channel separation have been accepted. Requires deployment readiness as well.",false),
  integer("learn_studio_deep_price_ugx","Deep Learn pass price","An explicit fixed-term price in UGX; zero means not offered.",0,0,10000000,"UGX"),
  integer("learn_studio_deep_duration_days","Deep Learn pass validity","Fixed term; no automatic renewal or debit.",30,1,365,"days"),
  integer("learn_studio_deep_paid_generations_per_day","Paid Deep Learn daily limit","Maximum personalized generations per entitled learner; no extra charge at limit.",3,0,20),
  integer("learn_studio_deep_paid_global_per_day","Paid Deep Learn global daily limit","Total daily paid generations, protecting model budgets.",50,0,1000),
  bool("learn_studio_block_rewrite_enabled","AI Studio selected-block rewrite","Allows explicitly selected educational copy to be rewritten by one approved model. Off until operating costs are approved.",false),
  integer("learn_studio_block_rewrite_per_day","Studio rewrites per provider","Daily model-call ceiling per provider; zero disables rewrites.",5,0,50),
  integer("learn_studio_block_rewrite_global_per_day","Studio global daily rewrite limit","Total new model calls for selected-block rewrites.",50,0,1000),
  {key:"learn_studio_block_rewrite_model",module:"lms",kind:"enum",label:"Studio block rewrite model",
    description:"One approved model, never a paid fallback.",default:"cf-qwen3-30b-a3b",options:[
      {value:"cf-qwen3-30b-a3b",label:"Qwen3 30B A3B (Cloudflare Workers AI)",built:true,recommended:true},
      {value:"groq-gpt-oss-20b",label:"GPT-OSS 20B (Groq)",built:true}
    ]},
  bool("learn_studio_tutor_enabled", "AI study tutor (approved preview only)", "Allows a capped, lesson-grounded model response for the owner's Deep Learn preview. Off until AI operating costs and safeguarding are approved.", false),
  integer("learn_studio_tutor_requests_per_day","Tutor requests per learner per day","Maximum new model calls for an eligible Deep Learn preview.",3,0,20),
  integer("learn_studio_tutor_global_per_day","Tutor requests across Peebee per day","Global model call ceiling; guided lesson review remains available at the limit.",50,0,1000),
  {
    key:"learn_studio_tutor_model",module:"lms",kind:"enum",label:"Study tutor model",
    description:"Only a single approved open-weight route is used. No automatic paid fallback.",
    default:"cf-qwen3-30b-a3b",
    options:[
      {value:"cf-qwen3-30b-a3b",label:"Qwen3 30B A3B (Cloudflare Workers AI)",built:true,recommended:true},
      {value:"groq-gpt-oss-20b",label:"GPT-OSS 20B (Groq)",built:true}
    ]
  },

  bool(
    "learn_studio_enabled",
    "AI Course Studio & Marketplace",
    "Enables prompt-to-course AI generation, interactive course player, assessments, certificates, and creator marketplace after migration 0207.",
    true,
  ),
  bool(
    "learn_studio_marketplace_enabled",
    "Learn Studio public marketplace",
    "Lets creators publish courses publicly on /explore and /c/[slug] and accept payments.",
    true,
  ),
  {
    key: "learn_studio_text_provider",
    module: "lms",
    kind: "enum",
    label: "Course generation LLM (AI_TEXT_PROVIDER)",
    description:
      "Open-source-first LLM used for curriculum structuring, lessons, slides, quizzes, and exams. Environment variable AI_TEXT_PROVIDER overrides this when set.",
    default: "cf-llama-3.3-70b",
    options: [
      {
        value: "cf-llama-3.3-70b",
        label: "Llama 3.3 70B (Cloudflare Workers AI)",
        built: true,
        recommended: true,
        hint: "Open-source default via Workers AI binding. Configure per-stage models & dedicated keys in Admin → Learning AIs.",
      },
      {
        value: "gemini-2.5-flash",
        label: "Gemini 2.5 Flash (Dedicated Learn Gemini Key)",
        built: true,
        hint: "Uses the dedicated Learn Gemini API key configured in Admin → Learning AIs (isolated from general Peebee AI rotation).",
      },
      {
        value: "cf-qwen-2.5-72b",
        label: "Qwen 2.5 72B / 32B (Cloudflare Workers AI)",
        built: true,
        hint: "Alternative open-weights model via Workers AI.",
      },
      {
        value: "groq-llama-3.3-70b",
        label: "Llama 3.3 70B (Groq free/fast tier)",
        built: true,
        hint: "Uses GROQ_API_KEY when set.",
      },
      {
        value: "claude-sonnet",
        label: "Claude 3.7 Sonnet (Paid upgrade)",
        built: true,
        hint: "Paid upgrade via ANTHROPIC_API_KEY for stronger pedagogy.",
      },
      {
        value: "openai-gpt-4o",
        label: "GPT-4o (Paid upgrade)",
        built: true,
        hint: "Paid upgrade via OPENAI_API_KEY for strict JSON reliability.",
      },
      {
        value: "mock",
        label: "Local deterministic generator (Zero cost)",
        built: true,
        hint: "Always produces rich structured courses offline without external AI calls.",
      },
    ],
  },
  {
    key: "learn_studio_image_provider",
    module: "lms",
    kind: "enum",
    label: "Slide & cover illustration model (AI_IMAGE_PROVIDER)",
    description:
      "Open-source-first image generator for slide illustrations and course covers. Environment variable AI_IMAGE_PROVIDER overrides this when set.",
    default: "cf-flux-schnell",
    options: [
      {
        value: "cf-flux-schnell",
        label: "FLUX.1 [schnell] (Cloudflare Workers AI)",
        built: true,
        recommended: true,
        hint: "Apache 2.0 fast image model via Workers AI (falls back to vector SVG diagrams locally).",
      },
      {
        value: "cf-sdxl",
        label: "SDXL Base 1.0 (Cloudflare Workers AI)",
        built: true,
      },
      {
        value: "openai-gpt-image",
        label: "GPT Image 1 (Paid upgrade)",
        built: true,
        hint: "Paid upgrade via OPENAI_API_KEY for high text-in-diagram accuracy.",
      },
      {
        value: "svg-diagram",
        label: "Low-bandwidth SVG diagrams",
        built: true,
        hint: "Generates crisp, tiny Peebee-themed SVG visual diagrams at zero AI cost.",
      },
      {
        value: "disabled",
        label: "Disabled",
        built: true,
      },
    ],
  },
  {
    key: "learn_studio_video_provider",
    module: "lms",
    kind: "enum",
    label: "Micro-video explainer model (AI_VIDEO_PROVIDER)",
    description:
      "Optional short visual explainer clips. Gracefully falls back to animated slide + image when disabled or unconfigured.",
    default: "disabled",
    options: [
      {
        value: "disabled",
        label: "Disabled (Animated slide fallback)",
        built: true,
        recommended: true,
      },
      {
        value: "wan-2.1",
        label: "Wan 2.1 (Open weights)",
        built: true,
      },
      {
        value: "ltx-video",
        label: "LTX-Video (Lightweight open weights)",
        built: true,
      },
      {
        value: "veo",
        label: "Veo (Paid upgrade)",
        built: true,
      },
      {
        value: "kling",
        label: "Kling (Paid upgrade)",
        built: true,
      },
      {
        value: "runway",
        label: "Runway Gen-3/4 (Paid upgrade)",
        built: true,
      },
    ],
  },
  {
    key: "learn_studio_tts_primary",
    module: "lms",
    kind: "enum",
    label: "Primary Text-to-Speech engine (AI_TTS_PRIMARY)",
    description:
      "First tier in the 4-tier TTS fallback chain: Kokoro-82M ONNX -> Kyutai Pocket TTS -> Deepgram Aura-2 -> Browser Web Speech API.",
    default: "kokoro-onnx",
    options: [
      {
        value: "kokoro-onnx",
        label: "Tier 1: Kokoro-82M (INT8 ONNX)",
        built: true,
        recommended: true,
      },
      {
        value: "kyutai-pocket",
        label: "Tier 2: Kyutai Pocket TTS (Voice Cloning)",
        built: true,
      },
      {
        value: "deepgram-aura-cf",
        label: "Tier 3: Deepgram Aura-2 (Cloudflare Workers AI)",
        built: true,
      },
      {
        value: "sunbird-ug",
        label: "Sunbird AI (Ugandan local languages)",
        built: true,
      },
      {
        value: "mms-tts",
        label: "Meta MMS-TTS (Open-source multilingual)",
        built: true,
      },
      {
        value: "elevenlabs",
        label: "ElevenLabs (Paid upgrade)",
        built: true,
      },
      {
        value: "web-speech",
        label: "Tier 4: Browser Web Speech API (Zero cost)",
        built: true,
      },
    ],
  },
  {
    key: "learn_studio_stt_provider",
    module: "lms",
    kind: "enum",
    label: "Cloud Speech-to-Text provider (AI_STT_PROVIDER)",
    description:
      "Server transcription engine for uploaded audio notes and voice samples; browsers also offer instant Web Speech dictation.",
    default: "whisper-cf",
    options: [
      {
        value: "whisper-cf",
        label: "OpenAI Whisper (Cloudflare Workers AI)",
        built: true,
        recommended: true,
      },
      {
        value: "deepgram",
        label: "Deepgram Nova-2 (Paid upgrade)",
        built: true,
      },
      {
        value: "web-speech",
        label: "Browser dictation only",
        built: true,
      },
    ],
  },
  integer(
    "learn_studio_platform_fee_pct",
    "Learn Studio marketplace platform commission (%)",
    "Percentage retained by Peebee on course and certificate sales (default 15%, leaving 85% creator net).",
    15,
    0,
    50,
    "%",
  ),
  integer(
    "learn_studio_pass_score_pct",
    "Assessment Pass score threshold (%)",
    "Minimum percentage score required to pass quizzes/exams and earn a certificate.",
    60,
    30,
    95,
    "%",
  ),
  integer(
    "learn_studio_merit_score_pct",
    "Assessment Merit score threshold (%)",
    "Minimum score required for a Merit rating on final exams.",
    75,
    40,
    98,
    "%",
  ),
  integer(
    "learn_studio_distinction_score_pct",
    "Assessment Distinction score threshold (%)",
    "Minimum score required for a Distinction rating on final exams.",
    90,
    50,
    100,
    "%",
  ),
  integer(
    "learn_studio_max_modules",
    "Maximum modules per AI-generated course",
    "Upper bound on modules generated in Deep courses.",
    8,
    1,
    15,
  ),
  integer(
    "learn_studio_generations_per_day",
    "AI course generations per account per day",
    "Daily rate limit per user for prompt-to-course generation.",
    10,
    0,
    500,
  ),
  integer(
    "learn_studio_deep_trial_per_day",
    "Deep Learn preview generations per account per day",
    "Number of free personalized learning previews. Paid Deep Learn checkout remains gated; set 0 to disable previews.",
    1,
    0,
    5,
  ),
  integer(
    "learn_studio_tts_requests_per_hour",
    "TTS synthesis requests per account per hour",
    "Hourly rate limit per user for audio synthesis requests.",
    60,
    0,
    1000,
  ),
  integer(
    "learn_studio_stt_requests_per_hour",
    "STT transcription requests per account per hour",
    "Hourly rate limit per user for cloud audio transcription.",
    40,
    0,
    1000,
  ),
  integer(
    "learn_studio_min_payout_ugx",
    "Minimum creator payout request (UGX)",
    "Smallest Mobile Money / Bank payout a creator can request from available balance.",
    10000,
    1000,
    10000000,
    "UGX",
  ),
];
