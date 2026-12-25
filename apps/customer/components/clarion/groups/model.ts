export type Role = "owner" | "moderator" | "publisher" | "member";
export type Tier = "free" | "standard" | "vip";
export type Admission = "open" | "approval" | "private";
export type Policy = { allowedAdmissions: string[]; allowedPublishRoles: string[]; allowMemberListVisible: boolean; allowComments: boolean; profilesReady: boolean; reportsReady: boolean; likesReady?: boolean; notificationsReady?: boolean; handoverReady?: boolean };
export type GroupSummary = { id: string; name: string; description: string; cover?: string | null; admission: Admission; my_status: string | null; my_role: Role | null };
export type HandoverStatus = "reserved" | "ready" | "collected" | "cancelled" | "expired" | "no_show";
export type HandoverItem = { user_id: string; member_name: string; reservation_status: string; handover_status: HandoverStatus; quantity: number; ready_at: string | null; collected_at: string | null; confirmed_by: string | null; discrepancy_note: string | null; updated_at: string };
export type HandoverSummary = { offered: number; unreserved: number; reserved: number; ready: number; collected: number; cancelled: number };
export type Post = { id: string; kind: "article" | "announcement" | "poll" | "offer"; title: string; body: string; thumbnail: string | null; author_id?: string; author_name: string; visibility_tier: Tier; options_json: string | null; offer_quantity: number | null; offer_reserved: number; offer_collected?: number; pickup_date?: string | null; pickup_time?: "morning" | "afternoon" | "evening" | null; pickup_location?: string | null; my_handover_status?: HandoverStatus | null; like_count?: number; liked_by_me?: boolean; my_vote: number | null; my_reservation: string | null; comment_tier: string; canComment: boolean; poll_results: { option: number; votes: number }[] };
export type Content = { id: string; user_id: string; author_name: string; body: string; created_at: string };
export type Member = { user_id: string; member_name: string; role: Role; tier: Tier; status: string };
export type GroupInfo = { id: string; name: string; description: string; cover: string | null; admission: Admission; publishRole: Role; memberListVisible: boolean };
export type Detail = { billingAvailable?: boolean; paidTiersReady?: boolean; complimentaryTiersAllowed?: boolean; heldReservations?: string[]; group: GroupInfo; me: { user_id: string; role: Role; tier: Tier }; messages: Content[]; posts: Post[]; members: Member[]; policy: Policy };
export type Report = { id: string; kind: string; target_id: string; reason: string; snapshot: string; created_at: string };
export type Target = { kind: "message" | "post" | "comment"; targetId: string };
export type GroupInvite = { group_id: string; invited_by: string; created_at: string; group_name: string; admission: Admission; inviter_name: string | null; cover?: string | null };
export type GroupNotification = { id: string; group_id: string; type: string; actor_id: string | null; target_kind: string | null; target_id: string | null; read_at: string | null; created_at: string; group_name: string; actor_name: string | null };
export type GroupPreview = { id: string; name: string; description: string; cover: string | null; admission: Admission; memberCount: number; paidTiers: { tier: string; price_ugx: number; period_days: number; benefits?: string }[] };

export const roleRank: Record<Role, number> = { member: 1, publisher: 2, moderator: 3, owner: 4 };
export const roleLabels: Record<Role, string> = { owner: "Owner", moderator: "Moderator", publisher: "Publisher", member: "Member" };
export const tierLabels: Record<Tier, string> = { free: "Free", standard: "Standard", vip: "VIP" };
export const admissionLabels: Record<Admission, string> = { open: "Open", approval: "Approval", private: "Invite only" };
export const initialPolicy: Policy = { allowedAdmissions: ["open", "approval", "private"], allowedPublishRoles: ["owner", "moderator", "publisher", "member"], allowMemberListVisible: false, allowComments: true, profilesReady: false, reportsReady: false };
export const ugx = (n: number) => "UGX " + Math.round(n).toLocaleString("en-UG");
export const initial = (name?: string | null) => (name ?? "").trim().slice(0, 1).toUpperCase() || "?";
export const offerLeft = (p: Pick<Post, "offer_quantity" | "offer_reserved">) => Math.max(0, (p.offer_quantity ?? 0) - p.offer_reserved);
export const pollOptions = (p: Pick<Post, "options_json">): string[] => { try { const v = JSON.parse(p.options_json ?? "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
/** Largest-remainder (Hamilton) percentages so displayed poll totals always sum to 100% when votes > 0. */
export function pollPercentages(counts: number[]): number[] {
  const total = counts.reduce((s, n) => s + n, 0);
  if (total <= 0) return counts.map(() => 0);
  const exact = counts.map((n, i) => ({ i, floor: Math.floor((n * 100) / total), rem: (n * 100) % total }));
  let remaining = 100 - exact.reduce((s, e) => s + e.floor, 0);
  const out = exact.map(e => e.floor);
  exact.sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (let k = 0; k < remaining; k++) out[exact[k].i]++;
  return out;
}
export const handoverLabels: Record<HandoverStatus, string> = { reserved: "Reserved", ready: "Ready for pickup", collected: "Collected", cancelled: "Cancelled", expired: "Expired", no_show: "No-show" };
export const kindLabels: Record<Post["kind"], string> = { article: "Post", announcement: "Notice", poll: "Poll", offer: "Offer" };
export function timeAgo(iso: string) {
  const t = Date.parse(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
  if (!Number.isFinite(t)) return "";
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  return m < 1 ? "now" : m < 60 ? m + "m" : m < 1440 ? Math.round(m / 60) + "h" : Math.round(m / 1440) + "d";
}
export const shareUrl = (id: string) => "/clarion/groups?open=" + encodeURIComponent(id);
