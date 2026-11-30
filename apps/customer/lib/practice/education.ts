import { emptyLearningDraft, practiceStudioSnapshot, type LearningDraft, type LearningJob, type LearningWorkspace } from "@peebee/shared";
import config from "./creator.fixture.json";

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const now = () => new Date().toISOString();
const id = (kind: string) => `practice-${kind}-${crypto.randomUUID()}`;

function sampleDraft(title = "Everyday business skills"): LearningDraft {
  return { ...emptyLearningDraft(), title, summary: "A fictional course for practising the learning experience.", audience: "Everyday learners", goal: "Plan a productive day", objectives: [{ id: "practice-objective", title: "Plan a day", evidence: "Choose the most important task", source: "Sample lesson" }], modules: [{ id: "practice-module", title: "Getting started", description: "Planning your day", lessons: [{ id: "practice-lesson", title: "Choose what matters", body: "List your tasks, choose the most important one, and make time to review your progress.", minutes: 5, objectiveIds: ["practice-objective"], resources: [], questions: [{ id: "practice-question", question: "What should you do first?", options: ["Choose an important task", "Start everything at once"], correctIndex: 0, explanation: "Prioritising helps you focus.", objectiveId: "practice-objective" }] }] }] };
}

export function createEducationSimulation() {
  const workspaces = new Map<string, LearningWorkspace>();
  const jobs = new Map<string, LearningJob>();
  const completed = new Set<string>();
  const creatorCompleted = new Map<string, Set<string>>();
  const reviews = new Map<string, Array<Record<string, unknown>>>();
  const enrolled = new Set<string>();
  const tutor: Array<{ role: string; text: string }> = [];
  const shares: Array<Record<string, unknown>> = [];
  let profile = { goals: "Build practical skills", level: "Beginner", language: "English", minutesPerDay: 15 };
  let devices = [{ id: "practice-tv", name: "Living room practice TV", online: true, lastSeenAt: now(), sessionId: null, sessionTitle: null }];
  const sample: LearningWorkspace = { canEdit: true, courseId: "practice-creator-course", revision: 1, context: "personal", storeId: null, draft: sampleDraft(), publishedVersion: null, updatedAt: now() };
  workspaces.set(sample.courseId, sample);
  const certificate = { id: "practice-certificate", code: "PRACTICE-ONLY", courseId: sample.courseId, courseTitle: sample.draft.title, schoolName: "Practice learning", learnerName: "Amina", scorePercent: 100, issuedAt: now() };
  const root = "/v1/education/creator";
  return (url: URL, method: string, body: Record<string, unknown>): Response | null => {
    const path = url.pathname;
    if (path === `${root}/config`) return json(config);
    if (path === `${root}/profile`) { if (method === "PUT") profile = { ...profile, ...body }; return json({ profile, ok: true }); }
    if (path === `${root}/courses`) {
      if (method === "POST") { const workspace: LearningWorkspace = { ...structuredClone(sample), courseId: id("course"), draft: { ...emptyLearningDraft(), title: String(body.title ?? "New course"), kind: body.kind === "path" ? "path" : "course" } }; workspaces.set(workspace.courseId, workspace); return json({ workspace }); }
      return json({ workspaces: [...workspaces.values()] });
    }
    if (path === `${root}/reviews`) return json({ invitations: [...workspaces.values()].map((workspace) => ({ courseId: workspace.courseId, title: workspace.draft.title, revision: workspace.revision })) });
    if (path === `${root}/shares`) return json({ messages: shares });
    if (path === `${root}/earnings`) return json({ purchases: [] });
    if (path === `${root}/permissions`) return json({ permissions: [], ok: true });
    const workspacePath = new RegExp(`^${root}/courses/([^/]+)(?:/(.*))?$`).exec(path);
    if (workspacePath) {
      const workspace = workspaces.get(workspacePath[1]) ?? sample;
      const action = workspacePath[2] ?? "";
      if (!action) { if (method === "PUT") { workspace.draft = structuredClone(body.draft as LearningDraft); workspace.revision++; workspace.updatedAt = now(); } return json({ workspace, reviews: reviews.get(workspace.courseId) ?? [] }); }
      if (action === "jobs") { const job: LearningJob = { id: id("job"), courseId: workspace.courseId, stage: body.stage as LearningJob["stage"], status: "completed", error: null, result: { ...sampleDraft(workspace.draft.title || "Everyday business skills"), ...workspace.draft, modules: sampleDraft().modules, objectives: sampleDraft().objectives }, baseRevision: workspace.revision }; jobs.set(job.id, job); return json({ job }); }
      if (action === "publish" || action === "study") { workspace.publishedVersion = id("publication"); return json({ publicationId: workspace.courseId }); }
      if (action === "cohorts") return json({ cohorts: [] });
      if (action === "reviews") { reviews.set(workspace.courseId, [{ id: id("review"), reviewerId: "practice-reviewer", reviewerName: "Sarah", revision: workspace.revision, status: body.status ?? "approved", comments: body.comments ?? "Sample review complete.", independent: true }]); return json({ ok: true }); }
      if (action === "invites") return json({ token: "practice-invite" });
      if (action === "resources") { const file = body.file instanceof Blob ? body.file : new Blob(["Sample learning resource"], { type: "text/plain" }); return json({ resource: { id: id("resource"), title: "Sample resource", kind: file.type.startsWith("image/") ? "image" : file.type.startsWith("audio/") ? "audio" : "document", url: URL.createObjectURL(file), description: "Practice attachment", transcript: "Sample resource text for practising study and tutoring.", tutorAllowed: true } }); }
      return json({ ok: true });
    }
    if (path.startsWith(`${root}/jobs/`)) return json({ job: jobs.get(path.split("/")[5]) ?? [...jobs.values()][0], ok: true });
    if (path.startsWith(`${root}/resources/`)) return json({ url: "/practice-map.svg" });
    if (path === `${root}/invites/accept`) return json({ courseId: sample.courseId });
    const publicationPath = /^\/v1\/education\/(?:creator\/publications|creator-public)\/([^/]+)(?:\/(.*))?$/.exec(path);
    if (publicationPath) {
      const workspace = workspaces.get(publicationPath[1]) ?? sample;
      const action = publicationPath[2] ?? "";
      if (!action) return json({ publication: { ...workspace.draft, id: workspace.publishedVersion ?? "practice-publication", courseId: workspace.courseId, version: workspace.revision, creator: "Amina", labels: ["Practice"], hasAccess: true, owner: true, cohorts: [], tutoringEnabled: true, sharingEnabled: true } });
      if (action === "progress") return json({ lessonIds: [...(creatorCompleted.get(workspace.courseId) ?? [])], evidence: [] });
      if (action === "complete") { const done = creatorCompleted.get(workspace.courseId) ?? new Set<string>(); done.add(String(body.lessonId)); creatorCompleted.set(workspace.courseId, done); return json({ ok: true }); }
      if (action === "answer") { const question = workspace.draft.modules.flatMap((module) => module.lessons).flatMap((lesson) => lesson.questions).find((entry) => entry.id === body.questionId); return json({ correct: Number(body.answer) === (question?.correctIndex ?? 0), explanation: question?.explanation ?? "Prioritising helps you focus on an important task." }); }
      if (action === "tutor") { if (method === "POST") { const text = "Start with one important task. Break it into a small first step, then review what you have learned."; tutor.push({ role: "user", text: String(body.text) }, { role: "assistant", text }); return json({ text }); } return json({ messages: tutor }); }
      if (action === "share") shares.push({ id: id("share"), courseId: workspace.courseId, title: workspace.draft.title, sender: "Amina", note: body.note, createdAt: now() });
      return json({ ok: true });
    }
    if (path === "/v1/education/catalog/home-config") return json({ ok: true, home: { progress: true, tools: true, freeRail: true, railSize: 6, tv: true, certificates: true, fees: true, live: true, trialClasses: true } });
    if (path === "/v1/education/learn/certificates") return json({ ok: true, certificates: [certificate] });
    if (path.startsWith("/v1/education/learn/certificates/") || path.startsWith("/v1/education/catalog/certificates/")) return json({ ok: true, certificate });
    if (path === "/v1/education/learn/badges") return json({ ok: true, enabled: true, badges: [{ key: "practice-first-lesson", title: "First lesson", description: "A sample learning achievement", icon: "award", awardedAt: now() }] });
    if (path === "/v1/tv/devices") return json({ ok: true, devices });
    if (path === "/v1/tv/pair") { const device = { ...devices[0], id: id("tv"), name: String(body.name || "Practice TV") }; devices.push(device); return json({ ok: true, device }); }
    if (path.startsWith("/v1/tv/devices/")) { if (method === "DELETE") devices = devices.filter((device) => !path.endsWith(device.id)); if (method === "PATCH") devices.forEach((device) => { if (path.endsWith(device.id)) device.name = String(body.name); }); return json({ ok: true }); }
    const native = practiceStudioSnapshot();
    const courseId = /^\/v1\/education\/(?:learn|catalog)\/courses\/([^/]+)/.exec(path)?.[1];
    const course = native.courses.find((entry) => entry.id === courseId) ?? native.courses[0];
    const lessons = native.lessons.filter((entry) => entry.courseId === course?.id);
    const progressPercent = lessons.length ? Math.round(100 * lessons.filter((lesson) => completed.has(lesson.id)).length / lessons.length) : 0;
    const school = native.schools.find((entry) => entry.id === course?.schoolId);
    if (path === "/v1/education/learn/enrollments") return json({ ok: true, enrollments: native.courses.filter((entry) => enrolled.has(entry.id)).map((entry) => ({ id: `enrol-${entry.id}`, courseId: entry.id, title: entry.title, stream: entry.stream, schoolName: native.schools.find((s) => s.id === entry.schoolId)?.name ?? "Practice school", enrolledAt: now(), lessonCount: native.lessons.filter((l) => l.courseId === entry.id).length, completedLessons: native.lessons.filter((l) => l.courseId === entry.id && completed.has(l.id)).length, progressPercent: 0 })) });
    if (path === "/v1/education/learn/connect") return json({ ok: true, enabled: true, courses: native.courses.map((entry) => ({ id: entry.id, title: entry.title, schoolName: "Practice school", teaching: false })), topics: [] });
    if (courseId && course) {
      const action = path.split("/")[6] ?? "";
      if (!action) return json({ ok: true, owner: false, course: { ...course, schoolName: school?.name ?? "Practice school", progressPercent, certificateId: progressPercent === 100 ? certificate.id : null, rating: { average: 4.9, count: 12 }, reviews: [], cohorts: [], bundles: [], plans: [], modules: native.modules.filter((module) => module.courseId === course.id).map((module) => ({ ...module, lessons: lessons.filter((lesson) => lesson.moduleId === module.id).map((lesson) => ({ ...lesson, completed: completed.has(lesson.id), bestScorePercent: null, slideCount: lesson.slides.length, locked: null, hasMedia: false, quiz: lesson.quiz ? { title: lesson.title, passingScorePercent: 50, questionCount: lesson.quiz.questions.length, timeLimitMinutes: 0, attemptsAllowed: 0, attemptsUsed: 0 } : null })) })) } });
      if (action === "enroll") { enrolled.add(course.id); return json({ ok: true, enrolled: true, paidUgx: course.priceUgx }); }
      if (action === "quote") return json({ ok: true, valid: true, priceUgx: course.priceUgx, discountUgx: 0, finalUgx: course.priceUgx });
      if (action === "qa") return json({ ok: true, questions: [], id: id("question") });
      if (action === "announcements") return json({ ok: true, announcements: [] });
      if (action === "review") return json({ ok: true, review: null });
    }
    const lessonPath = /^\/v1\/education\/learn\/lessons\/([^/]+)(?:\/(.*))?$/.exec(path);
    if (lessonPath) {
      const lesson = native.lessons.find((entry) => entry.id === lessonPath[1]) ?? native.lessons[0];
      const action = lessonPath[2] ?? "";
      if (!action) return json({ ok: true, lesson: { ...lesson, body: lesson.body || lesson.summary || "Explore this sample lesson, then mark it complete.", slides: lesson.slides, completed: completed.has(lesson.id), bestScorePercent: null, slideCount: lesson.slides.length, locked: null, hasMedia: false, quiz: lesson.quiz ? { title: lesson.title, passingScorePercent: 50, questionCount: lesson.quiz.questions.length, timeLimitMinutes: 0, attemptsAllowed: 0, attemptsUsed: 0 } : null } });
      if (action === "complete") completed.add(lesson.id);
      if (action === "quiz/start") return json({ ok: true, attemptToken: "practice-attempt", title: lesson.title, passMark: 50, timeLimitMinutes: 0, attemptsAllowed: 0, attemptsUsed: 0, questions: [{ id: "practice-quiz-question", type: "single", question: "Which choice helps you learn?", options: ["Practise one step at a time", "Skip every exercise"], points: 1 }] });
      if (action.startsWith("quiz")) { const answers = body.answers as Record<string, unknown> | number[] ?? {}; const correct = Number(Array.isArray(answers) ? answers[0] : answers["practice-quiz-question"]) === 0; return json({ ok: true, scorePercent: correct ? 100 : 0, passed: correct, passMark: 50, earned: Number(correct), total: 1, attemptsAllowed: 0, attemptsUsed: 1, results: [{ id: "practice-quiz-question", correct, earned: Number(correct), points: 1 }] }); }
      return json({ ok: true, url: "/practice-map.svg" });
    }
    if (path === "/v1/education/learn/subscriptions") return json({ ok: true, subscriptions: [] });
    return null;
  };
}
