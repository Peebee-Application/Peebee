import type {ResumableUploadConfig,ResumableOriginalSession,ResumableOriginalPart} from "./learn-resumable-upload.js";
import type {
  CaptionCue,
  CourseBlueprint,
  ProfessionalTeachingBrief,
  CourseAboutMetadata,
  CourseDepth,
  CoursePreset,
  CourseStatus,
  CourseVisibility,
  ImageMode,
  ImageProviderInfo,
  LearnCourseNarrationReadiness,
  LearnStudioCertificate,
  LearnStudioConfig,
  LearnStudioCourseDetail,
  LearnStudioCourseSummary,
  LearnStudioEarnings,
  LearnStudioExamSubmissionResult,
  LearnStudioJobStatus,
  LearnStudioOfflineBundle,
  LearnStudioPayoutRequest,
  LessonContentPayload,
  LessonAttachment,
  LearnStudyPlan,
  LearnStudyPosition,
  LearnStudyTutorReply,
  MediaSearchResult,
  MonetizationType,
  SlideItem,
  STTResult,
  TTSResult,
  VoiceSampleResult,
} from "./ai/providers.js";

type Request = <T>(path: string, init?: RequestInit, anonymous?: boolean) => Promise<T>;

export type GenerateCourseInput = {
  topic: string;
  requestKey?:string;
  learnerMode?: "quick" | "deep_trial" | "deep_paid";
  priorKnowledge?: string;
  curriculum?: string;
  studyTime?: string;
  audience?: string;
  learningGoal?: string;
  misconceptions?: string;
  language?: string;
  voiceId?: string;
  depth?: CourseDepth;
  preset?: CoursePreset;
  category?: string;
  difficulty?: string;
  includeImages?: boolean;
  imageMode?: ImageMode;
  imageProvider?: string;
  imageModel?: string;
  includeAudio?: boolean;
  includeVideo?: boolean;
  useVoiceClone?: boolean;
  wait?: boolean;
  audioFile?: File | Blob;
  audioFilename?: string;
};

export type UpdateLearnCourseInput = {
  expectedRevision?:number;
  title?: string;
  description?: string;
  category?: string;
  difficulty?: string;
  language?: string;
  audience?: string;
  status?: CourseStatus;
  visibility?: CourseVisibility;
  monetizationType?: MonetizationType;
  priceAmount?: number;
  certificatePriceAmount?: number;
  modules?: Array<{
    id: string;
    title: string;
    summary?: string;
    orderIndex: number;
    lessons: Array<{
      id: string;
      title: string;
      orderIndex: number;
      estimatedMinutes?: number;
      audioScript?: string;
      content?: LessonContentPayload;
    }>;
  }>;
};

export type LearnCheckoutInput = {
  courseId: string;
  purchaseKind?: "course" | "certificate";
  paymentMethod?: "wallet" | "mobile_money" | "card";
  phoneNumber?: string;
  paymentRef?: string;
};

export type RelatedPaidCourseItem = {
  id: string;
  slug: string;
  title: string;
  creatorName: string;
  intendedOutcome: string;
  priceAmount: number;
  currency: string;
  hasFreePreview: boolean;
  coverImageUrl: string | null;
  ratingAvg: number;
  ratingCount: number;
  category: string;
};

export type LearnProCtaIcon = "sparkles" | "lock_open" | "trophy" | "rocket";
export type LearnProCtaConfig = { label: string; icon: LearnProCtaIcon };
export type DeepLearnPassReceipt = { id:string; source?:"wallet"|"google_play"; amountUgx:number|null; durationDays:number; startsAt:string; expiresAt:string; status:string };
export type DeepLearnPassStatus = {activePass:DeepLearnPassReceipt|null;generationEnabled:boolean;webCheckoutAvailable:boolean;priceUgx:number;durationDays:number;autoRenews:false;proCta?:LearnProCtaConfig};

export function learnStudioMethods(request: Request, baseUrl: string) {
  const root = "/v1/learn";
  const json = (body: unknown, method = "POST"): RequestInit => ({
    method,
    body: JSON.stringify(body),
  });

  return {
    learnStudioRelatedPaid: (courseId: string) => request<{recommendations: RelatedPaidCourseItem[]}>(`${root}/courses/${encodeURIComponent(courseId)}/related-paid`),
    learnStudioDeepPass: () => request<DeepLearnPassStatus>(`${root}/deep-pass`),
    learnStudioDeepPlayConfig:()=>request<{purchaseAvailable:boolean;recoveryAvailable:boolean;productId:string|null;accountBinding:string|null;durationDays:number|null;packageName?:string;autoRenews:false}>(`${root}/deep-pass/play-config`),
    learnStudioVerifyDeepPlay:(purchaseToken:string)=>request<{state:"pending"|"active";receipt?:DeepLearnPassReceipt;message?:string;autoRenews?:false}>(`${root}/deep-pass/play-verify`,json({purchaseToken,confirm:true})),
    learnStudioCoursePlayConfig:(courseId:string)=>request<{purchaseAvailable:boolean;recoveryAvailable:boolean;productId:string|null;accountBinding:string|null;alreadyEnrolled:boolean;packageName?:string;autoRenews:false}>(`${root}/courses/${encodeURIComponent(courseId)}/play-config`),
    learnStudioVerifyCoursePlay:(courseId:string,purchaseToken:string)=>request<{state:"pending"|"active";courseId?:string;productId?:string;source?:"google_play";message?:string;autoRenews?:false}>(`${root}/courses/${encodeURIComponent(courseId)}/play-verify`,json({purchaseToken,confirm:true})),
    learnStudioPurchaseDeepPass: (input:{requestKey:string;expectedPriceUgx:number;expectedDurationDays:number;confirm:true}) => request<{receipt:DeepLearnPassReceipt;replay:boolean;autoRenews:false}>(`${root}/deep-pass/purchase`,json(input)),
    learnStudioConfig: () => request<LearnStudioConfig>(`${root}/config`, undefined, true),

    learnStudioImageProviders: () =>
      request<{
        providers: ImageProviderInfo[];
        defaults: { stock: string; archival: string; ai_free: string; ai_paid: string };
        userTier: "free" | "paid";
      }>(`${root}/image-providers`),
    learnStudioVoices: async () => {
      const res = await request<{
        defaultVoiceId: string;
        voices: Array<{
          id: string;
          name: string;
          accent: "US" | "UK";
          gender: "Female" | "Male";
          langCode: "a" | "b";
          warmComment: string;
          sampleText: string;
          sampleUrl: string;
        }>;
      }>(`${root}/voices`, undefined, true);
      const origin = baseUrl.replace(/\/+$/, "");
      return {
        ...res,
        voices: res.voices.map((v) => ({
          ...v,
          sampleUrl: /^https?:\/\//i.test(v.sampleUrl) ? v.sampleUrl : `${origin}${v.sampleUrl}`,
        })),
      };
    },

    learnStudioGenerateCourse: (input: GenerateCourseInput) => {
      if (input.audioFile) {
        const form = new FormData();
        form.append("topic", input.topic);
        if(input.requestKey)form.append("requestKey",input.requestKey);
        if (input.learnerMode) form.append("learnerMode", input.learnerMode);
        if (input.priorKnowledge) form.append("priorKnowledge", input.priorKnowledge);
        if (input.curriculum) form.append("curriculum", input.curriculum);
        if (input.studyTime) form.append("studyTime", input.studyTime);
        if (input.audience) form.append("audience", input.audience);
        if (input.learningGoal) form.append("learningGoal", input.learningGoal);
        if (input.misconceptions) form.append("misconceptions", input.misconceptions);
        if (input.language) form.append("language", input.language);
        if (input.voiceId) form.append("voiceId", input.voiceId);
        if (input.depth) form.append("depth", input.depth);
        if (input.category) form.append("category", input.category);
        if (input.difficulty) form.append("difficulty", input.difficulty);
        form.append("includeImages", String(input.includeImages ?? true));
        form.append("includeAudio", String(input.includeAudio ?? true));
        form.append("includeVideo", String(input.includeVideo ?? false));
        form.append("useVoiceClone", String(input.useVoiceClone ?? false));
        if (input.wait !== undefined) form.append("wait", String(input.wait));
        form.append("audio", input.audioFile, input.audioFilename ?? "topic-note.webm");
        return request<{ courseId: string; jobId: string; course: LearnStudioCourseSummary; job: LearnStudioJobStatus }>(
          `${root}/courses/generate`,
          { method: "POST", body: form },
        );
      }
      return request<{ courseId: string; jobId: string; course: LearnStudioCourseSummary; job: LearnStudioJobStatus }>(
        `${root}/courses/generate`,
        json(input),
      );
    },

    learnStudioRecoverGeneration:(requestKey:string)=>request<{courseId:string;jobId:string;course:LearnStudioCourseSummary;job:LearnStudioJobStatus;replay:true}>(`${root}/generation-requests/${encodeURIComponent(requestKey)}`),

    learnStudioCourseStatus: (courseId: string) =>
      request<{ job: LearnStudioJobStatus; narration?: LearnCourseNarrationReadiness }>(
        `${root}/courses/${encodeURIComponent(courseId)}/status`,
      ),

    learnStudioCancelGeneration:(courseId:string)=>request<{ok:true;job:LearnStudioJobStatus}>(`${root}/courses/${encodeURIComponent(courseId)}/generation/cancel`,json({})),
    learnStudioRetryGeneration:(courseId:string,input:{confirm:true;wait?:boolean})=>request<{ok:true;courseId:string;job:LearnStudioJobStatus}>(`${root}/courses/${encodeURIComponent(courseId)}/generation/retry`,json(input)),

    learnStudioRetryNarration: (courseId: string, input?: { lessonId?: string; wait?: boolean }) =>
      request<{
        ok: boolean;
        alreadyRunning?: boolean;
        jobId?: string;
        job?: LearnStudioJobStatus;
        narration: LearnCourseNarrationReadiness;
      }>(`${root}/courses/${encodeURIComponent(courseId)}/narration/retry`, json(input ?? {})),

    learnStudioGenerationNotifications: () => request<{notifications:Array<{courseId:string;title:string;readyAt:string}>}>(`${root}/generation-notifications`),

    learnStudioMyCourses: () =>
      request<{ created: LearnStudioCourseSummary[]; enrolled: LearnStudioCourseSummary[] }>(`${root}/courses`),

    learnStudioMarketplace: (params?: {
      q?: string;
      category?: string;
      price?: "all" | "free" | "paid" | "certificate_paid";
      language?: string;
    }) => {
      const qs = new URLSearchParams();
      if (params?.q) qs.set("q", params.q);
      if (params?.category && params.category !== "All") qs.set("category", params.category);
      if (params?.price && params.price !== "all") qs.set("price", params.price);
      if (params?.language && params.language !== "All") qs.set("language", params.language);
      const q = qs.toString();
      return request<{ courses: LearnStudioCourseSummary[]; categories: string[] }>(
        `${root}/marketplace/courses${q ? `?${q}` : ""}`,
        undefined,
        true,
      );
    },

    learnStudioCourseBySlug: (slug: string) =>
      request<{ course: LearnStudioCourseDetail }>(`${root}/courses/by-slug/${encodeURIComponent(slug)}`, undefined, true),

    learnStudioCourseDetail: (courseId: string) =>
      request<{ course: LearnStudioCourseDetail }>(`${root}/courses/${encodeURIComponent(courseId)}`),

    learnStudioProviderCapabilities:()=>request<{isProvider:boolean;canAccessStudio:boolean;studioSubscriptionRequired:boolean;studioSubscriptionPriceUgx:number;studioSubscriptionDays:number;schools:{id:string;name:string;status:string}[]}>(`${root}/capabilities`),
    learnStudioCreateBlueprint:(brief:ProfessionalTeachingBrief)=>request<{courseId:string;blueprint:CourseBlueprint;course:LearnStudioCourseDetail}>(`${root}/studio/blueprint`,json(brief)),
    learnStudioSaveBlueprint:(id:string,blueprint:CourseBlueprint)=>request<{ok:boolean;blueprint:CourseBlueprint}>(`${root}/studio/courses/${encodeURIComponent(id)}/blueprint`,json(blueprint,"PATCH")),
    learnStudioExpandBlueprint:(id:string,input:{includeImages:boolean;includeAudio:boolean})=>request<{course:LearnStudioCourseDetail;jobId:string}>(`${root}/studio/courses/${encodeURIComponent(id)}/expand`,json(input)),
    learnStudioReviewEdition:(id:string,input:{decision:"approved"|"changes_requested";reviewerName:string;notes:string})=>request<{ok:boolean;reviewStatus:string;reviewerIsIndependent:boolean}>(`${root}/studio/courses/${encodeURIComponent(id)}/review`,json(input)),
    learnStudioSaveAbout:(id:string,input:CourseAboutMetadata&{rightsConfirmed?:boolean;freePreviewLessonIds?:string[]})=>request<{ok:boolean;about:CourseAboutMetadata}>(`${root}/studio/courses/${encodeURIComponent(id)}/about`,json(input,"PUT")),
    learnStudioSubmitReview:(courseId:string)=>request<{ok:boolean;revisionNumber:number;reviewStatus:string}>(`${root}/studio/courses/${encodeURIComponent(courseId)}/submit-review`,json({})),
    learnStudioPublishReviewed:(courseId:string,input:{visibility:"public"|"unlisted";monetizationType:"free"|"paid"|"certificate_paid";priceAmount:number;certificatePriceAmount:number})=>request<{course:LearnStudioCourseDetail;publishedRevision:number}>(`${root}/studio/courses/${encodeURIComponent(courseId)}/publish`,json(input)),
    learnStudioUpdateCourse: (courseId: string, patch: UpdateLearnCourseInput) =>
      request<{ course: LearnStudioCourseDetail }>(`${root}/courses/${encodeURIComponent(courseId)}`, json(patch, "PATCH")),

    learnStudioDeleteCourse: (courseId: string) =>
      request<{ ok: boolean; deletedId: string }>(`${root}/courses/${encodeURIComponent(courseId)}`, { method: "DELETE" }),

    learnStudioArchiveCourse: (courseId: string) =>
      request<{ ok: boolean; archived: boolean; course: LearnStudioCourseDetail }>(
        `${root}/courses/${encodeURIComponent(courseId)}/archive`,
        json({}),
      ),

    learnStudioRestoreCourse: (courseId: string) =>
      request<{ ok: boolean; archived: boolean; course: LearnStudioCourseDetail }>(
        `${root}/courses/${encodeURIComponent(courseId)}/restore`,
        json({}),
      ),

    learnStudioRegenerateLessonMedia: (courseId: string, lessonId: string, kind: "image" | "audio" | "video") =>
      request<{ lessonId: string; mediaUrl: string | null; providerUsed: string }>(
        `${root}/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/regenerate-media`,
        json({ kind }),
      ),

    learnStudioEnroll: (courseId: string) =>
      request<{ ok: boolean; enrolled: boolean }>(`${root}/courses/${encodeURIComponent(courseId)}/enroll`, json({})),

    learnStudioCompleteLesson: (
      lessonId: string,
      body?: { pollResponse?: string; reflectionResponse?: string; completed?: boolean },
    ) =>
      request<{ ok: boolean; progressPct: number; completedLessons: number; totalLessons: number; releasedProgressPct?: number; releasedCompletedLessons?: number; releasedTotalLessons?: number }>(
        `${root}/lessons/${encodeURIComponent(lessonId)}/complete`,
        json(body ?? {}),
      ),

    learnStudioSubmitAssessment: (assessmentId: string, answers: Record<string, number>) =>
      request<LearnStudioExamSubmissionResult>(
        `${root}/assessments/${encodeURIComponent(assessmentId)}/submit`,
        json({ answers }),
      ),

    learnStudioVerifyCertificate: (code: string) =>
      request<{ certificate: LearnStudioCertificate }>(
        `${root}/certificates/${encodeURIComponent(code)}`,
        undefined,
        true,
      ),

    learnStudioCertificateSvgUrl: (code: string) =>
      `${baseUrl}${root}/certificates/${encodeURIComponent(code)}/svg`,

    learnStudioUploadOriginalAsset: (courseId:string,input:{lessonId:string;kind:LessonAttachment["kind"];title:string;mimeType:string;dataBase64:string;rightsConfirmed:boolean}) =>
      request<{ok:true;assetId:string;attachment:LessonAttachment}>(`${root}/studio/courses/${encodeURIComponent(courseId)}/assets`,json(input)),
    learnStudioResumableOriginalConfig:(courseId:string)=>
      request<ResumableUploadConfig>(`${root}/studio/courses/${encodeURIComponent(courseId)}/resumable-assets/config`),
    learnStudioBeginOriginalUpload:(courseId:string,input:{lessonId:string;kind:"video"|"audio";title:string;mimeType:string;bytes:number;fingerprint:string;rightsConfirmed:true})=>
      request<ResumableOriginalSession>(`${root}/studio/courses/${encodeURIComponent(courseId)}/resumable-assets`,json(input)),
    learnStudioOriginalUploadPart:(courseId:string,session:ResumableOriginalSession,partNumber:number,body:Blob)=>
      request<ResumableOriginalPart>(`${root}/studio/courses/${encodeURIComponent(courseId)}/resumable-assets/${encodeURIComponent(session.assetId)}/parts/${partNumber}`,{method:"PUT",headers:{"Content-Type":"application/octet-stream","X-Learn-Upload-Session":session.sessionToken},body}),
    learnStudioCompleteOriginalUpload:(courseId:string,session:ResumableOriginalSession,parts:ResumableOriginalPart[])=>
      request<{ok:true;assetId:string;attachment:LessonAttachment;replay:boolean}>(`${root}/studio/courses/${encodeURIComponent(courseId)}/resumable-assets/${encodeURIComponent(session.assetId)}/complete`,{...json({parts}),headers:{"Content-Type":"application/json","X-Learn-Upload-Session":session.sessionToken}}),
    learnStudioCancelOriginalUpload:(courseId:string,session:ResumableOriginalSession)=>
      request<{ok:true;canceled:true}>(`${root}/studio/courses/${encodeURIComponent(courseId)}/resumable-assets/${encodeURIComponent(session.assetId)}/cancel`,{...json({}),headers:{"Content-Type":"application/json","X-Learn-Upload-Session":session.sessionToken}}),
    learnStudioSaveOriginalAccessibility:(courseId:string,lessonId:string,attachmentId:string,input:{expectedRevision:number;transcript:string;captionLanguage:string;captionsVtt:string})=>
      request<{ok:true;revision:number;attachment:LessonAttachment}>(`${root}/studio/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/assets/${encodeURIComponent(attachmentId)}/accessibility`,json(input,"PATCH")),
    learnStudioStudyPlan:(courseId:string)=>
      request<LearnStudyPlan>(`${root}/courses/${encodeURIComponent(courseId)}/study-plan`),
    learnStudioSaveResume:(courseId:string,position:LearnStudyPosition)=>
      request<{ok:boolean}>(`${root}/courses/${encodeURIComponent(courseId)}/study-resume`,json(position,"PUT")),
    learnStudioSaveStudyNote:(courseId:string,lessonId:string,note:string,revision:number)=>
      request<{ok:boolean}>(`${root}/courses/${encodeURIComponent(courseId)}/study-notes/${encodeURIComponent(lessonId)}`,json({note,revision},"PUT")),
    learnStudioStudyTutor:(courseId:string,lessonId:string,question:string)=>
      request<LearnStudyTutorReply>(`${root}/courses/${encodeURIComponent(courseId)}/study-tutor`,json({lessonId,question})),
    learnStudioOriginalAssetAccess: (assetId:string) =>
      request<{url:string;expiresInSeconds:number}>(`${root}/media/${encodeURIComponent(assetId)}/access`),
    learnStudioAudioPlaybackUrl: async (raw:string|null|undefined,context:{courseId?:string;lessonId?:string}={})=>{
      if(!raw)return null;
      if(raw.startsWith("blob:")||raw.startsWith("data:"))return raw;
      const origin=typeof window!=="undefined"?window.location.origin:"https://local.invalid";
      const apiOrigin=new URL(baseUrl||"/",origin);
      const absolute=/^https?:\/\//i.test(raw)?raw:`${baseUrl}${raw.startsWith("/")?"":"/"}${raw}`;
      const url=new URL(absolute,origin);
      const match=/^\/(?:v1|api)\/learn\/media\/([^/]+)$/.exec(url.pathname);
      if(url.origin!==apiOrigin.origin||!match)return absolute;
      if(url.searchParams.get("grant")&&url.searchParams.get("scope")==="~tts-preview")return absolute;
      const q=new URLSearchParams();
      if(context.courseId)q.set("courseId",context.courseId);
      if(context.lessonId)q.set("lessonId",context.lessonId);
      const result=await request<{url:string;expiresInSeconds:number}>(`${root}/media/${encodeURIComponent(decodeURIComponent(match[1]))}/access?${q}`);
      return /^https?:\/\//i.test(result.url)?result.url:`${baseUrl}${result.url.startsWith("/")?"":"/"}${result.url}`;
    },
    learnStudioMediaUrl: (pathOrUrl: string | null | undefined) => {
      if (!pathOrUrl) return null;
      if (/^https?:\/\//i.test(pathOrUrl) || pathOrUrl.startsWith("data:") || pathOrUrl.startsWith("blob:")) {
        return pathOrUrl;
      }
      return `${baseUrl}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
    },

    learnStudioSynthesizeTts: (input: { text: string; lang?: string; voiceId?: string; lessonId?: string }) =>
      request<TTSResult>(`${root}/tts/synthesize`, json(input)),

    learnStudioTranscribeStt: (audio: File | Blob, lang?: string) => {
      const form = new FormData();
      form.append("audio", audio, audio instanceof File ? audio.name : "recording.webm");
      if (lang) form.append("lang", lang);
      return request<STTResult>(`${root}/stt/transcribe`, { method: "POST", body: form });
    },

    learnStudioUploadVoiceSample: (audio: File | Blob, lang?: string) => {
      const form = new FormData();
      form.append("audio", audio, audio instanceof File ? audio.name : "voice-sample.webm");
      if (lang) form.append("lang", lang);
      return request<VoiceSampleResult>(`${root}/users/me/voice-sample`, { method: "POST", body: form });
    },

    learnStudioCheckout: (input: LearnCheckoutInput) =>
      request<{
        ok: boolean;
        transactionId: string;
        purchaseKind: "course" | "certificate";
        grossAmount: number;
        platformFee: number;
        creatorNet: number;
        mobileNetwork: string | null;
        certificate?: LearnStudioCertificate | null;
      }>(`${root}/checkout`, json(input)),

    learnStudioCreatorEarnings: () => request<LearnStudioEarnings>(`${root}/creator/earnings`),

    learnStudioRequestPayout: (input: {
      amount: number;
      destinationType?: "mobile_money" | "bank";
      destinationAccount: string;
    }) => request<{ payout: LearnStudioPayoutRequest; wallet: LearnStudioEarnings["wallet"] }>(`${root}/creator/payouts`, json(input)),

    learnStudioRateCourse: (courseId: string, stars: number, comment?: string) =>
      request<{ ok: boolean; ratingAvg: number; ratingCount: number }>(
        `${root}/courses/${encodeURIComponent(courseId)}/rate`,
        json({ stars, comment }),
      ),

    learnStudioOfflineBundle: (courseId: string) =>
      request<LearnStudioOfflineBundle>(`${root}/courses/${encodeURIComponent(courseId)}/offline-bundle`),

    learnStudioPreviewCourse: (courseId: string) =>
      request<{ course: LearnStudioCourseDetail; isTrailer: boolean }>(
        `${root}/preview/${encodeURIComponent(courseId)}`,
        undefined,
        true,
      ),

    learnStudioMediaSearch: (query: string, provider: "all" | "wikimedia" | "openverse" | "met-open-access" = "all") => {
      const qs = new URLSearchParams({ q: query, provider });
      return request<{ query: string; results: MediaSearchResult[]; providersUsed: string[] }>(
        `${root}/media/search?${qs.toString()}`,
      );
    },

    learnStudioMediaGenerate: (input: {
      prompt: string;
      style?: string;
      courseId?: string;
      slideTag?: string;
      count?: number;
    }) =>
      request<{
        options: Array<{
          id: string;
          url: string;
          thumbUrl: string;
          alt: string;
          sourceProvider: "flux-schnell"|"wikimedia"|"met-open-access";
          licenseUrl?:string;
          attribution: string;
          promptUsed: string;
        }>;
        providerUsed: string;
      }>(`${root}/media/generate`, json(input)),

    learnStudioRewriteBlock: (courseId:string,lessonId:string,input:{
      revision:number;blockId:string;instruction:"clarify"|"shorten"|"make_practical";confirmEducationalText:true;
      copy:{title:string;subtitle:string;items:{id:string;title:string;subtitle:string}[]};
    })=>request<{blockId:string;lessonId:string;revision:number;proposal:{title:string;subtitle:string;items:{id:string;title:string;subtitle:string}[]};applied:false;mode:"ai_rewrite"}>(`${root}/studio/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/rewrite-block`,json(input)),

    learnStudioCondenseSlide: (input: {
      title: string;
      subtitle?: string;
      items?: SlideItem[];
      audioScript?: string;
      captions?: CaptionCue[];
    }) =>
      request<{
        title: string;
        subtitle: string;
        items: SlideItem[];
        audioScript: string;
        captions: CaptionCue[];
        source: "ai" | "heuristic";
      }>(`${root}/ai/condense-slide`, json(input)),
  };
}
