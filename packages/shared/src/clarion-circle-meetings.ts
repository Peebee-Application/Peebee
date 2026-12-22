/**
 * Shared types, Admin-controlled policy defaults, and sanitizers for live
 * Peebee Clarion Circle meetings (private SACCO-style group audio meetings).
 */

export type CircleMemberRole = "admin" | "member";
export type CircleMemberStatus = "active" | "removed" | "left";

export type CircleMeetingStatus = "scheduled" | "active" | "concluded" | "cancelled";
export type CircleMeetingJoinMode = "participate" | "listen";
export type CircleMeetingParticipantStatus = "connected" | "reconnecting" | "left";

export type CircleMeetingReminderChannel = "push" | "in_app";
export type CircleMeetingReminderStatus =
  | "pending"
  | "queued"
  | "dispatched"
  | "failed"
  | "skipped"
  | "cancelled";

export interface CircleMeetingReminderChannelsConfig {
  push: boolean;
  inApp: boolean;
}

export interface ClarionCircleMeetingsConfig {
  /** Master switch for live Clarion Circle meetings. Defaults OFF until configured and enabled by Admin. */
  enabled: boolean;
  /** Whether automated pre-meeting reminders are enabled platform-wide. */
  remindersEnabled: boolean;
  /** Minutes before scheduled start to dispatch system reminders (sorted descending, e.g. [15, 10, 5]). */
  reminderOffsetsMinutes: number[];
  /** Delivery channels governed centrally by Peebee Admin. */
  reminderChannels: CircleMeetingReminderChannelsConfig;
  /** Allow Circle admins to enable auto-start at scheduled time. */
  autoStartAllowed: boolean;
  /** Scheduled meetings with auto-start disabled expire after this many minutes past scheduled start. */
  noShowExpiryMinutes: number;
  /** Hard safety ceiling on active meeting duration before automatic conclusion. */
  maxDurationMinutes: number;
  /** Lifetime of signed short-lived room credentials in minutes. */
  tokenTtlMinutes: number;
  /** Seconds without heartbeat before a connected participant transitions to reconnecting/left. */
  presenceTimeoutSeconds: number;
  /** Dedicated Circles JaaS configuration. Never inherits Learn credentials. */
  jitsiDomain: string;
  jitsiAppId: string;
  jitsiKeyId: string;
  jitsiRoomPrefix: string;
}

export const DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG: ClarionCircleMeetingsConfig = {
  enabled: false,
  remindersEnabled: true,
  reminderOffsetsMinutes: [15, 10, 5],
  reminderChannels: {
    push: true,
    inApp: true,
  },
  autoStartAllowed: true,
  noShowExpiryMinutes: 45,
  maxDurationMinutes: 180,
  tokenTtlMinutes: 15,
  presenceTimeoutSeconds: 45,
  jitsiDomain: "",
  jitsiAppId: "",
  jitsiKeyId: "",
  jitsiRoomPrefix: "peebee-circle",
};

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function sanitizeOffsets(value: unknown, fallback: number[]): number[] {
  if (!Array.isArray(value)) return [...fallback];
  const unique = new Set<number>();
  for (const item of value) {
    const n = Math.round(Number(item));
    if (Number.isFinite(n) && n >= 1 && n <= 1440) unique.add(n);
  }
  const sorted = Array.from(unique).sort((a, b) => b - a).slice(0, 6);
  return sorted.length > 0 ? sorted : [...fallback];
}

function cleanString(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== "string") return fallback;
  return value.trim().slice(0, maxLen);
}

export function sanitizeClarionCircleMeetingsConfig(raw: unknown): ClarionCircleMeetingsConfig {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const channels =
    src.reminderChannels && typeof src.reminderChannels === "object"
      ? (src.reminderChannels as Record<string, unknown>)
      : {};
  const prefixRaw = cleanString(
    src.jitsiRoomPrefix,
    DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG.jitsiRoomPrefix,
    40,
  ).replace(/[^a-zA-Z0-9_-]/g, "");

  return {
    enabled: typeof src.enabled === "boolean" ? src.enabled : DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG.enabled,
    remindersEnabled:
      typeof src.remindersEnabled === "boolean"
        ? src.remindersEnabled
        : DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG.remindersEnabled,
    reminderOffsetsMinutes: sanitizeOffsets(
      src.reminderOffsetsMinutes,
      DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG.reminderOffsetsMinutes,
    ),
    reminderChannels: {
      push:
        typeof channels.push === "boolean"
          ? channels.push
          : DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG.reminderChannels.push,
      inApp:
        typeof channels.inApp === "boolean"
          ? channels.inApp
          : DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG.reminderChannels.inApp,
    },
    autoStartAllowed:
      typeof src.autoStartAllowed === "boolean"
        ? src.autoStartAllowed
        : DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG.autoStartAllowed,
    noShowExpiryMinutes: clampInt(
      src.noShowExpiryMinutes,
      DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG.noShowExpiryMinutes,
      5,
      240,
    ),
    maxDurationMinutes: clampInt(
      src.maxDurationMinutes,
      DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG.maxDurationMinutes,
      15,
      480,
    ),
    tokenTtlMinutes: clampInt(
      src.tokenTtlMinutes,
      DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG.tokenTtlMinutes,
      5,
      60,
    ),
    presenceTimeoutSeconds: clampInt(
      src.presenceTimeoutSeconds,
      DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG.presenceTimeoutSeconds,
      15,
      300,
    ),
    jitsiDomain: cleanString(src.jitsiDomain, DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG.jitsiDomain, 120),
    jitsiAppId: cleanString(src.jitsiAppId, DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG.jitsiAppId, 160),
    jitsiKeyId: cleanString(src.jitsiKeyId, DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG.jitsiKeyId, 160),
    jitsiRoomPrefix: prefixRaw || DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG.jitsiRoomPrefix,
  };
}

/** Safe, value-free validation messages shared by the Admin form and signing service. */
export function clarionJaasIdentityIssue(config: Pick<ClarionCircleMeetingsConfig, "jitsiDomain" | "jitsiAppId" | "jitsiKeyId">): {
  field: "jitsiDomain" | "jitsiAppId" | "jitsiKeyId"; message: string;
} | null {
  const domain = config.jitsiDomain.trim(), appId = config.jitsiAppId.trim(), keyId = config.jitsiKeyId.trim();
  if (!domain) return { field: "jitsiDomain", message: "Enter the Circles JaaS Domain, for example 8x8.vc. The placeholder is not a saved value." };
  if (!/^(?=.{1,120}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$/.test(domain)) return { field: "jitsiDomain", message: "Enter a JaaS hostname such as 8x8.vc, without https:// or a path." };
  if (!appId) return { field: "jitsiAppId", message: "Enter the dedicated Circles JaaS App ID." };
  if (!/^[a-zA-Z0-9_-]+$/.test(appId)) return { field: "jitsiAppId", message: "The Circles JaaS App ID contains unsupported characters." };
  if (!keyId) return { field: "jitsiKeyId", message: "Enter the Circles JaaS Key ID shown next to its public key in the 8x8 console." };
  if (!/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)?$/.test(keyId)) return { field: "jitsiKeyId", message: "Enter a bare JaaS Key ID or the full App ID/Key ID, without spaces." };
  if (keyId.includes("/") && !keyId.startsWith(`${appId}/`)) return { field: "jitsiKeyId", message: "The full Circles Key ID must start with the Circles App ID followed by /. Check that both IDs belong to the same JaaS app." };
  return null;
}

export interface ClarionCircleMeetingsReadiness {
  provider: "jitsi_jaas";
  domain: string;
  hasAppId: boolean;
  hasKeyId: boolean;
  hasPrivateKey: boolean;
  privateKeyValid: boolean;
  privateKeySource: "admin" | "worker" | "none";
  credentialsConfigured: boolean;
  /** Local parsing does not verify the key registration at 8x8. */
  providerConnectivity: "unverified";
  /** Backward-compatible local signing readiness; not proof of provider connectivity. */
  audioReady: boolean;
  /** VAPID configuration presence only; push delivery is not verified. */
  pushReady: boolean;
  missing: string[];
}

export interface ClarionCircleMemberView {
  userId: string;
  displayName: string;
  role: CircleMemberRole;
  status: CircleMemberStatus;
  joinedAt: string;
  /** Never includes phone numbers — public/circle profiles keep phone private. */
}

export interface ClarionCircleView {
  id: string;
  name: string;
  description: string | null;
  meetingCadence: string | null;
  timezone: string;
  myRole: CircleMemberRole;
  memberCount: number;
  createdAt: string;
  nextMeeting: ClarionCircleMeetingSummary | null;
}

export interface ClarionCircleMeetingSummary {
  id: string;
  circleId: string;
  title: string;
  scheduledStartAt: string;
  scheduledEndAt: string | null;
  timezone: string;
  autoStart: boolean;
  status: CircleMeetingStatus;
  designatedHostUserId: string | null;
  designatedHostName: string | null;
  activeHostUserId: string | null;
  activeHostName: string | null;
  startedAt: string | null;
  endedAt: string | null;
  durationMinutes: number | null;
  connectedCount: number;
  attendeeCount: number;
  scheduleVersion: number;
}

export interface ClarionCircleMeetingAgendaCommentView {
  id: string;
  agendaItemId: string;
  authorUserId: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface ClarionCircleMeetingAgendaItem {
  id: string;
  text: string;
  done?: boolean;
  comments?: ClarionCircleMeetingAgendaCommentView[];
}

export interface ClarionCircleMeetingParticipantView {
  userId: string;
  displayName: string;
  circleRole: CircleMemberRole;
  isMeetingHost: boolean;
  joinMode: CircleMeetingJoinMode;
  status: CircleMeetingParticipantStatus;
  isMuted: boolean;
  isSpeaking: boolean;
  muteEnforcedAt: string | null;
  muteEnforcedBy: string | null;
  lastSeenAt: string;
}

export interface ClarionCircleMeetingMessageView {
  id: string;
  meetingId: string;
  authorUserId: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface ClarionCircleMeetingDecision {
  text: string;
  agendaRef?: string | null;
}

export interface ClarionCircleMeetingFollowUp {
  item: string;
  assigneeUserId?: string | null;
  assigneeName?: string | null;
  dueDate?: string | null;
  agendaRef?: string | null;
}

export interface ClarionCircleMeetingMinutesView {
  id: string;
  meetingId: string;
  summary: string;
  keyTakeaways: string[];
  decisions: ClarionCircleMeetingDecision[];
  followUps: ClarionCircleMeetingFollowUp[];
  status: "draft" | "published";
  publishedAt: string | null;
  publishedByName: string | null;
  updatedAt: string;
}

export interface ClarionCircleMeetingDetail extends ClarionCircleMeetingSummary {
  agenda: ClarionCircleMeetingAgendaItem[];
  delegatedHostUserIds: string[];
  canManageSchedule: boolean;
  canHost: boolean;
  participants: ClarionCircleMeetingParticipantView[];
  messages: ClarionCircleMeetingMessageView[];
  minutes: ClarionCircleMeetingMinutesView | null;
  serverNow: string;
  audioReady: boolean;
  audioUnavailableReason: string | null;
}

export interface ClarionCircleMeetingMediaCredentials {
  provider: "jitsi_jaas";
  domain: string;
  roomName: string;
  jwt: string;
  expiresAt: string;
  moderator: boolean;
  startWithAudioMuted: true;
  startWithVideoMuted: true;
  audioOnly: true;
}

export interface ClarionCircleMeetingJoinResponse {
  meeting: ClarionCircleMeetingDetail;
  participant: ClarionCircleMeetingParticipantView;
  media: ClarionCircleMeetingMediaCredentials | null;
  audioReady: boolean;
  audioUnavailableReason: string | null;
  serverNow: string;
}

export interface ClarionCircleInAppReminderView {
  id: string;
  circleId: string;
  circleName: string;
  meetingId: string;
  meetingTitle: string;
  offsetMinutes: number;
  scheduledStartAt: string;
  dispatchedAt: string;
  url: string;
}
