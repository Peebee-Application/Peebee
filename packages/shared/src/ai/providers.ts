import type {
  AdaptiveTemplateId,
  BranchingScenarioData,
  DynamicQuizData,
  ExplorerMapData,
  LegacySlideTemplateId,
  PlayableNarratedLessonData,
  VariableExplorerData,
} from "../learn-templates/types.js";

/**
 * Swappable AI provider adapter interfaces and shared domain contracts
 * for Peebee Learn AI Course Studio & Marketplace.
 */

export interface TextProvider {
  readonly name?: string;
  generateCourseText<T>(prompt: string, schema: unknown): Promise<T>;
}

export type LearnImageSource = { id: string; url: string; sourceUrl: string; creator: string; license: string; licenseUrl: string; attribution: string; alt: string; width?: number; height?: number };

export type ImageMode = "stock" | "archival" | "ai";
export type ImageProviderCategory = "stock" | "archival" | "ai_free" | "ai_paid";

export interface MediaAttribution {
  title: string;
  author?: string | null;
  date?: string | null;
  license?: string | null;
  license_url?: string | null;
  source_name: string;
  source_url?: string | null;
}

export interface ImageProviderInfo {
  id: string;
  label: string;
  category: ImageProviderCategory;
  mode: ImageMode;
  defaultModel: string;
  models: string[];
  description: string;
  keyless: boolean;
  hotlinkOnly?: boolean;
  isDefault: boolean;
  allowed_for_user: boolean;
  supportsAsync?: boolean;
  note?: string;
}

const ARCHIVAL_TOPIC_RE =
  /\b(history|historical|biography|century|war|treaty|empire|kingdom|colonial|independence|revolution|ancient|medieval|archaeolog|museum|archive|heritage|president|monarch|dynasty|civil\s*rights|civics|constitution|parliament|geography|expedition|spaceflight|apollo|nasa|astronomy|planet|galaxy|art\s*history|renaissance|uganda|africa|buganda|bunyoro|kabaka|rwanda|kenya|egypt|rome|greece|wwii|wwi|world\s*war|newspaper|chronicle|portrait|monument|artifact|fossil)\b/i;

export function suggestsArchivalMode(topic: string): boolean {
  return ARCHIVAL_TOPIC_RE.test(topic || "");
}

export interface ImageProvider {
  readonly name?: string;
  generateImage(
    prompt: string,
    context?: {
      courseId?: string;
      label?: string;
      mode?: ImageMode;
      providerId?: string;
      model?: string;
      isPaidUser?: boolean;
      userId?: string;
    },
  ): Promise<{ url: string; providerUsed: string; source?: LearnImageSource; attribution?: MediaAttribution | null }>;
}

export interface VideoProvider {
  readonly name?: string;
  generateVideo(prompt: string): Promise<{ url: string | null; providerUsed: string }>;
}

export type TTSResult = {
  audioUrl: string | null;
  providerUsed: string;
  cached: boolean;
  fallbackToBrowser: boolean;
};

export interface TTSService {
  synthesizeSpeech(text: string, lang: string, voiceId?: string): Promise<TTSResult>;
}

export type STTResult = {
  text: string;
  providerUsed: "whisper-cf" | "web-speech" | "deepgram";
  language?: string;
  confidence?: number;
};

export interface STTService {
  transcribeAudio(audio: Blob | ArrayBuffer, lang?: string): Promise<STTResult>;
}

export type VoiceSampleResult = {
  voiceSampleUrl: string;
  transcript: string;
  providerUsed: string;
};

export type CourseDepth = "short" | "standard" | "deep";
export type CoursePreset = "mobile_default" | "strict_academic";
export type CourseStatus = "draft" | "generating" | "ready" | "published" | "failed";
export type CourseVisibility = "private" | "unlisted" | "public";
export type MonetizationType = "free" | "paid" | "certificate_paid";
export type AssessmentRating = "Fail" | "Pass" | "Merit" | "Distinction";
export type CourseOriginMode = "explorer" | "provider" | "admin";
export type GenerationProfile = "explorer" | "professional";
export type CourseReviewStatus = "not_required" | "draft" | "pending_review" | "changes_requested" | "approved";
export type CourseWithdrawalState = "active" | "withdrawn_from_sale" | "access_revoked";
export type LearnStudioQuestionType = "single" | "short_answer" | "fill_blank" | "ordering" | "matching" | "open_ended";
export type AssessmentPlacement = "in_lesson" | "between_lessons" | "end_of_module" | "final";
export type PracticalFeedbackMode = "self_check" | "automated" | "educator_reviewed";

export interface SlideChartData {
  type: "bar" | "pie" | "donut" | "line";
  title: string;
  unit?: string;
  source?: string;
  isIllustrative?: boolean;
  showLegend?: boolean;
  accessibleSummary: string;
  series: Array<{ label: string; value: number; color?: string }>;
}

export interface LessonAttachment {
  id: string;
  assetId?: string;
  kind: "video" | "image" | "document" | "slide_deck" | "audio";
  title: string;
  url: string;
  mimeType: string;
  rightsConfirmed: boolean;
  note?: string;
  /** Provider-reviewed accessibility information, part of the lesson revision. */
  accessibility?: import("../learn-original-captions.js").OriginalAccessibility;
}

export interface CourseAboutMetadata {
  intendedOutcome: string;
  creatorBio?: string;
  credentials?: Array<{
    label: string;
    verificationStatus: "self_reported" | "verified";
  }>;
  reviewerName?: string | null;
  reviewerIsIndependent?: boolean;
  reviewedAt?: string | null;
  aiAssistanceNote?: string;
  materialsIncluded?: string[];
}

export interface PracticalRubricItem {
  id: string;
  criterion: string;
  required: boolean;
}

export interface PracticalTask {
  id: string;
  courseId: string;
  title: string;
  outcomeStatement: string;
  instructions: string;
  rubric: PracticalRubricItem[];
  feedbackMode: PracticalFeedbackMode;
  sampleScenario?: string;
}

export interface ProfessionalTeachingBrief {
  topic: string;
  outcome: string;
  audience: string;
  priorKnowledge?: string;
  level?: string;
  pace?: CourseDepth;
  language?: string;
  sources?: string[];
  examples?: string[];
  misconceptions?: string[];
  teachingApproach?: string;
  suppliedAssets?: string[];
  destinationSchoolId?: string | null;
  category?: string;
}

export interface CourseBlueprintLesson {
  id: string;
  title: string;
  objective: string;
  teachingApproach?: string;
  estimatedMinutes: number;
  isFreePreview?: boolean;
}

export interface CourseBlueprintModule {
  id: string;
  title: string;
  summary: string;
  orderIndex: number;
  lessons: CourseBlueprintLesson[];
  assessmentPlan?: string;
}

export interface CourseBlueprint {
  title: string;
  subtitle: string;
  outcome: string;
  teachingApproach: string;
  modules: CourseBlueprintModule[];
  practicalTaskOutline?: {
    title: string;
    outcomeStatement: string;
    feedbackMode: PracticalFeedbackMode;
    rubric: string[];
  };
  qualityWarnings?: string[];
}

export interface CourseGradingPolicy {
  quizWeightPct: 40;
  finalExamWeightPct: 60;
  minFinalExamFloorPct: 40;
  weightsByStage: {
    purpose_quiz: 5;
    overview_quiz: 15;
    mastery_quiz: 20;
    final_exam: 60;
  };
  retakePolicy: {
    lessonQuizzes: "unlimited";
    finalExam: "randomized_pool_with_cooldown";
  };
}

export const DEFAULT_GRADING_POLICY: CourseGradingPolicy = {
  quizWeightPct: 40,
  finalExamWeightPct: 60,
  minFinalExamFloorPct: 40,
  weightsByStage: {
    purpose_quiz: 5,
    overview_quiz: 15,
    mastery_quiz: 20,
    final_exam: 60,
  },
  retakePolicy: {
    lessonQuizzes: "unlimited",
    finalExam: "randomized_pool_with_cooldown",
  },
};

export const COURSE_DEPTH_SCALING: Record<
  CourseDepth,
  { overviewLessons: number; deepDiveLessons: number; finalExamQuestions: number; estMinutes: string }
> = {
  short: { overviewLessons: 1, deepDiveLessons: 2, finalExamQuestions: 10, estMinutes: "20-25 min" },
  standard: { overviewLessons: 2, deepDiveLessons: 3, finalExamQuestions: 15, estMinutes: "40-50 min" },
  deep: { overviewLessons: 3, deepDiveLessons: 5, finalExamQuestions: 20, estMinutes: "75-90 min" },
};

export const STANDARD_COURSE_SKELETON = {
  gradingPolicy: DEFAULT_GRADING_POLICY,
  modules: [
    {
      orderIndex: 1 as const,
      title: "Orientation & Purpose",
      shortTitle: "Orientation",
      items: [
        { stageNumber: 1, stage: "intro", type: "lesson", lessonType: "slides", hasAudio: true },
        { stageNumber: 2, stage: "objectives", type: "lesson", lessonType: "slides", hasNotes: true },
        { stageNumber: 3, stage: "benefits", type: "lesson", lessonType: "poll", hasAudio: true, hasVoiceReflection: true },
        { stageNumber: 4, stage: "purpose_quiz", type: "assessment", assessmentType: "lesson_quiz", questionCount: 3, weightPct: 5 },
      ],
    },
    {
      orderIndex: 2 as const,
      title: "Subject Overview",
      shortTitle: "Foundations",
      items: [
        { stageNumber: 5, stage: "overview", type: "lesson_group", minLessons: 1, maxLessons: 3 },
        { stageNumber: 6, stage: "overview_quiz", type: "assessment", assessmentType: "lesson_quiz", questionCount: 5, weightPct: 15 },
      ],
    },
    {
      orderIndex: 3 as const,
      title: "Deep Dive",
      shortTitle: "Mastery",
      items: [
        { stageNumber: 7, stage: "deep_dive", type: "lesson_group", minLessons: 2, maxLessons: 5 },
        { stageNumber: 8, stage: "mastery_quiz", type: "assessment", assessmentType: "lesson_quiz", questionCount: 6, weightPct: 20 },
      ],
    },
    {
      orderIndex: 4 as const,
      title: "Review, Final Test & References",
      shortTitle: "Certification",
      items: [
        { stageNumber: 9, stage: "review_assessment", type: "lesson", lessonType: "notes" },
        { stageNumber: 10, stage: "final_exam", type: "assessment", assessmentType: "final_exam", questionCount: 15, weightPct: 60, hardFloorPct: 40 },
        { stageNumber: 11, stage: "references", type: "lesson", lessonType: "notes", collapsible: true },
      ],
    },
  ],
} as const;
export type LessonType = "slides" | "audio" | "poll" | "video" | "notes";
export type GenerationStage =
  | "transcribe"
  | "research"
  | "outline"
  | "slides"
  | "audio"
  | "quizzes"
  | "exam"
  | "ready"
  | "failed";

export type SlideTemplate = LegacySlideTemplateId | AdaptiveTemplateId;

export type SlideTheme = "emerald" | "sky" | "amber" | "rose" | "indigo" | "daylight";
export type IconPack = "health" | "phosphor" | "lucide" | "emoji";
export type IconTone = "emerald" | "sky" | "amber" | "rose" | "indigo";

export interface IconRef {
  pack: IconPack;
  name: string;
  fallbackEmoji: string;
  tone?: IconTone;
}

export interface MediaHotspot {
  id: string;
  x: number;
  y: number;
  label: string;
  detail: string;
}

export interface MediaAsset {
  rightsConfirmed?:boolean;
  kind: "stock" | "ai_generated" | "upload" | "icon_fallback";
  url: string;
  thumbUrl?: string;
  alt: string;
  focalPoint?: { x: number; y: number };
  sourceProvider?: "wikimedia" | "pexels" | "unsplash" | "openverse" | "met-open-access" | "flux-schnell" | "studio-curated";
  attribution?: string;
  licenseUrl?: string;
  hotspots?: MediaHotspot[];
}

export interface SlideItem {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  icon?: IconRef;
  imageUrl?: string;
  imageSource?: LearnImageSource;
  variant?: "neutral" | "positive" | "negative";
  meta?: string;
}

export interface CaptionCue {
  id: string;
  text: string;
  highlightIndex: number | null;
  hotspotIndex?: number | null;
  audioCueUrl?: string;
  estSeconds: number;
}

export interface StageQuizQuestion {
  id: string;
  scenario?: string;
  prompt: string;
  options: { id: string; label: string; text: string }[];
  correctOptionId: string;
  explanation: string;
  remediationStage: number;
  remediationLabel: string;
}

export interface StagePollData {
  question: string;
  options: {
    id: string;
    label: string;
    votes: number;
    followUpCaption: string;
  }[];
}

export interface DecisionScenario {
  prompt: string;
  choices: {
    id: string;
    label: string;
    isBest: boolean;
    feedback: string;
  }[];
}

export interface CourseSlideV2 {
  id: string;
  template: SlideTemplate;
  theme?: SlideTheme;
  tag: string;
  title: string;
  subtitle?: string;
  statValue?: string;
  statUnit?: string;
  statLabel?: string;
  media?: MediaAsset;
  items?: SlideItem[];
  poll?: StagePollData;
  quiz?: StageQuizQuestion[];
  decision?: DecisionScenario;
  checklist?: { id: string; text: string }[];
  sources?: { title: string; org: string; note: string }[];
  chart?: SlideChartData;
  templateVersion?: string;
  adaptivePayload?: Record<string, unknown>;
  narratedLesson?: PlayableNarratedLessonData;
  explorerMap?: ExplorerMapData;
  variableExplorer?: VariableExplorerData;
  branchingScenario?: BranchingScenarioData;
  dynamicQuiz?: DynamicQuizData;
  audioScript: string;
  captions: CaptionCue[];
  defaultSearchQuery?: string;
  /** Optional back-reference when synced from a backend LearnStudioLesson */
  lessonId?: string;
  /** Canonical saved full-lesson audio URL (never synthesized on playback) */
  audioUrl?: string | null;
  narrationRequired?: boolean;
  narrationStatus?: LessonNarrationStatus;
  narrationPlayable?: boolean;
  narrationError?: string | null;
  narrationProvider?: string | null;
  narrationLanguage?: string | null;
}

export type LessonNarrationStatus = "not_required" | "pending" | "rendering" | "ready" | "failed";
export type CourseNarrationStatus = "not_required" | "pending" | "rendering" | "ready" | "attention" | "setup_pending";
export type LearnNarrationPhase =
  | "creating_course"
  | "preparing_narration"
  | "ready_to_play"
  | "needs_attention"
  | "setup_pending";

export interface LearnLessonNarrationSummary {
  lessonId: string;
  title: string;
  required: boolean;
  status: LessonNarrationStatus;
  playable: boolean;
  audioUrl: string | null;
  provider: string | null;
  language: string | null;
  error: string | null;
  revision: number;
}

export interface LearnCourseNarrationReadiness {
  requireCompleteNarration: boolean;
  status: CourseNarrationStatus;
  phase: LearnNarrationPhase;
  totalLessons: number;
  readyLessons: number;
  pendingLessons: number;
  failedLessons: number;
  canOpenCourse: boolean;
  revision: number;
  failedLessonIds: string[];
  setupPending?: boolean;
  setupMessage?: string | null;
  lessons?: LearnLessonNarrationSummary[];
}

export interface StageLesson {
  id: string;
  title: string;
  slides: CourseSlideV2[];
  audioUrl?: string | null;
  narrationRequired?: boolean;
  narrationStatus?: LessonNarrationStatus;
  narrationPlayable?: boolean;
  narrationError?: string | null;
}

export interface CourseStage {
  stageNumber: number;
  moduleNumber: number;
  moduleTitle: string;
  title: string;
  shortTitle: string;
  assessmentWeight?: number; // 5, 15, 20, 60
  hardFloorPercent?: number; // 40 for Stage 10 Final Exam
  slides: CourseSlideV2[];
  lessons?: StageLesson[];
}

export interface CourseData {
  id: string;
  draftRevision?:number;
  title: string;
  subtitle: string;
  depth: "Quick" | "Standard" | "Deep";
  preset?: CoursePreset;
  gradingPolicy?: CourseGradingPolicy;
  domain: string;
  stages: CourseStage[];
  narration?: LearnCourseNarrationReadiness;
}

export type AppMode = "learner" | "studio";
export type ViewportPreset = "mobile" | "tablet" | "desktop";
export type ConditionMode = "standard" | "data_saver" | "daylight";
export type VoiceEngine = "browser_tts" | "server_tts" | "silent";
export type InspectorTab = "layout" | "media" | "icons" | "sync";

export interface SelectedElementTarget {
  kind: "slide" | "item" | "media" | "hotspot" | "caption";
  index?: number;
}

export interface AssessmentRecord {
  stageNumber: number;
  weight: number;
  correct: number;
  total: number;
  answers: Record<string, string>;
  submitted: boolean;
}

export interface MediaSearchResult {
  id: string;
  url: string;
  thumbUrl: string;
  alt: string;
  sourceProvider: "wikimedia" | "openverse" | "pexels" | "unsplash" | "met-open-access";
  photographer: string;
  license: string;
  licenseUrl: string;
  attribution: string;
  width?: number;
  height?: number;
}

export type LessonSlide = {
  id: string;
  heading: string;
  bullets: string[];
  takeaway: string;
  visualPrompt?: string;
  /** Optional Peebee Stage V2 rich slide fields (stored backward-compatibly in content_json) */
  template?: SlideTemplate;
  theme?: SlideTheme;
  tag?: string;
  subtitle?: string;
  statValue?: string;
  statUnit?: string;
  statLabel?: string;
  media?: MediaAsset;
  items?: SlideItem[];
  captions?: CaptionCue[];
  audioScript?: string;
  decision?: DecisionScenario;
  checklist?: { id: string; text: string }[];
  sources?: { title: string; org: string; note: string }[];
  chart?: SlideChartData;
  defaultSearchQuery?: string;
  /** Adaptive template block (template pack): the template's version and its validated payload. */
  templateVersion?: string;
  adaptivePayload?: Record<string, unknown>;
};

export type LessonPoll = {
  question: string;
  options: string[];
  reflectionPrompt?: string;
};

export type LessonContentPayload = {
  slides: LessonSlide[];
  studyNotes: string;
  poll?: LessonPoll | null;
  keyTerms?: string[];
  /** Optional persisted full 11-stage Peebee Stage snapshot on the first lesson */
  stageData?: CourseStage[];
  imageSources?: LearnImageSource[];
};

export type LearnStudioConfig = {
  enabled: boolean;
  ready: boolean;
  marketplaceEnabled: boolean;
  platformFeePct: number;
  passScorePct: number;
  meritScorePct: number;
  distinctionScorePct: number;
  maxModules: number;
  deepTrialPerDay?: number;
  minPayoutUgx: number;
  providers: {
    text: string;
    image: string;
    video: string;
    tts: string;
    stt: string;
  };
  supportedLanguages: string[];
  requireCompleteNarration?: boolean;
};

export type LearnStudioQuestion = {
  id: string;
  assessmentId: string;
  topicTag: string;
  prompt: string;
  options: string[];
  orderIndex: number;
  questionType?: LearnStudioQuestionType;
  placement?: AssessmentPlacement;
  difficulty?: "easy" | "medium" | "hard";
  aim?: string;
  gradingMode?: "auto" | "manual";
  acceptedAnswers?: string[];
  items?: string[];
  pairs?: Array<{ left: string; right: string }>;
  /** Present only for course creators editing their own course; omitted for learners. */
  correctIndex?: number;
  /** Present only for creators editing; learners receive explanations upon submission. */
  explanation?: string;
};

export type LearnStudioAssessment = {
  id: string;
  courseId: string;
  lessonId: string | null;
  type: "lesson_quiz" | "final_exam";
  title: string;
  timeLimitMinutes: number;
  passScorePct: number;
  questions: LearnStudioQuestion[];
  latestAttempt?: {
    id: string;
    scorePct: number;
    rating: AssessmentRating;
    weakAreas: string[];
    submittedAt: string;
  } | null;
};

export type LearnStudioLesson = {
  id: string;
  moduleId: string;
  courseId: string;
  title: string;
  orderIndex: number;
  lessonType: LessonType;
  content: LessonContentPayload;
  audioScript: string;
  audioUrl: string | null;
  audioProvider: string | null;
  narrationRequired?: boolean;
  narrationStatus?: LessonNarrationStatus;
  narrationPlayable?: boolean;
  narrationError?: string | null;
  narrationLanguage?: string | null;
  narrationRevision?: number;
  narrationAssetId?: string | null;
  transcriptText: string;
  transcriptProvider: string | null;
  mediaUrl: string | null;
  mediaProvider: string | null;
  mediaAttribution?: MediaAttribution | null;
  videoUrl: string | null;
  videoProvider: string | null;
  sourceAssetId?: string | null;
  startSeconds?: number | null;
  endSeconds?: number | null;
  transcriptSlice?: Array<{ startSeconds: number; endSeconds: number; text: string }>;
  estimatedMinutes: number;
  isCompleted: boolean;
  isFreePreview?: boolean;
  isLocked?: boolean;
  attachments?: LessonAttachment[];
  teachingApproach?: string | null;
  pollResponse: string | null;
  reflectionResponse: string | null;
  quiz: LearnStudioAssessment | null;
};

export type LearnStudioModule = {
  id: string;
  courseId: string;
  title: string;
  summary: string;
  orderIndex: number;
  lessons: LearnStudioLesson[];
};

export const PEEBEE_PUBLIC_AUTHOR_LABEL = "Course by Peebee" as const;

export function formatCourseAuthorLabel(creatorName?: string | null, isPeebeeAuthored?: boolean): string {
  const clean = (creatorName || "").trim();
  if (isPeebeeAuthored || clean === PEEBEE_PUBLIC_AUTHOR_LABEL) {
    return PEEBEE_PUBLIC_AUTHOR_LABEL;
  }
  return clean ? `By ${clean}` : "By Peebee Creator";
}

export type LearnStudioCourseSummary = {
  id: string;
  creatorId: string;
  creatorName: string;
  isPeebeeAuthored?: boolean;
  schoolId?: string | null;
  schoolName?: string | null;
  schoolSlug?: string | null;
  creatorHasVoiceClone?: boolean;
  title: string;
  slug: string;
  promptTopic: string;
  description: string;
  category: string;
  difficulty: string;
  language: string;
  audience: string;
  moduleLength: CourseDepth;
  coverImageUrl: string | null;
  coverProvider: string | null;
  coverAttribution?: MediaAttribution | null;
  safetyDisclaimer: string;
  status: CourseStatus;
  visibility: CourseVisibility;
  priceAmount: number;
  certificatePriceAmount: number;
  currency: string;
  monetizationType: MonetizationType;
  platformFeePct: number;
  llmProviderUsed: string;
  ratingAvg: number;
  ratingCount: number;
  enrollCount: number;
  moduleCount: number;
  lessonCount: number;
  progressPct?: number;
  enrolled?: boolean;
  hasPaidCourse?: boolean;
  hasPaidCertificate?: boolean;
  certificateCode?: string | null;
  originMode?: CourseOriginMode;
  generationProfile?: GenerationProfile;
  destinationSchoolId?: string | null;
  sourceExplorationId?: string | null;
  authorByline?: string;
  reviewStatus?: CourseReviewStatus;
  reviewedBy?: string | null;
  reviewerName?: string | null;
  reviewedAt?: string | null;
  reviewerIsIndependent?: boolean;
  publishedRevision?: number;
  currentRevision?: number;
  rightsConfirmedAt?: string | null;
  withdrawalState?: CourseWithdrawalState;
  withdrawalReason?: string | null;
  refundGuidance?: string | null;
  allowsMinors?: boolean;
  minorSafeguardsVerified?: boolean;
  chatRoomEnabled?: boolean;
  about?: CourseAboutMetadata | null;
  narration?: LearnCourseNarrationReadiness;
  createdAt: string;
  updatedAt: string;
};

export type LearnStudioCourseDetail = LearnStudioCourseSummary & {
  /** Only the authenticated viewer, never another learner. */
  viewerId?:string|null;
  isOwner: boolean;
  hasAccess: boolean;
  accessViaSchoolPass?: boolean;
  schoolPassExpiresAt?: string | null;
  canClaimCertificate: boolean;
  certificateEligible?: boolean;
  modules: LearnStudioModule[];
  finalExam: LearnStudioAssessment | null;
  practicalTask?: PracticalTask | null;
  blueprint?: CourseBlueprint | null;
  teachingBrief?: ProfessionalTeachingBrief | null;
  certificate: LearnStudioCertificate | null;
  pollResults?: Record<string, Record<string, number>>;
};

export type LearnStudioJobStatus = {
  cancelled?:boolean;
  cancelEligible?:boolean;
  retryEligible?:boolean;
  interrupted?:boolean;
  id: string;
  courseId: string;
  stage: GenerationStage;
  progressPct: number;
  status: "queued" | "running" | "completed" | "failed";
  stageLog: Array<{ stage: string; label: string; provider?: string; at: string }>;
  errorMessage: string | null;
  providers: Record<string, string>;
  courseStatus: CourseStatus;
  narration?: LearnCourseNarrationReadiness;
  updatedAt: string;
};

export type LearnStudioQuestionFeedback = {
  questionId: string;
  prompt: string;
  topicTag: string;
  selectedIndex: number;
  correctIndex: number;
  correct: boolean;
  explanation: string;
};

export type LearnStudioExamSubmissionResult = {
  attemptId: string;
  assessmentId: string;
  type: "lesson_quiz" | "final_exam";
  scorePct: number;
  passed: boolean;
  rating: AssessmentRating;
  weakAreas: string[];
  feedback: LearnStudioQuestionFeedback[];
  certificate: LearnStudioCertificate | null;
  requiresCertificateCheckout: boolean;
  certificateEligible?: boolean;
  certificatePriceAmount: number;
  currency: string;
};

export type LearnStudioCertificate = {
  id: string;
  verificationCode: string;
  courseId: string;
  learnerName: string;
  courseTitle: string;
  creatorName: string;
  scorePct: number;
  rating: Exclude<AssessmentRating, "Fail">;
  issuedAt: string;
  pdfUrl: string | null;
  svgUrl: string;
};

export type LearnStudioTransaction = {
  id: string;
  courseId: string;
  courseTitle: string;
  purchaseKind: "course" | "certificate";
  grossAmount: number;
  platformFee: number;
  creatorNet: number;
  currency: string;
  paymentMethod: string;
  mobileNetwork: string | null;
  status: "pending" | "completed" | "refunded";
  paymentRef: string;
  createdAt: string;
};

export type LearnStudioPayoutRequest = {
  id: string;
  amount: number;
  currency: string;
  destinationType: string;
  destinationAccount: string;
  status: "pending" | "processing" | "paid" | "rejected";
  createdAt: string;
};

export type LearnStudioCourseEarningsRow = {
  courseId: string;
  title: string;
  slug: string;
  status: CourseStatus;
  visibility: CourseVisibility;
  monetizationType: MonetizationType;
  priceAmount: number;
  certificatePriceAmount: number;
  enrollments: number;
  completions: number;
  completionRatePct: number;
  grossRevenue: number;
  creatorNetRevenue: number;
};

export type LearnStudioEarnings = {
  wallet: {
    availableBalance: number;
    pendingBalance: number;
    totalEarned: number;
    currency: string;
  };
  stats: {
    totalCourses: number;
    totalEnrollments: number;
    totalCompletions: number;
    completionRatePct: number;
  };
  perCourse: LearnStudioCourseEarningsRow[];
  transactions: LearnStudioTransaction[];
  payouts: LearnStudioPayoutRequest[];
};

export type LearnStudioOfflineBundle = {
  version: number;
  downloadedAt: string;
  viewerId?:string;
  validUntil?:string;
  studyRevision?:number;
  course: LearnStudioCourseDetail;
  mediaUrls: string[];
  requiredAudioUrls?: string[];
};

export type LearnStudyPosition={lessonId:string;blockId:string;revision:number};
export type LearnStudyPlan={
  revision:number;totalLessons:number;completedLessons:number;progressPct:number;nextLessonId:string|null;
  storageReady:boolean;aiTutorAvailable:boolean;resume:(Omit<LearnStudyPosition,"revision">&{updatedAt:string})|null;
  notes:{lessonId:string;note:string;revision:number;updatedAt:string}[];
  lessons:{lessonId:string;moduleTitle:string;title:string;estimatedMinutes:number;completed:boolean;
    status:"review_revision"|"needs_review"|"revision_due"|"not_studied"|"practice_needed"|"studied";
    lastScore:number|null;lastRating:AssessmentRating|null;attemptedAt:string|null;weakAreas:string[];
    reviewDueAt:string|null;blocks:{id:string;heading:string}[];quizId:string|null}[];
};
export type LearnStudyTutorReply={mode:"lesson_review"|"ai_tutor";answer:string;followUp:string;sources:{id:string;heading:string;excerpt:string}[]};
