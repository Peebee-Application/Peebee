"use client";

import { hasPermission } from "@peebee/shared";
import { BellRing, Headset, Paperclip, Send, SlidersHorizontal } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OptionSettingsPanel } from "../../components/OptionSettingsPanel";
import {
  AvatarBadge,
  SegmentedControl,
  StatusPill,
} from "../../components/ui/AdminKit";
import { useSupportAlerts } from "../../components/SupportAlerts";
import { adminRequest, requestErrorMessage } from "../../lib/admin-request";
import { useAuth } from "../../lib/auth-context";
import { enablePush, pushState, type PushState } from "../../lib/push";

type ChatRow = {
  contact: string | null;
  leftOffline: boolean;
  appLabel: string;
  person: string | null;
  id: string;
  status: "waiting" | "human" | "closed";
  agentName: string | null;
  mine: boolean;
  page: string | null;
  waitingSince: string | null;
  startedAt: string;
  updatedAt: string;
  lastText: string | null;
  lastFrom: string | null;
  visitorMessages: number;
};
type Message = {
  id: number;
  from: "user" | "ai" | "agent" | "system";
  text: string;
  at: string;
  agentName?: string;
};
type Detail = {
  contact: string | null;
  leftOffline: boolean;
  appLabel: string;
  person: string | null;
  id: string;
  status: string;
  agentName: string | null;
  mine: boolean;
  page: string | null;
  messages: Message[];
};

const shortTime = (value: string | null) => {
  if (!value) return "";
  const d = new Date(`${value.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
};

export default function SupportChatPage() {
  const { user } = useAuth();
  const role = user?.adminRole ?? null;
  const canManage = hasPermission(role, "settings.manage");
  const canSeeSettings = canManage || hasPermission(role, "settings.view");
  const [tab, setTab] = useState<"inbox" | "settings">("inbox");

  return (
    <div className="space-y-4 px-4 pb-8 pt-4 lg:px-8 lg:pt-5">
      {canSeeSettings && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedControl
            label="Support chat view"
            value={tab}
            onChange={setTab}
            options={[
              { id: "inbox", label: "Inbox" },
              { id: "settings", label: "Settings & AI notes" },
            ]}
          />
          <AlertsBadge />
        </div>
      )}
      {tab === "inbox" ? <Inbox /> : <ChatSettings canManage={canManage} />}
    </div>
  );
}

function AlertsBadge() {
  const support = useSupportAlerts();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const first = setTimeout(
      () => void pushState().then(setState).catch(() => setState("unsupported")),
      0
    );
    return () => clearTimeout(first);
  }, []);

  if (state !== "off") return null;

  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        setState(await enablePush());
        setBusy(false);
      }}
      className="admin-btn-secondary h-9 px-3.5 text-xs font-bold"
    >
      <BellRing className="h-3.5 w-3.5 text-gold" aria-hidden />
      Turn on alerts
      {support.agentsOnline != null ? ` (${support.agentsOnline} online)` : ""}
    </button>
  );
}

type QueueTab = "waiting" | "mine" | "closed";

function Inbox() {
  const [queueTab, setQueueTab] = useState<QueueTab>("waiting");
  const [chats, setChats] = useState<ChatRow[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await adminRequest<{ chats: ChatRow[] }>("/admin/support-chats?view=all");
      setChats(res.chats);
      setError(null);
    } catch (e) {
      setError(requestErrorMessage(e));
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const t = setInterval(() => {
      if (!document.hidden) void load();
    }, 5000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);

  const waitingCount = useMemo(
    () => (chats ?? []).filter((c) => c.status === "waiting").length,
    [chats]
  );

  const visibleChats = useMemo(() => {
    if (!chats) return [];
    if (queueTab === "waiting") return chats.filter((c) => c.status === "waiting");
    if (queueTab === "mine") return chats.filter((c) => c.status === "human" && c.mine);
    return chats.filter((c) => c.status === "closed");
  }, [chats, queueTab]);

  const activeRow = useMemo(
    () => chats?.find((c) => c.id === selected) ?? null,
    [chats, selected]
  );

  return (
    <div className="admin-card grid min-h-[620px] grid-cols-1 overflow-hidden lg:grid-cols-[290px_1fr_270px]">
      {/* Column 1: Queue */}
      <aside className="flex flex-col border-b border-[var(--border-faint)] lg:border-b-0 lg:border-r">
        <div className="space-y-3 border-b border-[var(--border-faint)] p-4">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-base font-extrabold text-ink">Support chat</h1>
            {waitingCount > 0 && <StatusPill tone="amber">{waitingCount} waiting</StatusPill>}
          </div>
          <SegmentedControl
            label="Queue"
            value={queueTab}
            onChange={setQueueTab}
            className="w-full"
            options={[
              { id: "waiting", label: "Waiting" },
              { id: "mine", label: "Mine" },
              { id: "closed", label: "Closed" },
            ]}
          />
        </div>

        {error && <p className="p-3 text-xs text-red-600">{error}</p>}

        <ul className="desktop-scroll flex-1 divide-y divide-[var(--border-faint)] overflow-y-auto">
          {chats === null && !error && (
            <li className="p-4">
              <div className="admin-skeleton h-16 rounded-xl" />
            </li>
          )}
          {chats !== null && visibleChats.length === 0 && (
            <li className="p-6 text-center text-xs text-ink-500">No chats in this queue.</li>
          )}
          {visibleChats.map((c) => {
            const isSelected = selected === c.id;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setSelected(c.id)}
                  className={`relative flex w-full items-start gap-3 px-4 py-3.5 text-left transition ${
                    isSelected
                      ? "bg-[#fbf6e6] dark:bg-gold/10"
                      : "hover:bg-black/[0.02] dark:hover:bg-white/[0.02]"
                  }`}
                >
                  {isSelected && (
                    <span className="absolute bottom-0 left-0 top-0 w-[3px] bg-gold" aria-hidden />
                  )}
                  <AvatarBadge name={c.person ?? c.appLabel} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-bold text-ink">
                        {c.person ?? "Visitor"}
                      </span>
                      <span className="shrink-0 text-[11px] text-ink-500 tabular-nums">
                        {shortTime(c.waitingSince ?? c.updatedAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-ink-500">
                      {c.lastText ?? "No messages yet"}
                    </p>
                  </div>
                  {c.status === "waiting" && c.visitorMessages > 0 && (
                    <span className="mt-1 flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#f6f0d8] px-1.5 text-[10px] font-bold text-[#8f6e13]">
                      {c.visitorMessages}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      {/* Column 2: Conversation */}
      <section className="flex min-h-[420px] flex-col bg-[#faf9f5]/45 dark:bg-transparent">
        {selected ? (
          <Conversation key={selected} id={selected} onChanged={load} />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-sm text-ink-500">
            <Headset className="h-7 w-7 opacity-50" aria-hidden />
            <p>Select a conversation to inspect or reply.</p>
          </div>
        )}
      </section>

      {/* Column 3: Visitor Profile Sidebar */}
      <aside className="hidden flex-col border-l border-[var(--border-faint)] p-5 lg:flex">
        {activeRow ? (
          <div className="space-y-5">
            <div className="flex flex-col items-center text-center">
              <AvatarBadge name={activeRow.person ?? activeRow.appLabel} size="lg" />
              <p className="mt-3 text-sm font-extrabold text-ink">
                {activeRow.person ?? "Guest visitor"}
              </p>
              <StatusPill tone="gold" className="mt-1.5">
                {activeRow.appLabel}
              </StatusPill>
            </div>

            <dl className="divide-y divide-[var(--border-faint)] text-xs">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-ink-500">Contact</dt>
                <dd className="font-bold text-ink">{activeRow.contact ?? "—"}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-ink-500">Messages</dt>
                <dd className="font-bold text-ink tabular-nums">{activeRow.visitorMessages}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-ink-500">Page</dt>
                <dd className="max-w-[140px] truncate font-bold text-ink">
                  {activeRow.page ?? "—"}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-ink-500">Agent</dt>
                <dd className="font-bold text-ink">
                  {activeRow.agentName ?? (activeRow.status === "waiting" ? "Unassigned" : "AI")}
                </dd>
              </div>
            </dl>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center text-center text-xs text-ink-500">
            <SlidersHorizontal className="mb-2 h-5 w-5 opacity-45" aria-hidden />
            Customer details appear here
          </div>
        )}
      </aside>
    </div>
  );
}

function Conversation({
  id,
  onChanged,
}: {
  id: string;
  onChanged: () => void | Promise<void>;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = useRef(0);
  const list = useRef<HTMLOListElement>(null);

  const poll = useCallback(async () => {
    try {
      const d = await adminRequest<Detail>(`/admin/support-chats/${id}?after=${last.current}`);
      setDetail(d);
      if (d.messages.length) {
        last.current = Math.max(last.current, ...d.messages.map((m) => m.id));
        setMessages((l) => [...l, ...d.messages.filter((m) => !l.some((x) => x.id === m.id))]);
      }
    } catch (e) {
      setError(requestErrorMessage(e));
    }
  }, [id]);

  useEffect(() => {
    const first = setTimeout(() => void poll(), 0);
    const t = setInterval(() => {
      if (!document.hidden) void poll();
    }, 3000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [poll]);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages]);

  async function act(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      await adminRequest(`/admin/support-chats/${id}/${path}`, { method: "POST", body });
      await poll();
      await onChanged();
    } catch (e) {
      setError(requestErrorMessage(e));
      await poll();
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setText("");
    await act("messages", { text: body });
  }

  const mine = detail?.status === "human" && detail.mine;

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <AvatarBadge name={detail?.person ?? "Visitor"} />
          <div className="min-w-0">
            <p className="truncate text-sm font-extrabold text-ink">
              {detail?.person ?? "Visitor"}
            </p>
            <p className="truncate text-xs text-ink-500">
              {detail?.appLabel}
              {detail?.page ? ` · ${detail.page}` : ""}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {detail?.status === "waiting" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => act("claim")}
              className="admin-btn-secondary h-9 px-3.5 text-xs font-bold disabled:opacity-50"
            >
              Assign to me
            </button>
          )}
          {(detail?.status === "waiting" || (detail?.status === "human" && mine)) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => act("close")}
              className="admin-btn-dark h-9 px-4 text-xs font-bold disabled:opacity-50"
            >
              Close
            </button>
          )}
        </div>
      </div>

      {/* Message Stream */}
      <ol
        ref={list}
        className="desktop-scroll flex-1 space-y-3 overflow-y-auto p-5"
        aria-live="polite"
        aria-label="Messages"
      >
        {messages.map((m) =>
          m.from === "system" ? (
            <li key={m.id} className="text-center text-[11px] text-ink-500">
              {m.text}
            </li>
          ) : (
            <li
              key={m.id}
              className={`flex ${m.from === "user" ? "justify-start" : "justify-end"}`}
            >
              <div
                className={`max-w-[78%] rounded-2xl px-4 py-3 text-[13.5px] leading-relaxed ${
                  m.from === "user"
                    ? "bg-[#f1efe8] text-ink dark:bg-white/[0.08]"
                    : "bg-[#111111] text-white dark:bg-gold dark:text-ink-gold"
                }`}
              >
                <p className="whitespace-pre-wrap break-words">{m.text}</p>
                <p
                  className={`mt-1.5 text-[10.5px] ${
                    m.from === "user" ? "text-ink-500" : "text-white/55 dark:text-ink-gold/70"
                  }`}
                >
                  {m.from === "ai"
                    ? "AI assistant · "
                    : m.from === "agent"
                      ? `${m.agentName ?? "Agent"} · `
                      : ""}
                  {shortTime(m.at)}
                </p>
              </div>
            </li>
          )
        )}
      </ol>

      {error && (
        <p role="alert" className="px-5 pb-1 text-xs text-red-600">
          {error}
        </p>
      )}

      {/* Composer */}
      {mine ? (
        <form
          onSubmit={send}
          className="flex items-center gap-2 border-t border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3.5"
        >
          <div className="field-box min-w-0 flex-1 rounded-xl border border-[var(--border-faint)]">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={2000}
              placeholder="Write a reply"
              aria-label="Reply"
              className="w-full px-3.5 py-2.5 text-sm text-ink outline-none"
            />
          </div>
          <span
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-faint)] text-ink-500"
            aria-hidden
          >
            <Paperclip className="h-4 w-4" />
          </span>
          <button
            type="submit"
            disabled={busy || !text.trim()}
            className="admin-btn-gold h-10 px-4 text-xs font-extrabold disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" aria-hidden />
            Send
          </button>
        </form>
      ) : (
        <p className="border-t border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-5 py-3.5 text-xs text-ink-500">
          {detail?.status === "waiting"
            ? "Click “Assign to me” to reply to this visitor."
            : detail?.status === "human"
              ? `${detail.agentName ?? "Another agent"} is handling this chat.`
              : "Conversation closed."}
        </p>
      )}
    </div>
  );
}

function ChatSettings({ canManage }: { canManage: boolean }) {
  const [notes, setNotes] = useState<string | null>(null);
  const [builtIn, setBuiltIn] = useState("");
  const [question, setQuestion] = useState("");
  const [reply, setReply] = useState<string | null>(null);
  const [trying, setTrying] = useState(false);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminRequest<{ notes: string; builtIn: string }>("/admin/support-chat/ai-notes")
      .then((r) => {
        setNotes(r.notes);
        setBuiltIn(r.builtIn);
      })
      .catch((e) => setError(requestErrorMessage(e)));
  }, []);

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await adminRequest("/admin/support-chat/ai-notes", { method: "PUT", body: { notes } });
      setSaved(true);
    } catch (e) {
      setError(requestErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function tryIt() {
    setTrying(true);
    setError(null);
    setReply(null);
    try {
      const res = await adminRequest<{ reply: string }>("/admin/support-chat/ai-test", {
        method: "POST",
        body: { question, notes: notes ?? "" },
      });
      setReply(res.reply);
    } catch (e) {
      setError(requestErrorMessage(e));
    } finally {
      setTrying(false);
    }
  }

  return (
    <div className="space-y-5">
      <OptionSettingsPanel module="support" canManage={canManage} />
      <section className="admin-card space-y-4 p-5">
        <div>
          <h2 className="text-base font-extrabold text-ink">AI assistant notes</h2>
          <p className="mt-0.5 text-xs text-ink-500">
            Extra guidance the AI uses when answering website visitors.
          </p>
        </div>
        {error && <p className="text-xs text-red-600">{error}</p>}
        <textarea
          rows={6}
          disabled={!canManage}
          value={notes ?? ""}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Add pricing clarifications, launch notes, or support policies…"
          className="w-full p-3 text-sm"
        />
        {builtIn && (
          <details className="text-xs text-ink-500">
            <summary className="cursor-pointer font-semibold text-ink">
              View built-in knowledge
            </summary>
            <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-[#f5f3ec] p-3 text-[11px] dark:bg-white/[0.04]">
              {builtIn}
            </pre>
          </details>
        )}
        <div className="flex items-center justify-between gap-3">
          {saved ? <span className="text-xs font-semibold text-green">Saved.</span> : <span />}
          {canManage && (
            <button
              type="button"
              disabled={busy}
              onClick={save}
              className="admin-btn-gold h-10 px-5 text-xs font-bold"
            >
              {busy ? "Saving…" : "Save notes"}
            </button>
          )}
        </div>
      </section>

      <section className="admin-card space-y-3 p-5">
        <h2 className="text-sm font-extrabold text-ink">Test the AI assistant</h2>
        <div className="flex gap-2">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a sample visitor question…"
            className="flex-1 px-3 py-2 text-sm"
          />
          <button
            type="button"
            disabled={trying || !question.trim()}
            onClick={tryIt}
            className="admin-btn-secondary h-10 px-4 text-xs font-bold"
          >
            {trying ? "Testing…" : "Test"}
          </button>
        </div>
        {reply && (
          <p className="rounded-xl bg-[#f5f3ec] p-3.5 text-xs leading-relaxed text-ink dark:bg-white/[0.04]">
            {reply}
          </p>
        )}
      </section>
    </div>
  );
}
