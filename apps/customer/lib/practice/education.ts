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
import config from "./creator.fixture.json";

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
  const practiceSubscriptions: Array<{ id: string; title: string; schoolId: string; schoolName: string; expiresAt: string }> = [];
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
      // Native courses live under /learn/course/[id], not /learn/study/[id] — return 404 like the real API.
      if (native.courses.some((c) => c.id === targetId)) {
        return json({ error: "not_found", message: "Not a creator publication." }, 404);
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
      const amount = Math.min(inv.balanceUgx, Math.max(1, Math.round(Number(body.amountUgx ?? inv.balanceUgx))));
      if (!practiceWalletSpend(amount, `School fee: ${inv.title}`)) {
        return json({ error: "insufficient_funds", message: "Your practice wallet does not have enough balance." }, 402);
      }
      inv.paidUgx += amount;
      inv.balanceUgx = Math.max(0, inv.amountUgx - inv.paidUgx);
      inv.status = inv.balanceUgx === 0 ? "paid" : "partial";
      return json({ ok: true, receiptId: id("receipt"), invoice: inv });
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

    // ---- Bundles & School Subscription Passes ----
    const bundleBuy = /^\/v1\/education\/learn\/bundles\/([^/]+)\/buy$/.exec(path);
    if (bundleBuy && method === "POST") {
      const bid = decodeURIComponent(bundleBuy[1]);
      const schoolId = bid.replace(/^bundle_/, "");
      const schoolCourses = native.courses.filter((c) => c.schoolId === schoolId);
      const bundlePrice = 95_000;
      if (!practiceWalletSpend(bundlePrice, "Practice Learn bundle")) {
        return json({ error: "insufficient_wallet", message: `Add UGX ${bundlePrice.toLocaleString("en-UG")} to your wallet.` }, 402);
      }
      const targets = schoolCourses.length ? schoolCourses : native.courses.slice(0, 2);
      targets.forEach((c) => enrolled.add(c.id));
      return json({ ok: true, enrolledIn: targets.length, paidUgx: bundlePrice });
    }

    const planSub = /^\/v1\/education\/learn\/plans\/([^/]+)\/subscribe$/.exec(path);
    if (planSub && method === "POST") {
      const pid = decodeURIComponent(planSub[1]);
      const isTerm = pid.startsWith("plan_term_");
      const schoolId = pid.replace(/^plan_(monthly|term)_/, "");
      const school = native.schools.find((s) => s.id === schoolId) ?? native.schools[0];
      const days = isTerm ? 90 : 30;
      const price = isTerm ? 150_000 : 65_000;
      const title = isTerm ? "Term All-Access Pass (90 days)" : "Monthly All-Access Pass (30 days)";
      if (!practiceWalletSpend(price, `School pass: ${title}`)) {
        return json({ error: "insufficient_wallet", message: `Add UGX ${price.toLocaleString("en-UG")} to your wallet.` }, 402);
      }
      const expiresAt = aheadIso(days * 24);
      const existingIdx = practiceSubscriptions.findIndex((s) => s.schoolId === (school?.id ?? schoolId));
      const nextSub = { id: id("sub"), title, schoolId: school?.id ?? schoolId, schoolName: school?.name ?? "Practice school", expiresAt };
      if (existingIdx >= 0) practiceSubscriptions[existingIdx] = nextSub;
      else practiceSubscriptions.unshift(nextSub);
      return json({ ok: true, expiresAt, paidUgx: price });
    }

    // ---- Course detail, enrollment, Q&A, announcements ----
    const courseMatch = /^\/v1\/education\/(learn|catalog)\/courses\/([^/]+)(?:\/(.*))?$/.exec(path);
    if (courseMatch) {
      const scope = courseMatch[1];
      const cid = decodeURIComponent(courseMatch[2]);
      const action = courseMatch[3] ?? "";
      const course = native.courses.find((entry) => entry.id === cid) ?? native.courses[0];
      if (!course) return json({ error: "not_found", message: "Course not found." }, 404);
      const school = native.schools.find((entry) => entry.id === course.schoolId);
      const prog = courseProgress(course.id);

      if (!action) {
        if (scope === "learn" && !enrolled.has(course.id)) {
          return json({ error: "not_enrolled", message: "Enrol in this course to open its lessons." }, 403);
        }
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
        const schoolCourses = native.courses.filter((c) => c.schoolId === course.schoolId);
        const bundles = [
          {
            id: `bundle_${course.schoolId}`,
            title: `${school?.name ?? "School"} Complete Bundle`,
            summary: "Unlock this course and companion lessons together for less.",
            priceUgx: 95_000,
            courseCount: Math.max(2, schoolCourses.length),
            courseIds: schoolCourses.map((c) => c.id),
          },
        ];
        const plans = [
          {
            id: `plan_monthly_${course.schoolId}`,
            title: "Monthly All-Access Pass",
            summary: `Every course from ${school?.name ?? "this school"} for 30 days`,
            priceUgx: 65_000,
            days: 30,
          },
          {
            id: `plan_term_${course.schoolId}`,
            title: "Term All-Access Pass",
            summary: `Full 90-day access to ${school?.name ?? "this school"}`,
            priceUgx: 150_000,
            days: 90,
          },
        ];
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
              { name: "Grace M.", rating: 5, body: "Clear practical examples and helpful tutor feedback.", createdAt: agoIso(4200), reply: "Thank you Grace!" },
            ],
            cohorts: [],
            bundles,
            plans,
            modules: courseModules,
          },
        });
      }
      if (action === "quote") {
        const code = String(body.coupon ?? "").trim().toUpperCase();
        const price = course.priceUgx;
        if (code === "PEEBEE20") {
          const disc = Math.round(price * 0.2);
          return json({ ok: true, valid: true, priceUgx: price, discountUgx: disc, finalUgx: Math.max(0, price - disc) });
        }
        if (code === "WELCOME5000") {
          const disc = Math.min(price, 5_000);
          return json({ ok: true, valid: true, priceUgx: price, discountUgx: disc, finalUgx: Math.max(0, price - disc) });
        }
        return json({ ok: true, valid: false, message: "Try PEEBEE20 (20% off) or WELCOME5000 in Practice mode.", priceUgx: price, discountUgx: 0, finalUgx: price });
      }
      if (action === "enroll") {
        const hasPass = practiceSubscriptions.some((s) => s.schoolId === course.schoolId);
        const code = String(body.coupon ?? "").trim().toUpperCase();
        let price = hasPass ? 0 : course.priceUgx;
        if (!hasPass && code === "PEEBEE20") price = Math.max(0, price - Math.round(price * 0.2));
        if (!hasPass && code === "WELCOME5000") price = Math.max(0, price - 5_000);
        if (price > 0 && !practiceWalletSpend(price, `Course enrolment: ${course.title}`)) {
          return json({ error: "insufficient_wallet", message: `Add UGX ${price.toLocaleString("en-UG")} to your Peebee wallet.` }, 402);
        }
        enrolled.add(course.id);
        return json({ ok: true, enrolled: true, paidUgx: price, ...(hasPass ? { viaPass: true } : {}) });
      }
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

    if (path === "/v1/education/learn/subscriptions") return json({ ok: true, subscriptions: practiceSubscriptions });
    return null;
  };
}
