/**
 * Swappable AI provider adapter interfaces and shared domain contracts
 * for Peebee Learn AI Course Studio & Marketplace.
 */

export interface TextProvider {
  readonly name?: string;
  generateCourseText<T>(prompt: string, schema: unknown): Promise<T>;
}

export interface ImageProvider {
  readonly name?: string;
  generateImage(prompt: string): Promise<{ url: string; providerUsed: string }>;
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
export type CourseStatus = "draft" | "generating" | "ready" | "published" | "failed";
export type CourseVisibility = "private" | "unlisted" | "public";
export type MonetizationType = "free" | "paid" | "certificate_paid";
export type AssessmentRating = "Fail" | "Pass" | "Merit" | "Distinction";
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

export type LessonSlide = {
  id: string;
  heading: string;
  bullets: string[];
  takeaway: string;
  visualPrompt?: string;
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
  minPayoutUgx: number;
  providers: {
    text: string;
    image: string;
    video: string;
    tts: string;
    stt: string;
  };
  supportedLanguages: string[];
};

export type LearnStudioQuestion = {
  id: string;
  assessmentId: string;
  topicTag: string;
  prompt: string;
  options: string[];
  orderIndex: number;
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
  transcriptText: string;
  transcriptProvider: string | null;
  mediaUrl: string | null;
  mediaProvider: string | null;
  videoUrl: string | null;
  videoProvider: string | null;
  estimatedMinutes: number;
  isCompleted: boolean;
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

export type LearnStudioCourseSummary = {
  id: string;
  creatorId: string;
  creatorName: string;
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
  createdAt: string;
  updatedAt: string;
};

export type LearnStudioCourseDetail = LearnStudioCourseSummary & {
  isOwner: boolean;
  hasAccess: boolean;
  canClaimCertificate: boolean;
  modules: LearnStudioModule[];
  finalExam: LearnStudioAssessment | null;
  certificate: LearnStudioCertificate | null;
  pollResults?: Record<string, Record<string, number>>;
};

export type LearnStudioJobStatus = {
  id: string;
  courseId: string;
  stage: GenerationStage;
  progressPct: number;
  status: "queued" | "running" | "completed" | "failed";
  stageLog: Array<{ stage: string; label: string; provider?: string; at: string }>;
  errorMessage: string | null;
  providers: Record<string, string>;
  courseStatus: CourseStatus;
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
  course: LearnStudioCourseDetail;
  mediaUrls: string[];
};
