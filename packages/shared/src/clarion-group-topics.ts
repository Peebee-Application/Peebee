// Clarion Group chat topics (Telegram-style forum topics inside a Group's chat).
// Shared by the API (validation) and the customer app (rendering). Labels stay short: one or two words.

export const GROUP_TOPIC_TITLE_MAX = 32;
export const GROUP_TOPIC_MESSAGE_MAX = 1000;
export const GROUP_TOPIC_PAGE_SIZE = 50;
/** Voice messages: recorded in the app (or attached with +), stored in R2 and played back to members only. */
export const GROUP_TOPIC_VOICE_MAX_BYTES = 3 * 1024 * 1024;
export const GROUP_TOPIC_VOICE_MAX_MS = 3 * 60 * 1000;
export const GROUP_TOPIC_VOICE_MIME = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/aac", "audio/x-m4a"] as const;
/** Stored as the body of a voice message, so previews and older app builds show something sensible. */
export const GROUP_TOPIC_VOICE_BODY = "Voice message";

export const GROUP_TOPIC_POSTING = ["everyone", "leaders"] as const;
export type GroupTopicPosting = (typeof GROUP_TOPIC_POSTING)[number];

/** Topic colours map onto existing app tokens only (gold, green, red, grey). */
export const GROUP_TOPIC_COLOURS = ["gold", "green", "red", "grey"] as const;
export type GroupTopicColour = (typeof GROUP_TOPIC_COLOURS)[number];

/** Icon keys; the customer app maps each to a line icon. */
export const GROUP_TOPIC_ICONS = ["chat", "calendar", "savings", "market", "notice", "help", "star", "tools", "farm", "book"] as const;
export type GroupTopicIcon = (typeof GROUP_TOPIC_ICONS)[number];

export type GroupTopicPreset = { key: string; title: string; icon: GroupTopicIcon; colour: GroupTopicColour; posting: GroupTopicPosting };

/** General always exists (created by migration 0381 or on first open). The rest are one-tap starters for leaders. */
export const GROUP_TOPIC_GENERAL: GroupTopicPreset = { key: "general", title: "General", icon: "chat", colour: "gold", posting: "everyone" };
export const GROUP_TOPIC_PRESETS: readonly GroupTopicPreset[] = [
  { key: "meetings", title: "Meetings", icon: "calendar", colour: "gold", posting: "everyone" },
  { key: "savings", title: "Savings", icon: "savings", colour: "green", posting: "everyone" },
  { key: "market", title: "Market", icon: "market", colour: "gold", posting: "everyone" },
  { key: "notices", title: "Notices", icon: "notice", colour: "red", posting: "leaders" },
  { key: "help", title: "Help", icon: "help", colour: "grey", posting: "everyone" },
];

export type GroupTopicLastMessage = { id: string; authorName: string | null; body: string; createdAt: string; mine: boolean };

export type GroupTopic = {
  id: string;
  groupId: string;
  title: string;
  icon: GroupTopicIcon;
  colour: GroupTopicColour;
  isGeneral: boolean;
  isPinned: boolean;
  posting: GroupTopicPosting;
  isClosed: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string | null;
  /** Unread messages from other members, capped at 99. */
  unread: number;
  muted: boolean;
  /** Whether the signed-in member may post here (leaders may post in closed or leaders-only topics). */
  canPost: boolean;
  lastMessage: GroupTopicLastMessage | null;
};

/** Never carries phone numbers: author is the display name only. */
export type GroupTopicMessage = { id: string; topicId: string; userId: string; authorName: string | null; body: string; createdAt: string; kind?: "text" | "voice"; durationMs?: number | null };

export type GroupTopicsResponse = { topics: GroupTopic[]; canManage: boolean; maxTopics: number };
export type GroupTopicMessagesResponse = { topic: GroupTopic; messages: GroupTopicMessage[]; hasMore: boolean; canManage: boolean };

export type GroupTopicCreateInput = { title: string; icon?: GroupTopicIcon; colour?: GroupTopicColour; posting?: GroupTopicPosting };
export type GroupTopicUpdateInput = Partial<GroupTopicCreateInput> & { isPinned?: boolean; isClosed?: boolean };

/** Collapses whitespace and trims; returns "" when nothing usable is left. */
export function normaliseGroupTopicTitle(input: string): string {
  return input.replace(/\s+/g, " ").trim().slice(0, GROUP_TOPIC_TITLE_MAX);
}

/** Deterministic id of a group's General topic (used by the migration backfill and the API). */
export function groupGeneralTopicId(groupId: string): string {
  return "gtopic_general_" + groupId;
}
