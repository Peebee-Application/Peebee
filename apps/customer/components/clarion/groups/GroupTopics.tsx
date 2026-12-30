"use client";
import { ArrowDown, ArrowUp, BellOff, BookOpen, CalendarDays, Check, Ellipsis, LifeBuoy, Lock, Megaphone, MessageCircle, PiggyBank, Pin, Plus, Send, Sprout, Star, Store, Trash2, Wrench, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  GROUP_TOPIC_COLOURS, GROUP_TOPIC_ICONS, GROUP_TOPIC_MESSAGE_MAX, GROUP_TOPIC_PRESETS, GROUP_TOPIC_TITLE_MAX,
  type GroupTopic, type GroupTopicColour, type GroupTopicIcon, type GroupTopicMessage, type GroupTopicMessagesResponse, type GroupTopicPosting, type GroupTopicsResponse,
} from "@peebee/shared";
import { api, errorMessage } from "../../../lib/api";
import { useRegisterNavBack, useRegisterNavPrimaryAction, type NavPrimaryAction } from "../../../lib/nav-primary-action";
import { PbConfirm, PbRadioGroup, PbToggleRow } from "../../ui/PeebeeControls";
import { Avatar, Sheet, Status } from "./GroupBits";
import { timeAgo, type Target } from "./model";

/** Telegram-style topics for a Group chat. Falls back to the classic single chat until migration 0381 is live. */
export const topicIcons: Record<GroupTopicIcon, LucideIcon> = {
  chat: MessageCircle, calendar: CalendarDays, savings: PiggyBank, market: Store, notice: Megaphone, help: LifeBuoy, star: Star, tools: Wrench, farm: Sprout, book: BookOpen,
};
const iconLabels: Record<GroupTopicIcon, string> = { chat: "Chat", calendar: "Meetings", savings: "Savings", market: "Market", notice: "Notices", help: "Help", star: "Star", tools: "Tools", farm: "Farm", book: "Learn" };
const colourLabels: Record<GroupTopicColour, string> = { gold: "Gold", green: "Green", red: "Red", grey: "Grey" };
const postingOptions: { value: GroupTopicPosting; label: string; sub: string }[] = [
  { value: "everyone", label: "Everyone", sub: "All members post" },
  { value: "leaders", label: "Leaders", sub: "Members read only" },
];
const POLL_MS = 8000;
type Mode = "loading" | "on" | "off";
type Draft = { title: string; icon: GroupTopicIcon; colour: GroupTopicColour; posting: GroupTopicPosting; isPinned: boolean; isClosed: boolean };
const blankDraft: Draft = { title: "", icon: "chat", colour: "gold", posting: "everyone", isPinned: false, isClosed: false };
const topicsPath = (groupId: string) => "/" + encodeURIComponent(groupId) + "/topics";

export function TopicIcon({ topic, size = 24 }: { topic: Pick<GroupTopic, "icon" | "colour">; size?: number }) {
  const Icon = topicIcons[topic.icon] ?? MessageCircle;
  return <span className={"gx-tico gx-tico--" + topic.colour} aria-hidden><Icon size={size} /></span>;
}

export function GroupTopicsChat({ groupId, meId, suspended, fallback, listExtras, canReport, openActions, onModeChange }: {
  groupId: string; meId: string; suspended: boolean; fallback: ReactNode; listExtras?: ReactNode; canReport: boolean;
  openActions: (t: Target) => void; onModeChange: (on: boolean) => void;
}) {
  const [mode, setMode] = useState<Mode>("loading");
  const [topics, setTopics] = useState<GroupTopic[]>([]), [canManage, setCanManage] = useState(false), [maxTopics, setMaxTopics] = useState(25);
  const [openId, setOpenId] = useState<string | null>(null), [messages, setMessages] = useState<GroupTopicMessage[]>([]), [hasMore, setHasMore] = useState(false);
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [sheet, setSheet] = useState<"new" | "topic" | null>(null), [draft, setDraft] = useState<Draft>(blankDraft), [confirmDelete, setConfirmDelete] = useState(false);
  const attempt = useRef<{ text: string; key: string } | null>(null), openRef = useRef<string | null>(null), readRef = useRef<Record<string, string>>({});
  const endRef = useRef<HTMLDivElement | null>(null), olderLoaded = useRef(false);
  const base = topicsPath(groupId);
  const openTopic = topics.find(t => t.id === openId) ?? null;

  const loadTopics = useCallback(async () => {
    const r = await api.clarionGroups<GroupTopicsResponse>(base);
    setTopics(r.topics); setCanManage(r.canManage); setMaxTopics(r.maxTopics);
    return r;
  }, [base]);

  const markRead = useCallback(async (topicId: string, list: GroupTopicMessage[]) => {
    const last = list[list.length - 1];
    if (!last || readRef.current[topicId] === last.id) return;
    readRef.current[topicId] = last.id;
    setTopics(ts => ts.map(t => t.id === topicId ? { ...t, unread: 0 } : t));
    await api.clarionGroups(base + "/" + encodeURIComponent(topicId) + "/read", "POST", { messageId: last.id }).catch(() => { delete readRef.current[topicId]; });
  }, [base]);

  const loadThread = useCallback(async (topicId: string) => {
    const r = await api.clarionGroups<GroupTopicMessagesResponse>(base + "/" + encodeURIComponent(topicId) + "/messages");
    if (openRef.current !== topicId) return;
    setMessages(old => {
      // Keep earlier pages already loaded; replace the newest page.
      const ids = new Set(r.messages.map(m => m.id));
      const firstNew = r.messages[0];
      const kept = firstNew ? old.filter(m => !ids.has(m.id) && (m.createdAt < firstNew.createdAt || (m.createdAt === firstNew.createdAt && m.id < firstNew.id))) : [];
      return [...kept, ...r.messages];
    });
    if (!olderLoaded.current) setHasMore(r.hasMore);
    setTopics(ts => ts.map(t => t.id === topicId ? r.topic : t));
    setCanManage(r.canManage);
    void markRead(topicId, r.messages);
  }, [base, markRead]);

  // First load decides between topics and the classic chat. The parent keys this component by group, so a new group remounts it.
  useEffect(() => {
    let live = true;
    api.clarionGroups<GroupTopicsResponse>(base)
      .then(r => { if (!live) return; setTopics(r.topics); setCanManage(r.canManage); setMaxTopics(r.maxTopics); setMode("on"); onModeChange(true); })
      .catch(() => { if (live) { setMode("off"); onModeChange(false); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);

  // Light polling while the screen is visible.
  useEffect(() => {
    if (mode !== "on") return;
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible" || busy) return;
      if (openRef.current) void loadThread(openRef.current).catch(() => undefined); else void loadTopics().catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [mode, busy, loadThread, loadTopics]);

  useEffect(() => { endRef.current?.scrollIntoView?.({ block: "end" }); }, [openId, messages.length]);

  async function run(action: () => Promise<void>) { setBusy(true); setError(""); setNotice(""); try { await action(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); } }
  function open(topicId: string) {
    openRef.current = topicId; olderLoaded.current = false; setOpenId(topicId); setMessages([]); setHasMore(false); setText(""); attempt.current = null; setError(""); setNotice("");
    void run(() => loadThread(topicId));
  }
  function closeThread() { openRef.current = null; setOpenId(null); setMessages([]); setText(""); void loadTopics().catch(() => undefined); }
  async function loadOlder() {
    const topicId = openRef.current, first = messages[0];
    if (!topicId || !first) return;
    await run(async () => {
      const r = await api.clarionGroups<GroupTopicMessagesResponse>(base + "/" + encodeURIComponent(topicId) + "/messages?before=" + encodeURIComponent(first.id));
      if (openRef.current !== topicId) return;
      olderLoaded.current = true;
      setMessages(old => [...r.messages.filter(m => !old.some(o => o.id === m.id)), ...old]); setHasMore(r.hasMore);
    });
  }
  async function send() {
    const topicId = openRef.current, body = text.trim();
    if (!topicId || !body || busy) return;
    if (!attempt.current || attempt.current.text !== body) attempt.current = { text: body, key: crypto.randomUUID().replace(/-/g, "") };
    const requestId = attempt.current.key;
    await run(async () => { await api.clarionGroups(base + "/" + encodeURIComponent(topicId) + "/messages", "POST", { body, requestId }); setText(""); attempt.current = null; await loadThread(topicId); });
  }
  function openNew() { setDraft(blankDraft); setSheet("new"); }
  function openSettings() {
    if (!openTopic) return;
    setDraft({ title: openTopic.title, icon: openTopic.icon, colour: openTopic.colour, posting: openTopic.posting, isPinned: openTopic.isPinned, isClosed: openTopic.isClosed });
    setSheet("topic");
  }
  async function create() {
    await run(async () => {
      const r = await api.clarionGroups<{ id: string }>(base, "POST", { title: draft.title, icon: draft.icon, colour: draft.colour, posting: draft.posting });
      setSheet(null); await loadTopics(); setNotice("Topic added."); open(r.id);
    });
  }
  async function save() {
    if (!openTopic) return;
    const patch: Record<string, unknown> = {};
    if (draft.title.trim() !== openTopic.title) patch.title = draft.title;
    if (draft.icon !== openTopic.icon) patch.icon = draft.icon;
    if (draft.colour !== openTopic.colour) patch.colour = draft.colour;
    if (draft.posting !== openTopic.posting) patch.posting = draft.posting;
    if (draft.isPinned !== openTopic.isPinned) patch.isPinned = draft.isPinned;
    if (!openTopic.isGeneral && draft.isClosed !== openTopic.isClosed) patch.isClosed = draft.isClosed;
    if (!Object.keys(patch).length) { setSheet(null); return; }
    await run(async () => { await api.clarionGroups(base + "/" + encodeURIComponent(openTopic.id), "POST", patch); setSheet(null); await loadThread(openTopic.id); setNotice("Saved."); });
  }
  async function toggleMute(muted: boolean) {
    if (!openTopic) return;
    const id = openTopic.id;
    setTopics(ts => ts.map(t => t.id === id ? { ...t, muted } : t));
    await run(async () => { await api.clarionGroups(base + "/" + encodeURIComponent(id) + "/mute", "POST", { muted }); });
  }
  async function move(delta: -1 | 1) {
    if (!openTopic) return;
    const order = topics.filter(t => !t.isPinned || t.id === openTopic.id).map(t => t.id);
    const i = order.indexOf(openTopic.id), j = i + delta;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    await run(async () => { await api.clarionGroups(base + "/reorder", "POST", { topicIds: order }); await loadTopics(); setNotice("Moved."); });
  }
  async function remove() {
    if (!openTopic) return;
    const id = openTopic.id;
    await run(async () => { await api.clarionGroups(base + "/" + encodeURIComponent(id) + "/delete", "POST"); setConfirmDelete(false); setSheet(null); closeThread(); setNotice("Topic deleted."); });
  }

  // Bottom bar: the one primary action for whatever is in front of the member.
  let navAction: NavPrimaryAction | null = null;
  if (mode === "on" && !suspended) {
    if (sheet === "new") navAction = { label: "Create", icon: Plus, disabled: busy || !draft.title.trim(), busy, onClick: create };
    else if (sheet === "topic") navAction = canManage ? { label: "Save", icon: Check, disabled: busy || !draft.title.trim(), busy, onClick: save } : { label: "Done", icon: Check, onClick: () => setSheet(null) };
    else if (openTopic) navAction = openTopic.canPost ? { label: "Send", icon: Send, disabled: busy || !text.trim(), busy, onClick: send } : null;
    else if (canManage) navAction = { label: "New topic", icon: Plus, disabled: busy || topics.length >= maxTopics, onClick: openNew };
  }
  useRegisterNavPrimaryAction(navAction, 4);
  useRegisterNavBack(mode === "on" && !suspended && (!!sheet || !!openId), () => { if (confirmDelete) setConfirmDelete(false); else if (sheet) setSheet(null); else closeThread(); }, 4);

  if (mode === "off") return <>{fallback}</>;
  if (mode === "loading") return <div role="status" aria-label="Loading topics" className="gx-sec"><div className="gx-skel" style={{ height: 76 }} /><div className="gx-skel" style={{ height: 76 }} /><div className="gx-skel" style={{ height: 76 }} /></div>;

  const status = (notice || error) ? <Status notice={notice} error={error} /> : null;
  const used = new Set(topics.map(t => t.title.toLowerCase()));
  const presets = GROUP_TOPIC_PRESETS.filter(p => !used.has(p.title.toLowerCase()));
  const topicForm = (forNew: boolean) => <div className="gx-sec">
    {forNew && presets.length > 0 && <div className="gx-sec"><span className="gx-s">Starters</span><div className="gx-quick gx-quick--start">{presets.map(p => <button key={p.key} type="button" className="pb-chip" aria-pressed={draft.title === p.title} onClick={() => setDraft({ ...blankDraft, title: p.title, icon: p.icon, colour: p.colour, posting: p.posting })}>{p.title}</button>)}</div></div>}
    <label className="gx-sec"><span className="gx-s">Name</span><input className="gx-field" value={draft.title} maxLength={GROUP_TOPIC_TITLE_MAX} placeholder="e.g. Meetings" onChange={e => setDraft(d => ({ ...d, title: e.target.value }))} /></label>
    <div className="gx-sec"><span className="gx-s">Icon</span><div className="gx-ticons" role="radiogroup" aria-label="Icon">{GROUP_TOPIC_ICONS.map(k => { const Icon = topicIcons[k]; return <button key={k} type="button" role="radio" aria-checked={draft.icon === k} aria-label={iconLabels[k]} className={"gx-tico gx-tico--" + draft.colour} onClick={() => setDraft(d => ({ ...d, icon: k }))}><Icon size={22} aria-hidden /></button>; })}</div></div>
    <div className="gx-sec"><span className="gx-s">Colour</span><div className="gx-ticons" role="radiogroup" aria-label="Colour">{GROUP_TOPIC_COLOURS.map(k => <button key={k} type="button" role="radio" aria-checked={draft.colour === k} aria-label={colourLabels[k]} className={"gx-tswatch gx-tico--" + k} onClick={() => setDraft(d => ({ ...d, colour: k }))} />)}</div></div>
    <div className="gx-sec"><span className="gx-s">Who posts</span><PbRadioGroup label="Who posts" value={draft.posting} onChange={v => setDraft(d => ({ ...d, posting: v }))} options={postingOptions} /></div>
  </div>;

  const sheets = <>
    <Sheet open={sheet === "new"} title="New topic" onClose={() => setSheet(null)}>{topicForm(true)}</Sheet>
    <Sheet open={sheet === "topic"} title={openTopic?.title ?? "Topic"} onClose={() => setSheet(null)}>
      {openTopic && <div className="gx-sec">
        <PbToggleRow icon={BellOff} label="Mute" checked={openTopic.muted} disabled={busy} onChange={v => void toggleMute(v)} />
        {canManage && <>
          {topicForm(false)}
          <PbToggleRow icon={Pin} label="Pin" checked={draft.isPinned} onChange={v => setDraft(d => ({ ...d, isPinned: v }))} />
          {!openTopic.isGeneral && <PbToggleRow icon={Lock} label="Close" sub="Only leaders post" checked={draft.isClosed} onChange={v => setDraft(d => ({ ...d, isClosed: v }))} />}
          {!openTopic.isPinned && <div className="gx-row"><button type="button" className="pb-btn" disabled={busy} onClick={() => void move(-1)}><ArrowUp size={18} aria-hidden />Up</button><button type="button" className="pb-btn" disabled={busy} onClick={() => void move(1)}><ArrowDown size={18} aria-hidden />Down</button></div>}
          {!openTopic.isGeneral && <button type="button" className="gx-card gx-card--button" onClick={() => setConfirmDelete(true)}><span className="pb-ico pb-ico--red"><Trash2 size={22} aria-hidden /></span><span className="gx-sp gx-t">Delete</span></button>}
        </>}
      </div>}
    </Sheet>
    <span className="gx-modal-root"><PbConfirm open={confirmDelete} icon={Trash2} title="Delete topic?" body="Members will no longer see it." confirmLabel="Delete" busy={busy} onCancel={() => setConfirmDelete(false)} onConfirm={() => void remove()} /></span>
  </>;

  if (!openTopic) return <section className="gx-sec" aria-label="Topics" data-groups-screen="topics">
    {listExtras}
    {status}
    <ul className="gx-topics">
      {topics.map(t => <li key={t.id}><TopicRow topic={t} onOpen={() => open(t.id)} /></li>)}
    </ul>
    {sheets}
  </section>;

  return <section className="gx-sec gx-thread" aria-label={openTopic.title} data-groups-screen="topic-thread">
    <div className="gx-row gx-tstrip">
      <div className="filter-bar gx-sp" role="tablist" aria-label="Topics">
        {topics.map(t => { const Icon = topicIcons[t.icon] ?? MessageCircle; return <button key={t.id} type="button" role="tab" aria-selected={t.id === openTopic.id} onClick={() => t.id !== openTopic.id && open(t.id)}><Icon size={16} aria-hidden />{t.title}{t.id !== openTopic.id && t.unread > 0 && <span className={"gx-unread gx-unread--sm" + (t.muted ? " is-muted" : "")}>{t.unread >= 99 ? "99+" : t.unread}</span>}</button>; })}
      </div>
      <button type="button" className="gx-ib gx-ib--sm" aria-label="Topic options" onClick={openSettings}><Ellipsis size={20} aria-hidden /></button>
    </div>
    {status}
    {hasMore && <button type="button" className="pb-btn gx-earlier" disabled={busy} onClick={() => void loadOlder()}>Earlier</button>}
    {!messages.length && !busy ? <div className="gx-empty"><TopicIcon topic={openTopic} size={32} /><h2>No messages yet</h2></div>
      : <ul className="gx-chat" aria-live="polite">{messages.map(m => { const mine = m.userId === meId; return <li key={m.id} className={"gx-msg" + (mine ? " me" : "")}>{!mine && <Avatar name={m.authorName} size="sm" />}<div className="bb">{!mine && <b>{m.authorName ?? "Member"}</b>}{m.body}<time className="gx-mtime" dateTime={m.createdAt}>{timeAgo(m.createdAt)}</time></div>{!mine && canReport && <button type="button" className="more" aria-label="Message options" onClick={() => openActions({ kind: "message", targetId: m.id })}><Ellipsis size={20} aria-hidden /></button>}</li>; })}</ul>}
    <div ref={endRef} />
    {openTopic.canPost ? <form className="gx-composer" onSubmit={e => { e.preventDefault(); void send(); }}>
      <label htmlFor="topic-message" className="sr-only">{"Message " + openTopic.title}</label>
      <textarea id="topic-message" rows={1} placeholder="Message" value={text} maxLength={GROUP_TOPIC_MESSAGE_MAX} onChange={e => setText(e.target.value)} />
    </form> : <p className="gx-hint-row" role="note">{openTopic.isClosed ? <><Lock size={18} aria-hidden />Closed</> : <><Megaphone size={18} aria-hidden />Leaders only</>}</p>}
    {sheets}
  </section>;
}

/** One topic in the list: icon tile (1) beside the content column (4), with the unread badge inside the content column. */
export function TopicRow({ topic: t, onOpen }: { topic: GroupTopic; onOpen: () => void }) {
  const preview = t.lastMessage ? (t.lastMessage.mine ? "You" : t.lastMessage.authorName ?? "Member") + ": " + t.lastMessage.body : "No messages yet";
  const unread = t.unread >= 99 ? "99+" : String(t.unread);
  return <button type="button" className="gx-topic" onClick={onOpen} aria-label={t.title + (t.unread ? ", " + unread + " unread" : "")}>
    <TopicIcon topic={t} />
    <span className="gx-tbody">
      <span className="gx-trow"><span className="gx-t gx-ttl">{t.title}</span>
        {t.isPinned && <Pin size={14} aria-label="Pinned" />}{t.isClosed && <Lock size={14} aria-label="Closed" />}{t.posting === "leaders" && <Megaphone size={14} aria-label="Leaders post" />}
        {t.lastMessage && <span className="gx-s gx-ttime">{timeAgo(t.lastMessage.createdAt)}</span>}</span>
      <span className="gx-trow"><span className="gx-s gx-tprev">{preview}</span>
        {t.muted && <BellOff size={14} aria-label="Muted" />}
        {t.unread > 0 && <span className={"gx-unread" + (t.muted ? " is-muted" : "")}>{unread}</span>}</span>
    </span>
  </button>;
}
