"use client";
import { BellRing, Check, ChevronRight, Copy, Flag, EyeOff, LogOut, Pencil, Plus, Send, Share2, Trash2, UserMinus, UserPlus, Users, Vote } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api, errorMessage } from "../../lib/api";
import { useRegisterNavBack, useRegisterNavPrimaryAction, type NavPrimaryAction } from "../../lib/nav-primary-action";
import { PbChoiceCard, PbConfirm, PbProgress, PbRadioGroup, PbSideDrawer } from "../ui/PeebeeControls";
import { GroupImage } from "./GroupPhotoPicker";
import { GroupMembershipScreen, GroupReceiptsScreen, GroupTiersScreen } from "./ClarionGroupBilling";
import { useClarionSingleView } from "./clarion-single-view";
import { Avatar, Sheet, Status, Thumb } from "./groups/GroupBits";
import { GroupsHome, stateLabel, type GroupFilter } from "./groups/GroupsHome";
import { GroupRoom, type RoomView } from "./groups/GroupRoom";
import { CreateGroupFlow, GroupSettingsScreen, PostComposer, type GroupDetails, type TierDraft } from "./groups/GroupForms";
import { InviteScreen, ManageDashboard, MemberSheetBody, MembersScreen, type MemberTab } from "./groups/GroupAdmin";
import { ReportsScreen } from "./groups/GroupAdmin";
import { admissionLabels, handoverLabels, initialPolicy, offerLeft, pollOptions, roleRank, shareUrl, timeAgo, type Content, type Detail, type GroupInvite, type GroupNotification, type GroupPreview, type GroupSummary, type HandoverItem, type HandoverSummary, type Member, type Policy, type Post, type Report, type Role, type Target, type Tier } from "./groups/model";
import "./groups/groups.css";

type Screen = "home" | "preview" | "room" | "create" | "compose" | "manage" | "members" | "reports" | "settings" | "tiers" | "membership" | "receipts" | "invite" | "done";
type Pushed = Exclude<Screen, "home" | "preview" | "room">;
type DoneKind = "joined" | "requested" | "created";
type SheetName = "join" | "poll" | "offer" | "handover" | "share" | "member" | "actions" | "report" | null;

function dedupeGroups(list: GroupSummary[]): GroupSummary[] {
  const seen = new Set<string>();
  return list.filter(g => (seen.has(g.id) ? false : (seen.add(g.id), true)));
}

export function ClarionGroupsLive({ query = "", onQueryChange }: { query?: string; onQueryChange?: (q: string) => void }) {
  const [groups, setGroups] = useState<GroupSummary[]>([]), [myGroups, setMyGroups] = useState<GroupSummary[]>([]), [nextCursor, setNextCursor] = useState<string | null>(null), [loadingMore, setLoadingMore] = useState(false);
  const [policy, setPolicy] = useState<Policy>(initialPolicy), [loading, setLoading] = useState(true);
  const [error, setError] = useState(""), [notice, setNotice] = useState(""), [busy, setBusy] = useState(false);
  // Groups has its own search field; keep it local so typing never expands the shared Clarion section search above it.
  // A query typed in the shared section search still filters the list until the groups field is used.
  const [localSearch, setLocalSearch] = useState<string | null>(null), search = localSearch ?? query, setSearch = (q: string) => setLocalSearch(q);
  void onQueryChange;
  const [filter, setFilter] = useState<GroupFilter>("all");
  const [preview, setPreview] = useState<GroupSummary | null>(null), [selected, setSelected] = useState(""), [detail, setDetail] = useState<Detail | null>(null), [view, setView] = useState<RoomView>("chat");
  const [stack, setStack] = useState<Pushed[]>([]), [done, setDone] = useState<DoneKind>("joined");
  const [sheet, setSheet] = useState<SheetName>(null), [modal, setModal] = useState<"leave" | "remove" | "decline" | "archive" | "deletePost" | null>(null);
  const [message, setMessage] = useState(""), [focusedPost, setFocusedPost] = useState<Post | null>(null), [editingPost, setEditingPost] = useState<Post | null>(null), [vote, setVote] = useState<number | null>(null);
  const [handoverItems, setHandoverItems] = useState<HandoverItem[]>([]), [handoverSummary, setHandoverSummary] = useState<HandoverSummary | null>(null), [handoverReadyFlag, setHandoverReadyFlag] = useState(true), [handoverNote, setHandoverNote] = useState("");
  const [invites, setInvites] = useState<GroupInvite[]>([]), [notifications, setNotifications] = useState<GroupNotification[]>([]), [unreadCount, setUnreadCount] = useState(0);
  const [commentsFor, setCommentsFor] = useState(""), [comments, setComments] = useState<Content[]>([]), [canComment, setCanComment] = useState(false), [comment, setComment] = useState(""), [drawer, setDrawer] = useState(false);
  const [memberTab, setMemberTab] = useState<MemberTab>("all"), [memberSearch, setMemberSearch] = useState(""), [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [contacts, setContacts] = useState<{ recipientId: string; name: string }[]>([]), [contactIds, setContactIds] = useState<string[]>([]), [contactSearch, setContactSearch] = useState("");
  const [reports, setReports] = useState<Report[]>([]), [reportTarget, setReportTarget] = useState<Target | null>(null), [scope, setScope] = useState<"group" | "platform">("group"), [reason, setReason] = useState("");
  const current = useRef(""), messageAttempt = useRef<{ text: string; key: string } | null>(null), loadVersion = useRef(0), searchVersion = useRef(0);
  const groupPath = (groupId = selected) => "/" + encodeURIComponent(groupId);
  const screen: Screen = stack.length ? stack[stack.length - 1] : preview ? "preview" : selected ? "room" : "home";
  const push = (s: Pushed) => { setSheet(null); setNotice(""); setStack(a => [...a.filter(x => x !== s), s]); };
  const pop = () => setStack(a => a.slice(0, -1));

  const loadAlerts = useCallback(async () => {
    const [inv, notif] = await Promise.all([
      api.clarionGroups<{ invites: GroupInvite[] }>("/invites").catch(() => ({ invites: [] })),
      api.clarionGroups<{ notifications: GroupNotification[]; unreadCount: number }>("/notifications").catch(() => ({ notifications: [], unreadCount: 0 })),
    ]);
    setInvites(inv.invites ?? []); setNotifications(notif.notifications ?? []); setUnreadCount(notif.unreadCount ?? 0);
  }, []);
  const load = useCallback(async (qStr = search, admFilter = filter) => {
    const ver = ++searchVersion.current;
    const params = new URLSearchParams();
    if (qStr.trim()) params.set("q", qStr.trim());
    if (admFilter !== "all") params.set("admission", admFilter);
    const qs = params.toString() ? "?" + params.toString() : "";
    const [r, mineRes] = await Promise.all([
      api.clarionGroups<{ groups: GroupSummary[]; nextCursor?: string | null; policy: Policy }>(qs),
      api.clarionGroups<{ groups: GroupSummary[] }>("?mine=1&limit=100").catch(() => ({ groups: [] })),
    ]);
    if (ver !== searchVersion.current) return;
    setGroups(dedupeGroups(r.groups));
    setMyGroups(dedupeGroups(mineRes.groups));
    setNextCursor(r.nextCursor ?? null);
    setPolicy(r.policy ?? initialPolicy);
    void loadAlerts();
  }, [search, filter, loadAlerts]);
  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const params = new URLSearchParams({ cursor: nextCursor });
      if (search.trim()) params.set("q", search.trim());
      if (filter !== "all") params.set("admission", filter);
      const r = await api.clarionGroups<{ groups: GroupSummary[]; nextCursor?: string | null }>("?" + params.toString());
      setGroups(prev => dedupeGroups([...prev, ...r.groups]));
      setNextCursor(r.nextCursor ?? null);
    } catch (e) { setError(errorMessage(e)); }
    finally { setLoadingMore(false); }
  }, [nextCursor, loadingMore, search, filter]);
  const refresh = useCallback(async (groupId: string) => {
    const version = ++loadVersion.current;
    try { const next = await api.clarionGroups<Detail>("/" + encodeURIComponent(groupId)); if (current.current === groupId && version === loadVersion.current) setDetail(next); }
    catch (e) { if (current.current === groupId && version === loadVersion.current) { setDetail(null); setComments([]); setSheet(null); setError(errorMessage(e)); } throw e; }
  }, []);
  useEffect(() => {
    let active = true; const open = new URLSearchParams(window.location.search).get("open");
    void Promise.all([
      api.clarionGroups<{ groups: GroupSummary[]; nextCursor?: string | null; policy: Policy }>(),
      api.clarionGroups<{ groups: GroupSummary[] }>("?mine=1&limit=100").catch(() => ({ groups: [] })),
    ]).then(async ([r, mineRes]) => {
      if (!active) return;
      setGroups(dedupeGroups(r.groups));
      setMyGroups(dedupeGroups(mineRes.groups));
      setNextCursor(r.nextCursor ?? null);
      setPolicy(r.policy ?? initialPolicy);
      void loadAlerts();
      if (open) {
        const match = [...mineRes.groups, ...r.groups].find(g => g.id === open);
        if (match?.my_status === "active") {
          current.current = open;
          const room = await api.clarionGroups<Detail>("/" + encodeURIComponent(open));
          if (active && current.current === open) { setSelected(open); setDetail(room); }
          return;
        }
        // Try direct room access first (covers joined groups beyond page 1), then fall back to public preview endpoint.
        try {
          current.current = open;
          const room = await api.clarionGroups<Detail>("/" + encodeURIComponent(open));
          if (active && current.current === open) { setSelected(open); setDetail(room); }
          return;
        } catch {
          current.current = "";
        }
        if (match && match.my_status !== "removed") {
          setPreview(match);
        } else {
          try {
            const pRes = await api.clarionGroups<{ preview: GroupPreview }>("/" + encodeURIComponent(open) + "/preview");
            if (active && pRes.preview) {
              setPreview({ id: pRes.preview.id, name: pRes.preview.name, description: pRes.preview.description, cover: pRes.preview.cover, admission: pRes.preview.admission, my_status: null, my_role: null });
            }
          } catch {
            if (active) setError("This group is unavailable or needs an invitation.");
          }
        }
      }
    }).catch(async e => {
      if (!active) return;
      if (open) {
        try {
          const pRes = await api.clarionGroups<{ preview: GroupPreview }>("/" + encodeURIComponent(open) + "/preview");
          if (active && pRes.preview) {
            setPreview({ id: pRes.preview.id, name: pRes.preview.name, description: pRes.preview.description, cover: pRes.preview.cover, admission: pRes.preview.admission, my_status: null, my_role: null });
            return;
          }
        } catch { /* fall through to error */ }
      }
      setError(errorMessage(e));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadAlerts]);
  useEffect(() => {
    const timer = setTimeout(() => { if (!loading) void load(search, filter).catch(() => undefined); }, 250);
    return () => clearTimeout(timer);
  }, [search, filter, loading, load]);
  useEffect(() => { if (!selected) return; const timer = setInterval(() => { if (document.visibilityState === "visible" && !busy) void refresh(selected).catch(() => undefined); }, 8000); return () => clearInterval(timer); }, [selected, refresh, busy]);

  function closeRoom() { current.current = ""; loadVersion.current++; setSelected(""); setPreview(null); setDetail(null); setComments([]); setSheet(null); setStack([]); setMessage(""); messageAttempt.current = null; void load().catch(() => undefined); }
  useClarionSingleView(screen !== "home");
  async function run(action: () => Promise<void>) { setBusy(true); setError(""); setNotice(""); try { await action(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); } }
  async function openRoom(id: string) { current.current = id; setPreview(null); setSelected(id); setDetail(null); setSheet(null); setStack([]); setMessage(""); messageAttempt.current = null; setView("chat"); await refresh(id); }
  const showGroup = (g: GroupSummary) => { setNotice(""); setError(""); if (g.my_status === "active") void run(() => openRoom(g.id)); else setPreview(g); };

  async function create(details: GroupDetails, tiers: TierDraft[]) {
    await run(async () => {
      const r = await api.clarionGroups<{ id: string }>("", "POST", details);
      await load(); await openRoom(r.id);
      if (tiers.length) { try { const billing = await api.clarionGroups<{ ready: boolean; owner: boolean }>(groupPath(r.id) + "/billing"); if (!billing.ready || !billing.owner) throw Error(); for (const t of tiers) await api.clarionGroups(groupPath(r.id) + "/billing/plan", "POST", { tier: t.tier, enabled: true, priceUgx: t.priceUgx, periodDays: t.periodDays, benefits: "" }); } catch { setNotice("Set paid tiers later in Manage."); } }
      setDone("created"); setStack(["done"]);
    });
  }
  async function join(id: string) { await run(async () => { const r = await api.clarionGroups<{ status: string }>(groupPath(id) + "/join", "POST"); await load(); if (r.status === "active") { await openRoom(id); setDone("joined"); setStack(["done"]); } else { setSheet(null); setDone("requested"); setStack(["done"]); } }); }
  async function sendMessage(text = message) {
    const body = text.trim(); if (!body || busy) return;
    if (!messageAttempt.current || messageAttempt.current.text !== body) messageAttempt.current = { text: body, key: crypto.randomUUID().replace(/-/g, "") };
    const requestId = messageAttempt.current.key;
    await run(async () => { await api.clarionGroups(groupPath() + "/messages", "POST", { body, requestId }); setMessage(""); messageAttempt.current = null; await refresh(selected); });
  }
  async function publish(body: unknown) {
    await run(async () => {
      if (editingPost) {
        await api.clarionGroups(groupPath() + "/posts/" + encodeURIComponent(editingPost.id), "PATCH" as "POST", body);
        setEditingPost(null); setStack(a => a.filter(x => x !== "compose")); await refresh(selected); setView("posts"); setNotice("Saved.");
      } else {
        await api.clarionGroups(groupPath() + "/posts", "POST", body);
        setStack(a => a.filter(x => x !== "compose")); await refresh(selected); setView("posts"); setNotice("Published.");
      }
    });
  }
  async function toggleLike(p: Post) {
    const prevLiked = !!p.liked_by_me;
    const prevCount = p.like_count ?? 0;
    const nextLiked = !prevLiked;
    const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));
    setError("");
    setDetail(d => d ? { ...d, posts: d.posts.map(x => x.id === p.id ? { ...x, liked_by_me: nextLiked, like_count: nextCount } : x) } : d);
    try {
      const res = await api.clarionGroups<{ ok: boolean; liked: boolean; like_count: number }>(groupPath() + "/posts/" + encodeURIComponent(p.id) + "/like", (nextLiked ? "POST" : "DELETE") as "POST");
      setDetail(d => d ? { ...d, posts: d.posts.map(x => x.id === p.id ? { ...x, liked_by_me: !!res.liked, like_count: Number(res.like_count ?? nextCount) } : x) } : d);
    } catch (e) {
      setDetail(d => d ? { ...d, posts: d.posts.map(x => x.id === p.id ? { ...x, liked_by_me: prevLiked, like_count: prevCount } : x) } : d);
      setError(errorMessage(e));
    }
  }
  async function loadHandovers(postId: string) {
    const r = await api.clarionGroups<{ handoverReady: boolean; summary: HandoverSummary; items: HandoverItem[] }>(groupPath() + "/posts/" + encodeURIComponent(postId) + "/handover");
    setHandoverReadyFlag(r.handoverReady !== false);
    setHandoverSummary(r.summary);
    setHandoverItems(r.items);
  }
  function openHandover(p: Post) {
    setFocusedPost(p);
    setHandoverItems([]);
    setHandoverSummary(null);
    setHandoverNote("");
    setSheet("handover");
    void run(() => loadHandovers(p.id));
  }
  async function updateHandover(userId: string, status: "ready" | "collected" | "no_show" | "expired") {
    if (!focusedPost) return;
    await run(async () => {
      await api.clarionGroups(groupPath() + "/posts/" + encodeURIComponent(focusedPost.id) + "/handover/" + encodeURIComponent(userId), "POST", { status, ...(handoverNote.trim() ? { discrepancyNote: handoverNote.trim() } : {}) });
      setHandoverNote("");
      await loadHandovers(focusedPost.id);
      await refresh(selected);
      setNotice("Updated: " + handoverLabels[status] + ".");
    });
  }
  async function acceptInvite(groupId: string) { await run(async () => { await api.clarionGroups("/invites/accept", "POST", { groupId }); await load(); await openRoom(groupId); setNotice("Joined."); }); }
  async function declineInvite(groupId: string) { await run(async () => { await api.clarionGroups("/invites/decline", "POST", { groupId }); await loadAlerts(); setNotice("Declined."); }); }
  function markAlertsRead() { if (unreadCount > 0) void api.clarionGroups("/notifications/read", "POST", {}).then(() => { setUnreadCount(0); setNotifications(n => n.map(x => ({ ...x, read_at: x.read_at ?? new Date().toISOString() }))); }).catch(() => undefined); }
  async function archiveGroup() { await run(async () => { await api.clarionGroups(groupPath() + "/archive", "POST"); setModal(null); closeRoom(); setNotice("Group archived."); }); }
  async function deletePost(postId: string) { await run(async () => { await api.clarionGroups(groupPath() + "/posts/" + encodeURIComponent(postId), "DELETE" as "POST"); setModal(null); setSheet(null); await refresh(selected); setNotice("Deleted."); }); }
  async function escalateReport(r: Report) { await run(async () => { await api.clarionGroups(groupPath() + "/reports/" + encodeURIComponent(r.id) + "/escalate", "POST"); await loadReports(); setNotice("Escalated to Peebee."); }); }
  async function action(path: string, body?: unknown) {
    await run(async () => {
      const result = await api.clarionGroups<{ result?: string; recorded?: boolean }>(groupPath() + path, "POST", body);
      await refresh(selected); if (drawer && commentsFor) await loadComments(commentsFor);
      setNotice(result.result === "sold_out" ? "All items are reserved." : result.result === "reserved" ? "One item reserved." : result.result === "cancelled" ? "Reservation cancelled." : result.recorded === false ? "Your vote was already recorded." : result.recorded ? "Vote recorded." : "Saved.");
    });
  }
  async function loadComments(id: string) { const r = await api.clarionGroups<{ comments: Content[]; canComment: boolean }>(groupPath() + "/posts/" + encodeURIComponent(id) + "/comments"); setComments(r.comments); setCanComment(r.canComment); }
  function openComments(id: string) { setCommentsFor(id); setComments([]); setCanComment(false); setComment(""); setDrawer(true); void run(() => loadComments(id)); }
  function openInvite() { setContactSearch(""); setContactIds([]); push("invite"); void run(async () => setContacts((await api.getWalletContacts()).contacts)); }
  async function inviteSelected() {
    if (!contactIds.length || busy || !moderator) return;
    await run(async () => { await api.clarionGroups(groupPath() + "/invites", "POST", { userIds: contactIds }); await refresh(selected); pop(); setNotice(contactIds.length + " invited."); });
  }
  async function loadReports() { setReports((await api.clarionGroups<{ reports: Report[] }>(groupPath() + "/reports")).reports); }
  function openManage() { push("manage"); if (detail && roleRank[detail.me.role] >= 3 && detail.policy.reportsReady) void loadReports().catch(() => undefined); }
  function openMembers(tab: MemberTab = "all") { setMemberTab(tab); setMemberSearch(""); push("members"); }
  function share() {
    if (!detail && !preview) return;
    const id = detail?.group.id ?? preview!.id, name = detail?.group.name ?? preview!.name, url = window.location.origin + shareUrl(id);
    if (typeof navigator.share === "function") void navigator.share({ title: name, url }).catch(() => undefined);
    else void navigator.clipboard?.writeText(url).then(() => setNotice("Link copied."), () => setError("Could not copy the link."));
    setSheet(null);
  }
  function copyLink() { const id = detail?.group.id ?? preview?.id; if (!id) return; void navigator.clipboard?.writeText(window.location.origin + shareUrl(id)).then(() => setNotice("Link copied."), () => setError("Could not copy the link.")); setSheet(null); }

  const moderator = !!detail && roleRank[detail.me.role] >= 3, owner = detail?.me.role === "owner", canPublish = !!detail && roleRank[detail.me.role] >= roleRank[detail.group.publishRole];
  const privateGroup = (detail?.group.admission ?? preview?.admission) === "private";
  const joinLabel = (g: GroupSummary) => g.admission === "private" ? "Accept invitation" : g.admission === "approval" ? "Request to join" : "Join free";

  // Back always goes up one level: drawer, modal, sheet, pushed screen, preview, then the room.
  useRegisterNavBack(screen !== "home" || !!sheet || drawer, drawer ? () => setDrawer(false) : sheet ? () => setSheet(null) : stack.length ? () => { if (screen === "done") setStack([]); else pop(); } : preview ? () => setPreview(null) : closeRoom, 3);
  let navAction: NavPrimaryAction | null = null;
  if (sheet === "join" && preview) navAction = { label: joinLabel(preview), icon: Check, disabled: busy, busy, onClick: () => join(preview.id) };
  else if (sheet === "poll" && focusedPost) navAction = { label: "Vote", icon: Vote, disabled: vote === null || busy, onClick: async () => { if (vote === null) return; await action("/posts/" + focusedPost.id + "/vote", { option: vote }); setSheet(null); } };
  else if (sheet === "offer" && focusedPost?.my_handover_status === "collected") navAction = { label: "Done", icon: Check, onClick: () => setSheet(null) };
  else if (sheet === "offer" && focusedPost) { const mine = focusedPost.my_reservation === "reserved"; navAction = { label: mine ? "Cancel reservation" : "Reserve one", icon: mine ? Check : ChevronRight, disabled: busy || (!mine && focusedPost.offer_reserved >= (focusedPost.offer_quantity ?? 0)), onClick: async () => { await action("/posts/" + focusedPost.id + "/" + (mine ? "cancel-reservation" : "reserve")); setSheet(null); } }; }
  else if (sheet === "handover") navAction = { label: "Done", icon: Check, onClick: () => setSheet(null) };
  else if (sheet === "share") navAction = { label: "Share", icon: Share2, onClick: share };
  else if (sheet === "member") navAction = { label: "Done", icon: Check, onClick: () => setSheet(null) };
  else if (sheet === "report") navAction = { label: "Send report", icon: Send, disabled: busy || reason.trim().length < 3, busy, onClick: () => void run(async () => { await api.clarionGroups(groupPath() + "/report", "POST", { ...reportTarget, scope, reason: reason.trim() }); setSheet(null); setReason(""); setNotice(scope === "group" ? "Sent to group admins." : "Sent to Peebee."); }) };
  else if (sheet === "actions") navAction = null;
  else if (screen === "preview" && preview) navAction = preview.my_status === "removed" ? null : preview.my_status === "pending" && preview.admission !== "private" ? { label: "Withdraw request", icon: UserMinus, disabled: busy, onClick: () => void run(async () => { await api.clarionGroups(groupPath(preview.id) + "/leave", "POST"); setPreview(null); await load(); setNotice("Request withdrawn."); }) } : { label: preview.admission === "private" ? "Accept invitation" : preview.admission === "approval" ? "Request to join" : "Join group", icon: Users, disabled: busy, onClick: () => setSheet("join") };
  else if (screen === "room" && detail) navAction = view === "chat" ? { label: "Send", icon: Send, disabled: !message.trim() || busy, onClick: () => sendMessage() } : view === "posts" ? (canPublish ? { label: "New post", icon: Plus, onClick: () => push("compose") } : null) : owner && detail.group.admission === "private" && detail.policy.profilesReady ? { label: "Invite", icon: UserPlus, onClick: openInvite } : detail.group.admission !== "private" ? { label: "Share", icon: Share2, onClick: () => setSheet("share") } : null;
  else if (screen === "manage") navAction = { label: "New post", actionsLabel: "Group management actions", icon: Plus, onClick: () => push("compose"), companion: { label: "View", onClick: () => setStack([]) } };
  else if (screen === "members" && owner && detail?.group.admission === "private" && detail.policy.profilesReady) navAction = { label: "Invite", icon: UserPlus, onClick: openInvite };
  else if (screen === "invite") navAction = { label: contactIds.length ? "Invite " + contactIds.length : "Invite", icon: UserPlus, disabled: busy || !contactIds.length, busy, onClick: inviteSelected };
  else if (screen === "done") navAction = done === "requested" ? { label: "Done", icon: Check, onClick: () => { setStack([]); setPreview(null); } } : { label: "Open group", icon: ChevronRight, onClick: () => setStack([]) };
  useRegisterNavPrimaryAction(navAction, 3);

  const focusedOptions = focusedPost ? pollOptions(focusedPost) : [];
  const handlers = {
    openOffer: (p: Post) => { setFocusedPost(p); setSheet("offer"); }, openHandover, openPoll: (p: Post, option?: number) => { setFocusedPost(p); setVote(option ?? p.my_vote); setSheet("poll"); },
    openComments, openActions: (t: Target) => { setReportTarget(t); setSheet("actions"); }, toggleLike, share: () => setSheet("share"),
    openMembers: () => openMembers("all"), openMembership: () => push(owner ? "tiers" : "membership"), openManage, openReports: () => { push("reports"); void run(loadReports); }, openInvite, openReceipts: () => push("receipts"),
    leave: () => setModal("leave"), refresh: () => void run(() => refresh(selected)), releaseHeld: (pid: string) => void action("/posts/" + pid + "/cancel-reservation"), quickMessage: (t: string) => setMessage(t),
  };

  let body: ReactNode = null;
  if (screen === "home") body = <GroupsHome groups={groups.filter(g => g.my_status !== "removed")} myGroups={myGroups.filter(g => g.my_status !== "removed")} loading={loading} loadingMore={loadingMore} hasMore={!!nextCursor} onLoadMore={() => void loadMore()} search={search} setSearch={setSearch} filter={filter} setFilter={setFilter} onOpen={showGroup} onCreate={() => push("create")} onReceipts={() => push("receipts")} invites={invites} notifications={notifications} unreadCount={unreadCount} onAcceptInvite={acceptInvite} onDeclineInvite={declineInvite} onOpenAlerts={markAlertsRead} onOpenNotification={n => { const g = [...myGroups, ...groups].find(x => x.id === n.group_id); if (g) showGroup(g); else void run(() => openRoom(n.group_id)); }} />;
  else if (screen === "preview" && preview) body = <article className="gx gx-preview" aria-labelledby="group-preview-title" data-groups-screen="preview">
    <div className="gx-cover"><Thumb cover={preview.cover} name={preview.name} /><div className="tl"><span /><span className="gx-pill gx-pill--glass">{admissionLabels[preview.admission]}</span></div></div>
    <h1 id="group-preview-title" className="gx-title">{preview.name}</h1>
    {preview.description && <p className="gx-lead">{preview.description}</p>}
    {preview.my_status === "pending" ? <div className="gx-pend"><BellRing size={24} aria-hidden /><span className="gx-sp gx-t">{stateLabel(preview)}</span></div> : <div className="gx-card gx-row"><span className="pb-ico"><Users size={22} aria-hidden /></span><span className="gx-sp"><span className="gx-t">{stateLabel(preview)}</span></span><span className="gx-pill">Free</span></div>}
    {preview.admission !== "private" && <button type="button" className="pb-btn" onClick={share}><Share2 size={20} aria-hidden />Share</button>}
  </article>;
  else if (screen === "done") body = <section className="gx gx-done" aria-label={done === "created" ? "Group created" : done === "joined" ? "Joined" : "Request sent"} data-groups-screen={"done-" + done}>
    <div className="gx-center"><span className="gx-medal">{done === "requested" ? <Send size={48} aria-hidden /> : <Check size={52} strokeWidth={3} aria-hidden />}</span><h2 role="status">{done === "created" ? "Your group is ready" : done === "joined" ? "You are in!" : "Request sent"}</h2><p className="gx-s">{detail?.group.name ?? preview?.name}</p></div>
    {done === "created" && detail && <div className="gx-gcard"><div className="im"><Thumb cover={detail.group.cover} name={detail.group.name} /><span className="gx-pill gx-pill--glass">{admissionLabels[detail.group.admission]}</span></div><div className="bd"><div className="gx-sp"><h3>{detail.group.name}</h3></div></div></div>}
  </section>;
  else if (screen === "create") body = <CreateGroupFlow policy={policy} busy={busy} onCancel={pop} submit={create} />;
  else if (screen === "receipts") body = <GroupReceiptsScreen />;
  else if (!detail) body = selected ? <div role="status" aria-label="Loading group" className="gx gx-sec"><div className="gx-skel" style={{ height: 64 }} /><div className="gx-skel" style={{ height: 56 }} /><div className="gx-skel" style={{ height: 120 }} /><div className="gx-skel" style={{ height: 120 }} /></div> : null;
  else if (screen === "room") body = <GroupRoom detail={detail} view={view} setView={setView} message={message} setMessage={setMessage} busy={busy} moderator={moderator} owner={!!owner} h={handlers} />;
  else if (screen === "compose" && canPublish) body = <PostComposer owner={!!owner} allowComments={detail.policy.allowComments} tiersAllowed={!!detail.paidTiersReady || !!detail.complimentaryTiersAllowed} busy={busy} submit={publish} editing={editingPost} />;
  else if (screen === "manage" && owner) body = <ManageDashboard detail={detail} reports={reports.length} open={to => to === "requests" ? openMembers("requests") : to === "members" ? openMembers("all") : to === "reports" ? handlers.openReports() : push(to)} />;
  else if (screen === "members") body = <MembersScreen detail={detail} tab={memberTab} setTab={setMemberTab} search={memberSearch} setSearch={setMemberSearch} busy={busy} approve={m => void action("/members/" + encodeURIComponent(m.user_id), { action: "approve" })} decline={m => { setSelectedMember(m); setModal("decline"); }} manage={m => { setSelectedMember(m); setSheet("member"); }} />;
  else if (screen === "reports") body = <ReportsScreen reports={reports} busy={busy} act={(r, a) => void run(async () => { await api.clarionGroups(groupPath() + "/reports/" + r.id, "POST", { action: a }); await loadReports(); await refresh(selected); })} escalate={escalateReport} />;
  else if (screen === "settings" && owner) body = <GroupSettingsScreen initial={detail.group} policy={detail.policy} busy={busy} save={d => void run(async () => { await api.clarionGroups(groupPath() + "/settings", "POST", d); await refresh(selected); await load(); pop(); setNotice("Settings saved."); })} archive={() => setModal("archive")} />;
  else if (screen === "tiers") body = <GroupTiersScreen groupId={selected} refresh={() => refresh(selected)} onSaved={() => { pop(); setNotice("Paid tiers saved."); }} />;
  else if (screen === "membership") body = <GroupMembershipScreen groupId={selected} userId={detail.me.user_id} refresh={() => refresh(selected)} />;
  else if (screen === "invite") body = <InviteScreen contacts={contacts} selected={contactIds} setSelected={setContactIds} search={contactSearch} setSearch={setContactSearch} busy={busy} />;

  const liveMember = selectedMember && detail ? detail.members.find(m => m.user_id === selectedMember.user_id) ?? selectedMember : null;
  const postTitle = detail?.posts.find(p => p.id === commentsFor)?.title;
  return <div>
    {body}
    {(notice || error) && <div className="gx gx-status-wrap"><Status notice={notice} error={error} onDismiss={() => { setNotice(""); setError(""); }} /></div>}
    <Sheet open={sheet === "join"} title="Join" onClose={() => setSheet(null)}>
      {preview && <><PbChoiceCard icon={Users} title="Free" sub="Chat and posts" amount="Free" selected onSelect={() => undefined} />{preview.admission === "approval" && <div className="gx-hint-row"><BellRing size={18} aria-hidden />An admin approves requests</div>}</>}
    </Sheet>
    <Sheet open={sheet === "poll"} title={focusedPost?.title ?? "Vote"} onClose={() => setSheet(null)}>
      {focusedPost && <PbRadioGroup label="Poll choices" value={vote === null ? "" : String(vote)} onChange={v => setVote(Number(v))} options={focusedOptions.map((o, i) => ({ value: String(i), label: o }))} />}
    </Sheet>
    <Sheet open={sheet === "offer"} title={focusedPost?.title ?? "Offer"} onClose={() => setSheet(null)}>
      {focusedPost && <>{focusedPost.thumbnail && <div className="gx-photo"><GroupImage src={focusedPost.thumbnail} alt="" className="gx-thumb" /></div>}
        <div className="gx-amount"><b>{offerLeft(focusedPost)}</b><small>left of {focusedPost.offer_quantity ?? 0}</small></div>
        <PbProgress value={offerLeft(focusedPost)} max={Math.max(1, focusedPost.offer_quantity ?? 0)} label="Items left" />
        {focusedPost.body && <p className="gx-lead">{focusedPost.body}</p>}
        {focusedPost.pickup_location && <p className="gx-status">Pick-up location: {focusedPost.pickup_location}</p>}
        <div className="gx-row"><span className="gx-pill gx-pill--gold">Free</span><span className="gx-pill">One each</span>{focusedPost.my_handover_status && <span className={"gx-pill " + (focusedPost.my_handover_status === "collected" || focusedPost.my_handover_status === "reserved" ? "gx-pill--green" : "gx-pill--gold")}>{handoverLabels[focusedPost.my_handover_status]}</span>}</div></>}
    </Sheet>
    <Sheet open={sheet === "handover"} title="Resource handovers" onClose={() => setSheet(null)}>
      {!handoverReadyFlag && <p className="gx-status">Handover tracking migration is pending.</p>}
      {handoverSummary && <div className="gx-tiles gx-tiles--3">
        <div className="gx-tile"><small>Offered</small><b>{handoverSummary.offered}</b></div>
        <div className="gx-tile"><small>Reserved</small><b>{handoverSummary.reserved}</b></div>
        <div className="gx-tile"><small>Collected</small><b>{handoverSummary.collected}</b></div>
      </div>}
      {handoverSummary && <p className="gx-s">Unreserved: {handoverSummary.unreserved} · Ready: {handoverSummary.ready} · Cancelled/Expired: {handoverSummary.cancelled}</p>}
      {handoverReadyFlag && <label className="gx-sec"><span className="pb-label">Discrepancy note (optional)</span><input className="gx-field" placeholder="e.g. Damaged pack replaced" value={handoverNote} maxLength={300} onChange={e => setHandoverNote(e.target.value)} /></label>}
      {!handoverItems.length && !busy && <div className="gx-empty"><h2>No reservations yet</h2></div>}
      {handoverItems.length > 0 && <div className="pb-list">{handoverItems.map(item => <div key={item.user_id} className="gx-card gx-sec">
        <div className="gx-row"><Avatar name={item.member_name} /><div className="gx-sp"><div className="gx-t">{item.member_name}</div><div className="gx-s">{handoverLabels[item.handover_status]} · Qty {item.quantity}{item.discrepancy_note ? ` · ${item.discrepancy_note}` : ""}</div></div></div>
        {handoverReadyFlag && item.reservation_status === "reserved" && item.handover_status !== "collected" && <div className="pb-pair">
          {item.handover_status !== "ready" && <button type="button" className="pb-btn" disabled={busy} onClick={() => void updateHandover(item.user_id, "ready")}>Mark ready</button>}
          <button type="button" className="pb-btn pb-btn--gold" disabled={busy} onClick={() => void updateHandover(item.user_id, "collected")}>Collected</button>
          <button type="button" className="pb-btn pb-btn--red-outline" disabled={busy} onClick={() => void updateHandover(item.user_id, "no_show")}>No-show</button>
        </div>}
      </div>)}</div>}
    </Sheet>
    <Sheet open={sheet === "share"} title="Share" onClose={() => setSheet(null)}>
      <div className="pb-list"><button type="button" className="gx-card gx-card--button" onClick={copyLink}><span className="pb-ico pb-ico--grey"><Copy size={22} aria-hidden /></span><span className="gx-sp gx-t">Copy link</span></button>
        {owner && privateGroup && detail?.policy.profilesReady && <button type="button" className="gx-card gx-card--button" onClick={() => { setSheet(null); openInvite(); }}><span className="pb-ico pb-ico--grey"><UserPlus size={22} aria-hidden /></span><span className="gx-sp gx-t">Invite contacts</span></button>}</div>
    </Sheet>
    <Sheet open={sheet === "member"} title="Manage member" onClose={() => setSheet(null)}>
      {liveMember && detail && <MemberSheetBody detail={detail} member={liveMember} busy={busy} setRole={(r: Role) => void action("/members/" + encodeURIComponent(liveMember.user_id), { action: "set_role", role: r })} setTier={(t: Tier) => void action("/members/" + encodeURIComponent(liveMember.user_id), { action: "set_tier", tier: t })} remove={() => setModal("remove")} />}
    </Sheet>
    <Sheet open={sheet === "actions"} title="Options" onClose={() => setSheet(null)}>
      <div className="pb-list">
        {reportTarget?.kind === "post" && (() => {
          const tp = detail?.posts.find(p => p.id === reportTarget.targetId);
          const isAuthor = tp && tp.author_id === detail?.me.user_id;
          return <>
            {isAuthor && <button type="button" className="gx-card gx-card--button" onClick={() => { setEditingPost(tp!); setSheet(null); push("compose"); }}><span className="pb-ico pb-ico--grey"><Pencil size={22} aria-hidden /></span><span className="gx-sp gx-t">Edit post</span></button>}
            {(isAuthor || moderator) && <button type="button" className="gx-card gx-card--button" onClick={() => setModal("deletePost")}><span className="pb-ico pb-ico--red"><Trash2 size={22} aria-hidden /></span><span className="gx-sp gx-t">Delete post</span></button>}
          </>;
        })()}
        {detail?.policy.reportsReady && <button type="button" className="gx-card gx-card--button" onClick={() => { setScope("group"); setReason(""); setSheet("report"); }}><span className="pb-ico pb-ico--red"><Flag size={22} aria-hidden /></span><span className="gx-sp gx-t">Report</span></button>}
        {moderator && reportTarget && <button type="button" className="gx-card gx-card--button" disabled={busy} onClick={() => { setSheet(null); void action("/moderate", reportTarget); }}><span className="pb-ico pb-ico--grey"><EyeOff size={22} aria-hidden /></span><span className="gx-sp gx-t">Hide</span></button>}</div>
    </Sheet>
    <PbConfirm open={modal === "archive"} title="Archive group?" body="Members will no longer see this group." confirmLabel="Archive" busy={busy} onCancel={() => setModal(null)} onConfirm={() => void archiveGroup()} />
    <PbConfirm open={modal === "deletePost"} title="Delete post?" body="This post will be removed." confirmLabel="Delete" busy={busy} onCancel={() => setModal(null)} onConfirm={() => { if (reportTarget?.kind === "post") void deletePost(reportTarget.targetId); }} />
    <Sheet open={sheet === "report"} title="Report" onClose={() => setSheet(null)}>
      <div className="gx-tiles" role="group" aria-label="Who should review this"><PbChoiceCard layout="tile" icon={Users} title="Group admins" selected={scope === "group"} onSelect={() => setScope("group")} /><PbChoiceCard layout="tile" icon={Flag} title="Peebee" selected={scope === "platform"} onSelect={() => setScope("platform")} /></div>
      <label><span className="sr-only">Reason</span><textarea className="gx-field" aria-label="Reason" placeholder="What is wrong?" value={reason} minLength={3} maxLength={300} onChange={e => setReason(e.target.value)} /></label>
    </Sheet>
    <PbSideDrawer open={drawer} title="Comments" count={comments.length} onClose={() => setDrawer(false)} className="gx-side"
      footer={canComment ? <form onSubmit={e => { e.preventDefault(); const text = comment.trim(); if (!text) return; void run(async () => { await api.clarionGroups(groupPath() + "/posts/" + commentsFor + "/comments", "POST", { body: text }); setComment(""); await loadComments(commentsFor); }); }}><label className="sr-only" htmlFor="group-comment">Add a comment</label><input id="group-comment" placeholder="Add a comment" value={comment} maxLength={500} onChange={e => setComment(e.target.value)} /><button type="submit" className="gx-send" aria-label="Post comment" disabled={busy || !comment.trim()}><Send size={22} /></button></form> : undefined}>
      {postTitle && <p className="gx-s">{postTitle}</p>}
      {!comments.length && !busy && <div className="gx-empty"><h2>No comments yet</h2></div>}
      {comments.map(c => <div key={c.id} className="gx-cm"><Avatar name={c.author_name} /><div className="gx-sp"><div className="bx"><b>{c.author_name ?? "Member"}</b><p>{c.body}</p></div><div className="meta"><span className="gx-s">{timeAgo(c.created_at)}</span>{(detail?.policy.reportsReady || moderator) && <button type="button" onClick={() => { setReportTarget({ kind: "comment", targetId: c.id }); setDrawer(false); setSheet("actions"); }}>Options</button>}</div></div></div>)}
    </PbSideDrawer>
    <span className="gx-modal-root"><PbConfirm open={modal === "leave"} icon={LogOut} title="Leave group?" body="Your reservations end." confirmLabel="Leave" cancelLabel="Stay" busy={busy} onCancel={() => setModal(null)} onConfirm={() => void run(async () => { await api.clarionGroups(groupPath() + "/leave", "POST"); setModal(null); closeRoom(); setNotice("You left the group."); })} />
    <PbConfirm open={(modal === "remove" || modal === "decline") && !!liveMember} icon={UserMinus} title={modal === "decline" ? "Decline request?" : "Remove " + (liveMember?.member_name ?? "member") + "?"} body={modal === "decline" ? undefined : "They lose access."} confirmLabel={modal === "decline" ? "Decline" : "Remove"} busy={busy} onCancel={() => setModal(null)} onConfirm={() => { const m = liveMember; if (!m) return; setModal(null); setSheet(null); void action("/members/" + encodeURIComponent(m.user_id), { action: "remove" }); }} /></span>
  </div>;
}
