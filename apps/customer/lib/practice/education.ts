import {
  emptyLearningDraft,
  practiceStudioSnapshot,
  practiceWalletSpend,
  type Announcement,
  type ConnectTopic,
  type FeeInvoice,
  type LearnerAssignment,
  type LearnerLesson,
  type LearnerSubmission,
  type LearningDraft,
  type LearningJob,
  type LearningWorkspace,
  type LivePhoneMember,
  type PhoneCue,
  type QuizAnswer,
  type ServedQuestion,
} from "@peebee/shared";
import type {
  LearnStudioAssessment,
  LearnStudioCertificate,
  LearnStudioCourseDetail,
  LearnStudioCourseSummary,
  LearnStudioJobStatus,
  LearnStudioQuestionFeedback,
  LessonAttachment,
} from "@peebee/shared/ai-providers";
import config from "./creator.fixture.json";
import {buildStudyPlan,groundedReview,studyBlocks,visibleStudyLessons} from "@peebee/shared/learn-study-plan";
import {parseOriginalAccessibility} from "@peebee/shared/learn-original-captions";
import {matchReviewedQuickPack,matchReviewedPhysicsPreview} from "@peebee/shared/reviewed-quick-packs";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const now = () => new Date().toISOString();
const agoIso = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const aheadIso = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
const id = (kind: string) => `practice-${kind}-${crypto.randomUUID()}`;

/** Generates a tiny playable 4-second warm chime WAV data-URI with zero network requests. */
let cachedAudioDataUri: string | null = null;
function practiceAudioDataUri(): string {
  if (cachedAudioDataUri) return cachedAudioDataUri;
  const sampleRate = 8000;
  const seconds = 4;
  const numSamples = sampleRate * seconds;
  const buffer = new Uint8Array(44 + numSamples);
  const view = new DataView(buffer.buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) buffer[offset + i] = s.charCodeAt(i);
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + numSamples, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true); // 8-bit unsigned PCM
  writeStr(36, "data");
  view.setUint32(40, numSamples, true);
  const notes = [440, 554.37, 659.25, 880];
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const noteIndex = Math.min(notes.length - 1, Math.floor(t));
    const localT = t - noteIndex;
    const env = Math.exp(-localT * 3.5) * 0.28;
    const sample = Math.sin(2 * Math.PI * notes[noteIndex] * t) * env;
    buffer[44 + i] = Math.max(0, Math.min(255, Math.round(128 + sample * 127)));
  }
  let binary = "";
  for (let i = 0; i < buffer.length; i++) binary += String.fromCharCode(buffer[i]);
  cachedAudioDataUri = `data:audio/wav;base64,${btoa(binary)}`;
  return cachedAudioDataUri;
}

function sampleDraft(title = "Everyday business skills"): LearningDraft {
  return {
    ...emptyLearningDraft(),
    title,
    summary: "A fictional course for practising the learning experience.",
    audience: "Everyday learners",
    goal: "Plan a productive day",
    objectives: [{ id: "practice-objective", title: "Plan a day", evidence: "Choose the most important task", source: "Sample lesson" }],
    modules: [
      {
        id: "practice-module",
        title: "Getting started",
        description: "Planning your day",
        lessons: [
          {
            id: "practice-lesson",
            title: "Choose what matters",
            body: "List your tasks, choose the most important one, and make time to review your progress.",
            minutes: 5,
            objectiveIds: ["practice-objective"],
            resources: [],
            questions: [
              {
                id: "practice-question",
                question: "What should you do first?",
                options: ["Choose an important task", "Start everything at once"],
                correctIndex: 0,
                explanation: "Prioritising helps you focus.",
                objectiveId: "practice-objective",
              },
            ],
          },
        ],
      },
    ],
  };
}

type PracticeQuizQuestion = ServedQuestion & {
  correctAnswer: QuizAnswer;
  revealAnswer: string;
  explanation: string;
};

type PracticeLessonRecord = {
  id: string;
  moduleId: string;
  courseId: string;
  title: string;
  contentType: LearnerLesson["contentType"];
  durationMinutes: number;
  summary: string;
  contentUrl: string;
  position: number;
  body: string;
  slides: { title: string; body: string }[];
  hasMedia: boolean;
  live: LearnerLesson["live"];
  quizMeta: {
    title: string;
    passingScorePercent: number;
    timeLimitMinutes: number;
    attemptsAllowed: number;
    questions: PracticeQuizQuestion[];
  } | null;
  assignmentMeta: Omit<LearnerAssignment, "submission"> | null;
};

type PracticeLiveSession = {
  id: string;
  code: string;
  title: string;
  hostName: string;
  stream: "compass" | "foundations";
  version: number;
  handRaised: boolean;
  present: boolean;
  answeredChoice: number | null;
  cueEndsAt: string;
  members: LivePhoneMember[];
};

export function createEducationSimulation() {
  const workspaces = new Map<string, LearningWorkspace>();
  const jobs = new Map<string, LearningJob>();
  const studioCourses = new Map<string, LearnStudioCourseDetail>();
  const generationRequests=new Map<string,{fingerprint:string;courseId:string;job:LearnStudioJobStatus}>();
  const studyNotes=new Map<string,{lessonId:string;note:string;revision:number;updatedAt:string}[]>();
  const studyResume=new Map<string,{lessonId:string;blockId:string;updatedAt:string;revision:number}>();
  const practiceOriginals=new Map<string,{courseId:string;lessonId:string;blob:Blob}>();
  let deepPreviews = 0;
  const studioCertificates = new Map<string, LearnStudioCertificate>();

  const toStudioSummary = (course: LearnStudioCourseDetail): LearnStudioCourseSummary => {
    const { isOwner, hasAccess, canClaimCertificate, modules, finalExam, certificate, pollResults, ...summary } = course;
    void [isOwner, hasAccess, canClaimCertificate, modules, finalExam, certificate, pollResults];
    return summary;
  };

  const buildStudioCourse = (rawTopic: string, explicitId?: string): LearnStudioCourseDetail => {
    const topic = rawTopic.trim() || "Small Business Bookkeeping";
    const courseId = explicitId || `sc-${crypto.randomUUID().slice(0, 8)}`;
    const slugBase = topic
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const slug = slugBase ? `${slugBase}-${courseId.slice(-4)}` : courseId;
    const mod1Id = `${courseId}-m1`;
    const mod2Id = `${courseId}-m2`;
    const les11Id = `${courseId}-l1`;
    const les12Id = `${courseId}-l2`;
    const les21Id = `${courseId}-l3`;
    const les22Id = `${courseId}-l4`;
    const quiz1Id = `${courseId}-q1`;
    const quiz2Id = `${courseId}-q2`;
    const quiz3Id = `${courseId}-q3`;
    const quiz4Id = `${courseId}-q4`;
    const examId = `${courseId}-exam`;
    const stamp = now();

    const makeQuiz = (qid: string, lessonId: string, label: string): LearnStudioAssessment => ({
      id: qid,
      courseId,
      lessonId,
      type: "lesson_quiz",
      title: `${label} Quick Check`,
      timeLimitMinutes: 5,
      passScorePct: 70,
      questions: [
        {
          id: `${qid}-1`,
          assessmentId: qid,
          topicTag: "Core concepts",
          prompt: `What is the main first step when applying ${topic} in daily work?`,
          options: [
            "Define the goal clearly and follow a simple routine",
            "Skip preparation and guess each step",
            "Wait until every edge case happens first",
            "Avoid keeping any records of results",
          ],
          orderIndex: 0,
          correctIndex: 0,
          explanation: "Starting with a clear goal and a simple repeatable routine keeps progress steady.",
        },
        {
          id: `${qid}-2`,
          assessmentId: qid,
          topicTag: "Review & consistency",
          prompt: `Why is regular review valuable while studying ${topic}?`,
          options: [
            "It adds extra busywork",
            "It highlights gaps early and builds confidence",
            "It replaces real-world application",
            "It removes the need to plan ahead",
          ],
          orderIndex: 1,
          correctIndex: 1,
          explanation: "Consistent review surfaces weak spots early so you can correct them quickly.",
        },
      ],
      latestAttempt: null,
    });

    const finalExam: LearnStudioAssessment = {
      id: examId,
      courseId,
      lessonId: null,
      type: "final_exam",
      title: `${topic} Final Exam`,
      timeLimitMinutes: 15,
      passScorePct: 70,
      questions: [
        {
          id: `${examId}-1`,
          assessmentId: examId,
          topicTag: "Foundations",
          prompt: `Which habit best supports long-term mastery of ${topic}?`,
          options: [
            "Breaking complex tasks into manageable daily steps",
            "Trying everything at once without checking outcomes",
            "Ignoring feedback from real situations",
            "Relying only on memory without notes",
          ],
          orderIndex: 0,
          correctIndex: 0,
          explanation: "Structured step-by-step execution makes complex topics sustainable over time.",
        },
        {
          id: `${examId}-2`,
          assessmentId: examId,
          topicTag: "Decision making",
          prompt: `When an unexpected challenge arises in ${topic}, what should guide your response?`,
          options: [
            "Checking facts against the core principles first",
            "Changing everything without measuring results",
            "Abandoning the plan immediately",
            "Working without consulting reliable notes",
          ],
          orderIndex: 1,
          correctIndex: 0,
          explanation: "Returning to proven principles prevents costly mistakes under pressure.",
        },
        {
          id: `${examId}-3`,
          assessmentId: examId,
          topicTag: "Real-world impact",
          prompt: `How do you confirm that learning ${topic} has made a real difference?`,
          options: [
            "By tracking clear, measurable improvements in everyday tasks",
            "By memorizing terms without applying them",
            "By avoiding follow-up checks",
            "By keeping work isolated from outcomes",
          ],
          orderIndex: 2,
          correctIndex: 0,
          explanation: "Measurable improvement in daily work confirms lasting understanding.",
        },
      ],
      latestAttempt: null,
    };

    return {
      id: courseId,
      creatorId: "creator-amina",
      creatorName: "Amina Namukasa",
      creatorHasVoiceClone: false,
      title: topic,
      slug,
      promptTopic: topic,
      description: `Clear, structured lessons covering core principles and practical application of ${topic}.`,
      category: "General",
      difficulty: "Beginner",
      language: "English",
      audience: "Adult learners",
      moduleLength: "short",
      originMode:"explorer",
      coverImageUrl: "/home-screensaver/learn.webp",
      coverProvider: null,
      safetyDisclaimer: "",
      status: "ready",
      visibility: "private",
      priceAmount: 0,
      certificatePriceAmount: 0,
      currency: "UGX",
      monetizationType: "free",
      platformFeePct: 15,
      llmProviderUsed: "ai",
      ratingAvg: 4.9,
      ratingCount: 12,
      enrollCount: 1,
      moduleCount: 2,
      lessonCount: 4,
      progressPct: 0,
      enrolled: true,
      hasPaidCourse: true,
      hasPaidCertificate: true,
      certificateCode: null,
      createdAt: stamp,
      updatedAt: stamp,
      isOwner: true,
      hasAccess: true,
      canClaimCertificate: true,
      modules: [
        {
          id: mod1Id,
          courseId,
          title: `Foundations of ${topic}`,
          summary: `Core ideas, key terms, and building blocks for ${topic}.`,
          orderIndex: 0,
          lessons: [
            {
              id: les11Id,
              moduleId: mod1Id,
              courseId,
              title: "Essential principles",
              orderIndex: 0,
              lessonType: "slides",
              content: {
                slides: [
                  {
                    id: `${les11Id}-s1`,
                    heading: `Understanding ${topic}`,
                    bullets: [
                      "Start with a clear problem statement and target outcome.",
                      "Focus on repeatable steps rather than complex jargon.",
                      "Keep short notes you can revisit anytime.",
                    ],
                    takeaway: "Clarity at the beginning saves time and avoids costly rework.",
                  },
                  {
                    id: `${les11Id}-s2`,
                    heading: "Core framework",
                    bullets: [
                      "Prepare inputs before taking action.",
                      "Execute one focused task at a time.",
                      "Check results quickly against your goal.",
                    ],
                    takeaway: "Simple frameworks outperform complicated routines.",
                  },
                ],
                studyNotes: `This opening lesson introduces ${topic} in straightforward language so you can connect each idea directly to everyday situations.`,
                poll: {
                  question: `Where will you use ${topic} first?`,
                  options: ["At work or business", "In personal projects", "Teaching or helping others"],
                  reflectionPrompt: "Write one concrete situation where this applies this week.",
                },
              },
              audioScript: `Welcome to ${topic}. In this first lesson we focus on the essential principles that make every next step easier.`,
              audioUrl: null,
              audioProvider: null,
              transcriptText: "",
              transcriptProvider: null,
              mediaUrl: null,
              mediaProvider: null,
              videoUrl: null,
              videoProvider: null,
              estimatedMinutes: 6,
              isCompleted: false,
              pollResponse: null,
              reflectionResponse: null,
              quiz: makeQuiz(quiz1Id, les11Id, "Essential principles"),
            },
            {
              id: les12Id,
              moduleId: mod1Id,
              courseId,
              title: "Setting up your routine",
              orderIndex: 1,
              lessonType: "slides",
              content: {
                slides: [
                  {
                    id: `${les12Id}-s1`,
                    heading: "Building a daily checklist",
                    bullets: [
                      "Choose a fixed window each day or week.",
                      "Keep tools and reference records in one place.",
                      "Spot small mistakes before they compound.",
                    ],
                    takeaway: "Reliability grows out of small, consistent habits.",
                  },
                ],
                studyNotes: "Once key terms are clear, building a light daily routine locks in steady progress.",
                poll: null,
              },
              audioScript: "Great habits remove guesswork. Here is how to build a steady routine around your weekly goals.",
              audioUrl: null,
              audioProvider: null,
              transcriptText: "",
              transcriptProvider: null,
              mediaUrl: null,
              mediaProvider: null,
              videoUrl: null,
              videoProvider: null,
              estimatedMinutes: 6,
              isCompleted: false,
              pollResponse: null,
              reflectionResponse: null,
              quiz: makeQuiz(quiz2Id, les12Id, "Setting up your routine"),
            },
          ],
        },
        {
          id: mod2Id,
          courseId,
          title: `Applying ${topic} in Real Life`,
          summary: `Hands-on steps and quality checks for ${topic}.`,
          orderIndex: 1,
          lessons: [
            {
              id: les21Id,
              moduleId: mod2Id,
              courseId,
              title: "Working through common scenarios",
              orderIndex: 0,
              lessonType: "slides",
              content: {
                slides: [
                  {
                    id: `${les21Id}-s1`,
                    heading: "Handling real situations",
                    bullets: [
                      "Pause and assess facts before deciding.",
                      "Verify numbers, dates, and responsibilities clearly.",
                      "Adjust your plan when conditions change.",
                    ],
                    takeaway: "Calm checks under real conditions protect quality and trust.",
                  },
                ],
                studyNotes: "Walking through typical challenges ensures you know how to respond smoothly when real constraints show up.",
                poll: null,
              },
              audioScript: "Real situations bring tight deadlines. Let us walk through practical checks that keep work accurate.",
              audioUrl: null,
              audioProvider: null,
              transcriptText: "",
              transcriptProvider: null,
              mediaUrl: null,
              mediaProvider: null,
              videoUrl: null,
              videoProvider: null,
              estimatedMinutes: 7,
              isCompleted: false,
              pollResponse: null,
              reflectionResponse: null,
              quiz: makeQuiz(quiz3Id, les21Id, "Common scenarios"),
            },
            {
              id: les22Id,
              moduleId: mod2Id,
              courseId,
              title: "Reviewing results and next steps",
              orderIndex: 1,
              lessonType: "slides",
              content: {
                slides: [
                  {
                    id: `${les22Id}-s1`,
                    heading: "Measuring outcomes",
                    bullets: [
                      "Compare actual results with your opening target.",
                      "Document lessons learned in brief bullet points.",
                      "Decide one improvement for the next cycle.",
                    ],
                    takeaway: "Regular reflection turns experience into lasting skill.",
                  },
                ],
                studyNotes: "Reviewing what worked and what slowed you down completes the learning loop before the final exam.",
                poll: null,
              },
              audioScript: "In this closing lesson we look at measuring outcomes and preparing for your final assessment.",
              audioUrl: null,
              audioProvider: null,
              transcriptText: "",
              transcriptProvider: null,
              mediaUrl: null,
              mediaProvider: null,
              videoUrl: null,
              videoProvider: null,
              estimatedMinutes: 6,
              isCompleted: false,
              pollResponse: null,
              reflectionResponse: null,
              quiz: makeQuiz(quiz4Id, les22Id, "Reviewing results"),
            },
          ],
        },
      ],
      finalExam,
      certificate: null,
      pollResults: {},
    };
  };
  const creatorCompleted = new Map<string, Set<string>>();
  const reviews = new Map<string, Array<Record<string, unknown>>>();
  const tutor: Array<{ role: string; text: string }> = [];
  let profile = { goals: "Build practical skills", level: "Beginner", language: "English", minutesPerDay: 15 };
  let devices = [{ id: "practice-tv", name: "Living room practice TV", online: true, lastSeenAt: now(), sessionId: null, sessionTitle: null }];
  const sample: LearningWorkspace = {
    canEdit: true,
    courseId: "practice-creator-course",
    revision: 1,
    context: "personal",
    storeId: null,
    draft: sampleDraft(),
    publishedVersion: null,
    updatedAt: now(),
  };
  workspaces.set(sample.courseId, sample);

  // Build enriched native courses + modules + lessons from snapshot so every Learn screen is 1-tap testable.
  const native = practiceStudioSnapshot();
  const primaryCourse = native.courses.find((c) => c.id === "course_fintech_101") ?? native.courses[0];
  const secondaryCourse = native.courses.find((c) => c.id === "course_greenwood_math4") ?? native.courses[1];

  const primaryCourseId = primaryCourse?.id ?? "course_fintech_101";
  const secondaryCourseId = secondaryCourse?.id ?? "course_greenwood_math4";
  const primaryModId = native.modules.find((m) => m.courseId === primaryCourseId)?.id ?? "mod_ft_1";
  const practiceMod2Id = "mod_practice_assessments";

  const modules = [
    ...native.modules,
    ...(primaryCourse
      ? [
          {
            id: practiceMod2Id,
            courseId: primaryCourseId,
            title: "Hands-on Practice, Quiz & Assignment",
            description: "Try audio lessons, slides, timed quizzes, and assignment hand-ins in Practice mode.",
            position: 99,
          },
        ]
      : []),
  ];

  const defaultQuizQuestions: PracticeQuizQuestion[] = [
    {
      id: "pq_1",
      type: "single",
      question: "Which safeguard prevents a Mobile Money payout from being credited twice during a network retry?",
      options: [
        "Manual end-of-day CSV export",
        "Unique idempotency key per payout",
        "Clearing the wallet cache before retry",
        "Increasing the gateway timeout window",
      ],
      points: 5,
      correctAnswer: 1,
      revealAnswer: "Unique idempotency key per payout",
      explanation: "An idempotency key lets the payment gateway recognise a retry and return the original result without double-debiting.",
    },
    {
      id: "pq_2",
      type: "multiple",
      question: "Which items belong in an end-of-shift agent float reconciliation? (Choose all that apply)",
      options: [
        "Opening float balance",
        "Confirmed cash-in and cash-out totals",
        "Unconfirmed pending suspense entries",
        "Personal lunch receipts",
      ],
      points: 5,
      correctAnswer: [0, 1, 2],
      revealAnswer: "Opening float balance, Confirmed cash-in and cash-out totals, Unconfirmed pending suspense entries",
      explanation: "Opening float, settled transactions, and pending suspense entries must reconcile cleanly against closing float.",
    },
    {
      id: "pq_3",
      type: "true_false",
      question: "True or False: A pending Mobile Money callback should be marked as settled immediately before confirmation arrives.",
      points: 5,
      correctAnswer: false,
      revealAnswer: "False",
      explanation: "Keep pending payouts in suspense until the provider callback or status check confirms settlement.",
    },
    {
      id: "pq_4",
      type: "short_answer",
      question: "What 3-letter currency code is used for Ugandan shillings across Peebee ledgers?",
      points: 5,
      correctAnswer: "ugx",
      revealAnswer: "UGX",
      explanation: "UGX is the ISO-4217 currency code for Ugandan Shillings.",
    },
  ];

  const practiceLessons: PracticeLessonRecord[] = native.lessons.map((l) => {
    const baseQuiz = l.quiz
      ? {
          title: l.quiz.title || l.title,
          passingScorePercent: l.quiz.passingScorePercent || 70,
          timeLimitMinutes: 10,
          attemptsAllowed: 3,
          questions: l.quiz.questions.length
            ? l.quiz.questions.map((q, idx) => {
                const opts = q.options ?? [];
                const correctIdx = typeof q.correctIndex === "number" ? q.correctIndex : 0;
                return {
                  id: `${l.id}_q_${idx + 1}`,
                  type: "single" as const,
                  question: q.question,
                  options: opts,
                  points: 5,
                  correctAnswer: correctIdx,
                  revealAnswer: opts[correctIdx] ?? "",
                  explanation: q.explanation || "Review the lesson notes to reinforce this concept.",
                };
              })
            : defaultQuizQuestions,
        }
      : null;
    return {
      id: l.id,
      moduleId: l.moduleId,
      courseId: l.courseId,
      title: l.title,
      contentType: l.contentType,
      durationMinutes: l.durationMinutes,
      summary: l.summary,
      contentUrl: l.contentUrl,
      position: l.position,
      body:
        l.body ||
        `${l.summary}\n\nKey takeaways:\n• Verify opening float and reference numbers before closing a shift.\n• Track every Mobile Money settlement with a unique idempotency reference.\n• Escalate unconfirmed callbacks older than 24 hours to the reconciliation desk.`,
      slides: l.slides,
      hasMedia: false,
      live: l.live
        ? {
            startsAt: l.live.startsAt,
            durationMinutes: l.live.durationMinutes,
            notes: l.live.notes,
            joinOpen: true,
          }
        : null,
      quizMeta: baseQuiz,
      assignmentMeta: null,
    };
  });

  // Add full interactive lesson showcase to the primary enrolled course so every experience is 1 tap away.
  if (primaryCourse) {
    practiceLessons.push(
      {
        id: "les_practice_reading",
        moduleId: primaryModId,
        courseId: primaryCourseId,
        title: "Settlement & Float Reconciliation Notes",
        contentType: "text",
        durationMinutes: 6,
        summary: "Step-by-step daily float reconciliation playbook for Uganda Mobile Money agents.",
        contentUrl: "",
        position: 90,
        body:
          "Every healthy Mobile Money operation closes the day with zero unexplained variance.\n\n1. Opening Float Verification\nRecord both physical cash on hand and electronic float across MTN MoMo and Airtel Money before the first customer transaction.\n\n2. Handling Pending Callbacks\nWhen a network timeout occurs during cash-out, log the transaction ID under Float Suspense rather than retrying blindly. Use a unique idempotency key so retries never double-credit.\n\n3. End-of-Shift Sign-Off\nOpening Float + Cash-In − Cash-Out − Commission Fees must equal your Closing Float. Any discrepancy above UGX 1,000 requires a dispute ticket with the exact timestamp and reference ID.",
        slides: [],
        hasMedia: false,
        live: null,
        quizMeta: null,
        assignmentMeta: null,
      },
      {
        id: "les_practice_slides",
        moduleId: practiceMod2Id,
        courseId: primaryCourseId,
        title: "Settlement Flow Slide Deck",
        contentType: "slides",
        durationMinutes: 5,
        summary: "4-slide visual walkthrough of Mobile Money settlement stages.",
        contentUrl: "",
        position: 1,
        body: "",
        slides: [
          { title: "1. Customer Initiates Request", body: "The customer confirms amount and PIN. Peebee generates a unique idempotency key before calling the mobile money gateway." },
          { title: "2. Reserve & Suspense Hold", body: "Funds move into a temporary suspense state while awaiting provider confirmation, preventing double spend." },
          { title: "3. Provider Callback Settlement", body: "Once MTN or Airtel returns a verified settlement receipt, the ledger credits the merchant and records Peebee's commission." },
          { title: "4. Daily Audit & Payout", body: "Reconciled balances become withdrawable, with every entry traceable by receipt reference." },
        ],
        hasMedia: false,
        live: null,
        quizMeta: null,
        assignmentMeta: null,
      },
      {
        id: "les_practice_audio",
        moduleId: practiceMod2Id,
        courseId: primaryCourseId,
        title: "Tutor Audio: Handling Agent Disputes",
        contentType: "audio",
        durationMinutes: 4,
        summary: "Listen to David Kato walk through real-world dispute resolution and callback retries.",
        contentUrl: "",
        position: 2,
        body: "",
        slides: [],
        hasMedia: true,
        live: null,
        quizMeta: null,
        assignmentMeta: null,
      },
      {
        id: "les_practice_quiz",
        moduleId: practiceMod2Id,
        courseId: primaryCourseId,
        title: "Settlement & Fees Mastery Quiz",
        contentType: "quiz",
        durationMinutes: 10,
        summary: "Test your understanding of idempotency keys, float reconciliation, and dispute cut-offs.",
        contentUrl: "",
        position: 3,
        body: "",
        slides: [],
        hasMedia: false,
        live: null,
        quizMeta: {
          title: "Settlement & Fees Mastery Quiz",
          passingScorePercent: 70,
          timeLimitMinutes: 10,
          attemptsAllowed: 3,
          questions: defaultQuizQuestions,
        },
        assignmentMeta: null,
      },
      {
        id: "les_practice_assignment",
        moduleId: practiceMod2Id,
        courseId: primaryCourseId,
        title: "Reconciliation Case Study (Submit Work)",
        contentType: "assignment",
        durationMinutes: 20,
        summary: "Audit two missing branch entries via written response or file attachment.",
        contentUrl: "",
        position: 4,
        body:
          "Review the Kampala branch shift summary below and submit either a written response or an uploaded PDF/spreadsheet.\n\n• Entry #TX-8841: Cash-out of UGX 250,000 timed out during callback; float reserve remained locked.\n• Entry #TX-8849: Agent retried UGX 85,000 payout twice without an idempotency key.\n\nExplain how to reconcile both entries and prevent recurrence.",
        slides: [],
        hasMedia: true, // Enables the Optional Tutor Voice Brief player!
        live: null,
        quizMeta: null,
        assignmentMeta: {
          maxPoints: 20,
          passPercent: 60,
          dueAt: aheadIso(72),
          allowResubmit: true,
          open: true,
        },
      },
      {
        id: "les_practice_assignment_graded",
        moduleId: practiceMod2Id,
        courseId: primaryCourseId,
        title: "Opening Float Ledger Check (Graded Sample)",
        contentType: "assignment",
        durationMinutes: 15,
        summary: "View an example graded assignment with tutor feedback and resubmission.",
        contentUrl: "",
        position: 5,
        body: "Submit your opening shift float checklist and reconcile cash vs. MTN MoMo float.",
        slides: [],
        hasMedia: false,
        live: null,
        quizMeta: null,
        assignmentMeta: {
          maxPoints: 20,
          passPercent: 60,
          dueAt: aheadIso(48),
          allowResubmit: true,
          open: true,
        },
      },
      {
        id: "les_practice_live_lesson",
        moduleId: practiceMod2Id,
        courseId: primaryCourseId,
        title: "Live Q&A Clinic with David Kato",
        contentType: "live",
        durationMinutes: 45,
        summary: "Scheduled live walkthrough of branch settlement reports.",
        contentUrl: "",
        position: 6,
        body: "",
        slides: [],
        hasMedia: false,
        live: {
          startsAt: agoIso(5),
          durationMinutes: 45,
          notes: "Bring your shift reconciliation questions — live room is open right now.",
          joinOpen: true,
        },
        quizMeta: null,
        assignmentMeta: null,
      },
    );
  }

  // Pre-enroll in the first 2 courses with Lesson 1 completed so Learn Home, My Learning, Lessons & Connect feel alive immediately.
  const enrolled = new Set<string>([primaryCourseId, secondaryCourseId].filter(Boolean));
  const firstLessonId = practiceLessons.find((l) => l.courseId === primaryCourseId)?.id;
  const completed = new Set<string>([firstLessonId, "les_practice_assignment_graded"].filter(Boolean) as string[]);
  const quizAttempts = new Map<string, number>();
  const quizBest = new Map<string, number>();
  const submissions = new Map<string, LearnerSubmission>([
    [
      "les_practice_assignment_graded",
      {
        body: "Verified opening cash UGX 1,200,000 and MTN MoMo float UGX 3,450,000 before shift start. Logged shift start receipt #SH-204.",
        link: "https://practice.peebee.local/files/opening-float-checklist.pdf",
        status: "graded",
        score: 18,
        feedback: "Spot-on audit trail and clean opening balance verification. Next time also include your Airtel Money float line.",
        submittedAt: agoIso(180),
      },
    ],
  ]);

  // Pre-seeded School Fees invoices (payable from Practice Wallet)
  const feeReceipts = new Map<string, { amount: number; receiptId: string }>();
  const invoices: FeeInvoice[] = [
    {
      id: "inv_practice_1",
      schoolId: primaryCourse?.schoolId ?? "practice-school",
      schoolName: native.schools.find((s) => s.id === primaryCourse?.schoolId)?.name ?? "Kampala FinTech Academy",
      studentId: "practice-customer",
      title: "Term 2 Practical Lab Fee",
      amountUgx: 120_000,
      paidUgx: 40_000,
      balanceUgx: 80_000,
      dueDate: aheadIso(120).slice(0, 10),
      status: "partial",
      createdAt: agoIso(4320),
    },
    {
      id: "inv_practice_2",
      schoolId: secondaryCourse?.schoolId ?? "practice-school-2",
      schoolName: native.schools.find((s) => s.id === secondaryCourse?.schoolId)?.name ?? "Greenwood Primary School",
      studentId: "practice-customer",
      title: "Registration & Study Pack",
      amountUgx: 35_000,
      paidUgx: 35_000,
      balanceUgx: 0,
      dueDate: "",
      status: "paid",
      createdAt: agoIso(14400),
    },
  ];

  // Pre-seeded Connect Q&A topics + Announcements + Shared messages
  const primarySchoolName = native.schools.find((s) => s.id === primaryCourse?.schoolId)?.name ?? "Kampala FinTech Academy";
  const secondarySchoolName = native.schools.find((s) => s.id === secondaryCourse?.schoolId)?.name ?? "Greenwood Primary School";

  let topics: ConnectTopic[] = [
    {
      id: "qa_practice_1",
      courseId: primaryCourseId,
      courseTitle: primaryCourse?.title ?? "Mobile Money & FinTech 101",
      schoolName: primarySchoolName,
      lessonId: "les_practice_reading",
      lessonTitle: "Settlement & Float Reconciliation Notes",
      askedBy: "Sarah Namukasa",
      askedByTeacher: false,
      body: "When an agent float top-up shows pending on MTN MoMo, should we log it under suspense or wait for the callback before closing the shift?",
      createdAt: agoIso(18),
      mine: false,
      canDelete: false,
      answers: [
        {
          id: "ans_practice_1",
          by: "David Kato",
          byTeacher: true,
          body: "Always record it in float suspense first with the transaction reference, then clear it automatically once the provider callback confirms settlement.",
          createdAt: agoIso(7),
          mine: false,
          canDelete: false,
        },
        {
          id: "ans_practice_2",
          by: "Moses Tumwine",
          byTeacher: false,
          body: "That fixed our closing balance mismatch yesterday — keeping a suspense line made the end-of-day check so much faster.",
          createdAt: agoIso(4),
          mine: false,
          canDelete: false,
        },
      ],
    },
    {
      id: "qa_practice_2",
      courseId: primaryCourseId,
      courseTitle: primaryCourse?.title ?? "Mobile Money & FinTech 101",
      schoolName: primarySchoolName,
      lessonId: "les_practice_assignment",
      lessonTitle: "Reconciliation Case Study (Submit Work)",
      askedBy: "Grace Mukasa",
      askedByTeacher: false,
      body: "For the case study assignment, can we attach a PDF scan of our reconciliation table or does it have to be typed out?",
      createdAt: agoIso(75),
      mine: false,
      canDelete: false,
      answers: [
        {
          id: "ans_practice_3",
          by: "David Kato",
          byTeacher: true,
          body: "Either works! Use the Attachment tab to upload a PDF, photo, or spreadsheet, or write your explanation directly in the Written response tab.",
          createdAt: agoIso(52),
          mine: false,
          canDelete: false,
        },
      ],
    },
    {
      id: "qa_practice_3",
      courseId: secondaryCourseId,
      courseTitle: secondaryCourse?.title ?? "Primary 4 Mathematics",
      schoolName: secondarySchoolName,
      lessonId: null,
      lessonTitle: null,
      askedBy: "Brian Okello",
      askedByTeacher: false,
      body: "Which worksheet should we revise before Friday's live fractions practice session?",
      createdAt: agoIso(210),
      mine: false,
      canDelete: false,
      answers: [],
    },
    {
      id: "qa_practice_4",
      courseId: primaryCourseId,
      courseTitle: primaryCourse?.title ?? "Mobile Money & FinTech 101",
      schoolName: primarySchoolName,
      lessonId: "les_practice_quiz",
      lessonTitle: "Settlement & Fees Mastery Quiz",
      askedBy: "Amina",
      askedByTeacher: false,
      body: "Does the 10-minute quiz timer pause if I navigate back to check my previous answer?",
      createdAt: agoIso(360),
      mine: true,
      canDelete: true,
      answers: [
        {
          id: "ans_practice_4",
          by: "David Kato",
          byTeacher: true,
          body: "The countdown keeps running once started, and you can tap < in the bottom bar anytime to review earlier questions before submitting.",
          createdAt: agoIso(310),
          mine: false,
          canDelete: false,
        },
      ],
    },
  ];

  const announcements: Announcement[] = [
    {
      id: "ann_practice_1",
      title: "Live Settlement Lab Open — Code 111222",
      body: "Join our live interactive practice session anytime using code 111222 from Learn Home or the Live Classroom page.",
      createdAt: agoIso(45),
    },
    {
      id: "ann_practice_2",
      title: "Case Study Assignment Due This Week",
      body: "Listen to the optional voice brief on the Reconciliation Case Study lesson before handing in your written answer or PDF.",
      createdAt: agoIso(1440),
    },
  ];

  const shares: Array<Record<string, unknown>> = [
    {
      id: "share_practice_1",
      courseId: sample.courseId,
      title: sample.draft.title,
      sender: "David Kato",
      note: "Shared this quick planning course to pair with your Mobile Money operations module.",
      createdAt: agoIso(120),
    },
    {
      id: "share_practice_2",
      courseId: sample.courseId,
      title: "Daily Cash & Float Discipline",
      sender: "Grace Mukasa",
      note: "Helpful refresher before taking the Module 2 quiz!",
      createdAt: agoIso(1500),
    },
  ];

  // Live Classroom practice sessions (accepts 111222, 222111, or ANY 6-digit code!)
  const liveSessions = new Map<string, PracticeLiveSession>();
  const seedLiveSession = (code: string): PracticeLiveSession => {
    const existing = [...liveSessions.values()].find((s) => s.code === code);
    if (existing) return existing;
    const isSecond = code === "222111";
    const s: PracticeLiveSession = {
      id: `live_practice_${code}`,
      code,
      title: isSecond ? "Primary 4 Fractions Live" : "Mobile Money Settlement Live Lab",
      hostName: isSecond ? "Sarah Namutebi" : "David Kato",
      stream: isSecond ? "foundations" : "compass",
      version: 1,
      handRaised: false,
      present: true,
      answeredChoice: null,
      cueEndsAt: new Date(Date.now() + 90_000).toISOString(),
      members: [
        { name: "Amina K.", present: true, handRaised: false },
        { name: "Grace M.", present: true, handRaised: true },
        { name: "Moses T.", present: true, handRaised: false },
        { name: "Sarah N.", present: true, handRaised: false },
        { name: "Brian O.", present: true, handRaised: false },
        { name: "Ruth K.", present: false, handRaised: false },
      ],
    };
    liveSessions.set(s.id, s);
    return s;
  };
  seedLiveSession("111222");
  seedLiveSession("222111");

  const certificate = {
    id: "practice-certificate",
    code: "PB-2026-PRAC",
    courseId: primaryCourseId,
    courseTitle: primaryCourse?.title ?? sample.draft.title,
    schoolName: primarySchoolName,
    learnerName: "Amina",
    scorePercent: 92,
    issuedAt: now(),
  };

  function buildLessonOut(l: PracticeLessonRecord) {
    const sub = submissions.get(l.id) ?? null;
    const assignment: LearnerAssignment | null = l.assignmentMeta
      ? { ...l.assignmentMeta, submission: sub }
      : null;
    return {
      id: l.id,
      moduleId: l.moduleId,
      courseId: l.courseId,
      title: l.title,
      contentType: l.contentType,
      durationMinutes: l.durationMinutes,
      summary: l.summary,
      contentUrl: l.contentUrl,
      position: l.position,
      body: l.body,
      slides: l.slides,
      completed: completed.has(l.id),
      bestScorePercent: quizBest.get(l.id) ?? null,
      slideCount: l.slides.length,
      locked: null,
      hasMedia: l.hasMedia,
      live: l.live,
      quiz: l.quizMeta
        ? {
            title: l.quizMeta.title,
            passingScorePercent: l.quizMeta.passingScorePercent,
            questionCount: l.quizMeta.questions.length,
            timeLimitMinutes: l.quizMeta.timeLimitMinutes,
            attemptsAllowed: l.quizMeta.attemptsAllowed,
            attemptsUsed: quizAttempts.get(l.id) ?? 0,
          }
        : null,
      assignment,
    };
  }

  function courseProgress(cid: string) {
    const list = practiceLessons.filter((l) => l.courseId === cid);
    const doneCount = list.filter((l) => completed.has(l.id)).length;
    return {
      lessonCount: list.length,
      completedLessons: doneCount,
      progressPercent: list.length ? Math.round((100 * doneCount) / list.length) : 0,
    };
  }

  const root = "/v1/education/creator";

  return (url: URL, method: string, body: Record<string, unknown>): Response | null => {
    const path = url.pathname;

    // ---- Creator & shared inbox routes ----
    if (path === `${root}/config`) return json(config);
    if (path === `${root}/profile`) {
      if (method === "PUT") profile = { ...profile, ...body };
      return json({ profile, ok: true });
    }
    if (path === `${root}/courses`) {
      if (method === "POST") {
        const workspace: LearningWorkspace = {
          ...structuredClone(sample),
          courseId: id("course"),
          draft: { ...emptyLearningDraft(), title: String(body.title ?? "New course"), kind: body.kind === "path" ? "path" : "course" },
        };
        workspaces.set(workspace.courseId, workspace);
        return json({ workspace });
      }
      return json({ workspaces: [...workspaces.values()] });
    }
    if (path === `${root}/reviews`) {
      return json({ invitations: [...workspaces.values()].map((workspace) => ({ courseId: workspace.courseId, title: workspace.draft.title, revision: workspace.revision })) });
    }
    if (path === `${root}/shares`) return json({ messages: shares });
    if (path === `${root}/earnings`) return json({ purchases: [] });
    if (path === `${root}/permissions`) return json({ permissions: [], ok: true });
    const workspacePath = new RegExp(`^${root}/courses/([^/]+)(?:/(.*))?$`).exec(path);
    if (workspacePath) {
      const workspace = workspaces.get(workspacePath[1]) ?? sample;
      const action = workspacePath[2] ?? "";
      if (!action) {
        if (method === "PUT") {
          workspace.draft = structuredClone(body.draft as LearningDraft);
          workspace.revision++;
          workspace.updatedAt = now();
        }
        return json({ workspace, reviews: reviews.get(workspace.courseId) ?? [] });
      }
      if (action === "jobs") {
        const job: LearningJob = {
          id: id("job"),
          courseId: workspace.courseId,
          stage: body.stage as LearningJob["stage"],
          status: "completed",
          error: null,
          result: { ...sampleDraft(workspace.draft.title || "Everyday business skills"), ...workspace.draft, modules: sampleDraft().modules, objectives: sampleDraft().objectives },
          baseRevision: workspace.revision,
        };
        jobs.set(job.id, job);
        return json({ job });
      }
      if (action === "publish" || action === "study") {
        workspace.publishedVersion = id("publication");
        return json({ publicationId: workspace.courseId });
      }
      if (action === "cohorts") return json({ cohorts: [] });
      if (action === "reviews") {
        reviews.set(workspace.courseId, [{ id: id("review"), reviewerId: "practice-reviewer", reviewerName: "Sarah", revision: workspace.revision, status: body.status ?? "approved", comments: body.comments ?? "Sample review complete.", independent: true }]);
        return json({ ok: true });
      }
      if (action === "invites") return json({ token: "practice-invite" });
      if (action === "resources") {
        const file = body.file instanceof Blob ? body.file : new Blob(["Sample learning resource"], { type: "text/plain" });
        return json({
          resource: {
            id: id("resource"),
            title: "Sample resource",
            kind: file.type.startsWith("image/") ? "image" : file.type.startsWith("audio/") ? "audio" : "document",
            url: URL.createObjectURL(file),
            description: "Practice attachment",
            transcript: "Sample resource text for practising study and tutoring.",
            tutorAllowed: true,
          },
        });
      }
      return json({ ok: true });
    }
    if (path.startsWith(`${root}/jobs/`)) return json({ job: jobs.get(path.split("/")[5]) ?? [...jobs.values()][0], ok: true });
    if (path.startsWith(`${root}/resources/`)) return json({ url: "/practice-map.svg" });
    if (path === `${root}/invites/accept`) return json({ courseId: sample.courseId });

    const publicationPath = /^\/v1\/education\/(?:creator\/publications|creator-public)\/([^/]+)(?:\/(.*))?$/.exec(path);
    if (publicationPath) {
      const targetId = decodeURIComponent(publicationPath[1]);
      // Keep native courses inside the native Lesson player without logging a 404 in Practice Mode.
      if (native.courses.some((c) => c.id === targetId)) {
        return json({ publication: { id: targetId, courseId: targetId, modules: [] } });
      }
      const workspace = workspaces.get(targetId) ?? sample;
      const action = publicationPath[2] ?? "";
      if (!action) {
        return json({
          publication: {
            ...workspace.draft,
            id: workspace.publishedVersion ?? "practice-publication",
            courseId: workspace.courseId,
            version: workspace.revision,
            creator: "Amina",
            labels: ["Practice"],
            hasAccess: true,
            owner: true,
            cohorts: [],
            tutoringEnabled: true,
            sharingEnabled: true,
          },
        });
      }
      if (action === "progress") return json({ lessonIds: [...(creatorCompleted.get(workspace.courseId) ?? [])], evidence: [] });
      if (action === "complete") {
        const done = creatorCompleted.get(workspace.courseId) ?? new Set<string>();
        done.add(String(body.lessonId));
        creatorCompleted.set(workspace.courseId, done);
        return json({ ok: true });
      }
      if (action === "answer") {
        const question = workspace.draft.modules.flatMap((m) => m.lessons).flatMap((l) => l.questions).find((entry) => entry.id === body.questionId);
        return json({ correct: Number(body.answer) === (question?.correctIndex ?? 0), explanation: question?.explanation ?? "Prioritising helps you focus on an important task." });
      }
      if (action === "tutor") {
        if (method === "POST") {
          const text = "Start with one important task. Break it into a small first step, then review what you have learned.";
          tutor.push({ role: "user", text: String(body.text) }, { role: "assistant", text });
          return json({ text });
        }
        return json({ messages: tutor });
      }
      if (action === "share") {
        shares.push({ id: id("share"), courseId: workspace.courseId, title: workspace.draft.title, sender: "Amina", note: body.note, createdAt: now() });
      }
      return json({ ok: true });
    }

    // ---- Learn Home config, catalog, certificates, badges, TV, Pro ----
    if (path === "/v1/education/catalog/home-config") {
      return json({ ok: true, home: { progress: true, tools: true, freeRail: true, railSize: 6, tv: true, certificates: true, fees: true, live: true, trialClasses: true } });
    }
    if (path === "/v1/education/catalog/courses") {
      return json({
        ok: true,
        courses: native.courses.map((c) => {
          const s = native.schools.find((x) => x.id === c.schoolId);
          const cls = native.classes.find((x) => x.id === c.classId);
          return {
            id: c.id,
            stream: c.stream,
            title: c.title,
            summary: c.summary,
            priceUgx: c.priceUgx,
            framework: c.framework,
            outcomes: c.outcomes,
            schoolId: c.schoolId,
            schoolName: s?.name ?? "Practice school",
            schoolSlug: s?.slug ?? "practice-school",
            className: cls?.name ?? "",
            classKind: cls?.kind ?? "class",
            classLevel: cls?.level ?? "",
            lessonCount: practiceLessons.filter((l) => l.courseId === c.id).length,
            demo: false,
          };
        }),
      });
    }
    if (path === "/v1/education/pro") {
      return json({ ok: true, tv: { required: false, pro: false, allowed: true, expiresAt: null }, priceUgx: 50000, days: 30 });
    }
    if (path === "/v1/education/learn/certificates") return json({ ok: true, certificates: [certificate] });
    if (path.startsWith("/v1/education/learn/certificates/") || path.startsWith("/v1/education/catalog/certificates/")) return json({ ok: true, certificate });
    if (path === "/v1/education/learn/badges") {
      return json({
        ok: true,
        enabled: true,
        badges: [
          { key: "first-lesson", title: "First lesson", description: "Complete your first lesson", icon: "sparkles", awardedAt: agoIso(300) },
          { key: "quiz-ace", title: "Quiz ace", description: "Score 80%+ on a quiz", icon: "star", awardedAt: agoIso(90) },
          { key: "streak-7", title: "7-day streak", description: "Study seven days in a row", icon: "flame", awardedAt: null },
          { key: "course-grad", title: "Course graduate", description: "Complete a full course", icon: "grad", awardedAt: null },
        ],
      });
    }
    if (path === "/v1/tv/devices") return json({ ok: true, devices });
    if (path === "/v1/tv/pair") {
      const device = { ...devices[0], id: id("tv"), name: String(body.name || "Practice TV") };
      devices.push(device);
      return json({ ok: true, device });
    }
    if (path.startsWith("/v1/tv/devices/")) {
      if (method === "DELETE") devices = devices.filter((device) => !path.endsWith(device.id));
      if (method === "PATCH") devices.forEach((device) => { if (path.endsWith(device.id)) device.name = String(body.name); });
      return json({ ok: true });
    }

    // ---- Live Classroom simulation (/v1/education/classroom/*) ----
    if (path === "/v1/education/classroom/trial") {
      return json({
        ok: true,
        classes: [
          { code: "111222", title: "Mobile Money Settlement Live Lab", hostName: "David Kato", stream: "compass" },
          { code: "222111", title: "Primary 4 Fractions Live", hostName: "Sarah Namutebi", stream: "foundations" },
        ],
      });
    }
    if (path === "/v1/education/classroom/join" && method === "POST") {
      const code = String(body.code ?? "").replace(/\D/g, "");
      if (code.length !== 6) return json({ error: "invalid_code", message: "Enter a 6-digit class code." }, 400);
      const s = seedLiveSession(code);
      return json({
        ok: true,
        session: {
          id: s.id,
          title: s.title,
          hostName: s.hostName,
          pollSeconds: 4,
          // Keep meeting null in Practice Mode so JitsiClassroom renders the full Peebee dark Zoom/Meet stage with zero external network calls.
          meeting: null,
        },
      });
    }
    const classroomSession = /^\/v1\/education\/classroom\/sessions\/([^/]+)\/(state|respond|hand)$/.exec(path);
    if (classroomSession) {
      const sid = decodeURIComponent(classroomSession[1]);
      const action = classroomSession[2];
      const s = liveSessions.get(sid) ?? seedLiveSession("111222");
      if (action === "hand" && method === "POST") {
        s.handRaised = Boolean(body.raised);
        s.members[0].handRaised = s.handRaised;
        s.version += 1;
        return json({ ok: true });
      }
      if (action === "respond" && method === "POST") {
        const answers = Array.isArray(body.answers) ? (body.answers as number[]) : [];
        s.answeredChoice = typeof answers[0] === "number" ? answers[0] : 0;
        s.present = true;
        s.version += 1;
        return json({ ok: true, accepted: true });
      }
      if (action === "state") {
        const since = Number(url.searchParams.get("since") ?? 0);
        if (since && since === s.version) {
          return json({ changed: false, version: s.version, serverNow: now() });
        }
        const answered = s.answeredChoice !== null;
        const counts = [3, 12, 2, 1];
        if (answered && s.answeredChoice! >= 0 && s.answeredChoice! < counts.length) counts[s.answeredChoice!] += 1;
        const cue: PhoneCue = {
          id: `${s.id}_cue_q1`,
          kind: "question",
          endsAt: answered ? null : s.cueEndsAt,
          open: !answered,
          revealed: answered,
          answered,
          question:
            s.stream === "foundations"
              ? "Which fraction is equivalent to 2/4?"
              : "Which ledger safeguard prevents a customer payout from being credited twice during a retry?",
          options:
            s.stream === "foundations"
              ? ["1/3", "1/2", "3/4", "2/3"]
              : ["Manual CSV export", "Unique idempotency key per payout", "Clearing wallet cache", "Longer timeout window"],
          poll: false,
          mine: s.answeredChoice,
          ...(answered
            ? {
                reveal: {
                  correctIndex: 1,
                  explanation:
                    s.stream === "foundations"
                      ? "Dividing both 2 and 4 by 2 gives 1/2."
                      : "An idempotency key guarantees retries return the original transaction instead of double-paying.",
                  counts,
                  correct: s.answeredChoice === 1,
                },
              }
            : {}),
        };
        return json({
          changed: true,
          version: s.version,
          serverNow: now(),
          status: "live",
          session: { id: s.id, title: s.title, hostName: s.hostName, pollSeconds: 4 },
          present: s.present,
          handRaised: s.handRaised,
          cue,
          meeting: null,
          memberCount: 18,
          members: s.members,
        });
      }
    }

    // ---- School Fees Invoices ----
    if (path === "/v1/education/learn/invoices") return json({ ok: true, invoices });
    const invPay = /^\/v1\/education\/learn\/invoices\/([^/]+)\/pay$/.exec(path);
    if (invPay && method === "POST") {
      const inv = invoices.find((x) => x.id === decodeURIComponent(invPay[1]));
      if (!inv) return json({ error: "not_found", message: "Invoice not found." }, 404);
      const amount = Number(body.amountUgx);
      if (!Number.isSafeInteger(amount) || amount <= 0) return json({ error: "invalid_amount", message: "Enter a positive whole amount." }, 400);
      const key = typeof body.idempotencyKey === "string" ? JSON.stringify([inv.id, body.idempotencyKey]) : null;
      const prior = key ? feeReceipts.get(key) : undefined;
      if (prior) return prior.amount === amount
        ? json({ ok: true, receiptId: prior.receiptId, invoice: inv })
        : json({ error: "reference_conflict", message: "Payment reference already used." }, 409);
      if (body.expectedPaidUgx != null && Number(body.expectedPaidUgx) !== inv.paidUgx) return json({ error: "invoice_changed", message: "Refresh the invoice before paying." }, 409);
      if (inv.status === "paid") return json({error:"already_paid",message:"This invoice is already paid."},409);
      if (amount > inv.balanceUgx) return json({error:"amount_too_high",message:"That's more than the invoice balance."},400);
      if (!practiceWalletSpend(amount, `School fee: ${inv.title}`)) {
        return json({ error: "insufficient_funds", message: "Your practice wallet does not have enough balance." }, 402);
      }
      inv.paidUgx += amount;
      inv.balanceUgx = Math.max(0, inv.amountUgx - inv.paidUgx);
      inv.status = inv.balanceUgx === 0 ? "paid" : "partial";
      const receiptId = id("receipt");
      if (key) feeReceipts.set(key, { amount, receiptId });
      return json({ ok: true, receiptId, invoice: inv });
    }

    // ---- Enrollments & Connect Q&A ----
    if (path === "/v1/education/learn/enrollments") {
      return json({
        ok: true,
        enrollments: native.courses
          .filter((entry) => enrolled.has(entry.id))
          .map((entry) => {
            const prog = courseProgress(entry.id);
            return {
              id: `enrol-${entry.id}`,
              courseId: entry.id,
              title: entry.title,
              stream: entry.stream,
              schoolName: native.schools.find((s) => s.id === entry.schoolId)?.name ?? "Practice school",
              enrolledAt: agoIso(2880),
              ...prog,
            };
          }),
      });
    }
    if (path === "/v1/education/learn/connect") {
      const filterCourse = url.searchParams.get("course") || "";
      const connectCourses = native.courses
        .filter((entry) => enrolled.has(entry.id))
        .map((entry) => ({
          id: entry.id,
          title: entry.title,
          schoolName: native.schools.find((s) => s.id === entry.schoolId)?.name ?? "Practice school",
          teaching: false,
        }));
      return json({
        ok: true,
        enabled: true,
        courses: connectCourses,
        topics: filterCourse ? topics.filter((t) => t.courseId === filterCourse) : topics,
      });
    }

    const qaAnswerPath = /^\/v1\/education\/learn\/qa\/([^/]+)\/answers$/.exec(path);
    if (qaAnswerPath && method === "POST") {
      const qid = decodeURIComponent(qaAnswerPath[1]);
      const target = topics.find((t) => t.id === qid);
      if (!target) return json({ error: "not_found", message: "Question not found." }, 404);
      const ansId = id("ans");
      target.answers.push({
        id: ansId,
        by: "Amina",
        byTeacher: false,
        body: String(body.body ?? "").trim(),
        createdAt: now(),
        mine: true,
        canDelete: true,
      });
      return json({ ok: true, id: ansId });
    }
    const qaDeleteAnswerPath = /^\/v1\/education\/learn\/qa\/answers\/([^/]+)$/.exec(path);
    if (qaDeleteAnswerPath && method === "DELETE") {
      const aid = decodeURIComponent(qaDeleteAnswerPath[1]);
      topics.forEach((t) => {
        t.answers = t.answers.filter((a) => a.id !== aid);
      });
      return json({ ok: true });
    }
    const qaDeleteQuestionPath = /^\/v1\/education\/learn\/qa\/([^/]+)$/.exec(path);
    if (qaDeleteQuestionPath && method === "DELETE") {
      const qid = decodeURIComponent(qaDeleteQuestionPath[1]);
      topics = topics.filter((t) => t.id !== qid);
      return json({ ok: true });
    }

    // ---- Course detail, enrollment, Q&A, announcements ----
    const courseMatch = /^\/v1\/education\/(learn|catalog)\/courses\/([^/]+)(?:\/(.*))?$/.exec(path);
    if (courseMatch) {
      const cid = decodeURIComponent(courseMatch[2]);
      const action = courseMatch[3] ?? "";
      const course = native.courses.find((entry) => entry.id === cid) ?? native.courses[0];
      if (!course) return json({ error: "not_found", message: "Course not found." }, 404);
      const school = native.schools.find((entry) => entry.id === course.schoolId);
      const prog = courseProgress(course.id);

      if (!action) {
        const courseModules = modules
          .filter((m) => m.courseId === course.id)
          .sort((a, b) => a.position - b.position)
          .map((m) => ({
            ...m,
            lessons: practiceLessons
              .filter((l) => l.moduleId === m.id)
              .sort((a, b) => a.position - b.position)
              .map(buildLessonOut),
          }));
        return json({
          ok: true,
          owner: false,
          enrolled: enrolled.has(course.id),
          course: {
            ...course,
            schoolId: course.schoolId,
            schoolName: school?.name ?? "Practice school",
            progressPercent: prog.progressPercent,
            certificateId: prog.progressPercent === 100 ? certificate.id : null,
            rating: { average: 4.9, count: 14 },
            reviews: [
              { id: "rev_1", reviewerName: "Grace M.", rating: 5, comment: "Clear practical examples and helpful tutor feedback.", createdAt: agoIso(4200), reply: "Thank you Grace!" },
            ],
            cohorts: [],
            bundles: [],
            plans: [],
            modules: courseModules,
          },
        });
      }
      if (action === "enroll") {
        enrolled.add(course.id);
        return json({ ok: true, enrolled: true, paidUgx: course.priceUgx });
      }
      if (action === "quote") return json({ ok: true, valid: true, priceUgx: course.priceUgx, discountUgx: 0, finalUgx: course.priceUgx });
      if (action === "qa") {
        if (method === "POST") {
          const qid = id("qa");
          const lid = body.lessonId ? String(body.lessonId) : null;
          const lessonTitle = lid ? practiceLessons.find((l) => l.id === lid)?.title ?? null : null;
          topics = [
            {
              id: qid,
              courseId: course.id,
              courseTitle: course.title,
              schoolName: school?.name ?? "Practice school",
              lessonId: lid,
              lessonTitle,
              askedBy: "Amina",
              askedByTeacher: false,
              body: String(body.body ?? "").trim(),
              createdAt: now(),
              mine: true,
              canDelete: true,
              answers: [],
            },
            ...topics,
          ];
          return json({ ok: true, id: qid });
        }
        const lid = url.searchParams.get("lessonId");
        const filtered = topics.filter((t) => t.courseId === course.id && (!lid || t.lessonId === lid));
        return json({ ok: true, questions: filtered });
      }
      if (action === "announcements") return json({ ok: true, announcements });
      if (action === "review") return json({ ok: true, review: null });
    }

    // ---- Lesson player, media, quiz start/submit, assignment upload/submit, live join ----
    const lessonPath = /^\/v1\/education\/learn\/lessons\/([^/]+)(?:\/(.*))?$/.exec(path);
    if (lessonPath) {
      const lid = decodeURIComponent(lessonPath[1]);
      const lesson = practiceLessons.find((entry) => entry.id === lid) ?? practiceLessons[0];
      const action = lessonPath[2] ?? "";

      if (!action) return json({ ok: true, lesson: buildLessonOut(lesson) });
      if (action === "complete") {
        completed.add(lesson.id);
        return json({ ok: true });
      }
      if (action === "media-url") {
        return json({ ok: true, url: practiceAudioDataUri() });
      }
      if (action === "join") {
        completed.add(lesson.id);
        return json({ ok: true, url: `${window.location.origin}/learn/live?code=111222&practice=ui` });
      }
      if (action === "submission/attachment" && method === "PUT") {
        const file = body.file instanceof Blob ? body.file : new Blob(["Practice assignment"], { type: "application/pdf" });
        const fileName = file instanceof File && file.name ? file.name : "practice-assignment.pdf";
        return json(
          {
            ok: true,
            url: `https://practice.peebee.local/submission-file/${encodeURIComponent(fileName)}`,
            fileName,
            contentType: file.type || "application/pdf",
            sizeBytes: file.size || 1024,
          },
          201,
        );
      }
      if (action === "submission" && method === "POST") {
        submissions.set(lesson.id, {
          body: String(body.body ?? "").trim(),
          link: String(body.link ?? "").trim(),
          status: "submitted",
          score: null,
          feedback: "",
          submittedAt: now(),
        });
        return json({ ok: true });
      }
      if (action === "quiz/start") {
        const qm = lesson.quizMeta ?? {
          title: lesson.title,
          passingScorePercent: 70,
          timeLimitMinutes: 10,
          attemptsAllowed: 3,
          questions: defaultQuizQuestions,
        };
        const used = quizAttempts.get(lesson.id) ?? 0;
        return json({
          ok: true,
          attemptToken: `practice-attempt-${lesson.id}`,
          title: qm.title,
          passMark: qm.passingScorePercent,
          timeLimitMinutes: qm.timeLimitMinutes,
          attemptsAllowed: qm.attemptsAllowed,
          attemptsUsed: used,
          questions: qm.questions.map(({ id: qid, type, question, options, left, right, points }) => ({
            id: qid,
            type,
            question,
            ...(options ? { options } : {}),
            ...(left ? { left } : {}),
            ...(right ? { right } : {}),
            points,
          })),
        });
      }
      if (action === "quiz/submit" || action === "quiz") {
        const qm = lesson.quizMeta ?? {
          title: lesson.title,
          passingScorePercent: 70,
          timeLimitMinutes: 10,
          attemptsAllowed: 3,
          questions: defaultQuizQuestions,
        };
        const rawAnswers = (body.answers as Record<string, QuizAnswer> | number[] | undefined) ?? {};
        let earned = 0;
        let total = 0;
        const results = qm.questions.map((q, idx) => {
          total += q.points;
          const given = Array.isArray(rawAnswers) ? rawAnswers[idx] : rawAnswers[q.id];
          let correct = false;
          if (q.type === "multiple") {
            const expected = [...(q.correctAnswer as number[])].sort().join(",");
            const actual = Array.isArray(given) ? [...(given as number[])].sort().join(",") : "";
            correct = actual === expected;
          } else if (q.type === "short_answer" || q.type === "fill_blank") {
            correct = typeof given === "string" && given.trim().toLowerCase() === String(q.correctAnswer).toLowerCase();
          } else {
            correct = given === q.correctAnswer;
          }
          if (correct) earned += q.points;
          return {
            id: q.id,
            correct,
            earned: correct ? q.points : 0,
            points: q.points,
            reveal: { answer: q.revealAnswer, explanation: q.explanation },
          };
        });
        const scorePercent = total > 0 ? Math.round((earned / total) * 100) : 100;
        const passed = scorePercent >= qm.passingScorePercent;
        const used = (quizAttempts.get(lesson.id) ?? 0) + 1;
        quizAttempts.set(lesson.id, used);
        quizBest.set(lesson.id, Math.max(quizBest.get(lesson.id) ?? 0, scorePercent));
        if (passed) completed.add(lesson.id);
        return json({
          ok: true,
          scorePercent,
          passed,
          passMark: qm.passingScorePercent,
          earned,
          total,
          attemptsAllowed: qm.attemptsAllowed,
          attemptsUsed: used,
          results,
        });
      }
      return json({ ok: true });
    }

    if (path === "/v1/education/learn/subscriptions") return json({ ok: true, subscriptions: [] });

    // ---- Learn Studio AI courses simulation (/v1/learn/*) ----
    if (path === "/v1/learn/config") {
      return json({
        enabled: true,
        ready: true,
        marketplaceEnabled: true,
        platformFeePct: 15,
        passScorePct: 70,
        meritScorePct: 80,
        distinctionScorePct: 90,
        maxModules: 8,
        deepTrialPerDay: 1,
        minPayoutUgx: 20000,
        providers: { text: "ai", image: "ai", video: "none", tts: "browser", stt: "browser" },
        supportedLanguages: ["English", "Luganda", "Swahili"],
      });
    }

    if (path === "/v1/learn/generation-notifications" && method === "GET") {
      const ids = new Set<string>();
      const notifications = [...generationRequests.values()].flatMap(record => {
        const course = studioCourses.get(record.courseId);
        if (!course || record.job.status !== "completed" || record.job.narration?.canOpenCourse === false || ids.has(record.courseId)) return [];
        ids.add(record.courseId);
        return [{ courseId: record.courseId, title: course.title, readyAt: record.job.updatedAt }];
      });
      return json({ notifications });
    }

    if (path === "/v1/learn/courses") {
      return json({
        created: [...studioCourses.values()].map(toStudioSummary),
        enrolled: [],
      });
    }

    const studyMatch=/^\/v1\/learn\/courses\/([^/]+)\/(study-plan|study-resume|study-tutor|study-notes\/([^/]+))$/.exec(path);
    if(studyMatch){
      const course=studioCourses.get(decodeURIComponent(studyMatch[1]));
      if(!course||!course.hasAccess)return json({error:"access_required",message:"Choose an enrolled Practice course."},403);
      const plan=buildStudyPlan(course);
      const op=studyMatch[2];
      if(op==="study-plan"&&method==="GET"){
        const saved=studyResume.get(course.id);
        const resume=saved&&saved.revision===plan.revision&&plan.lessons.some(l=>l.lessonId===saved.lessonId&&l.blocks.some(b=>b.id===saved.blockId))?saved:null;
        return json({...plan,storageReady:true,resume,notes:studyNotes.get(course.id)??[],aiTutorAvailable:false});
      }
      const lid=op.startsWith("study-notes/")?decodeURIComponent(studyMatch[3]):String(body.lessonId??"");
      const lesson=visibleStudyLessons(course).find(x=>x.lesson.id===lid)?.lesson;
      if(!lesson)return json({error:"lesson_not_found",message:"Select a Practice lesson."},404);
      if(op==="study-tutor"&&method==="POST")return json(groundedReview(lesson,String(body.question??"").slice(0,400)));
      if(body.revision!==plan.revision)return json({error:"study_revision_changed",message:"Refresh the Practice lesson."},409);
      if(op==="study-resume"&&method==="PUT"){
        if(!studyBlocks(lesson).some(b=>b.id===body.blockId))return json({error:"invalid_bookmark"},400);
        studyResume.set(course.id,{lessonId:lid,blockId:String(body.blockId),revision:plan.revision,updatedAt:now()});return json({ok:true});
      }
      if(op.startsWith("study-notes/")&&method==="PUT"){
        const notes=(studyNotes.get(course.id)??[]).filter(n=>n.lessonId!==lid);
        const note=String(body.note??"").trim().slice(0,2000);
        if(note)notes.push({lessonId:lid,note,revision:plan.revision,updatedAt:now()});
        studyNotes.set(course.id,notes);return json({ok:true});
      }
      return json({error:"unsupported_practice_action"},400);
    }

    if(/^\/v1\/learn\/studio\/courses\/[^/]+\/resumable-assets\/config$/.test(path)&&method==="GET")
      return json({enabled:false,partBytes:8*1024*1024,maxBytes:9_000_000,sessionHours:24});
    if(/^\/v1\/learn\/studio\/courses\/[^/]+\/resumable-assets(?:\/|$)/.test(path))
      return json({error:"resumable_unavailable",message:"Practice never sends original files to real storage."},403);
    const originalUpload=/^\/v1\/learn\/studio\/courses\/([^/]+)\/assets$/.exec(path);
    if(originalUpload && method==="POST"){
      const course=studioCourses.get(decodeURIComponent(originalUpload[1]));
      const lesson=course?.modules.flatMap(m=>m.lessons).find(l=>l.id===body.lessonId);
      if(!course?.isOwner || course.originMode!=="provider" || !lesson) return json({error:"forbidden",message:"Choose an owned Practice Provider lesson."},403);
      if(body.rightsConfirmed!==true)return json({error:"rights_confirmation_required",message:"Confirm your rights to use the file."},400);
      const mime=String(body.mimeType??"");
      const allowed=/^(image\/(png|jpeg|webp)|video\/(mp4|webm|quicktime)|audio\/(mpeg|mp4|webm|wav|x-wav|ogg)|application\/(pdf|vnd.openxmlformats-officedocument.wordprocessingml.document|vnd.openxmlformats-officedocument.presentationml.presentation))$/;
      if(!allowed.test(mime)||typeof body.dataBase64!=="string"||body.dataBase64.length>12_000_000)return json({error:"unsupported_asset",message:"Select a supported file up to 9 MB."},400);
      try{
        const bytes=Uint8Array.from(atob(body.dataBase64),c=>c.charCodeAt(0));
        if(!bytes.length||bytes.length>9_000_000)return json({error:"unsupported_asset"},400);
        const assetId=id("resource");
        const attachment:LessonAttachment={id:id("attachment"),assetId,kind:String(body.kind) as LessonAttachment["kind"],title:String(body.title??"Practice resource").slice(0,180),url:`/v1/learn/media/${assetId}`,mimeType:mime,rightsConfirmed:true};
        practiceOriginals.set(assetId,{courseId:course.id,lessonId:lesson.id,blob:new Blob([bytes],{type:mime})});
        lesson.attachments=[...(lesson.attachments??[]),attachment];
        course.currentRevision=Number(course.currentRevision??1)+1;course.reviewStatus="draft";
        return json({ok:true,assetId,attachment},201);
      }catch{return json({error:"unsupported_asset",message:"Could not read the simulated resource."},400);}
    }
    const originalAccessibility=/^\/v1\/learn\/studio\/courses\/([^/]+)\/lessons\/([^/]+)\/assets\/([^/]+)\/accessibility$/.exec(path);
    if(originalAccessibility&&method==="PATCH"){
      const course=studioCourses.get(decodeURIComponent(originalAccessibility[1]));
      const lesson=course?.modules.flatMap(m=>m.lessons).find(l=>l.id===decodeURIComponent(originalAccessibility[2]));
      const attachment=lesson?.attachments?.find(a=>a.id===decodeURIComponent(originalAccessibility[3]));
      if(!course?.isOwner||course.originMode!=="provider"||!lesson||!attachment?.assetId||!["video","audio"].includes(attachment.kind)||!practiceOriginals.has(attachment.assetId))return json({error:"asset_not_found"},404);
      if(Number(body.expectedRevision)!==Number(course.currentRevision??1))return json({error:"revision_changed"},409);
      const accessibility=parseOriginalAccessibility({captionLanguage:body.captionLanguage,transcript:body.transcript,captionsVtt:body.captionsVtt});
      if(!accessibility)return json({error:"invalid_captions"},400);
      attachment.accessibility=accessibility;course.currentRevision=Number(course.currentRevision??1)+1;course.reviewStatus="draft";
      return json({ok:true,revision:course.currentRevision,attachment});
    }
    const originalAccess=/^\/v1\/learn\/media\/([^/]+)\/access$/.exec(path);
    if(originalAccess && method==="GET"){
      const asset=practiceOriginals.get(decodeURIComponent(originalAccess[1]));
      const course=asset&&studioCourses.get(asset.courseId);
      const lesson=course?.modules.flatMap(m=>m.lessons).find(l=>l.id===asset?.lessonId);
      if(!asset||!course||!lesson||lesson.isLocked)return json({error:"media_not_found",message:"Practice material not found."},404);
      const url=URL.createObjectURL(asset.blob);
      setTimeout(()=>URL.revokeObjectURL(url),300_000);
      return json({url,expiresInSeconds:300});
    }

    if(path==="/v1/learn/deep-pass/play-config")return json({purchaseAvailable:false,recoveryAvailable:false,productId:null,accountBinding:null,durationDays:null,autoRenews:false});
    if(path==="/v1/learn/deep-pass/play-verify")return json({error:"play_checkout_unavailable",message:"Practice cannot verify real Google Play purchases."},403);
    if(path==="/v1/learn/deep-pass")return json({activePass:null,generationEnabled:false,webCheckoutAvailable:false,priceUgx:0,durationDays:30,autoRenews:false});
    if(path==="/v1/learn/deep-pass/purchase")return json({error:"deep_checkout_unavailable",message:"Real Deep Learn payments are unavailable in Practice."},403);
    const recovery=/^\/v1\/learn\/generation-requests\/([^/]+)$/.exec(path);
    if(recovery&&method==="GET"){
      const record=generationRequests.get(decodeURIComponent(recovery[1]));
      const course=record&&studioCourses.get(record.courseId);
      return record&&course?json({courseId:course.id,jobId:record.job.id,course:toStudioSummary(course),job:record.job,replay:true}):json({error:"generation_request_not_found",message:"Practice request not found."},404);
    }
    if (path === "/v1/learn/courses/generate" && method === "POST") {
      const requestKey=typeof body.requestKey==="string"?body.requestKey:null;
      const fingerprint=JSON.stringify({...body,requestKey:undefined,wait:undefined});
      if(requestKey){
        const existing=generationRequests.get(requestKey);
        const course=existing&&studioCourses.get(existing.courseId);
        if(existing&&course){
          if(existing.fingerprint!==fingerprint)return json({error:"generation_key_conflict",message:"This Practice key belongs to another course."},409);
          return json({courseId:course.id,jobId:existing.job.id,course:toStudioSummary(course),job:existing.job,replay:true});
        }
      }

      if(body.learnerMode==="deep_paid")return json({error:"deep_pass_required",message:"Practice never grants live premium access."},403);
      if (body.learnerMode === "deep_trial" && deepPreviews >= 1) return json({ error: "rate_limited", message: "Your simulated Deep Learn preview allowance is used. Quick Learn is still available." }, 429);
      const detail = buildStudioCourse(String(body.topic ?? "").trim() || "Practical Study Guide");
      const reviewed=(body.learnerMode??"quick")==="quick"&&!body.curriculum?matchReviewedQuickPack(String(body.topic??""),String(body.language??"English"),detail.id):
        body.learnerMode==="deep_trial"?matchReviewedPhysicsPreview({topic:String(body.topic??""),language:String(body.language??"English"),curriculum:String(body.curriculum??""),priorKnowledge:String(body.priorKnowledge??""),studyTime:String(body.studyTime??"")}):null;
      if(reviewed){
        const courseId=detail.id;
        const questions=(input:typeof reviewed.finalExam,qid:string)=>input.map((q,i)=>({...q,id:`${qid}-${i}`,assessmentId:qid,orderIndex:i}));
        detail.title=reviewed.title;detail.description=reviewed.description;detail.category=reviewed.category;
        detail.safetyDisclaimer=reviewed.safetyDisclaimer;detail.llmProviderUsed="reviewed-pack";
        detail.coverImageUrl=null;detail.coverProvider=null;
        detail.modules=reviewed.modules.map((mod,mi)=>{
          const moduleId=`${courseId}-pack-${mi}`;
          return {id:moduleId,courseId,title:mod.title,summary:mod.summary,orderIndex:mi,lessons:mod.lessons.map((les,li)=>{
            const lessonId=`${moduleId}-${li}`,qid=`${lessonId}-quiz`;
            return {id:lessonId,courseId,moduleId,title:les.title,orderIndex:li,lessonType:les.lessonType,
              content:{slides:les.slides,studyNotes:les.studyNotes,poll:les.poll},audioScript:les.audioScript,
              audioUrl:null,audioProvider:null,mediaUrl:null,mediaProvider:null,videoUrl:null,videoProvider:null,transcriptText:les.audioScript,transcriptProvider:"reviewed-pack",
              estimatedMinutes:les.estimatedMinutes,isCompleted:false,isFreePreview:mi===0,pollResponse:null,reflectionResponse:null,
              quiz:{id:qid,courseId,lessonId,type:"lesson_quiz",title:"Check understanding",timeLimitMinutes:5,passScorePct:60,questions:questions(les.questions,qid),latestAttempt:null}};
          })};
        });
        detail.moduleCount=detail.modules.length;detail.lessonCount=detail.modules.reduce((n,m)=>n+m.lessons.length,0);
        const examId=`${courseId}-pack-review`;
        detail.finalExam={id:examId,courseId,lessonId:null,type:"final_exam",title:"Optional course review",timeLimitMinutes:10,passScorePct:60,questions:questions(reviewed.finalExam,examId),latestAttempt:null};
      }

      if (body.learnerMode === "deep_trial") {
        deepPreviews++;
        detail.moduleLength = "deep";
        detail.audience = String(body.audience ?? detail.audience);
        detail.description = reviewed ? "Practice preview · "+reviewed.description : `Practice preview · tailored study for ${detail.audience}.`;
      }
      studioCourses.set(detail.id, detail);
      const job: LearnStudioJobStatus = {
        id: id("job"),
        courseId: detail.id,
        stage: "ready",
        progressPct: 100,
        status: "completed",
        stageLog: [],
        errorMessage: null,
        providers: {},
        courseStatus: "ready",
        updatedAt: now(),
      };
      if(requestKey)generationRequests.set(requestKey,{fingerprint,courseId:detail.id,job});
      return json({
        courseId: detail.id,
        jobId: job.id,
        course: toStudioSummary(detail),
        job,
      });
    }

    if (path === "/v1/learn/marketplace/courses") {
      return json({
        courses: [...studioCourses.values()].map(toStudioSummary),
        categories: ["Business", "Health", "Technology", "General"],
      });
    }

    const studioSlugMatch = /^\/v1\/learn\/courses\/by-slug\/([^/]+)$/.exec(path);
    if (studioSlugMatch) {
      const slug = decodeURIComponent(studioSlugMatch[1]);
      let found = [...studioCourses.values()].find((c) => c.slug === slug);
      if (!found) {
        found = buildStudioCourse("Small Business Bookkeeping");
        studioCourses.set(found.id, found);
      }
      return json({ course: found });
    }

    const studioStatusMatch = /^\/v1\/learn\/courses\/([^/]+)\/status$/.exec(path);
    if (studioStatusMatch) {
      const cid = decodeURIComponent(studioStatusMatch[1]);
      const course = studioCourses.get(cid);
      const job: LearnStudioJobStatus = {
        id: id("job"),
        courseId: cid,
        stage: "ready",
        progressPct: 100,
        status: "completed",
        stageLog: [],
        errorMessage: null,
        providers: {},
        courseStatus: course?.status ?? "ready",
        updatedAt: now(),
      };
      return json({ job });
    }

    const studioEnrollMatch = /^\/v1\/learn\/courses\/([^/]+)\/enroll$/.exec(path);
    if (studioEnrollMatch && method === "POST") {
      const cid = decodeURIComponent(studioEnrollMatch[1]);
      let course = studioCourses.get(cid);
      if (!course) {
        course = buildStudioCourse("Small Business Bookkeeping", cid);
        studioCourses.set(cid, course);
      }
      course.enrolled = true;
      course.hasAccess = true;
      return json({ ok: true, enrolled: true });
    }

    const studioOfflineMatch = /^\/v1\/learn\/courses\/([^/]+)\/offline-bundle$/.exec(path);
    if (studioOfflineMatch) {
      const cid = decodeURIComponent(studioOfflineMatch[1]);
      let course = studioCourses.get(cid);
      if (!course) {
        course = buildStudioCourse("Small Business Bookkeeping", cid);
        studioCourses.set(cid, course);
      }
      return json({ version: 1, downloadedAt: now(), course, mediaUrls: [] });
    }

    const studioRateMatch = /^\/v1\/learn\/courses\/([^/]+)\/rate$/.exec(path);
    if (studioRateMatch && method === "POST") {
      return json({ ok: true, ratingAvg: 4.9, ratingCount: 13 });
    }

    const studioDetailMatch = /^\/v1\/learn\/courses\/([^/]+)$/.exec(path);
    if (studioDetailMatch) {
      const cid = decodeURIComponent(studioDetailMatch[1]);
      let course = studioCourses.get(cid);
      if (!course) {
        course = buildStudioCourse("Small Business Bookkeeping", cid);
        studioCourses.set(cid, course);
      }
      if (method === "PATCH") {
        if(body.expectedRevision!==undefined&&Number(body.expectedRevision)!==Number(course.currentRevision??1))return json({error:"draft_changed",message:"Reload the Practice draft."},409);
        if((course.originMode??"explorer")!=="explorer"&&(body.visibility==="public"||body.visibility==="unlisted"||body.status==="published"))return json({error:"professional_review_publish_required",message:"Submit the Practice edition for review."},403);
        if((course.originMode??"explorer")==="explorer"&&body.modules!==undefined)return json({error:"provider_studio_only",message:"Learners cannot edit Provider Studio blocks."},403);
        if((course.originMode??"explorer")==="explorer"&&((typeof body.monetizationType==="string"&&body.monetizationType!=="free")||Number(body.priceAmount??0)>0||Number(body.certificatePriceAmount??0)>0))return json({error:"explorer_cannot_monetize",message:"Practice learner courses are always free to share."},403);
        if (typeof body.title === "string" && body.title.trim()) course.title = body.title.trim();
        if (typeof body.description === "string") course.description = body.description;
        if (typeof body.category === "string") course.category = body.category;
        if (typeof body.difficulty === "string") course.difficulty = body.difficulty;
        if (typeof body.language === "string") course.language = body.language;
        if (typeof body.audience === "string") course.audience = body.audience;
        if (typeof body.status === "string") course.status = body.status as LearnStudioCourseDetail["status"];
        if (typeof body.visibility === "string") course.visibility = body.visibility as LearnStudioCourseDetail["visibility"];
        if (typeof body.monetizationType === "string") {
          course.monetizationType = body.monetizationType as LearnStudioCourseDetail["monetizationType"];
        }
        if (typeof body.priceAmount === "number") course.priceAmount = body.priceAmount;
        if (typeof body.certificatePriceAmount === "number") course.certificatePriceAmount = body.certificatePriceAmount;
        if(Array.isArray(body.modules)&&course.originMode==="provider"){
          for(const incoming of body.modules){
            const target=course.modules.find(m=>m.id===incoming.id);
            if(!target)return json({error:"invalid_module"},400);
            for(const l of incoming.lessons??[]){
              const les=target.lessons.find(x=>x.id===l.id);if(!les)return json({error:"invalid_lesson"},400);
              if(l.content)les.content=structuredClone(l.content);
              if(typeof l.title==="string")les.title=l.title;
            }
          }
        }
        if(course.originMode==="provider"){course.currentRevision=Number(course.currentRevision??1)+1;course.reviewStatus="draft";}
        course.updatedAt = now();
      }
      return json({ course });
    }

    const studioLessonCompleteMatch = /^\/v1\/learn\/lessons\/([^/]+)\/complete$/.exec(path);
    if (studioLessonCompleteMatch && method === "POST") {
      const lid = decodeURIComponent(studioLessonCompleteMatch[1]);
      let targetCourse: LearnStudioCourseDetail | undefined;
      for (const course of studioCourses.values()) {
        for (const mod of course.modules) {
          const lesson = mod.lessons.find((l) => l.id === lid);
          if (lesson) {
            lesson.isCompleted = lesson.isCompleted || body.completed !== false;
            if (typeof body.pollResponse === "string") lesson.pollResponse = body.pollResponse;
            if (typeof body.reflectionResponse === "string") lesson.reflectionResponse = body.reflectionResponse;
            targetCourse = course;
            break;
          }
        }
        if (targetCourse) break;
      }
      const lessonsList = targetCourse ? targetCourse.modules.flatMap((m) => m.lessons) : [];
      const totalLessons = lessonsList.length || 1;
      const completedLessons = lessonsList.filter((l) => l.isCompleted).length;
      const progressPct = targetCourse ? Math.round((completedLessons / totalLessons) * 100) : 100;
      if (targetCourse) targetCourse.progressPct = progressPct;
      return json({ ok: true, progressPct, completedLessons, totalLessons });
    }

    const studioAssessMatch = /^\/v1\/learn\/assessments\/([^/]+)\/submit$/.exec(path);
    if (studioAssessMatch && method === "POST") {
      const aid = decodeURIComponent(studioAssessMatch[1]);
      let matchedCourse: LearnStudioCourseDetail | undefined;
      let matchedAssessment: LearnStudioAssessment | undefined;
      for (const course of studioCourses.values()) {
        if (course.finalExam?.id === aid) {
          matchedCourse = course;
          matchedAssessment = course.finalExam;
          break;
        }
        for (const mod of course.modules) {
          for (const les of mod.lessons) {
            if (les.quiz?.id === aid) {
              matchedCourse = course;
              matchedAssessment = les.quiz;
              break;
            }
          }
          if (matchedAssessment) break;
        }
        if (matchedAssessment) break;
      }
      if (!matchedCourse || !matchedAssessment) {
        matchedCourse = buildStudioCourse("Small Business Bookkeeping");
        studioCourses.set(matchedCourse.id, matchedCourse);
        matchedAssessment = matchedCourse.finalExam!;
      }

      const answers = (body.answers && typeof body.answers === "object" ? body.answers : {}) as Record<string, number>;
      const feedback: LearnStudioQuestionFeedback[] = matchedAssessment.questions.map((q) => {
        const selectedIndex = typeof answers[q.id] === "number" ? answers[q.id] : -1;
        const correctIndex = typeof q.correctIndex === "number" ? q.correctIndex : 0;
        const correct = selectedIndex === correctIndex;
        return {
          questionId: q.id,
          prompt: q.prompt,
          topicTag: q.topicTag,
          selectedIndex,
          correctIndex,
          correct,
          explanation: q.explanation || "Review the lesson summary for key steps.",
        };
      });
      const totalQ = feedback.length || 1;
      const correctCount = feedback.filter((f) => f.correct).length;
      const scorePct = Math.round((correctCount / totalQ) * 100);
      const passed = scorePct >= matchedAssessment.passScorePct;
      const rating: LearnStudioCertificate["rating"] | "Fail" =
        scorePct >= 90 ? "Distinction" : scorePct >= 80 ? "Merit" : passed ? "Pass" : "Fail";
      const weakAreas = [...new Set(feedback.filter((f) => !f.correct).map((f) => f.topicTag))];
      matchedAssessment.latestAttempt = {
        id: id("attempt"),
        scorePct,
        rating,
        weakAreas,
        submittedAt: now(),
      };

      let certificate: LearnStudioCertificate | null = null;
      if (matchedAssessment.type === "final_exam" && passed && rating !== "Fail") {
        const code = `PB-${matchedCourse.id.slice(-4).toUpperCase()}-${String(studioCertificates.size + 1).padStart(4, "0")}`;
        certificate = {
          id: id("cert"),
          verificationCode: code,
          courseId: matchedCourse.id,
          learnerName: "Learner",
          courseTitle: matchedCourse.title,
          creatorName: matchedCourse.creatorName,
          scorePct,
          rating,
          issuedAt: now(),
          pdfUrl: null,
          svgUrl: `/v1/learn/certificates/${encodeURIComponent(code)}/svg`,
        };
        studioCertificates.set(code, certificate);
        matchedCourse.certificate = certificate;
        matchedCourse.certificateCode = code;
      }

      return json({
        attemptId: matchedAssessment.latestAttempt.id,
        assessmentId: matchedAssessment.id,
        type: matchedAssessment.type,
        scorePct,
        passed,
        rating,
        weakAreas,
        feedback,
        certificate,
        requiresCertificateCheckout: false,
        certificatePriceAmount: 0,
        currency: matchedCourse.currency,
      });
    }

    const studioCertMatch = /^\/v1\/learn\/certificates\/([^/]+)$/.exec(path);
    if (studioCertMatch) {
      const code = decodeURIComponent(studioCertMatch[1]);
      const certificate: LearnStudioCertificate = studioCertificates.get(code) ?? {
        id: id("cert"),
        verificationCode: code,
        courseId: "sc-bookkeeping",
        learnerName: "Learner",
        courseTitle: "Small Business Bookkeeping",
        creatorName: "Amina Namukasa",
        scorePct: 90,
        rating: "Distinction",
        issuedAt: now(),
        pdfUrl: null,
        svgUrl: `/v1/learn/certificates/${encodeURIComponent(code)}/svg`,
      };
      return json({ certificate });
    }

    if (path === "/v1/learn/tts/synthesize" && method === "POST") {
      return json({ audioUrl: null, providerUsed: "web-speech", cached: false, fallbackToBrowser: true });
    }

    if (path === "/v1/learn/stt/transcribe" && method === "POST") {
      return json({ text: "", providerUsed: "web-speech" });
    }

    if (path === "/v1/learn/checkout" && method === "POST") {
      const purchaseKind = body.purchaseKind === "certificate" ? "certificate" : "course";
      const cid = typeof body.courseId === "string" ? body.courseId : "";
      const course = studioCourses.get(cid);
      if (course) {
        if (purchaseKind === "certificate") {
          course.hasPaidCertificate = true;
          course.canClaimCertificate = true;
        } else {
          course.hasPaidCourse = true;
          course.hasAccess = true;
          course.enrolled = true;
        }
      }
      return json({
        ok: true,
        transactionId: id("tx"),
        purchaseKind,
        grossAmount: 0,
        platformFee: 0,
        creatorNet: 0,
        mobileNetwork: null,
        status: "completed",
        unlocked: true,
      });
    }

    return null;
  };
}
