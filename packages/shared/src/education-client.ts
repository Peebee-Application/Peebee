import type {CampusResearchDesk,CampusResearchPlan,CampusResearchInput} from "./school-campus-research.js";
import type {SproutsHomeView,SproutsHomeFamilyView,SproutsHomeInput} from "./sprouts-home-transport.js";
import type {CampusProgrammeInput,CampusProgrammeDesk,CampusLearnerProgramme} from "./school-campus-programmes.js";
import type {SproutsLearningView,SproutsLearningStaffView,SproutsAgeBand,SproutsLearningObservation,SproutsCustomTemplateDesk,SproutsCustomTemplateInput} from "./sprouts-learning.js";
import type {SchoolClassroomCommissioningView,SchoolClassroomCommissioningInput} from "./school-classroom-commissioning.js";
import type {PrivateSchoolClassroomView} from "./school-private-classroom.js";
import type {SproutsTransportInput,SproutsTransportView} from "./sprouts-transport.js";
import type {SproutsCarePlanContent,SproutsCarePlanFamilyView,SproutsCarePlanStaffView} from "./sprouts-care-plan.js";
import type {SchoolGuardianLink,SchoolGuardianDashboard} from "./school-guardian-types.js";
import type {SchoolTuitionDesk,SchoolTuitionDraft,SchoolTuitionRecord} from "./school-tuition-types.js";
import type {SchoolStatementDesk,MySchoolStatements} from "./school-statement-types.js";
import type {SchoolProgressionDeskView,SchoolProgressionPolicyInput,SchoolProgressionView,SchoolProgressionDecision,SchoolProgressionOutcome} from "./school-progression-types.js";
import type {SchoolLessonView,SchoolLessonDraft} from "./school-lesson-workspace-types.js";
import type {SproutsRollCallView,SproutsStaffRollCallView} from "./sprouts-roll-call.js";
import type {SproutsIncidentRecord,SproutsIncidentView,SproutsStaffIncidentView,SproutsFamilyIncidentView,SproutsIncidentOutcome} from "./sprouts-incidents.js";
import type { SproutsDiaryView,SproutsStaffDiaryView,SproutsRoutineRecord,SproutsDiaryCorrectionReason } from "./sprouts-diary.js";
import type { SproutsCareView, SproutsStaffView, SproutsCustodyView, SproutsCustodyFamilyView, SproutsCustodyReason, SproutsRoomsView, SproutsStaffRoomsView, SproutsFamilyRoomsView } from "./sprouts-care.js";
import type { AcademicAdmission,SchoolAdmissionsView, SchoolCalendarIntakeInput, SchoolCalendarIntake, SchoolCalendarView,SchoolStaffAppointmentsView,SchoolStaffRole,SchoolExaminerView,AcademicTimetableView,AcademicSessionCohort,AcademicSessionKind } from "./school-admissions.js";
import type { SchoolSubscriptionOwnerView, SchoolSubscriptionOffer, SchoolSubscriptionCycleView, SchoolSubscriptionSettlement, SchoolDeliveryModel } from "./school-subscriptions.js";
import type {
  EducationStream,
  InstitutionProfile,
  SproutsActivity,
  SproutsScreenTimer,
  SproutsCoPlayPrompt,
  FoundationsWorksheet,
  FoundationsSubmission,
  FoundationsMeritWallet,
  AcademyTimetableDay,
  AcademyExam,
  AcademyTerminalReportCard,
  CompassCourseDetail,
  PeerReviewAssignment,
  CompassVerifiableCredential,
  SkillsCourseDetail,
  SkillsVideoSubmission,
  VideoTimestampCritique,
  ApprenticeLogbookEntry,
  TuitionInvoice,
  SubscriptionPass,
  GuardianAlertMessage,
  EducationLiveMeeting,
  LiveParticipant,
  TutorContact,
  LiveChatMessage,
} from "./education/types.js";
import type {
  ConsoleView,
  CueKind,
  CueTarget,
  LiveMeetingConfig,
  LiveSessionSummary,
  PhoneState,
  TvDevice,
  CourseStudent,
  FeeInvoice,
  LearnEnrollment,
  LearnerCourse,
  QuizResult,
  QuizAnswer,
  QuizAttemptStart,
  LearnerLessonDetail,
  StudioLive,
  StudioCourseRules,
  SalesOverview,
  CohortInfo,
  CourseReview,
  QaQuestion,
  ConnectCourse,
  ConnectTopic,
  Announcement,
  CourseCommunity,
  StudioCohort,
  CourseOffers,
  StudioSubmission,
  StudioAssignment,
  Gradebook,
  LearnerCertificate,
  LearnerBadge,
  StudioSlide,
  LearnDemoStatus,
  LearnProEducator,
  LearnProStatus,
  LearnSettings,
  SchoolChatConversation,
  SchoolChatThread,
  StudioSchoolChatThread,
  SchoolKind,
  SchoolStatus,
  StudioClass,
  StudioCourse,
  StudioCourseDetail,
  StudioLesson,
  StudioModule,
  StudioQuiz,
  StudioSchool,
  StudioStatus,
  LessonContentType,
} from "./education/studio.js";
import type { ClassKind, CurriculumFramework } from "./education/types.js";

type RequestFn = <T>(path: string, options?: RequestInit) => Promise<T>;

const pendingPassKeys = new Map<string, string>();

/** Keep the same retry reference until Peebee confirms the pass purchase. */
function paymentAttempt(scope: string) {
  let key = pendingPassKeys.get(scope);
  try { key = globalThis.localStorage?.getItem(scope) || key; } catch { /* storage blocked */ }
  key ||= globalThis.crypto.randomUUID();
  pendingPassKeys.set(scope, key);
  try { globalThis.localStorage?.setItem(scope, key); } catch { /* keep the in-page retry reference */ }
  return {
    key,
    complete() {
      if (pendingPassKeys.get(scope) === key) pendingPassKeys.delete(scope);
      try { if (globalThis.localStorage?.getItem(scope) === key) globalThis.localStorage.removeItem(scope); } catch { /* storage blocked */ }
    },
  };
}

function schoolPassAttempt(buyerId: string, planId: string) {
  return paymentAttempt(`pb:learn-pass:${JSON.stringify([buyerId, planId])}`);
}

export function educationMethods(request: RequestFn) {
  return {
    // ----------------------------------------------------
    // Streams & Institutions
    // ----------------------------------------------------
    async getEducationStreams() {
      return request<{ ok: true; streams: any[] }>("/v1/education/streams");
    },
    async getEducationInstitutions() {
      return request<{ ok: true; institutions: InstitutionProfile[] }>("/v1/education/institutions");
    },
    async getEducationInstitutionBySlug(slug: string) {
      return request<{ ok: true; institution: InstitutionProfile }>(`/v1/education/institutions/${encodeURIComponent(slug)}`);
    },

    // ----------------------------------------------------
    // 1. Sprouts (Ages 3-6)
    // ----------------------------------------------------
    async getSproutsActivities() {
      return request<{
        ok: true;
        activities: SproutsActivity[];
        screenTimer: SproutsScreenTimer;
        coPlayPrompt: SproutsCoPlayPrompt;
      }>("/v1/education/sprouts/activities");
    },
    async unlockSproutsScreenTimer(pin: string) {
      return request<{ ok: true; unlocked: boolean; message: string }>("/v1/education/sprouts/timer/unlock", {
        method: "POST",
        body: JSON.stringify({ pin }),
      });
    },

    // ----------------------------------------------------
    // 2. Foundations (Ages 6-12)
    // ----------------------------------------------------
    async getFoundationsWorksheets() {
      return request<{
        ok: true;
        worksheets: FoundationsWorksheet[];
        submissions: FoundationsSubmission[];
        meritWallet: FoundationsMeritWallet;
      }>("/v1/education/foundations/worksheets");
    },
    async submitFoundationsWorksheet(data: {
      worksheetId: string;
      scannedPhotoUrls: string[];
      parentPin: string;
      parentSignerName: string;
    }) {
      return request<{ ok: true; submission: FoundationsSubmission }>("/v1/education/foundations/worksheets/submit", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },

    // ----------------------------------------------------
    // 3. Academy (Ages 12-18)
    // ----------------------------------------------------
    async getAcademyDashboard() {
      return request<{
        ok: true;
        timetable: AcademyTimetableDay[];
        activeExam?: AcademyExam;
        reportCard: AcademyTerminalReportCard;
      }>("/v1/education/academy/dashboard");
    },
    async submitAcademyExam(data: {
      examId: string;
      answers: Record<string, string>;
      tabSwitchCount: number;
      focusLossEventsCount: number;
    }) {
      return request<{ ok: true; scorePercent: number | null; passed: boolean | null; status: "submitted" | "graded"; tabSwitchCount: number; message: string }>("/v1/education/academy/exam/submit", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },

    // ----------------------------------------------------
    // 4. Compass (Higher Ed & Business)
    // ----------------------------------------------------
    async getCompassCourse(courseId?: string) {
      const q = courseId ? `?id=${encodeURIComponent(courseId)}` : "";
      return request<{
        ok: true;
        course: CompassCourseDetail;
        peerReview: PeerReviewAssignment;
        credential: CompassVerifiableCredential;
      }>(`/v1/education/compass/course${q}`);
    },
    async saveVideoTimestampNote(data: {
      unitId: string;
      timestampSeconds: number;
      noteText: string;
    }) {
      return request<{ ok: true; noteId: string }>("/v1/education/compass/notes", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    async submitPeerReviewEvaluation(data: {
      assignmentId: string;
      anonymousSubmissionId: string;
      scores: { criteriaName: string; scoreAwarded: number; feedback: string }[];
    }) {
      return request<{ ok: true; isComplete: boolean }>("/v1/education/compass/peer-review/submit", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },

    // ----------------------------------------------------
    // 5. Skills (Vocational & Practical)
    // ----------------------------------------------------
    async getSkillsCourse(skillId?: string) {
      const q = skillId ? `?id=${encodeURIComponent(skillId)}` : "";
      return request<{
        ok: true;
        course: SkillsCourseDetail;
        submission: SkillsVideoSubmission;
        logbook: ApprenticeLogbookEntry[];
      }>(`/v1/education/skills/course${q}`);
    },
    async submitSkillsPracticalVideo(data: {
      trade: string;
      taskTitle: string;
      videoUrl: string;
      durationSeconds: number;
    }) {
      return request<{ ok: true; submission: SkillsVideoSubmission }>("/v1/education/skills/practical/submit", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    async addSkillsVideoCritique(data: {
      submissionId: string;
      timestampSeconds: number;
      instructorName: string;
      critiqueText: string;
      severity: "praise" | "technique_correction" | "safety_warning";
    }) {
      return request<{ ok: true; critique: VideoTimestampCritique }>("/v1/education/skills/critiques", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    async recordApprenticeHours(data: {
      date: string;
      practicalHours: number;
      taskPerformed: string;
      workshopLocation: string;
      supervisorName: string;
    }) {
      return request<{ ok: true; entry: ApprenticeLogbookEntry }>("/v1/education/skills/logbook", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },

    // ----------------------------------------------------
    // Tuition Invoicing & Passes
    // ----------------------------------------------------
    async getEducationTuitionInvoices() {
      return request<{
        ok: true;
        invoice: TuitionInvoice;
        passes: SubscriptionPass[];
        guardianAlerts: GuardianAlertMessage[];
      }>("/v1/education/tuition");
    },
    async payTuitionInstallment(data: {
      invoiceId: string;
      installmentNumber: number;
      amountUgx: number;
      paymentMethod: "wallet" | "momo_mtn" | "momo_airtel";
      phoneNumber?: string;
    }) {
      return request<{ ok: true; receiptId: string; newBalanceUgx: number }>("/v1/education/tuition/pay", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },

    // ----------------------------------------------------
    // Live Meetings & Classroom Video (Zoom-Style)
    // ----------------------------------------------------
    async getEducationLiveMeetings(stream?: EducationStream) {
      const q = stream ? `?stream=${encodeURIComponent(stream)}` : "";
      return request<{
        ok: true;
        meetings: EducationLiveMeeting[];
        activeMeeting?: EducationLiveMeeting;
      }>(`/v1/education/live/meetings${q}`);
    },
    async getEducationLiveMeetingById(meetingId: string) {
      return request<{
        ok: true;
        meeting: EducationLiveMeeting;
        participants: LiveParticipant[];
        messages: LiveChatMessage[];
      }>(`/v1/education/live/meetings/${encodeURIComponent(meetingId)}`);
    },

    // ----------------------------------------------------
    // Live Chat with Tutors & Classroom Channels
    // ----------------------------------------------------
    async getEducationTutors(stream?: EducationStream) {
      const q = stream ? `?stream=${encodeURIComponent(stream)}` : "";
      return request<{
        ok: true;
        tutors: TutorContact[];
      }>(`/v1/education/chat/tutors${q}`);
    },
    async getEducationChatMessages(roomIdOrContactId: string) {
      return request<{
        ok: true;
        messages: LiveChatMessage[];
      }>(`/v1/education/chat/messages?id=${encodeURIComponent(roomIdOrContactId)}`);
    },
    async sendEducationChatMessage(data: {
      roomId?: string;
      channelId?: string;
      recipientId?: string;
      text: string;
      senderRole: "tutor" | "student" | "parent";
      isQuestion?: boolean;
      attachmentUrl?: string;
      voiceDurationSecs?: number;
    }) {
      return request<{ ok: true; message: LiveChatMessage }>("/v1/education/chat/send", {
        method: "POST",
        body: JSON.stringify(data),
      });
    },

    // ----------------------------------------------------
    // Catalogue: published studio courses (public, no quiz answers)
    // ----------------------------------------------------
    async getCatalogCourses(stream?: EducationStream) {
      const q = stream ? `?stream=${encodeURIComponent(stream)}` : "";
      return request<{
        ok: true;
        courses: {
          id: string; stream: EducationStream; title: string; summary: string; priceUgx: number; framework: CurriculumFramework; outcomes: string[];
          schoolId: string; schoolName: string; schoolSlug: string; className: string; classKind: ClassKind; classLevel: string; lessonCount: number;
          /** Sample content from the Peebee demo, not a real school. */
          demo: boolean;
        }[];
      }>(`/v1/education/catalog/courses${q}`);
    },
    async getCatalogHomeConfig() {
      return request<{
        ok: true;
        home: { progress: boolean; tools: boolean; freeRail: boolean; railSize: number; tv: boolean; certificates: boolean; fees: boolean; live: boolean; trialClasses: boolean };
      }>("/v1/education/catalog/home-config");
    },
    async getCatalogCourse(id: string) {
      return request<{
        ok: true;
        course: {
          id: string; stream: EducationStream; title: string; summary: string; priceUgx: number; framework: CurriculumFramework; outcomes: string[];
          schoolId?: string; schoolName: string; className: string;
          prerequisite?: { id: string; title: string } | null;
          rating?: { average: number | null; count: number };
          reviews?: CourseReview[];
          cohorts?: CohortInfo[];
          bundles?: CourseOffers["bundles"];
          plans?: CourseOffers["plans"];
          modules: { id: string; title: string; description: string; lessons: { id: string; title: string; contentType: LessonContentType; durationMinutes: number; summary: string; questionCount: number }[] }[];
        };
      }>(`/v1/education/catalog/courses/${encodeURIComponent(id)}`);
    },

    // ----------------------------------------------------
    // Studio: school → class → course → module → lesson (all scoped to the signed-in educator)
    // ----------------------------------------------------
    // ----------------------------------------------------
    // School messages (learner or parent side, and teacher side). Calls reuse /v1/calls with a schoolId.
    // ----------------------------------------------------
    async schoolChat(schoolId: string) {
      return request<{ ok: true; schoolName: string; schoolOwnerId: string; availableToChat?: boolean } & SchoolChatConversation>(`/v1/education/messages/schools/${encodeURIComponent(schoolId)}`);
    },
    async sendSchoolChat(schoolId: string, body: string) {
      return request<{ ok: true; id: string }>(`/v1/education/messages/schools/${encodeURIComponent(schoolId)}`, { method: "POST", body: JSON.stringify({ body }) });
    },
    async markSchoolChatRead(schoolId: string) {
      return request<{ ok: true }>(`/v1/education/messages/schools/${encodeURIComponent(schoolId)}/read`, { method: "POST", body: "{}" });
    },
    async mySchoolChats() {
      return request<{ ok: true; threads: SchoolChatThread[] }>("/v1/education/messages/mine");
    },
    async studioSchoolChats() {
      return request<{ ok: true; threads: StudioSchoolChatThread[] }>("/v1/education/messages/studio");
    },
    async studioSchoolChat(schoolId: string, customerId: string) {
      return request<{ ok: true; schoolName: string; customerName: string | null } & SchoolChatConversation>(`/v1/education/messages/studio/${encodeURIComponent(schoolId)}/${encodeURIComponent(customerId)}`);
    },
    async replySchoolChat(schoolId: string, customerId: string, body: string) {
      return request<{ ok: true; id: string }>(`/v1/education/messages/studio/${encodeURIComponent(schoolId)}/${encodeURIComponent(customerId)}`, { method: "POST", body: JSON.stringify({ body }) });
    },
    async markStudioSchoolChatRead(schoolId: string, customerId: string) {
      return request<{ ok: true }>(`/v1/education/messages/studio/${encodeURIComponent(schoolId)}/${encodeURIComponent(customerId)}/read`, { method: "POST", body: "{}" });
    },
    async studioConfig() {
      return request<{ ok: true; settings: LearnSettings; usage: { schools: number } }>("/v1/education/studio/config");
    },
    async academicAttendance(sessionId:string) {
      return request<AcademicAttendanceView>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/attendance`);
    },
    async recordAcademicAttendance(sessionId:string,input:{admissionId:string;result:AttendanceResult;actualMode:AttendanceMode}) {
      return request<{ok:true;id:string}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/attendance`,{method:"POST",body:JSON.stringify(input)});
    },
    async correctAcademicAttendance(sessionId:string,recordId:string,input:{revision:number;result:AttendanceResult;actualMode:AttendanceMode;reason:AttendanceCorrectionReason}) {
      return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/attendance/${encodeURIComponent(recordId)}/correct`,{method:"POST",body:JSON.stringify(input)});
    },
    async reviewAcademicAttendance(sessionId:string,recordId:string,revision:number,approve:boolean) {
      return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/attendance/${encodeURIComponent(recordId)}/review`,{method:"POST",body:JSON.stringify({revision,approve})});
    },
    async myAcademicAttendance() {
      return request<{ready:boolean;rows:AcademicPersonalAttendance[]}>("/v1/academic/me/attendance");
    },
    async schoolInterimReport(schoolId:string,admissionId:string) {
      return request<import("./school-interim-report-types.js").SchoolReportView>(`/v1/schools/${encodeURIComponent(schoolId)}/admissions/${encodeURIComponent(admissionId)}/interim-report`);
    },
    async schoolIssueInterimReport(schoolId:string,admissionId:string,admissionRevision:number,snapshot:string) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/admissions/${encodeURIComponent(admissionId)}/interim-report`,{method:"POST",body:JSON.stringify({admissionRevision,snapshot,reviewConfirmed:true})});
    },
    async mySchoolInterimReports() {
      return request<import("./school-interim-report-types.js").MySchoolReportsView>("/v1/academic/me/interim-reports");
    },
    async schoolAcademicGuardians(schoolId:string) {return request<{ready:boolean;enabled:boolean;links:SchoolGuardianLink[]}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-guardians`);},
    async inviteAcademicGuardian(schoolId:string,admissionId:string,accountId:string) {return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-guardians`,{method:"POST",body:JSON.stringify({admissionId,accountId})});},
    async reviewAcademicGuardian(schoolId:string,linkId:string,revision:number,status:'verified'|'revoked',authorityConfirmed:boolean) {return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-guardians/${encodeURIComponent(linkId)}/review`,{method:"POST",body:JSON.stringify({revision,status,authorityConfirmed})});},
    async myAcademicGuardians() {return request<{ready:boolean;links:SchoolGuardianLink[]}>("/v1/academic/me/guardians");},
    async acceptAcademicGuardian(linkId:string,revision:number) {return request<{ok:true}>(`/v1/academic/me/guardians/${encodeURIComponent(linkId)}/accept`,{method:"POST",body:JSON.stringify({revision,authorityConfirmed:true})});},
    async academicGuardianDashboard(linkId:string) {return request<SchoolGuardianDashboard>(`/v1/academic/me/guardians/${encodeURIComponent(linkId)}/dashboard`);},
    async schoolSproutsLearning(schoolId:string){return request<SproutsLearningView>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/learning`);},
    async familySproutsLearning(){return request<SproutsLearningView>("/v1/sprouts/family/learning");},
    async staffSproutsCustomTemplates(){return request<SproutsCustomTemplateDesk>("/v1/sprouts/staff/learning/templates");},
    async schoolSproutsCustomTemplates(schoolId:string){return request<SproutsCustomTemplateDesk>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/learning/templates`);},
    async proposeSproutsCustomTemplate(schoolId:string,input:SproutsCustomTemplateInput){return request<{ok:true;id:string}>(`/v1/sprouts/staff/learning/templates/${encodeURIComponent(schoolId)}`,{method:"POST",body:JSON.stringify(input)});},
    async reviewSproutsCustomTemplate(schoolId:string,templateId:string,decision:"approve"|"reject"|"archive"){return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/learning/templates/${encodeURIComponent(templateId)}/review`,{method:"POST",body:JSON.stringify({decision,confirmed:true})});},
    async staffSproutsLearning(){return request<SproutsLearningStaffView>("/v1/sprouts/staff/learning");},
    async proposeSproutsAgeBand(admissionId:string,guardianLinkId:string,band:SproutsAgeBand){return request<{ok:true;id:string}>("/v1/sprouts/family/learning/profile",{method:"POST",body:JSON.stringify({admissionId,guardianLinkId,band,confirmed:true})});},
    async reviewSproutsAgeBand(schoolId:string,profileId:string,version:number,approve:boolean){return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/learning/profiles/${encodeURIComponent(profileId)}/review`,{method:"POST",body:JSON.stringify({version,approve,confirmed:true})});},
    async planSproutsLearning(schoolId:string,input:{profileId:string;day:string;mode:"home"|"onsite";templateIds:string[];requestId:string}){return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/learning/plans`,{method:"POST",body:JSON.stringify({...input,confirmed:true})});},
    async withdrawSproutsLearning(schoolId:string,planId:string){return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/learning/plans/${encodeURIComponent(planId)}/withdraw`,{method:"POST",body:JSON.stringify({confirmed:true})});},
    async observeSproutsHome(input:{planId:string;templateId:string;guardianLinkId:string;requestId:string;outcome:SproutsLearningObservation["outcome"]}){return request<{ok:true;id:string}>("/v1/sprouts/family/learning/observe",{method:"POST",body:JSON.stringify({...input,confirmed:true})});},
    async observeSproutsOnsite(input:{planId:string;templateId:string;visitId:string;roomId:string;responsibilityRevision:number;requestId:string;outcome:SproutsLearningObservation["outcome"]}){return request<{ok:true;id:string}>("/v1/sprouts/staff/learning/observe",{method:"POST",body:JSON.stringify({...input,confirmed:true})});},
    async reviewSproutsObservation(schoolId:string,observationId:string,approve:boolean){return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/learning/observations/${encodeURIComponent(observationId)}/review`,{method:"POST",body:JSON.stringify({approve,confirmed:true})});},
    async campusProgrammeDesk(schoolId:string){return request<CampusProgrammeDesk>(`/v1/schools/${encodeURIComponent(schoolId)}/campus-programmes`);},
    async campusProposeProgramme(schoolId:string,input:CampusProgrammeInput){return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/campus-programmes`,{method:"POST",body:JSON.stringify({...input,confirmed:true})});},
    async campusReviewProgramme(schoolId:string,programmeId:string,version:number,approve:boolean){return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/campus-programmes/${encodeURIComponent(programmeId)}/review`,{method:"POST",body:JSON.stringify({version,approve,confirmed:true})});},
    async campusProposeRegistration(schoolId:string,programmeId:string,admissionId:string){return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/campus-programmes/registrations`,{method:"POST",body:JSON.stringify({programmeId,admissionId,confirmed:true})});},
    async campusReviewRegistration(schoolId:string,registrationId:string,version:number,decision:"approve"|"reject"|"revoke"){return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/campus-programmes/registrations/${encodeURIComponent(registrationId)}/review`,{method:"POST",body:JSON.stringify({version,decision,confirmed:true})});},
    async myCampusProgrammes(){return request<{ready:boolean;programmes:CampusLearnerProgramme[]}>("/v1/academic/me/campus-programmes");},
    async schoolTuitionDesk(schoolId:string){return request<SchoolTuitionDesk>(`/v1/schools/${encodeURIComponent(schoolId)}/tuition-obligations`);},
    async schoolTuitionPropose(schoolId:string,draft:SchoolTuitionDraft){return request<{id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/tuition-obligations`,{method:"POST",body:JSON.stringify(draft)});},
    async schoolTuitionReview(schoolId:string,id:string,revision:number,decision:"issue"|"reject"|"void",reason:string){return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/tuition-obligations/${encodeURIComponent(id)}/review`,{method:"POST",body:JSON.stringify({revision,decision,reason,confirmed:true})});},
    async schoolTuitionPay(id:string,revision:number,amountUgx:number,expectedBalanceUgx:number,requestId:string){return request<{ok:true;receipt:{id:string;reconciled:boolean}}>(`/v1/academic/me/tuition-obligations/${encodeURIComponent(id)}/pay`,{method:"POST",body:JSON.stringify({revision,amountUgx,expectedBalanceUgx,requestId,confirmSandboxWallet:true})});},
    async schoolTuitionLiveRefund(schoolId:string,receiptId:string,reason:string){return request<{id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/tuition-live-refunds`,{method:"POST",body:JSON.stringify({receiptId,reason,confirmed:true})});},
    async schoolTuitionLiveRefundReview(schoolId:string,refundId:string,revision:number,approve:boolean,reason:string){return request<{ok:boolean}>(`/v1/schools/${encodeURIComponent(schoolId)}/tuition-live-refunds/${encodeURIComponent(refundId)}/review`,{method:"POST",body:JSON.stringify({revision,approve,reason,confirmed:true})});},
    async schoolTuitionRefund(schoolId:string,id:string,receiptId:string,reason:string){return request<{id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/tuition-obligations/${encodeURIComponent(id)}/refunds`,{method:"POST",body:JSON.stringify({receiptId,reason,confirmed:true})});},
    async schoolTuitionRefundReview(schoolId:string,id:string,refundId:string,revision:number,approve:boolean,reason:string){return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/tuition-obligations/${encodeURIComponent(id)}/refunds/${encodeURIComponent(refundId)}/review`,{method:"POST",body:JSON.stringify({revision,approve,reason,confirmed:true})});},
    async mySchoolTuition(){return request<{ready:boolean;records:SchoolTuitionRecord[]}>(`/v1/academic/me/tuition-obligations`);},
    async schoolAcademicStatements(schoolId:string){return request<SchoolStatementDesk>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-statements`);},
    async schoolProposeStatement(schoolId:string,decisionId:string,decisionRevision:number,snapshot:string){return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-statements`,{method:"POST",body:JSON.stringify({decisionId,decisionRevision,snapshot,reviewConfirmed:true})});},
    async schoolReviewStatement(schoolId:string,statementId:string,revision:number,decision:"release"|"reject"|"revoke",reason:string){return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-statements/${encodeURIComponent(statementId)}/review`,{method:"POST",body:JSON.stringify({revision,decision,reason,reviewConfirmed:true})});},
    async mySchoolStatements(){return request<MySchoolStatements>("/v1/academic/me/statements");},
    async guardianSchoolStatements(linkId:string){return request<MySchoolStatements>(`/v1/academic/me/guardians/${encodeURIComponent(linkId)}/statements`);},
    async schoolProgressionDesk(schoolId:string) {
      return request<SchoolProgressionDeskView>(`/v1/schools/${encodeURIComponent(schoolId)}/progression`);
    },
    async schoolFreezeProgressionPolicy(schoolId:string,input:SchoolProgressionPolicyInput) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/progression/policies`,{method:"POST",body:JSON.stringify(input)});
    },
    async schoolProgressionPreview(schoolId:string,admissionId:string) {
      return request<SchoolProgressionView>(`/v1/schools/${encodeURIComponent(schoolId)}/progression/${encodeURIComponent(admissionId)}`);
    },
    async schoolProposeProgression(schoolId:string,admissionId:string,snapshot:string,outcome:SchoolProgressionOutcome,rationale:string,overrideConfirmed:boolean) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/progression/${encodeURIComponent(admissionId)}/propose`,{method:"POST",body:JSON.stringify({snapshot,outcome,rationale,overrideConfirmed,reviewConfirmed:true})});
    },
    async schoolReviewProgression(schoolId:string,admissionId:string,decisionId:string,revision:number,approve:boolean) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/progression/${encodeURIComponent(admissionId)}/${encodeURIComponent(decisionId)}/review`,{method:"POST",body:JSON.stringify({revision,approve,reviewConfirmed:true})});
    },
    async schoolFinalizeProgression(schoolId:string,admissionId:string,decisionId:string,revision:number) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/progression/${encodeURIComponent(admissionId)}/${encodeURIComponent(decisionId)}/finalize`,{method:"POST",body:JSON.stringify({revision,reviewConfirmed:true})});
    },
    async mySchoolProgression() {
      return request<{ready:boolean;decisions:SchoolProgressionDecision[]}>("/v1/academic/me/progression");
    },
    async schoolSessionLesson(sessionId:string) {
      return request<SchoolLessonView>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/lesson-workspace`);
    },
    async schoolSaveSessionLesson(sessionId:string,revision:number,content:SchoolLessonDraft) {
      return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/lesson-workspace/draft`,{method:"POST",body:JSON.stringify({revision,content})});
    },
    async schoolSubmitSessionLesson(sessionId:string,revision:number) {
      return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/lesson-workspace/submit`,{method:"POST",body:JSON.stringify({revision})});
    },
    async schoolReviewSessionLesson(sessionId:string,revision:number,decision:"publish"|"reject"|"withdraw") {
      return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/lesson-workspace/review`,{method:"POST",body:JSON.stringify({revision,decision})});
    },
    async schoolRespondSessionLesson(sessionId:string,version:number,response:string) {
      return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/lesson-workspace/respond`,{method:"POST",body:JSON.stringify({version,response})});
    },
    async schoolFeedbackSessionLesson(sessionId:string,responseId:string,revision:number,feedback:string) {
      return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/lesson-workspace/responses/${encodeURIComponent(responseId)}/feedback`,{method:"POST",body:JSON.stringify({revision,feedback})});
    },
    async schoolFormalResults(sessionId:string) {
      return request<import("./school-formal-results-types.js").FormalResultsView>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/formal-results`);
    },
    async schoolSetExamRules(sessionId:string,maxPoints:number,passPoints:number|null) {
      return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/formal-results/rules`,{method:"POST",body:JSON.stringify({maxPoints,passPoints})});
    },
    async schoolSubmitExamMark(sessionId:string,input:{admissionId:string;revision:number;points:number;reason:import("./school-formal-results-types.js").FormalResultReason}) {
      return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/formal-results/submit`,{method:"POST",body:JSON.stringify(input)});
    },
    async schoolReviewExamMark(sessionId:string,resultId:string,revision:number,approve:boolean) {
      return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/formal-results/${encodeURIComponent(resultId)}/review`,{method:"POST",body:JSON.stringify({revision,approve})});
    },
    async schoolClassroomCommissioning(schoolId:string) {return request<SchoolClassroomCommissioningView>(`/v1/schools/${encodeURIComponent(schoolId)}/classroom-commissioning`);},
    async proposeSchoolClassroomCommissioning(schoolId:string,input:SchoolClassroomCommissioningInput) {return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/classroom-commissioning`,{method:"POST",body:JSON.stringify(input)});},
    async privateSchoolClassroom(sessionId:string) {return request<PrivateSchoolClassroomView>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/private-classroom`);},
    async openPrivateSchoolClassroom(sessionId:string,readinessRevision:number) {return request<{ok:true;id:string}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/private-classroom/open`,{method:"POST",body:JSON.stringify({readinessRevision,confirmed:true})});},
    async closePrivateSchoolClassroom(sessionId:string,roomId:string,revision:number) {return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/private-classroom/${encodeURIComponent(roomId)}/close`,{method:"POST",body:JSON.stringify({revision,confirmed:true})});},
    async joinPrivateSchoolClassroom(sessionId:string,roomId:string,revision:number) {return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/private-classroom/${encodeURIComponent(roomId)}/join`,{method:"POST",body:JSON.stringify({revision})});},
    async askPrivateSchoolQuestion(sessionId:string,roomId:string,requestId:string,body:string) {return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/private-classroom/${encodeURIComponent(roomId)}/questions`,{method:"POST",body:JSON.stringify({requestId,body})});},
    async reviewPrivateSchoolQuestion(sessionId:string,roomId:string,questionId:string,input:{revision:number;action:'answer';answer:string}|{revision:number;action:'dismiss'}) {return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/private-classroom/${encodeURIComponent(roomId)}/questions/${encodeURIComponent(questionId)}/review`,{method:"POST",body:JSON.stringify(input)});},
    async createPrivateSchoolPoll(sessionId:string,roomId:string,requestId:string,prompt:string,options:string[]) {return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/private-classroom/${encodeURIComponent(roomId)}/polls`,{method:"POST",body:JSON.stringify({requestId,prompt,options})});},
    async votePrivateSchoolPoll(sessionId:string,roomId:string,pollId:string,revision:number,choice:number) {return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/private-classroom/${encodeURIComponent(roomId)}/polls/${encodeURIComponent(pollId)}/vote`,{method:"POST",body:JSON.stringify({revision,choice})});},
    async closePrivateSchoolPoll(sessionId:string,roomId:string,pollId:string,revision:number) {return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/private-classroom/${encodeURIComponent(roomId)}/polls/${encodeURIComponent(pollId)}/close`,{method:"POST",body:JSON.stringify({revision})});},
    async schoolClassroomReadiness(sessionId:string) {
      return request<{ready:boolean;environment?:"live"|"sandbox";owner:boolean;teacher:boolean;student:boolean;teacherRoles:{id:string;accountId:string;revision:number}[];plan:{status:string;captureMode:string;revision:number;teacherRoleId?:string}|null;mediaAvailable:false}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/classroom-readiness`);
    },
    async schoolProposeClassroom(sessionId:string,input:{teacherRoleId:string;captureMode:"fixed_indoor"|"portable_indoor"|"portable_outdoor";revision:number}) {
      return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/classroom-readiness/propose`,{method:"POST",body:JSON.stringify(input)});
    },
    async schoolCheckClassroom(sessionId:string,revision:number) {
      return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/classroom-readiness/check`,{method:"POST",body:JSON.stringify({revision,audioChecked:true,videoChecked:true,backupChecked:true,safeguardingChecked:true})});
    },
    async schoolReviewClassroom(sessionId:string,revision:number,approve:boolean) {
      return request<{ok:true}>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/classroom-readiness/review`,{method:"POST",body:JSON.stringify({revision,approve})});
    },
    async schoolAcademicAccounts(schoolId:string) {
      return request<{ready:boolean;roles:AcademicAccountRole[]}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-accounts`);
    },
    async schoolInviteAcademicAccount(schoolId:string,input:{role:"student";accountId:string;admissionId:string}|{role:"teacher";accountId:string;classId:string}) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-accounts`,{method:"POST",body:JSON.stringify(input)});
    },
    async schoolReviewAcademicAccount(schoolId:string,roleId:string,revision:number,status:"verified"|"revoked",identityConfirmed:boolean) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-accounts/${encodeURIComponent(roleId)}/review`,{method:"POST",body:JSON.stringify({revision,status,identityConfirmed})});
    },
    async myAcademicAccounts() {
      return request<{ready:boolean;environment?:"live"|"sandbox";roles:AcademicAccountRole[];sessions:AcademicPersonalSession[]}>("/v1/academic/me");
    },
    async acceptAcademicAccount(roleId:string,revision:number) {
      return request<{ok:true}>(`/v1/academic/me/${encodeURIComponent(roleId)}/accept`,{method:"POST",body:JSON.stringify({revision})});
    },
    async schoolAcademicTimetable(schoolId:string) {
      return request<AcademicTimetableView>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-timetable`);
    },
    async schoolTimetableRoom(schoolId:string,roomRef:string,capacity:number) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-timetable/rooms`,{method:"POST",body:JSON.stringify({roomRef,capacity})});
    },
    async schoolReviewTimetableRoom(schoolId:string,roomId:string,revision:number,capacity:number,status:"active"|"closed") {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-timetable/rooms/${encodeURIComponent(roomId)}/review`,{method:"POST",body:JSON.stringify({revision,capacity,status})});
    },
    async schoolCreateAcademicCohort(schoolId:string,classId:string,cohortRef:string,deliveryModel:SchoolDeliveryModel) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-timetable/cohorts`,{method:"POST",body:JSON.stringify({classId,cohortRef,deliveryModel})});
    },
    async schoolAssignAcademicCohort(schoolId:string,cohortId:string,revision:number,admissionId:string) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-timetable/cohorts/${encodeURIComponent(cohortId)}/members`,{method:"POST",body:JSON.stringify({revision,admissionId})});
    },
    async schoolRemoveAcademicCohortMember(schoolId:string,memberId:string,revision:number) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-timetable/members/${encodeURIComponent(memberId)}/remove`,{method:"POST",body:JSON.stringify({revision})});
    },
    async schoolScheduleAcademicEvent(schoolId:string,input:{classId:string;sessionRef:string;kind:AcademicSessionKind;startsAt:string;endsAt:string;roomId:string|null;cohorts:AcademicSessionCohort[]}) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-timetable/sessions`,{method:"POST",body:JSON.stringify(input)});
    },
    async schoolPreviewAcademicSeries(schoolId:string,input:{classId:string;sessionRef:string;kind:AcademicSessionKind;startsAt:string;endsAt:string;roomId:string|null;cohorts:AcademicSessionCohort[];weeks:number}) {
      return request<{available:boolean;occurrences:{startsAt:string;endsAt:string;available:boolean;onsiteSeats:number;onlineSeats:number}[]}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-timetable/session-series/preview`,{method:"POST",body:JSON.stringify(input)});
    },
    async schoolScheduleAcademicSeries(schoolId:string,input:{classId:string;sessionRef:string;kind:AcademicSessionKind;startsAt:string;endsAt:string;roomId:string|null;cohorts:AcademicSessionCohort[];weeks:number}) {
      return request<{ok:true;ids:string[]}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-timetable/session-series`,{method:"POST",body:JSON.stringify(input)});
    },
    async schoolCancelAcademicEvent(schoolId:string,sessionId:string,revision:number) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-timetable/sessions/${encodeURIComponent(sessionId)}/cancel`,{method:"POST",body:JSON.stringify({revision})});
    },
    async schoolSubscriptionCycles(schoolId:string) {
      return request<SchoolSubscriptionCycleView>(`/v1/schools/${encodeURIComponent(schoolId)}/subscription/cycles`);
    },
    async schoolStartSubscriptionPreview(schoolId:string,offerId:string,offerRevision:number) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/subscription/cycles/start`,{method:"POST",body:JSON.stringify({offerId,offerRevision,previewOnly:true})});
    },
    async schoolQuoteSubscriptionCycle(schoolId:string,contractId:string,revision:number,cycleNumber:number,expectedRoster:number) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/subscription/cycles/${encodeURIComponent(contractId)}/quote`,{method:"POST",body:JSON.stringify({revision,cycleNumber,expectedRoster})});
    },
    async schoolAcknowledgeSubscriptionCycle(schoolId:string,contractId:string,cycleId:string,cycleRevision:number,contractRevision:number) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/subscription/cycles/${encodeURIComponent(contractId)}/acknowledge`,{method:"POST",body:JSON.stringify({cycleId,cycleRevision,contractRevision,previewOnly:true})});
    },
    async schoolSettleSubscriptionCycle(schoolId:string,contractId:string,cycleId:string,cycleRevision:number,expectedAmountUgx:number) {
      return request<{ok:true;settlement:SchoolSubscriptionSettlement}>(`/v1/schools/${encodeURIComponent(schoolId)}/subscription/cycles/${encodeURIComponent(contractId)}/settle`,{method:"POST",body:JSON.stringify({cycleId,cycleRevision,expectedAmountUgx,confirmSandboxWallet:true})});
    },
    async schoolCancelSubscriptionPreview(schoolId:string,contractId:string,revision:number) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/subscription/cycles/${encodeURIComponent(contractId)}/cancel`,{method:"POST",body:JSON.stringify({revision})});
    },
    async schoolSubscription(schoolId: string) {
      return request<SchoolSubscriptionOwnerView>(`/v1/schools/${encodeURIComponent(schoolId)}/subscription`);
    },
    async acceptSchoolSubscription(schoolId: string, offerId: string) {
      return request<{ok: true; offer: SchoolSubscriptionOffer}>(`/v1/schools/${encodeURIComponent(schoolId)}/subscription/${encodeURIComponent(offerId)}/accept`, { method: "POST", body: "{}" });
    },
    async sproutsRooms(schoolId:string) {
      return request<SproutsRoomsView>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/rooms`);
    },
    async sproutsCreateRoom(schoolId:string,roomRef:string,kind:"indoor"|"outdoor"|"activity",capacity:number) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/rooms`,{method:"POST",body:JSON.stringify({roomRef,kind,capacity})});
    },
    async sproutsReviewRoom(schoolId:string,roomId:string,revision:number,capacity:number,status:"active"|"closed") {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/rooms/${encodeURIComponent(roomId)}/review`,{method:"POST",body:JSON.stringify({revision,capacity,status})});
    },
    async sproutsProposeRoom(schoolId:string,visitId:string,roomId:string,revision:number) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/visits/${encodeURIComponent(visitId)}/room`,{method:"POST",body:JSON.stringify({roomId,revision})});
    },
    async sproutsConfirmRoom(visitId:string,revision:number) {
      return request<{ok:true}>(`/v1/sprouts/rooms/visits/${encodeURIComponent(visitId)}/confirm`,{method:"POST",body:JSON.stringify({revision,physicalLocationConfirmed:true})});
    },
    async sproutsSchoolOutings(schoolId:string) {
      return request<import("./sprouts-outing-types.js").SproutsSchoolOutingView>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/outings`);
    },
    async sproutsCreateOuting(schoolId:string,visitId:string,destinationRef:string,responsibilityRevision:number) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/outings`,{method:"POST",body:JSON.stringify({visitId,destinationRef,responsibilityRevision})});
    },
    async schoolCampusResearch(schoolId:string) {return request<CampusResearchDesk>(`/v1/schools/${encodeURIComponent(schoolId)}/campus-research`);},
    async createCampusResearch(schoolId:string,input:CampusResearchInput) {return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/campus-research`,{method:"POST",body:JSON.stringify(input)});},
    async reviewCampusResearch(schoolId:string,planId:string,revision:number,decision:'approve'|'reject'|'withdraw') {return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/campus-research/${encodeURIComponent(planId)}/review`,{method:"POST",body:JSON.stringify({revision,decision,confirmed:true})});},
    async myCampusResearch() {return request<{ready:boolean;plans:CampusResearchPlan[];maxAttempts:number}>("/v1/academic/me/campus-research");},
    async submitCampusResearch(planId:string,milestoneId:string,input:{planRevision:number;requestId:string;evidenceRef:string;reflection:string;confirmed:true}) {return request<{ok:true;id:string;replayed?:boolean}>(`/v1/academic/me/campus-research/${encodeURIComponent(planId)}/milestones/${encodeURIComponent(milestoneId)}/submit`,{method:"POST",body:JSON.stringify(input)});},
    async reviewCampusResearchSubmission(planId:string,submissionId:string,revision:number,planRevision:number,decision:'accepted'|'revision_requested',feedback:string) {return request<{ok:true}>(`/v1/academic/me/campus-research/${encodeURIComponent(planId)}/submissions/${encodeURIComponent(submissionId)}/review`,{method:"POST",body:JSON.stringify({revision,planRevision,decision,feedback,confirmed:true})});},
    async finalCampusResearchReview(planId:string,revision:number,outcome:'completed'|'revision_requested',feedback:string,targetSubmissionId?:string) {return request<{ok:true}>(`/v1/academic/me/campus-research/${encodeURIComponent(planId)}/final-review`,{method:"POST",body:JSON.stringify({revision,outcome,feedback,confirmed:true,...(targetSubmissionId?{targetSubmissionId}:{})})});},
    async sproutsSchoolTransport(schoolId:string) {return request<SproutsTransportView>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/transport`);},
    async createSproutsTransport(schoolId:string,input:SproutsTransportInput) {return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/transport`,{method:"POST",body:JSON.stringify(input)});},
    async sproutsStaffTransport() {return request<SproutsTransportView>("/v1/sprouts/staff/transport");},
    async acceptSproutsTransport(manifestId:string,revision:number,role:'driver'|'attendant') {return request<{ok:true}>(`/v1/sprouts/staff/transport/${encodeURIComponent(manifestId)}/accept`,{method:"POST",body:JSON.stringify({revision,role,confirmed:true})});},
    async markSproutsTransportChild(manifestId:string,childId:string,revision:number,step:'board'|'unboard'|'return') {return request<{ok:true}>(`/v1/sprouts/staff/transport/${encodeURIComponent(manifestId)}/children/${encodeURIComponent(childId)}/${step}`,{method:"POST",body:JSON.stringify({revision,confirmed:true})});},
    async departSproutsTransport(manifestId:string,revision:number) {return request<{ok:true}>(`/v1/sprouts/staff/transport/${encodeURIComponent(manifestId)}/depart`,{method:"POST",body:JSON.stringify({revision,confirmed:true})});},
    async reconcileSproutsTransport(schoolId:string,manifestId:string,revision:number,step:'return'|'complete'|'cancel') {return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/transport/${encodeURIComponent(manifestId)}/${step}`,{method:"POST",body:JSON.stringify({revision,confirmed:true})});},
    async sproutsHomeSchool(schoolId:string) {return request<SproutsHomeView>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/home-transport`);},
    async sproutsHomeCreate(schoolId:string,input:SproutsHomeInput) {return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/home-transport`,{method:"POST",body:JSON.stringify(input)});},
    async sproutsHomeStaff() {return request<SproutsHomeView>("/v1/sprouts/staff/home-transport");},
    async sproutsHomeFamily() {return request<SproutsHomeFamilyView>("/v1/sprouts/family/home-transport");},
    async sproutsHomeFamilyDecision(childId:string,revision:number,guardianLinkId:string,step:'consent'|'revoke') {return request<{ok:true}>(`/v1/sprouts/family/home-transport/${encodeURIComponent(childId)}/${step}`,{method:"POST",body:JSON.stringify({revision,guardianLinkId,confirmed:true})});},
    async sproutsHomeSchoolStep(schoolId:string,routeId:string,revision:number,step:'cancel'|'request-campus'|'complete',recoveryMemberId?:string) {return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/home-transport/${encodeURIComponent(routeId)}/${step}`,{method:"POST",body:JSON.stringify({revision,confirmed:true,...(recoveryMemberId?{recoveryMemberId}:{})})});},
    async sproutsHomeStaffStep(routeId:string,revision:number,step:'accept'|'depart'|'stop'|'resume'|'campus',additional?:{role:'driver'|'attendant'}|{childId:string}) {return request<{ok:true}>(`/v1/sprouts/staff/home-transport/${encodeURIComponent(routeId)}/${step}`,{method:"POST",body:JSON.stringify({revision,confirmed:true,...additional})});},
    async sproutsHomeChildStep(routeId:string,childId:string,revision:number,step:'board'|'unboard'|'return') {return request<{ok:true}>(`/v1/sprouts/staff/home-transport/${encodeURIComponent(routeId)}/children/${encodeURIComponent(childId)}/${step}`,{method:"POST",body:JSON.stringify({revision,confirmed:true})});},
    async sproutsHomeRelease(routeId:string,input:{routeRevision:number;childRevision:number;childId:string;pickupId:string;collectorRef:string;token:string;identityConfirmed:true}) {return request<{ok:true}>(`/v1/sprouts/staff/home-transport/${encodeURIComponent(routeId)}/release`,{method:"POST",body:JSON.stringify(input)});},
    async sproutsFamilyCarePlans() {return request<SproutsCarePlanFamilyView>("/v1/sprouts/family/care-plans");},
    async proposeSproutsCarePlan(guardianLinkId:string,requestId:string,content:SproutsCarePlanContent) {return request<{ok:true;id:string}>("/v1/sprouts/family/care-plans",{method:"POST",body:JSON.stringify({guardianLinkId,requestId,content,confirmed:true})});},
    async sproutsSchoolCarePlans(schoolId:string) {return request<SproutsCarePlanFamilyView>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/care-plans`);},
    async reviewSproutsCarePlan(schoolId:string,planId:string,version:number,approve:boolean) {return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/care-plans/${encodeURIComponent(planId)}/review`,{method:"POST",body:JSON.stringify({version,approve,confirmed:true})});},
    async sproutsStaffCarePlans() {return request<SproutsCarePlanStaffView>("/v1/sprouts/staff/care-plans");},
    async acknowledgeSproutsCarePlan(visitId:string,planId:string,responsibilityRevision:number) {return request<{ok:true}>(`/v1/sprouts/staff/care-plans/${encodeURIComponent(visitId)}/acknowledge`,{method:"POST",body:JSON.stringify({planId,responsibilityRevision,confirmed:true})});},
    async sproutsFamilyOutings() {
      return request<import("./sprouts-outing-types.js").SproutsOutingView>("/v1/sprouts/family/outings");
    },
    async sproutsStaffOutings() {
      return request<import("./sprouts-outing-types.js").SproutsOutingView>("/v1/sprouts/staff/outings");
    },
    async sproutsFamilyOutingDecision(id:string,revision:number,choice:"consent"|"revoke") {
      return request<{ok:true}>(`/v1/sprouts/family/outings/${encodeURIComponent(id)}/${choice}`,{method:"POST",body:JSON.stringify({revision,confirmed:true})});
    },
    async sproutsStaffOutingStep(id:string,revision:number,step:"depart"|"return") {
      return request<{ok:true}>(`/v1/sprouts/staff/outings/${encodeURIComponent(id)}/${step}`,{method:"POST",body:JSON.stringify({revision,confirmed:true})});
    },
    async sproutsSchoolOutingStep(schoolId:string,id:string,revision:number,step:"complete"|"cancel") {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/outings/${encodeURIComponent(id)}/${step}`,{method:"POST",body:JSON.stringify({revision,confirmed:true})});
    },
    async sproutsRollCall(schoolId:string) {
      return request<SproutsRollCallView>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/roll-call`);
    },
    async sproutsStartRollCall(schoolId:string,requestId:string) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/roll-call`,{method:"POST",body:JSON.stringify({requestId,drillConfirmed:true})});
    },
    async sproutsStaffRollCall() {
      return request<SproutsStaffRollCallView>("/v1/sprouts/staff/roll-call");
    },
    async sproutsCheckRollCall(drillId:string,visitId:string,responsibilityRevision:number) {
      return request<{ok:true}>(`/v1/sprouts/staff/roll-call/${encodeURIComponent(drillId)}/${encodeURIComponent(visitId)}/check`,{method:"POST",body:JSON.stringify({responsibilityRevision,physicallyConfirmed:true})});
    },
    async sproutsFinishRollCall(schoolId:string,drillId:string,outcome:"completed"|"abandoned") {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/roll-call/${encodeURIComponent(drillId)}/finish`,{method:"POST",body:JSON.stringify({outcome,reviewConfirmed:true})});
    },
    async sproutsStaffIncidents() {
      return request<SproutsStaffIncidentView>("/v1/sprouts/staff/incidents");
    },
    async sproutsFamilyIncidents() {
      return request<SproutsFamilyIncidentView>("/v1/sprouts/family/incidents");
    },
    async sproutsSchoolIncidents(schoolId:string) {
      return request<SproutsIncidentView>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/incidents`);
    },
    async sproutsReportIncident(visitId:string,input:SproutsIncidentRecord) {
      return request<{ok:true;id:string}>(`/v1/sprouts/staff/visits/${encodeURIComponent(visitId)}/incidents`,{method:"POST",body:JSON.stringify(input)});
    },
    async sproutsReviewIncident(schoolId:string,reportId:string,familyNotice:boolean) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/incidents/${encodeURIComponent(reportId)}/review`,{method:"POST",body:JSON.stringify({familyNotice,reviewConfirmed:true})});
    },
    async sproutsCompleteIncident(schoolId:string,reportId:string,outcome:SproutsIncidentOutcome) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/incidents/${encodeURIComponent(reportId)}/complete`,{method:"POST",body:JSON.stringify({outcome,followupConfirmed:true})});
    },
    async sproutsStaffDiary() {
      return request<SproutsStaffDiaryView>("/v1/sprouts/staff/diary");
    },
    async sproutsFamilyDiary() {
      return request<SproutsDiaryView>("/v1/sprouts/family/diary");
    },
    async sproutsSchoolDiary(schoolId:string) {
      return request<SproutsDiaryView>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/diary`);
    },
    async sproutsRecordRoutine(visitId:string,input:SproutsRoutineRecord) {
      return request<{ok:true;id:string}>(`/v1/sprouts/staff/visits/${encodeURIComponent(visitId)}/diary`,{method:"POST",body:JSON.stringify(input)});
    },
    async sproutsCorrectRoutine(schoolId:string,entryId:string,reason:SproutsDiaryCorrectionReason) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/diary/${encodeURIComponent(entryId)}/correct`,{method:"POST",body:JSON.stringify({reason})});
    },
    async sproutsStaffRooms() {
      return request<SproutsStaffRoomsView>("/v1/sprouts/staff/rooms");
    },
    async sproutsFamilyRooms() {
      return request<SproutsFamilyRoomsView>("/v1/sprouts/family/rooms");
    },
    async sproutsCustody(schoolId:string) {
      return request<SproutsCustodyView>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/custody`);
    },
    async sproutsFamilyCustody() {
      return request<SproutsCustodyFamilyView>("/v1/sprouts/family/custody");
    },
    async sproutsOpenCustody(schoolId:string,learnerRef:string,reason:SproutsCustodyReason) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/custody`,{method:"POST",body:JSON.stringify({learnerRef,reason})});
    },
    async sproutsFamilyOpenCustody(guardianLinkId:string,reason:SproutsCustodyReason) {
      return request<{ok:true;id:string}>("/v1/sprouts/family/custody",{method:"POST",body:JSON.stringify({guardianLinkId,reason})});
    },
    async sproutsRequestCustodyReview(schoolId:string,caseId:string,revision:number) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/custody/${encodeURIComponent(caseId)}/request-review`,{method:"POST",body:JSON.stringify({revision,evidenceReviewed:true})});
    },
    async sproutsStaff(schoolId?:string) {
      return request<SproutsStaffView>(schoolId?`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/staff`:"/v1/sprouts/staff");
    },
    async sproutsInviteStaff(schoolId:string,staffId:string) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/staff`,{method:"POST",body:JSON.stringify({staffId})});
    },
    async sproutsAcceptStaff(memberId:string,revision:number) {
      return request<{ok:true}>(`/v1/sprouts/staff/${encodeURIComponent(memberId)}/accept`,{method:"POST",body:JSON.stringify({revision})});
    },
    async sproutsReviewStaff(schoolId:string,memberId:string,revision:number,status:"verified"|"revoked",identityConfirmed:boolean) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/staff/${encodeURIComponent(memberId)}/review`,{method:"POST",body:JSON.stringify({revision,status,identityConfirmed})});
    },
    async sproutsProposeResponsibility(schoolId:string,visitId:string,memberId:string|null,revision:number) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/visits/${encodeURIComponent(visitId)}/responsibility`,{method:"POST",body:JSON.stringify({memberId,revision})});
    },
    async sproutsAcceptResponsibility(visitId:string,memberId:string,revision:number) {
      return request<{ok:true}>(`/v1/sprouts/staff/visits/${encodeURIComponent(visitId)}/accept`,{method:"POST",body:JSON.stringify({memberId,revision})});
    },
    async sproutsStaffCareNote(visitId:string,kind:string,note:string) {
      return request<{ok:true}>(`/v1/sprouts/staff/visits/${encodeURIComponent(visitId)}/note`,{method:"POST",body:JSON.stringify({kind,note})});
    },
    async sproutsStaffHold(visitId:string,reason:string) {
      return request<{ok:true}>(`/v1/sprouts/staff/visits/${encodeURIComponent(visitId)}/hold`,{method:"POST",body:JSON.stringify({reason})});
    },
    async sproutsSchool(schoolId: string) {
      return request<SproutsCareView>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts`);
    },
    async sproutsFamily() {
      return request<SproutsCareView>("/v1/sprouts/family");
    },
    async sproutsInviteGuardian(schoolId: string, learnerRef: string, guardianId: string) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/guardians`,{method:"POST",body:JSON.stringify({learnerRef,guardianId})});
    },
    async sproutsReviewGuardian(schoolId: string, linkId: string, status: "verified"|"revoked", identityConfirmed: boolean) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/guardians/${encodeURIComponent(linkId)}/review`,{method:"POST",body:JSON.stringify({status,identityConfirmed})});
    },
    async sproutsAcceptGuardian(linkId: string) {
      return request<{ok:true}>(`/v1/sprouts/family/guardians/${encodeURIComponent(linkId)}/accept`,{method:"POST",body:"{}"});
    },
    async sproutsProposeCollector(guardianLinkId:string,collectorRef:string) {
      return request<{ok:true;id:string}>("/v1/sprouts/family/collectors",{method:"POST",body:JSON.stringify({guardianLinkId,collectorRef})});
    },
    async sproutsRevokeCollector(collectorId:string) {
      return request<{ok:true}>(`/v1/sprouts/family/collectors/${encodeURIComponent(collectorId)}/revoke`,{method:"POST",body:"{}"});
    },
    async sproutsReviewCollector(schoolId:string,collectorId:string,status:"approved"|"revoked",identityConfirmed:boolean) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/collectors/${encodeURIComponent(collectorId)}/review`,{method:"POST",body:JSON.stringify({status,identityConfirmed})});
    },
    async sproutsArrival(schoolId:string,learnerRef:string,dropoffRef:string) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/arrival`,{method:"POST",body:JSON.stringify({learnerRef,dropoffRef,identityConfirmed:true})});
    },
    async sproutsAuthorizePickup(guardianLinkId:string,collectorId:string,visitId:string) {
      return request<{ok:true;id:string;token:string;expiresAt:string}>("/v1/sprouts/family/pickup",{method:"POST",body:JSON.stringify({guardianLinkId,collectorId,visitId})});
    },
    async sproutsRevokePickup(pickupId:string) {
      return request<{ok:true}>(`/v1/sprouts/family/pickup/${encodeURIComponent(pickupId)}/revoke`,{method:"POST",body:"{}"});
    },
    async sproutsHold(schoolId:string,visitId:string,reason="safety_concern") {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/visits/${encodeURIComponent(visitId)}/hold`,{method:"POST",body:JSON.stringify({reason})});
    },
    async sproutsCareNote(schoolId:string,visitId:string,kind:string,note:string) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/visits/${encodeURIComponent(visitId)}/note`,{method:"POST",body:JSON.stringify({kind,note})});
    },
    async sproutsRelease(schoolId:string,visitId:string,input:{collectorRef:string;token:string;pickupId:string;identityConfirmed:true}) {
      return request<{ok:true;state:"released";synthetic:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/sprouts/visits/${encodeURIComponent(visitId)}/release`,{method:"POST",body:JSON.stringify(input)});
    },
    async schoolStaffAppointments(schoolId:string) {
      return request<SchoolStaffAppointmentsView>(`/v1/schools/${encodeURIComponent(schoolId)}/staff-appointments`);
    },
    async inviteSchoolStaff(schoolId:string,accountId:string,role:SchoolStaffRole) {
      return request<{ok:true;id:string}>(`/v1/schools/${encodeURIComponent(schoolId)}/staff-appointments`,{method:"POST",body:JSON.stringify({accountId,role})});
    },
    async mySchoolStaff() {
      return request<SchoolStaffAppointmentsView>("/v1/school-staff/me");
    },
    async acceptSchoolStaff(appointmentId:string,revision:number) {
      return request<{ok:true}>(`/v1/school-staff/me/${encodeURIComponent(appointmentId)}/accept`,{method:"POST",body:JSON.stringify({revision})});
    },
    async reviewSchoolStaff(schoolId:string,appointmentId:string,revision:number,status:"verified"|"revoked",identityConfirmed:boolean) {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/staff-appointments/${encodeURIComponent(appointmentId)}/review`,{method:"POST",body:JSON.stringify({revision,status,identityConfirmed})});
    },
    async schoolExaminerSessions(schoolId:string) {
      return request<SchoolExaminerView>(`/v1/schools/${encodeURIComponent(schoolId)}/staff/exams`);
    },
    async schoolBursarView(schoolId:string) {
      return request<SchoolSubscriptionCycleView>(`/v1/schools/${encodeURIComponent(schoolId)}/subscription/bursar`);
    },
    async schoolAcademicCalendar(schoolId:string) {
      return request<SchoolCalendarView>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-calendar`);
    },
    async createSchoolCalendarIntake(schoolId:string,input:SchoolCalendarIntakeInput) {
      return request<{ok:true;intake:SchoolCalendarIntake}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-calendar/intakes`,{method:"POST",body:JSON.stringify(input)});
    },
    async changeSchoolCalendarIntakeStatus(schoolId:string,intakeId:string,revision:number,status:"open"|"closed") {
      return request<{ok:true}>(`/v1/schools/${encodeURIComponent(schoolId)}/academic-calendar/intakes/${encodeURIComponent(intakeId)}/status`,{method:"POST",body:JSON.stringify({revision,status})});
    },
    async schoolAdmissions(schoolId: string) {
      return request<SchoolAdmissionsView>(`/v1/schools/${encodeURIComponent(schoolId)}/admissions`);
    },
    async applySchoolAdmission(schoolId: string, input: Pick<AcademicAdmission,"learnerRef"|"stage"|"deliveryModel"|"termLabel">) {
      return request<{ok: true; admission: AcademicAdmission}>(`/v1/schools/${encodeURIComponent(schoolId)}/admissions`,{method:"POST",body:JSON.stringify(input)});
    },
    async transitionSchoolAdmission(schoolId: string, admissionId: string, revision: number, status: AcademicAdmission["status"]) {
      return request<{ok: true; admission: AcademicAdmission}>(`/v1/schools/${encodeURIComponent(schoolId)}/admissions/${encodeURIComponent(admissionId)}/transition`,{method:"POST",body:JSON.stringify({revision,status})});
    },
    async studioSchools() {
      return request<{ ok: true; schools: StudioSchool[] }>("/v1/education/studio/schools");
    },
    /** Learn availability (Provider Online / Offline toggle): whether the educator is available for chat and live lessons. */
    async studioAvailability() {
      return request<{ ok: true; online: boolean; acceptingEnrolment: boolean; schools: number; activeSchools?: number; availabilityReady?: boolean; ready: boolean }>("/v1/education/studio/availability");
    },
    async studioSetAvailability(online: boolean, schoolId?: string) {
      return request<{ ok: true; online: boolean; acceptingEnrolment: boolean; schools: number; activeSchools?: number; availabilityReady?: boolean; ready: boolean }>("/v1/education/studio/availability", { method: "PUT", body: JSON.stringify({ online, schoolId }) });
    },
    /** Learn "Accepting enrolment": separate from online / offline. */
    async studioEnrolment() {
      return request<{ ok: true; acceptingEnrolment: boolean; schools: { id: string; name: string; status: string; acceptingEnrolment: boolean }[]; ready: boolean }>("/v1/education/studio/enrolment");
    },
    async studioSetEnrolment(accepting: boolean, schoolId?: string) {
      return request<{ ok: true; acceptingEnrolment: boolean; schools: { id: string; name: string; status: string; acceptingEnrolment: boolean }[]; ready: boolean }>("/v1/education/studio/enrolment", { method: "PUT", body: JSON.stringify({ accepting, ...(schoolId ? { schoolId } : {}) }) });
    },
    async studioSchool(id: string) {
      return request<{ ok: true; school: StudioSchool }>(`/v1/education/studio/schools/${encodeURIComponent(id)}`);
    },
    async studioCreateSchool(data: {
      name: string;
      kind: SchoolKind;
      streams: EducationStream[];
      tagline?: string;
      bio?: string;
      location?: string;
      motto?: string;
      badge?: string;
      contactEmail?: string;
      contactPhone?: string;
    }) {
      return request<{ ok: true; school: StudioSchool }>("/v1/education/studio/schools", { method: "POST", body: JSON.stringify(data) });
    },
    async studioUpdateSchool(id: string, data: Partial<Omit<StudioSchool, "id" | "slug" | "status" | "createdAt" | "classCount" | "courseCount">>) {
      return request<{ ok: true; school: StudioSchool }>(`/v1/education/studio/schools/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) });
    },
    async studioDeleteSchool(id: string) {
      return request<{ ok: true }>(`/v1/education/studio/schools/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async studioClasses(schoolId: string) {
      return request<{ ok: true; classes: StudioClass[] }>(`/v1/education/studio/schools/${encodeURIComponent(schoolId)}/classes`);
    },
    async studioCreateClass(
      schoolId: string,
      data: {
        stream: EducationStream;
        kind: ClassKind;
        name: string;
        level: string;
        framework: CurriculumFramework;
        academicYear?: string;
        term?: string;
        teacherName?: string;
        capacity?: number;
        summary?: string;
      },
    ) {
      return request<{ ok: true; class: StudioClass }>(`/v1/education/studio/schools/${encodeURIComponent(schoolId)}/classes`, {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    async studioClass(id: string) {
      return request<{ ok: true; class: StudioClass }>(`/v1/education/studio/classes/${encodeURIComponent(id)}`);
    },
    async studioUpdateClass(id: string, data: Partial<Omit<StudioClass, "id" | "schoolId" | "courseCount">>) {
      return request<{ ok: true; class: StudioClass }>(`/v1/education/studio/classes/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) });
    },
    async studioDeleteClass(id: string) {
      return request<{ ok: true }>(`/v1/education/studio/classes/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async studioCourses(classId: string) {
      return request<{ ok: true; courses: StudioCourse[] }>(`/v1/education/studio/classes/${encodeURIComponent(classId)}/courses`);
    },
    async studioCreateCourse(
      classId: string,
      data: { title: string; summary?: string; priceUgx?: number; framework?: CurriculumFramework; outcomes?: string[] },
    ) {
      return request<{ ok: true; course: StudioCourse }>(`/v1/education/studio/classes/${encodeURIComponent(classId)}/courses`, {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    async studioCourse(id: string) {
      return request<{ ok: true; course: StudioCourseDetail }>(`/v1/education/studio/courses/${encodeURIComponent(id)}`);
    },
    async studioUpdateCourse(
      id: string,
      data: { title?: string; summary?: string; priceUgx?: number; framework?: CurriculumFramework; outcomes?: string[]; status?: StudioStatus },
    ) {
      return request<{ ok: true; course: StudioCourse }>(`/v1/education/studio/courses/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) });
    },
    async studioDeleteCourse(id: string) {
      return request<{ ok: true }>(`/v1/education/studio/courses/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async studioCreateModule(courseId: string, data: { title: string; description?: string }) {
      return request<{ ok: true; module: StudioModule }>(`/v1/education/studio/courses/${encodeURIComponent(courseId)}/modules`, {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    async studioUpdateModule(id: string, data: { title?: string; description?: string }) {
      return request<{ ok: true; module: StudioModule }>(`/v1/education/studio/modules/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) });
    },
    async studioDeleteModule(id: string) {
      return request<{ ok: true }>(`/v1/education/studio/modules/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async studioCreateLesson(
      moduleId: string,
      data: {
        title: string;
        contentType?: LessonContentType;
        durationMinutes?: number;
        summary?: string;
        contentUrl?: string;
        body?: string;
        slides?: StudioSlide[];
        live?: StudioLive | null;
        assignment?: StudioAssignment | null;
        quiz?: StudioQuiz | null;
      },
    ) {
      return request<{ ok: true; lesson: StudioLesson }>(`/v1/education/studio/modules/${encodeURIComponent(moduleId)}/lessons`, {
        method: "POST",
        body: JSON.stringify(data),
      });
    },
    async studioUpdateLesson(
      id: string,
      data: {
        title?: string;
        contentType?: LessonContentType;
        durationMinutes?: number;
        summary?: string;
        contentUrl?: string;
        body?: string;
        slides?: StudioSlide[];
        live?: StudioLive | null;
        assignment?: StudioAssignment | null;
        quiz?: StudioQuiz | null;
      },
    ) {
      return request<{ ok: true; lesson: StudioLesson }>(`/v1/education/studio/lessons/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) });
    },
    /** Saves the running order of a whole course: section order, and which items sit in which section. */
    async studioReorderCourse(courseId: string, order: { modules: string[]; lessons: Record<string, string[]> }) {
      return request<{ ok: true }>(`/v1/education/studio/courses/${encodeURIComponent(courseId)}/order`, { method: "POST", body: JSON.stringify(order) });
    },
    async studioSetCourseRules(courseId: string, rules: StudioCourseRules) {
      return request<{ ok: true; rules: StudioCourseRules }>(`/v1/education/studio/courses/${encodeURIComponent(courseId)}/rules`, { method: "PUT", body: JSON.stringify(rules) });
    },
    async studioSetModuleDrip(moduleId: string, days: number) {
      return request<{ ok: true; days: number }>(`/v1/education/studio/modules/${encodeURIComponent(moduleId)}/drip`, { method: "PUT", body: JSON.stringify({ days }) });
    },
    async studioSubmissions(lessonId: string) {
      return request<{ ok: true; assignment: StudioAssignment | null; submissions: StudioSubmission[] }>(`/v1/education/studio/lessons/${encodeURIComponent(lessonId)}/submissions`);
    },
    async studioGradeSubmission(id: string, score: number, feedback: string) {
      return request<{ ok: true; percent: number; passed: boolean }>(`/v1/education/studio/submissions/${encodeURIComponent(id)}/grade`, { method: "PUT", body: JSON.stringify({ score, feedback }) });
    },
    async studioGradebook(courseId: string) {
      return request<{ ok: true; gradebook: Gradebook }>(`/v1/education/studio/courses/${encodeURIComponent(courseId)}/gradebook`);
    },
    async studioLessonAttendance(lessonId: string) {
      return request<{ ok: true; enrolled: number; attendees: { userId: string; name: string; joinedAt: string }[] }>(`/v1/education/studio/lessons/${encodeURIComponent(lessonId)}/attendance`);
    },
    async studioDeleteLesson(id: string) {
      return request<{ ok: true }>(`/v1/education/studio/lessons/${encodeURIComponent(id)}`, { method: "DELETE" });
    },

    async studioDeleteLessonMedia(lessonId: string) {
      return request<{ ok: true }>(`/v1/education/studio/lessons/${encodeURIComponent(lessonId)}/media`, { method: "DELETE" });
    },
    async studioCourseStudents(courseId: string) {
      return request<{ ok: true; students: CourseStudent[] }>(`/v1/education/studio/courses/${encodeURIComponent(courseId)}/students`);
    },
    async studioInvoices(schoolId: string) {
      return request<{ ok: true; invoices: FeeInvoice[] }>(`/v1/education/studio/schools/${encodeURIComponent(schoolId)}/invoices`);
    },
    async studioCreateInvoice(schoolId: string, data: { student: string; title: string; amountUgx: number; dueDate?: string }) {
      return request<{ ok: true; invoice: FeeInvoice }>(`/v1/education/studio/schools/${encodeURIComponent(schoolId)}/invoices`, { method: "POST", body: JSON.stringify(data) });
    },
    async studioCancelInvoice(id: string) {
      return request<{ ok: true }>(`/v1/education/studio/invoices/${encodeURIComponent(id)}/cancel`, { method: "POST", body: JSON.stringify({}) });
    },

    // ----------------------------------------------------
    // Learner: enrolment, lessons, quizzes and fees
    // ----------------------------------------------------
    async learnEnrollments() {
      return request<{ ok: true; enrollments: LearnEnrollment[] }>("/v1/education/learn/enrollments");
    },
    async learnEnroll(courseId: string, options: string | { coupon?: string; cohortId?: string } = {}) {
      const body = typeof options === "string" ? { coupon: options } : options;
      return request<{ ok: true; enrolled: true; paidUgx: number; viaPass?: boolean }>(`/v1/education/learn/courses/${encodeURIComponent(courseId)}/enroll`, { method: "POST", body: JSON.stringify(body) });
    },
    async learnQuote(courseId: string, coupon: string) {
      return request<{ ok: true; valid: boolean; message?: string; priceUgx: number; discountUgx: number; finalUgx: number }>(`/v1/education/learn/courses/${encodeURIComponent(courseId)}/quote`, { method: "POST", body: JSON.stringify({ coupon }) });
    },
    async learnBuyBundle(id: string) {
      return request<{ ok: true; enrolledIn: number; paidUgx: number }>(`/v1/education/learn/bundles/${encodeURIComponent(id)}/buy`, { method: "POST", body: JSON.stringify({}) });
    },
    async learnSubscribe(planId: string, buyerId?: string) {
      const attempt = buyerId ? schoolPassAttempt(buyerId, planId) : undefined;
      const receipt = await request<{ ok: true; expiresAt: string | null; paidUgx: number }>(`/v1/education/learn/plans/${encodeURIComponent(planId)}/subscribe`, {
        method: "POST", body: JSON.stringify({ idempotencyKey: attempt?.key }),
      });
      if (receipt.ok) attempt?.complete();
      return receipt;
    },
    async learnSubscriptions() {
      return request<{ ok: true; subscriptions: { id: string; title: string; schoolId: string; schoolName: string; expiresAt: string }[] }>("/v1/education/learn/subscriptions");
    },
    async learnMyReview(courseId: string) {
      return request<{ ok: true; review: { rating: number; body: string; reply: string } | null }>(`/v1/education/learn/courses/${encodeURIComponent(courseId)}/review`);
    },
    async learnSaveReview(courseId: string, rating: number, body: string) {
      return request<{ ok: true }>(`/v1/education/learn/courses/${encodeURIComponent(courseId)}/review`, { method: "POST", body: JSON.stringify({ rating, body }) });
    },
    async learnConnect(courseId?: string) {
      return request<{ ok: true; enabled: boolean; courses: ConnectCourse[]; topics: ConnectTopic[] }>(`/v1/education/learn/connect${courseId ? `?course=${encodeURIComponent(courseId)}` : ""}`);
    },
    async learnQa(courseId: string, lessonId?: string) {
      return request<{ ok: true; questions: QaQuestion[] }>(`/v1/education/learn/courses/${encodeURIComponent(courseId)}/qa${lessonId ? `?lessonId=${encodeURIComponent(lessonId)}` : ""}`);
    },
    async learnAsk(courseId: string, body: string, lessonId: string | null) {
      return request<{ ok: true; id: string }>(`/v1/education/learn/courses/${encodeURIComponent(courseId)}/qa`, { method: "POST", body: JSON.stringify({ body, lessonId }) });
    },
    async learnAnswer(questionId: string, body: string) {
      return request<{ ok: true; id: string }>(`/v1/education/learn/qa/${encodeURIComponent(questionId)}/answers`, { method: "POST", body: JSON.stringify({ body }) });
    },
    async learnDeleteQuestion(id: string) {
      return request<{ ok: true }>(`/v1/education/learn/qa/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async learnDeleteAnswer(id: string) {
      return request<{ ok: true }>(`/v1/education/learn/qa/answers/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async learnAnnouncements(courseId: string) {
      return request<{ ok: true; announcements: Announcement[] }>(`/v1/education/learn/courses/${encodeURIComponent(courseId)}/announcements`);
    },
    async studioCommunity(courseId: string) {
      return request<{ ok: true } & CourseCommunity>(`/v1/education/studio/courses/${encodeURIComponent(courseId)}/community`);
    },
    async studioAddInstructor(courseId: string, identifier: string) {
      return request<{ ok: true; userId: string; name: string }>(`/v1/education/studio/courses/${encodeURIComponent(courseId)}/instructors`, { method: "POST", body: JSON.stringify({ identifier }) });
    },
    async studioRemoveInstructor(courseId: string, userId: string) {
      return request<{ ok: true }>(`/v1/education/studio/courses/${encodeURIComponent(courseId)}/instructors/${encodeURIComponent(userId)}`, { method: "DELETE" });
    },
    async studioSaveCohort(courseId: string, id: string | null, data: { name: string; startsAt: string; enrolUntil: string | null; capacity: number | null }) {
      return id
        ? request<{ ok: true }>(`/v1/education/studio/cohorts/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(data) })
        : request<{ ok: true; id: string }>(`/v1/education/studio/courses/${encodeURIComponent(courseId)}/cohorts`, { method: "POST", body: JSON.stringify(data) });
    },
    async studioDeleteCohort(id: string) {
      return request<{ ok: true }>(`/v1/education/studio/cohorts/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async studioReplyReview(courseId: string, userId: string, reply: string) {
      return request<{ ok: true }>(`/v1/education/studio/courses/${encodeURIComponent(courseId)}/reviews/${encodeURIComponent(userId)}/reply`, { method: "PUT", body: JSON.stringify({ reply }) });
    },
    async studioPostAnnouncement(courseId: string, title: string, body: string) {
      return request<{ ok: true; id: string }>(`/v1/education/studio/courses/${encodeURIComponent(courseId)}/announcements`, { method: "POST", body: JSON.stringify({ title, body }) });
    },
    async studioDeleteAnnouncement(id: string) {
      return request<{ ok: true }>(`/v1/education/studio/announcements/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async studioSharedCourses() {
      return request<{ ok: true; courses: { id: string; title: string; stream: string; status: string; schoolName: string }[] }>("/v1/education/studio/shared-courses");
    },
    async studioSales(schoolId: string) {
      return request<{ ok: true } & SalesOverview>(`/v1/education/studio/schools/${encodeURIComponent(schoolId)}/sales`);
    },
    async studioCreateCoupon(schoolId: string, data: { code: string; percentOff: number | null; amountOffUgx: number | null; courseId: string | null; maxUses: number | null; expiresAt: string | null }) {
      return request<{ ok: true; id: string }>(`/v1/education/studio/schools/${encodeURIComponent(schoolId)}/coupons`, { method: "POST", body: JSON.stringify(data) });
    },
    async studioSetCouponActive(id: string, active: boolean) {
      return request<{ ok: true }>(`/v1/education/studio/coupons/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ active }) });
    },
    async studioDeleteCoupon(id: string) {
      return request<{ ok: true }>(`/v1/education/studio/coupons/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async studioSaveBundle(schoolId: string, id: string | null, data: { title: string; summary: string; priceUgx: number; courseIds: string[]; status: "draft" | "published" }) {
      return id
        ? request<{ ok: true }>(`/v1/education/studio/bundles/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(data) })
        : request<{ ok: true; id: string }>(`/v1/education/studio/schools/${encodeURIComponent(schoolId)}/bundles`, { method: "POST", body: JSON.stringify(data) });
    },
    async studioDeleteBundle(id: string) {
      return request<{ ok: true }>(`/v1/education/studio/bundles/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async studioSavePlan(schoolId: string, id: string | null, data: { title: string; summary: string; priceUgx: number; days: number; status: "draft" | "published" }) {
      return id
        ? request<{ ok: true }>(`/v1/education/studio/plans/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(data) })
        : request<{ ok: true; id: string }>(`/v1/education/studio/schools/${encodeURIComponent(schoolId)}/plans`, { method: "POST", body: JSON.stringify(data) });
    },
    async studioDeletePlan(id: string) {
      return request<{ ok: true }>(`/v1/education/studio/plans/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async learnCourse(courseId: string) {
      return request<{ ok: true; owner: boolean; course: LearnerCourse }>(`/v1/education/learn/courses/${encodeURIComponent(courseId)}`);
    },
    async learnLessonMediaUrl(lessonId: string) {
      return request<{ ok: true; url: string }>(`/v1/education/learn/lessons/${encodeURIComponent(lessonId)}/media-url`, { method: "POST", body: JSON.stringify({}) });
    },
    async learnSubmitWork(lessonId: string, work: { body: string; link: string }) {
      return request<{ ok: true }>(`/v1/education/learn/lessons/${encodeURIComponent(lessonId)}/submission`, { method: "POST", body: JSON.stringify(work) });
    },
    async learnUploadSubmissionAttachment(lessonId: string, file: File) {
      return request<{ ok: true; url: string; fileName: string; contentType: string; sizeBytes: number }>(
        `/v1/education/learn/lessons/${encodeURIComponent(lessonId)}/submission/attachment`,
        {
          method: "PUT",
          headers: {
            "Content-Type": file.type || "application/octet-stream",
            "X-File-Name": encodeURIComponent(file.name.slice(0, 120)),
          },
          body: file,
        },
      );
    },
    async learnCertificates() {
      return request<{ ok: true; certificates: LearnerCertificate[] }>("/v1/education/learn/certificates");
    },
    async learnCertificate(id: string) {
      return request<{ ok: true; certificate: LearnerCertificate }>(`/v1/education/learn/certificates/${encodeURIComponent(id)}`);
    },
    async learnBadges() {
      return request<{ ok: true; enabled: boolean; badges: LearnerBadge[] }>("/v1/education/learn/badges");
    },
    /** Anyone can check a certificate by its code. */
    async verifyCertificate(code: string) {
      return request<{ ok: true; certificate: { learnerName: string; courseTitle: string; schoolName: string; scorePercent: number | null; issuedAt: string } }>(`/v1/education/catalog/certificates/${encodeURIComponent(code)}`);
    },
    async learnLesson(lessonId: string) {
      return request<{ ok: true; lesson: LearnerLessonDetail }>(`/v1/education/learn/lessons/${encodeURIComponent(lessonId)}`);
    },
    async learnStartQuiz(lessonId: string) {
      return request<{ ok: true } & QuizAttemptStart>(`/v1/education/learn/lessons/${encodeURIComponent(lessonId)}/quiz/start`, { method: "POST", body: JSON.stringify({}) });
    },
    async learnSubmitAttempt(lessonId: string, attemptToken: string, answers: Record<string, QuizAnswer>) {
      return request<{ ok: true } & QuizResult>(`/v1/education/learn/lessons/${encodeURIComponent(lessonId)}/quiz/submit`, { method: "POST", body: JSON.stringify({ attemptToken, answers }) });
    },
    /** Opens a live lesson: returns the meeting link and marks the learner as attending. */
    async learnJoinLive(lessonId: string) {
      return request<{ ok: true; url: string }>(`/v1/education/learn/lessons/${encodeURIComponent(lessonId)}/join`, { method: "POST", body: JSON.stringify({}) });
    },
    async learnSubmitQuiz(lessonId: string, answers: number[]) {
      // The first version of the quiz call. Kept for apps that haven't moved to learnStartQuiz.
      return request<{ ok: true } & QuizResult>(`/v1/education/learn/lessons/${encodeURIComponent(lessonId)}/quiz`, { method: "POST", body: JSON.stringify({ answers }) });
    },
    async learnCompleteLesson(lessonId: string) {
      return request<{ ok: true }>(`/v1/education/learn/lessons/${encodeURIComponent(lessonId)}/complete`, { method: "POST", body: JSON.stringify({}) });
    },
    async learnInvoices() {
      return request<{ ok: true; invoices: FeeInvoice[] }>("/v1/education/learn/invoices");
    },
    async learnPayInvoice(id: string, amountUgx: number, expectedPaidUgx?: number) {
      const attempt = paymentAttempt(`pb:learn-fee:${JSON.stringify([id, expectedPaidUgx ?? null, amountUgx])}`);
      const result = await request<{ ok: true; receiptId: string; invoice: FeeInvoice }>(`/v1/education/learn/invoices/${encodeURIComponent(id)}/pay`, { method: "POST", body: JSON.stringify({ amountUgx, expectedPaidUgx, idempotencyKey: attempt.key }) });
      if (result.ok) attempt.complete();
      return result;
    },

    // ----------------------------------------------------
    // TV screens
    // ----------------------------------------------------
    async tvDevices() {
      return request<{ ok: true; devices: TvDevice[] }>("/v1/tv/devices");
    },
    /** `purpose` "learn" links a TV for studying on it (free for everyone); the default, "teach", is a classroom screen for educators. */
    async tvPair(code: string, name?: string, purpose?: "learn" | "teach") {
      return request<{ ok: true; device: { id: string; name: string } }>("/v1/tv/pair", { method: "POST", body: JSON.stringify({ code, name: name ?? "", ...(purpose ? { purpose } : {}) }) });
    },
    async tvRename(id: string, name: string) {
      return request<{ ok: true }>(`/v1/tv/devices/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ name }) });
    },
    async tvRemove(id: string) {
      return request<{ ok: true }>(`/v1/tv/devices/${encodeURIComponent(id)}`, { method: "DELETE" });
    },

    // ----------------------------------------------------
    // Live classroom: the educator's console
    // ----------------------------------------------------
    async classroomSessions() {
      return request<{ ok: true; sessions: LiveSessionSummary[] }>("/v1/education/classroom/sessions");
    },
    async classroomCreate(data: { title: string; courseId?: string; classId?: string; schoolId?: string; screenDeviceId?: string | null; autoCues?: boolean }) {
      return request<{ ok: true; session: LiveSessionSummary }>("/v1/education/classroom/sessions", { method: "POST", body: JSON.stringify(data) });
    },
    async classroomConsole(id: string) {
      return request<{ ok: true } & ConsoleView>(`/v1/education/classroom/sessions/${encodeURIComponent(id)}`);
    },
    async classroomUpdate(id: string, data: { title?: string; screenDeviceId?: string | null }) {
      return request<{ ok: true }>(`/v1/education/classroom/sessions/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) });
    },
    async classroomEnd(id: string) {
      return request<{ ok: true }>(`/v1/education/classroom/sessions/${encodeURIComponent(id)}/end`, { method: "POST", body: JSON.stringify({}) });
    },
    async classroomAddCue(id: string, data: { kind: CueKind; target?: CueTarget; payload: Record<string, unknown> }) {
      return request<{ ok: true; cueId: string }>(`/v1/education/classroom/sessions/${encodeURIComponent(id)}/cues`, { method: "POST", body: JSON.stringify(data) });
    },
    async classroomDeleteCue(cueId: string) {
      return request<{ ok: true }>(`/v1/education/classroom/cues/${encodeURIComponent(cueId)}`, { method: "DELETE" });
    },
    async classroomPush(cueId: string, target?: CueTarget) {
      return request<{ ok: true; target: CueTarget; endsAt: string | null }>(`/v1/education/classroom/cues/${encodeURIComponent(cueId)}/push`, { method: "POST", body: JSON.stringify({ target }) });
    },
    async classroomReveal(cueId: string) {
      return request<{ ok: true }>(`/v1/education/classroom/cues/${encodeURIComponent(cueId)}/reveal`, { method: "POST", body: JSON.stringify({}) });
    },
    async classroomCloseCue(cueId: string) {
      return request<{ ok: true }>(`/v1/education/classroom/cues/${encodeURIComponent(cueId)}/close`, { method: "POST", body: JSON.stringify({}) });
    },
    async classroomClear(id: string, channel: CueTarget) {
      return request<{ ok: true }>(`/v1/education/classroom/sessions/${encodeURIComponent(id)}/clear`, { method: "POST", body: JSON.stringify({ channel }) });
    },
    async classroomPlayback(id: string, playing: boolean, at?: number) {
      return request<{ ok: true }>(`/v1/education/classroom/sessions/${encodeURIComponent(id)}/playback`, { method: "POST", body: JSON.stringify({ playing, at }) });
    },
    async classroomLowerHand(id: string, userId: string) {
      return request<{ ok: true }>(`/v1/education/classroom/sessions/${encodeURIComponent(id)}/hands/${encodeURIComponent(userId)}/clear`, { method: "POST", body: JSON.stringify({}) });
    },

    // ----------------------------------------------------
    // Live classroom: the student's phone
    // ----------------------------------------------------
    /** The practice classes anyone can try with a code. Empty when they are switched off. */
    async proStatus() {
      return request<LearnProStatus>("/v1/education/pro");
    },
    /** Buys a period of Learn Pro from the wallet. Only offered when TV is a Pro feature. */
    async proSubscribe() {
      return request<{ ok: true; expiresAt: string; priceUgx: number }>("/v1/education/pro/subscribe", { method: "POST", body: "{}" });
    },
    async classroomTrial() {
      return request<{ ok: true; classes: { code: string; title: string; hostName: string; stream: EducationStream | null }[] }>("/v1/education/classroom/trial");
    },
    async classroomJoin(code: string) {
      return request<{ ok: true; session: { id: string; title: string; hostName: string; pollSeconds: number; meeting?: LiveMeetingConfig | null } }>("/v1/education/classroom/join", { method: "POST", body: JSON.stringify({ code }) });
    },
    async classroomState(id: string, since?: number) {
      return request<PhoneState>(`/v1/education/classroom/sessions/${encodeURIComponent(id)}/state${since ? `?since=${since}` : ""}`);
    },
    async classroomRespond(id: string, cueId: string, answers: number[]) {
      return request<{ ok: true; accepted: true }>(`/v1/education/classroom/sessions/${encodeURIComponent(id)}/respond`, { method: "POST", body: JSON.stringify({ cueId, answers }) });
    },
    async classroomHand(id: string, raised: boolean) {
      return request<{ ok: true }>(`/v1/education/classroom/sessions/${encodeURIComponent(id)}/hand`, { method: "POST", body: JSON.stringify({ raised }) });
    },

    // ----------------------------------------------------
    // Admin (staff only)
    // ----------------------------------------------------
    async adminGetLearnSettings() {
      return request<{ learn: LearnSettings }>("/v1/admin/learn-settings");
    },
    async adminUpdateLearnSettings(learn: Partial<LearnSettings> & { jitsiPrivateKey?: string | null }) {
      return request<{ learn: LearnSettings }>("/v1/admin/learn-settings", { method: "PATCH", body: JSON.stringify(learn) });
    },
    async adminDemoStatus() {
      return request<LearnDemoStatus>("/v1/admin/learn-demo");
    },
    /** Installs one step of the demo content; call for step 0 up to steps - 1. A password is optional and lets the demo educators sign in. */
    async adminDemoInstall(step: number, password?: string) {
      return request<{ ok: true; step: number; total: number; label: string; done: boolean }>("/v1/admin/learn-demo/install", {
        method: "POST",
        body: JSON.stringify({ step, ...(password ? { password } : {}) }),
      });
    },
    async adminDemoRemove() {
      return request<{ ok: true; schools: number; accountsRemoved: number; accountsKept: number }>("/v1/admin/learn-demo", { method: "DELETE" });
    },
    async adminProList() {
      return request<{ ok: true; educators: LearnProEducator[] }>("/v1/admin/learn-pro");
    },
    async adminProGrant(identifier: string, days: number | null, note?: string) {
      return request<{ ok: true; userId: string; name: string; expiresAt: string | null }>("/v1/admin/learn-pro/grant", {
        method: "POST",
        body: JSON.stringify({ identifier, days, ...(note ? { note } : {}) }),
      });
    },
    async adminProRevoke(userId: string) {
      return request<{ ok: true }>(`/v1/admin/learn-pro/${encodeURIComponent(userId)}`, { method: "DELETE" });
    },
    async adminLearnSchools() {
      return request<{ ok: true; schools: (StudioSchool & { ownerName: string; ownerId: string })[] }>("/v1/admin/learn-schools");
    },
    async schoolLiveAuthorizations(schoolId: string) {
      return request<import("./school-live-operations.js").SchoolLiveAuthorizationsOwnerView>(`/v1/schools/${encodeURIComponent(schoolId)}/live-authorizations`);
    },
    async schoolSubscriptionEntitlement(schoolId: string) {
      return request<{ ready: boolean; environment: "live" | "sandbox" | null; entitlement: import("./school-live-operations.js").SchoolSubscriptionEntitlement | null; intents: import("./school-live-operations.js").SchoolSubscriptionPaymentIntent[] }>(`/v1/schools/${encodeURIComponent(schoolId)}/subscription/entitlement`);
    },
    async paySchoolSubscriptionCycleIntent(schoolId: string, contractId: string, body: { cycleId: string; cycleRevision: number; expectedAmountUgx: number; method: import("./school-live-operations.js").SchoolPaymentMethod; fundingPolicy?: import("./school-live-operations.js").SchoolFundingPolicy; payerPhone?: string; requestId: string; confirmed: true }) {
      return request<{ ok: true; intent: import("./school-live-operations.js").SchoolSubscriptionPaymentIntent; replayed?: boolean }>(`/v1/schools/${encodeURIComponent(schoolId)}/subscription/cycles/${encodeURIComponent(contractId)}/pay-intent`, { method: "POST", body: JSON.stringify(body) });
    },
    async schoolClassroomConnectOrders(schoolId: string) {
      return request<{ ready: boolean; environment: "live" | "sandbox" | null; orders: import("./school-live-operations.js").SchoolClassroomConnectOrder[] }>(`/v1/schools/${encodeURIComponent(schoolId)}/classroom-connect`);
    },
    async createSchoolClassroomConnectOrder(schoolId: string, body: { siteRef: string; pathway: "existing_equipment" | "targeted_upgrade" | "full_transformation"; customerFundedOnly: true; equipmentCompatibility: import("./school-live-operations.js").SchoolClassroomConnectOrder["equipmentCompatibility"]; serviceQuoteUgx: number; equipmentBudgetEstimateUgx: number; supportTier: "standard" | "priority" | "managed"; supportNotes?: string }) {
      return request<{ ok: true; id: string; status: string }>(`/v1/schools/${encodeURIComponent(schoolId)}/classroom-connect`, { method: "POST", body: JSON.stringify(body) });
    },
    async myTuitionPaymentIntents() {
      return request<{ ready: boolean; environment: "live" | "sandbox" | null; intents: import("./school-live-operations.js").SchoolTuitionPaymentIntent[]; receipts: Array<{ id: string; obligationId: string; schoolId: string; amountUgx: number; method: string; provider: string | null; providerRef: string | null; paidAt: string; refund: { id: string; status: string; revision: number; reviewedAt: string | null } | null }> }>("/v1/academic/me/tuition-payment-intents");
    },
    async payTuitionObligationIntent(obligationId: string, body: { revision: number; amountUgx: number; expectedBalanceUgx: number; method: "wallet" | "mtn_momo" | "airtel_money" | "card"; payerPhone?: string; requestId: string; confirmed: true }) {
      return request<{ ok: true; intent: import("./school-live-operations.js").SchoolTuitionPaymentIntent; receiptId?: string; replayed?: boolean }>(`/v1/academic/me/tuition-obligations/${encodeURIComponent(obligationId)}/pay-intent`, { method: "POST", body: JSON.stringify(body) });
    },
    async requestPrivateClassroomMediaToken(sessionId: string, roomId: string) {
      return request<{ ok: true; mode: string; lowBandwidthAudioOnlyAvailable?: boolean; lowBandwidthRecovery?: boolean; media: { provider: string; hlsUrl: string; playerUrl: string; expiresAt: string } | null; message?: string }>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/private-classroom/${encodeURIComponent(roomId)}/media/viewer-token`, { method: "POST", body: "{}" });
    },
    async emergencyStopPrivateClassroomMedia(sessionId: string, roomId: string, reason: string) {
      return request<{ ok: true; status: "stopped" }>(`/v1/academic/sessions/${encodeURIComponent(sessionId)}/private-classroom/${encodeURIComponent(roomId)}/media/emergency-stop`, { method: "POST", body: JSON.stringify({ reason, confirmed: true }) });
    },
    async adminSetLearnSchoolStatus(id: string, status: SchoolStatus) {
      return request<{ ok: true; status: SchoolStatus }>(`/v1/admin/learn-schools/${encodeURIComponent(id)}/status`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
    },
  };
}

export interface AcademicAccountRole {id:string;schoolId:string;accountId:string;role:"student"|"teacher";admissionId:string|null;classId:string|null;status:"invited"|"accepted"|"verified"|"revoked";revision:number;eligible:boolean}
export interface AcademicPersonalSession {id:string;schoolId:string;classId:string;stage:string;sessionRef:string;kind:string;startsAt:string;endsAt:string;role:"student"|"teacher";attendance:"online"|"onsite"|null}

export type AttendanceResult="present"|"late"|"absent"|"excused";
export type AttendanceMode="onsite"|"online"|null;
export type AttendanceCorrectionReason="entry_error"|"verified_late_arrival"|"verified_mode_change"|"approved_excuse";
export interface AcademicAttendanceRow {id:string|null;admissionId:string;learnerRef:string;plannedMode:AttendanceMode;result:AttendanceResult|null;actualMode:AttendanceMode;pendingResult:AttendanceResult|null;pendingMode:AttendanceMode;reason:AttendanceCorrectionReason|null;revision:number}
export interface AcademicAttendanceView{ready:boolean;teacher:boolean;reviewer:boolean;started?:boolean;rows:AcademicAttendanceRow[]}
export interface AcademicPersonalAttendance {sessionId:string;sessionRef:string;startsAt:string;result:AttendanceResult;actualMode:AttendanceMode;plannedMode:AttendanceMode}
