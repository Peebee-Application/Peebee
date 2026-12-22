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
  return {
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
  };
}
