import type { CircleShortResponse,CircleShortIntent,CircleSmsTemplate,CircleChannelConfig } from "./clarion-circle-short-menu.js";
import type { CircleFineView,CircleFineReceipt,CircleFineRuleInput } from "./clarion-circle-fines.js";
import type { CircleOfflineIntent,CircleOfflineBootstrap,CircleOfflineReceipt,CircleOfflineFeature,CircleOfflineFlags,CircleEnrollmentRules } from "./clarion-circle-offline.js";
import type { CircleCashConfig,CircleCashRecordInput,CircleCashCorrectionInput,CircleCashEntry,CircleCashStatement,CircleCashSnapshot,CircleCashReceipt } from "./clarion-circle-cash.js";
import type { CircleFinanceCycle,CircleFinanceDetail,CircleFinanceCollection,CircleFinanceCollectionInput,CircleFinanceLoan,CircleElectionOffice,CircleElectionView } from "./clarion-circle-finance.js";
import type {
  CircleMeetingJoinMode,
  CircleMemberRole,
  ClarionCircleInAppReminderView,
  ClarionCircleMeetingAgendaCommentView,
  ClarionCircleMeetingAgendaItem,
  ClarionCircleMeetingDecision,
  ClarionCircleMeetingDetail,
  ClarionCircleMeetingFollowUp,
  ClarionCircleMeetingJoinResponse,
  ClarionCircleMeetingMediaCredentials,
  ClarionCircleMeetingMessageView,
  ClarionCircleMeetingMinutesView,
  ClarionCircleMeetingSummary,
  ClarionCircleMeetingsConfig,
  ClarionCircleMeetingsReadiness,
  ClarionCircleMemberView,
  ClarionCircleView,
} from "./clarion-circle-meetings.js";

type Req = <T>(path: string, init?: RequestInit) => Promise<T>;

export function clarionCirclesMethods(request: Req) {
  const cash=(id:string)=>"/v1/clarion/circles/"+encodeURIComponent(id)+"/cash";
  const finance=(id:string,cycle?:string)=>"/v1/clarion/circles/"+encodeURIComponent(id)+"/finance"+(cycle?"/"+encodeURIComponent(cycle):"");
  const shortMenu=(id:string,cycle:string)=>finance(id,cycle)+"/short-menu";
  const fines=(id:string,cycle:string)=>finance(id,cycle)+"/fines";
  const offline=(id:string)=>"/v1/clarion/circles/"+encodeURIComponent(id)+"/offline";
  const elections=(id:string,election?:string)=>"/v1/clarion/circles/"+encodeURIComponent(id)+"/elections"+(election?"/"+encodeURIComponent(election):"");
  const post=<T>(path:string,body:unknown={})=>request<T>(path,{method:"POST",body:JSON.stringify(body)});
  return {
    circleChannelStatus(id:string,cycle:string){return request<{shortMenuEnabled:boolean;smsPreviewEnabled:boolean;ussdTransportReady:false;smsDeliveryVerified:false}>(shortMenu(id,cycle)+"/status");},
    circleShortStart(id:string,cycle:string,requestKey:string){return post<CircleShortResponse>(shortMenu(id,cycle),{requestKey});},
    circleShortStep(id:string,cycle:string,session:string,sequence:number,choice:string){return post<CircleShortResponse>(shortMenu(id,cycle)+"/"+encodeURIComponent(session)+"/step",{sequence,choice});},
    circleShortIntent(id:string,cycle:string,intent:string){return request<CircleShortIntent>(shortMenu(id,cycle)+"/intents/"+encodeURIComponent(intent));},
    circleSmsPreview(id:string,cycle:string,template:CircleSmsTemplate){return post<{template:CircleSmsTemplate;text:string;sent:false;delivery:"preview_only"}>(finance(id,cycle)+"/sms-preview",{template});},
    adminCircleChannelConfig(){return request<CircleChannelConfig>("/v1/admin/clarion/circle-finance/channels");},
    adminCircleChannelToggle(feature:"short_menu"|"sms_preview",enabled:boolean,ttlSeconds?:number){return request<CircleChannelConfig>("/v1/admin/clarion/circle-finance/channels",{method:"PUT",body:JSON.stringify({feature,enabled,...(ttlSeconds===undefined?{}:{ttlSeconds})})});},
    circleFines(id:string,cycle:string){return request<CircleFineView>(fines(id,cycle));},
    circleFinePropose(id:string,cycle:string,input:{memberId:string;ruleId:string;caseReference:string;evidence:string;requestKey:string}){return post(fines(id,cycle),input);},
    circleFineVote(id:string,cycle:string,fine:string,decision:"approve"|"reject"|"uphold"|"waive"|"refund"|"deny"){return post(fines(id,cycle)+"/"+encodeURIComponent(fine)+"/vote",{decision});},
    circleFineDispute(id:string,cycle:string,fine:string,note:string){return post(fines(id,cycle)+"/"+encodeURIComponent(fine)+"/dispute",{note});},
    circleFinePay(id:string,cycle:string,fine:string,input:{method:"wallet"|"mobile_money";requestKey:string;msisdn?:string}){return post<CircleFineReceipt>(fines(id,cycle)+"/"+encodeURIComponent(fine)+"/pay",input);},
    circleFineCheck(id:string,cycle:string,payment:string,officer=false){return post<CircleFineReceipt>(fines(id,cycle)+"/payments/"+encodeURIComponent(payment)+(officer?"/reconcile":"/check"));},
    circleFineRefund(id:string,cycle:string,fine:string){return post(fines(id,cycle)+"/"+encodeURIComponent(fine)+"/refund");},
    circleOfflineBootstrap(id:string){return request<CircleOfflineBootstrap>(offline(id));},
    circleOfflineSync(id:string,input:CircleOfflineIntent){return post<CircleOfflineReceipt>(offline(id)+"/sync",input);},
    circleOfflineReviewEnrollment(id:string,prospect:string,input:{decision:"invite"|"reject";identityReviewed:boolean;note:string}){return post(offline(id)+"/enrollments/"+encodeURIComponent(prospect)+"/review",input);},
    adminCircleOfflineConfig(){return request<{schemaReady:boolean;environment:"sandbox"|"live";flags:CircleOfflineFlags}>("/v1/admin/clarion/circle-finance/offline");},
    adminCircleOfflineToggle(feature:CircleOfflineFeature,enabled:boolean){return request("/v1/admin/clarion/circle-finance/offline",{method:"PUT",body:JSON.stringify({feature,enabled})});},
    circleElections(id:string){return request<CircleElectionView>(elections(id));},
    circleElectionCreate(id:string,office:CircleElectionOffice){return post<{id:string}>(elections(id),{office});},
    circleElectionNominate(id:string,election:string,statement:string){return post(elections(id,election)+"/nominate",{statement});},
    circleElectionStart(id:string,election:string){return post(elections(id,election)+"/start");},
    circleElectionVote(id:string,election:string,candidateId:string|null){return post(elections(id,election)+"/vote",{candidateId});},
    circleElectionFinish(id:string,election:string){return post(elections(id,election)+"/finish");},
    circleElectionCancel(id:string,election:string){return post(elections(id,election)+"/cancel");},
    circleCashFormerList(){return request<{circles:{id:string;name:string;membership_status:string}[]}>("/v1/clarion/circle-cash/former");},
    circleCashStatement(id:string){return request<CircleCashStatement>(cash(id)+"/statement");},
    circleCashRecord(id:string,input:CircleCashRecordInput){return post<CircleCashReceipt>(cash(id)+"/records",input);},
    circleCashCorrection(id:string,input:CircleCashCorrectionInput){return post<CircleCashReceipt>(cash(id)+"/corrections",input);},
    circleCashReviewQueue(id:string){return request<{entries:CircleCashEntry[]}>(cash(id)+"/review-queue");},
    circleCashReview(id:string,entry:string,input:{decision:"confirmed"|"rejected";note:string}){return post<CircleCashReceipt>(cash(id)+"/entries/"+encodeURIComponent(entry)+"/review",input);},
    circleCashSnapshots(id:string){return request<{snapshots:CircleCashSnapshot[]}>(cash(id)+"/reconciliation");},
    circleCashSnapshot(id:string,input:{period:string;countedCashUgx:number;note:string}){return post<{snapshot:CircleCashSnapshot}>(cash(id)+"/reconciliation",input);},
    adminCircleCashConfig(){return request<{config:CircleCashConfig;schemaReady:boolean;environment:"live"|"sandbox";liveEnabled:boolean;legacyUnscopedCount:number}>("/v1/admin/clarion/circle-cash/config");},
    adminSaveCircleCashConfig(config:CircleCashConfig){return request<{config:CircleCashConfig}>("/v1/admin/clarion/circle-cash/config",{method:"PUT",body:JSON.stringify(config)});},
    circleFormerFinanceList(){return request<{circles:{id:string;name:string;membership_status:string}[]}>("/v1/clarion/circle-finance/former");},
    circleFinanceList(id:string){return request<{cycles:CircleFinanceCycle[];role:"admin"|"member";former:boolean;loanPolicyAvailable?:boolean;installmentPolicyAvailable?:boolean;finePolicyAvailable?:boolean}>(finance(id));},
    circleFinanceCreate(id:string,input:{name:string;sharePrice:number;maxLoanMultiple:number;reserveAmount:number;interestBps?:number;loanTermDays?:number;loanApprovalCount?:number;requireLeadership?:boolean;maxInstallments?:number;fineRules?:CircleFineRuleInput[]}){return post<CircleFinanceCycle>(finance(id),input);},
    circleFinanceCancelProposal(id:string,cycle:string){return post(finance(id,cycle)+"/cancel-proposal");},
    circleFinanceVoteOpen(id:string,cycle:string){return post(finance(id,cycle)+"/open/vote");},
    circleFinanceOpen(id:string,cycle:string){return post(finance(id,cycle)+"/open");},
    circleFinanceWithdrawLoan(id:string,cycle:string,loan:string){return post<CircleFinanceLoan>(finance(id,cycle)+"/loans/"+encodeURIComponent(loan)+"/withdraw");},
    circleFinanceAccept(id:string,cycle:string){return post<{accepted:boolean}>(finance(id,cycle)+"/accept");},
    circleFinanceDetail(id:string,cycle:string){return request<CircleFinanceDetail>(finance(id,cycle));},
    circleFinanceCollect(id:string,cycle:string,input:CircleFinanceCollectionInput){return post<CircleFinanceCollection>(finance(id,cycle)+"/collections",input);},
    circleFinanceReconcileCollection(id:string,cycle:string,collection:string){return post<CircleFinanceCollection>(finance(id,cycle)+"/collections/"+encodeURIComponent(collection)+"/reconcile");},
    circleFinanceCheck(id:string,cycle:string,collection:string){return post<CircleFinanceCollection>(finance(id,cycle)+"/collections/"+encodeURIComponent(collection)+"/check");},
    circleFinanceLoan(id:string,cycle:string,input:{amount:number;reason:string;requestKey:string;installmentCount?:number}){return post<CircleFinanceLoan>(finance(id,cycle)+"/loans",input);},
    circleFinanceVote(id:string,cycle:string,loan:string,decision:"approve"|"decline"){return post<CircleFinanceLoan>(finance(id,cycle)+"/loans/"+encodeURIComponent(loan)+"/vote",{decision});},
    circleFinanceRelease(id:string,cycle:string,loan:string){return post<CircleFinanceLoan>(finance(id,cycle)+"/loans/"+encodeURIComponent(loan)+"/release");},
    circleFinanceVoteClose(id:string,cycle:string){return post(finance(id,cycle)+"/close/vote");},
    circleFinanceClose(id:string,cycle:string){return post(finance(id,cycle)+"/close");},
    circleFinancePayout(id:string,cycle:string,member:string){return post(finance(id,cycle)+"/payouts/"+encodeURIComponent(member)+"/release");},
    circleFinanceReconcile(id:string,cycle:string,input:{period:string;note:string}){return post(finance(id,cycle)+"/reconciliation",input);},
    circleFinanceCorrection(id:string,cycle:string,input:{referenceId:string;note:string}){return post(finance(id,cycle)+"/corrections",input);},
    circleFinanceProposeAdjustment(id:string,cycle:string,correction:string,reason:string){return post(finance(id,cycle)+"/corrections/"+encodeURIComponent(correction)+"/adjustment",{reason});},
    circleFinanceCancelAdjustment(id:string,cycle:string,adjustment:string){return post(finance(id,cycle)+"/adjustments/"+encodeURIComponent(adjustment)+"/cancel");},
    circleFinanceVoteAdjustment(id:string,cycle:string,adjustment:string){return post(finance(id,cycle)+"/adjustments/"+encodeURIComponent(adjustment)+"/vote");},
    circleFinanceReleaseAdjustment(id:string,cycle:string,adjustment:string){return post(finance(id,cycle)+"/adjustments/"+encodeURIComponent(adjustment)+"/release");},
    circleFinanceResolve(id:string,cycle:string,correction:string,note:string){return post(finance(id,cycle)+"/corrections/"+encodeURIComponent(correction)+"/resolve",{note});},
    circleInvitationInbox(){return request<{enabled:boolean;invitations:{id:string;circle_id:string;circle_name:string;role:"member"|"admin";inviter_name:string;created_at:string;enrollmentRules?:CircleEnrollmentRules|null}[]}>("/v1/clarion/circle-invitations");},
    circleInvitationRespond(id:string,accept:boolean,rulesAccepted?:boolean){return post<{status:string;circleId?:string}>("/v1/clarion/circle-invitations/"+encodeURIComponent(id)+"/respond",{accept,...(rulesAccepted!==undefined?{rulesAccepted}:{})});},
    circleInvitations(id:string){return request<{officer:boolean;invitations:{id:string;role:"member"|"admin";status:string;target_name:string;approvals:number}[]}>("/v1/clarion/circles/"+encodeURIComponent(id)+"/private-invitations");},
    circleInvite(id:string,input:{accountCode?:string;recipientId?:string;role:"member"|"admin"}){return post("/v1/clarion/circles/"+encodeURIComponent(id)+"/private-invitations",input);},
    circleInviteApprove(id:string,invitation:string){return post("/v1/clarion/circles/"+encodeURIComponent(id)+"/private-invitations/"+encodeURIComponent(invitation)+"/approve");},
    circleInviteRevoke(id:string,invitation:string){return post("/v1/clarion/circles/"+encodeURIComponent(id)+"/private-invitations/"+encodeURIComponent(invitation)+"/revoke");},
    adminCircleInvitesConfig(enabled:boolean){return request<{enabled:boolean}>("/v1/admin/clarion/circle-finance/invites",{method:"PUT",body:JSON.stringify({enabled})});},
    adminCircleFinanceConfig(){return request<{enabled:boolean;liveEnabled:boolean;invitesEnabled:boolean;environment:"sandbox"|"live";schemaReady:boolean;governanceSchemaReady:boolean;electionsEnabled:boolean;loanPolicyEnabled:boolean;installmentSchemaReady:boolean;installmentsEnabled:boolean;portfolioEnabled:boolean;fineSchemaReady:boolean;finesEnabled:boolean}>("/v1/admin/clarion/circle-finance/config");},
    adminCircleGovernanceConfig(feature:"elections"|"loan_policy"|"installments"|"portfolio"|"fines",enabled:boolean){return request<{feature:string;enabled:boolean}>("/v1/admin/clarion/circle-finance/governance",{method:"PUT",body:JSON.stringify({feature,enabled})});},
    adminSaveCircleFinanceConfig(enabled:boolean){return request<{enabled:boolean}>("/v1/admin/clarion/circle-finance/config",{method:"PUT",body:JSON.stringify({enabled})});},
    // ── Member & Host Circle Meetings ─────────────────────────────────────
    clarionCirclesList() {
      return request<{
        circles: ClarionCircleView[];
        reminders: ClarionCircleInAppReminderView[];
        serverNow: string;
        liveMeetingsEnabled: boolean;
        audioReady: boolean;
      }>("/v1/clarion/circles");
    },
    clarionCircleCreate(input: {
      name: string;
      description?: string | null;
      meetingCadence?: string | null;
      timezone?: string | null;
    }) {
      return request<{ circle: ClarionCircleView }>("/v1/clarion/circles", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    clarionCircleMembers(circleId: string) {
      return request<{ members: ClarionCircleMemberView[] }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/members`,
      );
    },
    clarionCircleAddMember(circleId: string, input: { userId: string; role?: CircleMemberRole }) {
      return request<{ member: ClarionCircleMemberView }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/members`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },
    clarionCircleLeave(circleId:string){return post<{ok:boolean}>("/v1/clarion/circles/"+encodeURIComponent(circleId)+"/leave");},
    clarionCircleRemoveMember(circleId: string, userId: string) {
      return request<{ ok: true }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/members/${encodeURIComponent(userId)}`,
        { method: "DELETE" },
      );
    },
    clarionCircleMeetings(circleId: string) {
      return request<{ meetings: ClarionCircleMeetingSummary[]; serverNow: string }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings`,
      );
    },
    clarionCircleScheduleMeeting(
      circleId: string,
      input: {
        title: string;
        scheduledStartAt: string;
        scheduledEndAt?: string | null;
        timezone?: string | null;
        autoStart?: boolean;
        designatedHostUserId?: string | null;
        agenda?: ClarionCircleMeetingAgendaItem[];
      },
    ) {
      return request<{ meeting: ClarionCircleMeetingDetail }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },
    clarionCircleMeetingDetail(circleId: string, meetingId: string) {
      return request<{ meeting: ClarionCircleMeetingDetail }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings/${encodeURIComponent(meetingId)}`,
      );
    },
    clarionCircleUpdateMeeting(
      circleId: string,
      meetingId: string,
      input: {
        title?: string;
        scheduledStartAt?: string;
        scheduledEndAt?: string | null;
        timezone?: string;
        autoStart?: boolean;
        designatedHostUserId?: string;
        agenda?: ClarionCircleMeetingAgendaItem[];
      },
    ) {
      return request<{ meeting: ClarionCircleMeetingDetail }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings/${encodeURIComponent(meetingId)}`,
        { method: "PATCH", body: JSON.stringify(input) },
      );
    },
    clarionCircleCancelMeeting(circleId: string, meetingId: string) {
      return request<{ meeting: ClarionCircleMeetingDetail }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings/${encodeURIComponent(meetingId)}/cancel`,
        { method: "POST" },
      );
    },
    clarionCircleStartMeeting(circleId: string, meetingId: string) {
      return request<{ meeting: ClarionCircleMeetingDetail }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings/${encodeURIComponent(meetingId)}/start`,
        { method: "POST" },
      );
    },
    clarionCircleEndMeeting(circleId: string, meetingId: string) {
      return request<{ meeting: ClarionCircleMeetingDetail }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings/${encodeURIComponent(meetingId)}/end`,
        { method: "POST" },
      );
    },
    clarionCircleJoinMeeting(circleId: string, meetingId: string, mode: CircleMeetingJoinMode) {
      return request<ClarionCircleMeetingJoinResponse>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings/${encodeURIComponent(meetingId)}/join`,
        { method: "POST", body: JSON.stringify({ mode }) },
      );
    },
    clarionCircleRefreshMeetingToken(circleId: string, meetingId: string) {
      return request<{
        media: ClarionCircleMeetingMediaCredentials | null;
        audioReady: boolean;
        audioUnavailableReason: string | null;
        canHost: boolean;
        serverNow: string;
      }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings/${encodeURIComponent(meetingId)}/token`,
        { method: "POST" },
      );
    },
    clarionCircleHeartbeatMeeting(
      circleId: string,
      meetingId: string,
      input: {
        isMuted?: boolean;
        isSpeaking?: boolean;
        joinMode?: CircleMeetingJoinMode;
        jitsiParticipantId?: string | null;
      },
    ) {
      return request<{ meeting: ClarionCircleMeetingDetail }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings/${encodeURIComponent(meetingId)}/heartbeat`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },
    clarionCircleLeaveMeeting(circleId: string, meetingId: string) {
      return request<{ ok: true }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings/${encodeURIComponent(meetingId)}/leave`,
        { method: "POST" },
      );
    },
    clarionCircleMuteParticipant(circleId: string, meetingId: string, targetUserId: string) {
      return request<{ meeting: ClarionCircleMeetingDetail }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings/${encodeURIComponent(meetingId)}/participants/${encodeURIComponent(targetUserId)}/mute`,
        { method: "POST" },
      );
    },
    clarionCircleGrantHost(circleId: string, meetingId: string, targetUserId: string) {
      return request<{ meeting: ClarionCircleMeetingDetail }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings/${encodeURIComponent(meetingId)}/hosts/${encodeURIComponent(targetUserId)}`,
        { method: "POST" },
      );
    },
    clarionCircleRevokeHost(circleId: string, meetingId: string, targetUserId: string) {
      return request<{ meeting: ClarionCircleMeetingDetail }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings/${encodeURIComponent(meetingId)}/hosts/${encodeURIComponent(targetUserId)}`,
        { method: "DELETE" },
      );
    },
    clarionCircleUpdateAgenda(
      circleId: string,
      meetingId: string,
      agenda: Array<{ id?: string; text: string; done?: boolean }>,
    ) {
      return request<{ meeting: ClarionCircleMeetingDetail }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings/${encodeURIComponent(meetingId)}/agenda`,
        { method: "PATCH", body: JSON.stringify({ agenda }) },
      );
    },
    clarionCirclePostAgendaComment(
      circleId: string,
      meetingId: string,
      agendaItemId: string,
      body: string,
    ) {
      return request<{ comment: ClarionCircleMeetingAgendaCommentView }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings/${encodeURIComponent(meetingId)}/agenda/${encodeURIComponent(agendaItemId)}/comments`,
        { method: "POST", body: JSON.stringify({ body }) },
      );
    },
    clarionCirclePostMessage(circleId: string, meetingId: string, body: string) {
      return request<{ message: ClarionCircleMeetingMessageView }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings/${encodeURIComponent(meetingId)}/messages`,
        { method: "POST", body: JSON.stringify({ body }) },
      );
    },
    clarionCircleSaveMinutes(
      circleId: string,
      meetingId: string,
      input: {
        summary: string;
        keyTakeaways?: string[];
        decisions?: Array<string | ClarionCircleMeetingDecision>;
        followUps?: ClarionCircleMeetingFollowUp[];
        publish?: boolean;
      },
    ) {
      return request<{ minutes: ClarionCircleMeetingMinutesView }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/meetings/${encodeURIComponent(meetingId)}/minutes`,
        { method: "PUT", body: JSON.stringify(input) },
      );
    },

    // ── Peebee Admin: Clarion → Circles Meetings ──────────────────────────
    adminClarionCircleMeetingsConfig() {
      return request<{
        config: ClarionCircleMeetingsConfig;
        readiness: ClarionCircleMeetingsReadiness;
        schemaReady: boolean;
        stats: {
          circles: number;
          scheduledMeetings: number;
          activeMeetings: number;
          remindersDispatched: number;
          remindersFailed: number;
        };
      }>("/v1/admin/clarion/circle-meetings/config");
    },
    adminSaveClarionCircleMeetingsConfig(patch: Partial<ClarionCircleMeetingsConfig> & { jitsiPrivateKey?: string | null }) {
      return request<{
        config: ClarionCircleMeetingsConfig;
        readiness: ClarionCircleMeetingsReadiness;
      }>("/v1/admin/clarion/circle-meetings/config", {
        method: "PUT",
        body: JSON.stringify(patch),
      });
    },

    // ── Clarion Circles: Optional SACCO Features & Live-Mode Unlock ───────
    adminSaveCircleFinanceLiveConfig(liveEnabled: boolean) {
      return request<{ liveEnabled: boolean }>("/v1/admin/clarion/circle-finance/live-config", {
        method: "PUT",
        body: JSON.stringify({ liveEnabled }),
      });
    },
    adminSaveCircleCashLiveConfig(liveEnabled: boolean) {
      return request<{ liveEnabled: boolean }>("/v1/admin/clarion/circle-cash/live-config", {
        method: "PUT",
        body: JSON.stringify({ liveEnabled }),
      });
    },
    adminCircleOptionalConfig() {
      return request<{
        schemaReady: boolean;
        environment: "sandbox" | "live";
        liveFinanceEnabled: boolean;
        smsProvider: string;
        smsCredentialsPresent: boolean;
        ussdSecretPresent: boolean;
        flags: {
          repayment_reminders: boolean;
          default_tracking: boolean;
          social_fund: boolean;
          geo_enrollment: boolean;
          offline_loan_approval: boolean;
          live_sms: boolean;
          live_ussd: boolean;
        };
      }>("/v1/admin/clarion/circle-finance/optional");
    },
    adminCircleOptionalToggle(
      feature:
        | "repayment_reminders"
        | "default_tracking"
        | "social_fund"
        | "geo_enrollment"
        | "offline_loan_approval"
        | "live_sms"
        | "live_ussd",
      enabled: boolean,
    ) {
      return request<{ feature: string; enabled: boolean }>("/v1/admin/clarion/circle-finance/optional", {
        method: "PUT",
        body: JSON.stringify({ feature, enabled }),
      });
    },
    circleRepaymentReminderPrefs(circleId: string) {
      return request<{
        available: boolean;
        enabled: boolean;
        leadDays: number;
        recent: Array<{ id: string; loan_id: string; window_kind: string; channel: string; status: string; created_at: string }>;
      }>(`/v1/clarion/circles/${encodeURIComponent(circleId)}/repayment-reminders/preferences`);
    },
    circleSaveRepaymentReminderPrefs(circleId: string, enabled: boolean, leadDays: number) {
      return request<{ ok: true; enabled: boolean; leadDays: number }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/repayment-reminders/preferences`,
        { method: "PUT", body: JSON.stringify({ enabled, leadDays }) },
      );
    },
    circleSocialFund(circleId: string) {
      return request<{
        available: boolean;
        balanceUgx: number;
        isOfficer: boolean;
        entries: Array<{
          id: string;
          user_id: string;
          kind: "contribution" | "grant";
          amount_ugx: number;
          method: "wallet" | "external_cash";
          status: string;
          reference_note: string;
          approve_votes: number;
          reject_votes: number;
          created_at: string;
        }>;
      }>(`/v1/clarion/circles/${encodeURIComponent(circleId)}/social-fund`);
    },
    circleSocialFundContribute(
      circleId: string,
      input: { amountUgx: number; method: "wallet" | "external_cash"; requestKey: string; referenceNote: string },
    ) {
      return request<{ id: string; status: string; replay: boolean }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/social-fund/contribute`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },
    circleSocialFundGrant(
      circleId: string,
      input: { beneficiaryUserId: string; amountUgx: number; method: "wallet" | "external_cash"; requestKey: string; referenceNote: string },
    ) {
      return request<{ id: string; status: string; approveVotes: number }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/social-fund/grants`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },
    circleSocialFundVote(circleId: string, entryId: string, decision: "approve" | "reject") {
      return request<{ id: string; status: string }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/social-fund/entries/${encodeURIComponent(entryId)}/vote`,
        { method: "POST", body: JSON.stringify({ decision }) },
      );
    },
    circleGeoProfile(circleId: string) {
      return request<{
        available: boolean;
        profile: {
          district: string;
          subcounty: string | null;
          parish: string | null;
          village_note: string | null;
          field_agent_name: string | null;
          field_agent_code: string | null;
        } | null;
      }>(`/v1/clarion/circles/${encodeURIComponent(circleId)}/geo-profile`);
    },
    circleSaveGeoProfile(
      circleId: string,
      input: {
        district: string;
        subcounty?: string | null;
        parish?: string | null;
        villageNote?: string | null;
        fieldAgentName?: string | null;
        fieldAgentCode?: string | null;
      },
    ) {
      return request<{ ok: true }>(`/v1/clarion/circles/${encodeURIComponent(circleId)}/geo-profile`, {
        method: "PUT",
        body: JSON.stringify(input),
      });
    },
    circleFieldEnrollments(circleId: string) {
      return request<{
        available: boolean;
        enrollments: Array<{
          id: string;
          district: string;
          subcounty: string | null;
          parish: string | null;
          status: string;
          target_name: string;
          submitted_by_me: number;
          created_at: string;
        }>;
      }>(`/v1/clarion/circles/${encodeURIComponent(circleId)}/field-enrollments`);
    },
    circleCreateFieldEnrollment(
      circleId: string,
      input: {
        accountCode: string;
        district: string;
        subcounty?: string | null;
        parish?: string | null;
        villageNote?: string | null;
        fieldAgentCode?: string | null;
      },
    ) {
      return request<{ id: string; status: string }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/field-enrollments`,
        { method: "POST", body: JSON.stringify(input) },
      );
    },
    circleReviewFieldEnrollment(circleId: string, id: string, decision: "invite" | "reject", note: string) {
      return request<{ id: string; status: string }>(
        `/v1/clarion/circles/${encodeURIComponent(circleId)}/field-enrollments/${encodeURIComponent(id)}/review`,
        { method: "POST", body: JSON.stringify({ decision, note }) },
      );
    },
  };
}
