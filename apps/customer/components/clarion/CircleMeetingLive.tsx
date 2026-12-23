"use client";

import type {
  CircleMeetingJoinMode,
  ClarionCircleMeetingAgendaItem,
  ClarionCircleMeetingDecision,
  ClarionCircleMeetingDetail,
  ClarionCircleMeetingFollowUp,
  ClarionCircleMeetingMediaCredentials,
  ClarionCircleMeetingParticipantView,
  ClarionCircleMemberView,
} from "@peebee/shared";
import {
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Headphones,
  ListChecks,
  Lock,
  MessageCircle,
  Mic,
  MicOff,
  Pencil,
  Phone,
  PhoneOff,
  Plus,
  Power,
  Printer,
  Reply,
  Send,
  Share2,
  Shield,
  ShieldOff,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { api } from "../../lib/api";
import {
  CircleMeetingAudio,
  type AudioConnectionState,
  type CircleMeetingAudioHandle,
} from "./CircleMeetingAudio";
import "./circle-meeting.css";
import { CcNativeSelect } from "./circles/native";

export function formatCountdown(targetIso: string, nowMs: number): string {
  const diffSec = Math.floor((Date.parse(targetIso) - nowMs) / 1000);
  if (!Number.isFinite(diffSec) || diffSec <= 0) return "Opening now";
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (days > 0) return `Opens in ${days}d ${hours}h`;
  if (hours > 0) return `Opens in ${hours}h ${mins}m`;
  if (mins > 0) return `Opens in ${mins}m ${String(secs).padStart(2, "0")}s`;
  return `Opens in ${secs}s`;
}

export function formatLocalDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatDuration(mins: number | null): string {
  if (!mins || mins < 1) return "—";
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

interface CircleMeetingLiveProps {
  circleId: string;
  circleName: string;
  meetingId: string;
  currentUserId: string;
  currentUserName: string;
  members: ClarionCircleMemberView[];
  open: boolean;
  onClose: () => void;
  onMeetingChanged?: () => void;
}

/**
 * Room-first full-screen Clarion Circle meeting dialog (Peebee Home UI style).
 * - No top Room tabs: the entire screen IS the room with clear Open/Closed states.
 * - Before meeting: closed waiting hero + Agenda (with distinct Comments count vs Reply link + Admin add/edit/remove).
 * - During meeting (outside): open lobby hero + Agenda + Join/Listen (no Discussion until inside).
 * - Inside open room: full-stage audio hero + participants + icon-first bottom dock (Mic, Agenda sheet with live checkmarks, Discussion sheet, Leave, host End).
 * - After meeting: Official Meeting Record (Date/time, Duration, collapsible Attendees, Agenda Reference on top, Executive Summary, Key Takeaways, Decisions, numbered Action Items assigned to specific Circle members, Print PDF / Download / Share).
 */
export function CircleMeetingLive({
  circleId,
  circleName,
  meetingId,
  currentUserId,
  currentUserName,
  members,
  open,
  onClose,
  onMeetingChanged,
}: CircleMeetingLiveProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const audioRef = useRef<CircleMeetingAudioHandle>(null);
  const titleId = useId();

  const [meeting, setMeeting] = useState<ClarionCircleMeetingDetail | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [tickNow, setTickNow] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Live session & bottom sheets
  const [joinedMode, setJoinedMode] = useState<CircleMeetingJoinMode | null>(null);
  const [media, setMedia] = useState<ClarionCircleMeetingMediaCredentials | null>(null);
  const [audioState, setAudioState] = useState<AudioConnectionState>("idle");
  const [muted, setMuted] = useState(true);
  const [speaking, setSpeaking] = useState(false);
  const [jitsiPid, setJitsiPid] = useState<string | null>(null);
  const [offline, setOffline] = useState(() => (typeof navigator !== "undefined" ? !navigator.onLine : false));
  const [activeSheet, setActiveSheet] = useState<"agenda" | "discussion" | "host_controls" | null>(null);
  const [selectedParticipant, setSelectedParticipant] = useState<ClarionCircleMeetingParticipantView | null>(null);

  // Agenda comments (distinct Comments vs Reply toggles) & Admin inline edit
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({});
  const [openReply, setOpenReply] = useState<Record<string, boolean>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [newAgendaText, setNewAgendaText] = useState("");
  const [editingAgendaId, setEditingAgendaId] = useState<string | null>(null);
  const [editingAgendaText, setEditingAgendaText] = useState("");

  // Discussion draft
  const [draftMessage, setDraftMessage] = useState("");

  // Concluded / Archive record UI state
  const [showAttendees, setShowAttendees] = useState(false);
  const [showAgendaRef, setShowAgendaRef] = useState(true);
  const [editingMinutes, setEditingMinutes] = useState(false);
  const [minutesSummary, setMinutesSummary] = useState("");
  const [minutesTakeawaysText, setMinutesTakeawaysText] = useState("");
  const [minutesDecisions, setMinutesDecisions] = useState<ClarionCircleMeetingDecision[]>([]);
  const [minutesFollowUps, setMinutesFollowUps] = useState<ClarionCircleMeetingFollowUp[]>([]);
  const [newDecisionText, setNewDecisionText] = useState("");
  const [newDecisionRef, setNewDecisionRef] = useState("");
  const [newActionText, setNewActionText] = useState("");
  const [newActionUserId, setNewActionUserId] = useState("");
  const [newActionRef, setNewActionRef] = useState("");
  const [newActionDue, setNewActionDue] = useState("");
  const minutesHydratedRef = useRef(false);
  const lastMuteEnforcedRef = useRef<string | null>(null);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => setTickNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open]);

  useEffect(() => {
    const onOff = () => setOffline(true);
    const onOn = () => setOffline(false);
    window.addEventListener("offline", onOff);
    window.addEventListener("online", onOn);
    return () => {
      window.removeEventListener("offline", onOff);
      window.removeEventListener("online", onOn);
    };
  }, []);

  const applyDetail = useCallback(
    (next: ClarionCircleMeetingDetail) => {
      setMeeting(next);
      const srvMs = Date.parse(next.serverNow);
      if (Number.isFinite(srvMs)) setServerOffsetMs(srvMs - Date.now());
      if (!minutesHydratedRef.current && next.minutes) {
        minutesHydratedRef.current = true;
        setMinutesSummary(next.minutes.summary);
        setMinutesTakeawaysText((next.minutes.keyTakeaways ?? []).join("\n"));
        setMinutesDecisions(next.minutes.decisions ?? []);
        setMinutesFollowUps(next.minutes.followUps ?? []);
      }
      const selfPart = next.participants.find((p) => p.userId === currentUserId);
      const enforcedAt = selfPart?.muteEnforcedAt ?? null;
      if (enforcedAt && enforcedAt !== lastMuteEnforcedRef.current) {
        lastMuteEnforcedRef.current = enforcedAt;
        setMuted(true);
        setSpeaking(false);
        setNotice("A host muted your microphone. Tap the mic icon when you are ready to speak.");
      }
      if (next.status === "concluded" || next.status === "cancelled") {
        setJoinedMode(null);
        setMedia(null);
        setMuted(true);
        setSpeaking(false);
        setActiveSheet(null);
      }
    },
    [currentUserId],
  );

  const loadMeeting = useCallback(async () => {
    try {
      const res = await api.clarionCircleMeetingDetail(circleId, meetingId);
      applyDetail(res.meeting);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load meeting details.");
    } finally {
      setLoading(false);
    }
  }, [circleId, meetingId, applyDetail]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    minutesHydratedRef.current = false;
    void api
      .clarionCircleMeetingDetail(circleId, meetingId)
      .then((res) => {
        if (active) {
          applyDetail(res.meeting);
          setError(null);
        }
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "Could not load meeting details.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, circleId, meetingId, applyDetail]);

  const meetingStatus = meeting?.status;
  useEffect(() => {
    if (!open || !meetingStatus) return;
    if (meetingStatus === "concluded" || meetingStatus === "cancelled") return;

    const intervalMs = joinedMode ? 8000 : 12000;
    const timer = window.setInterval(async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      try {
        if (joinedMode && meetingStatus === "active") {
          const res = await api.clarionCircleHeartbeatMeeting(circleId, meetingId, {
            isMuted: muted,
            isSpeaking: speaking,
            joinMode: joinedMode,
            jitsiParticipantId: jitsiPid,
          });
          applyDetail(res.meeting);
        } else {
          await loadMeeting();
        }
      } catch {
        /* transient network error */
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [open, meetingStatus, joinedMode, circleId, meetingId, muted, speaking, jitsiPid, applyDetail, loadMeeting]);

  useEffect(() => {
    if (!open || !joinedMode || !media) return;
    const expMs = Date.parse(media.expiresAt);
    if (!Number.isFinite(expMs)) return;
    const delayMs = Math.max(30_000, expMs - Date.now() - 120_000);
    const timer = window.setTimeout(async () => {
      try {
        const refreshed = await api.clarionCircleRefreshMeetingToken(circleId, meetingId);
        if (refreshed.media) setMedia(refreshed.media);
      } catch {
        setJoinedMode(null);
        setMedia(null);
        setActiveSheet(null);
        setNotice("Your session ended because the meeting closed or access changed.");
        void loadMeeting();
      }
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [open, joinedMode, media, circleId, meetingId, loadMeeting]);

  const myParticipant = meeting?.participants.find((p) => p.userId === currentUserId) ?? null;

  async function handleJoin(mode: CircleMeetingJoinMode) {
    setBusyAction(mode);
    setError(null);
    setNotice(null);
    try {
      const res = await api.clarionCircleJoinMeeting(circleId, meetingId, mode);
      applyDetail(res.meeting);
      setJoinedMode(mode);
      setMuted(true);
      setSpeaking(false);
      setMedia(res.media);
      if (!res.audioReady) {
        setNotice(
          res.audioUnavailableReason === "feature_disabled"
            ? "Live audio is currently disabled by Peebee Admin. You can still follow attendance, agenda, and room discussion."
            : "Live audio credentials are not yet configured by Peebee Admin. Attendance, agenda, and discussion remain available.",
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not join the meeting.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleLeave() {
    audioRef.current?.hangup();
    setJoinedMode(null);
    setMedia(null);
    setMuted(true);
    setSpeaking(false);
    setActiveSheet(null);
    setSelectedParticipant(null);
    try {
      await api.clarionCircleLeaveMeeting(circleId, meetingId);
      await loadMeeting();
      onMeetingChanged?.();
    } catch {
      /* ignore */
    }
  }

  async function handleToggleMute() {
    if (joinedMode !== "participate") return;
    const nextMuted = !muted;
    if (audioRef.current && media) {
      const actualMuted = await audioRef.current.setLocalMuted(nextMuted);
      setMuted(actualMuted);
      if (actualMuted && !nextMuted) {
        setError("Microphone permission is required to unmute.");
      }
    } else {
      setMuted(nextMuted);
    }
    try {
      const res = await api.clarionCircleHeartbeatMeeting(circleId, meetingId, {
        isMuted: nextMuted,
        isSpeaking: false,
        joinMode: joinedMode,
      });
      applyDetail(res.meeting);
    } catch {
      /* ignore */
    }
  }

  async function handleStartMeeting() {
    setBusyAction("start");
    setError(null);
    try {
      const res = await api.clarionCircleStartMeeting(circleId, meetingId);
      applyDetail(res.meeting);
      onMeetingChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open the room.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleEndMeeting() {
    setBusyAction("end");
    setError(null);
    try {
      audioRef.current?.endConference();
      const res = await api.clarionCircleEndMeeting(circleId, meetingId);
      applyDetail(res.meeting);
      setJoinedMode(null);
      setMedia(null);
      setActiveSheet(null);
      setSelectedParticipant(null);
      onMeetingChanged?.();
      setNotice("Room closed. Join access ended — you can now publish the official minutes.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not end the meeting.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleMuteParticipant(targetUserId: string) {
    setBusyAction(`mute-${targetUserId}`);
    setError(null);
    try {
      const res = await api.clarionCircleMuteParticipant(circleId, meetingId, targetUserId);
      applyDetail(res.meeting);
      setSelectedParticipant(null);
      setActiveSheet(null);
      setNotice("Participant muted. Only they can unmute themselves with mic consent.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not mute participant.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleHost(targetUserId: string, grant: boolean) {
    setBusyAction(`host-${targetUserId}`);
    setError(null);
    try {
      const res = grant
        ? await api.clarionCircleGrantHost(circleId, meetingId, targetUserId)
        : await api.clarionCircleRevokeHost(circleId, meetingId, targetUserId);
      applyDetail(res.meeting);
      setSelectedParticipant(null);
      setActiveSheet(null);
      setNotice(grant ? "Meeting host authority granted for this meeting only." : "Meeting host authority revoked.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update host authority.");
    } finally {
      setBusyAction(null);
    }
  }

  async function saveAgendaList(nextAgenda: Array<{ id?: string; text: string; done?: boolean }>) {
    setBusyAction("agenda");
    setError(null);
    try {
      const res = await api.clarionCircleUpdateAgenda(circleId, meetingId, nextAgenda);
      applyDetail(res.meeting);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update agenda.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleAgendaDone(itemId: string) {
    if (!meeting || !meeting.canHost) return;
    const next = meeting.agenda.map((a) => ({
      id: a.id,
      text: a.text,
      done: a.id === itemId ? !a.done : Boolean(a.done),
    }));
    await saveAgendaList(next);
  }

  async function handleAddAgendaItem(e: React.FormEvent) {
    e.preventDefault();
    if (!meeting || !meeting.canManageSchedule || !newAgendaText.trim()) return;
    const next = [
      ...meeting.agenda.map((a) => ({ id: a.id, text: a.text, done: Boolean(a.done) })),
      { text: newAgendaText.trim(), done: false },
    ];
    setNewAgendaText("");
    await saveAgendaList(next);
  }

  async function handleSaveAgendaEdit(e: React.FormEvent, itemId: string) {
    e.preventDefault();
    if (!meeting || !meeting.canManageSchedule || !editingAgendaText.trim()) return;
    const next = meeting.agenda.map((a) => ({
      id: a.id,
      text: a.id === itemId ? editingAgendaText.trim() : a.text,
      done: Boolean(a.done),
    }));
    setEditingAgendaId(null);
    setEditingAgendaText("");
    await saveAgendaList(next);
  }

  async function handleDeleteAgendaItem(itemId: string) {
    if (!meeting || !meeting.canManageSchedule) return;
    const next = meeting.agenda
      .filter((a) => a.id !== itemId)
      .map((a) => ({ id: a.id, text: a.text, done: Boolean(a.done) }));
    if (editingAgendaId === itemId) setEditingAgendaId(null);
    await saveAgendaList(next);
  }

  async function handlePostAgendaComment(e: React.FormEvent, agendaItemId: string) {
    e.preventDefault();
    const text = (commentDrafts[agendaItemId] ?? "").trim();
    if (!text) return;
    setBusyAction(`comment-${agendaItemId}`);
    setError(null);
    try {
      await api.clarionCirclePostAgendaComment(circleId, meetingId, agendaItemId, text);
      setCommentDrafts((prev) => ({ ...prev, [agendaItemId]: "" }));
      setOpenReply((prev) => ({ ...prev, [agendaItemId]: false }));
      setOpenComments((prev) => ({ ...prev, [agendaItemId]: true }));
      await loadMeeting();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not post comment.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePostMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!draftMessage.trim()) return;
    setBusyAction("message");
    setError(null);
    try {
      await api.clarionCirclePostMessage(circleId, meetingId, draftMessage.trim());
      setDraftMessage("");
      await loadMeeting();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send message.");
    } finally {
      setBusyAction(null);
    }
  }

  async function persistMinutes(
    overrides?: {
      summary?: string;
      keyTakeaways?: string[];
      decisions?: ClarionCircleMeetingDecision[];
      followUps?: ClarionCircleMeetingFollowUp[];
      publish?: boolean;
    },
  ) {
    setBusyAction("minutes");
    setError(null);
    try {
      const summary = overrides?.summary ?? minutesSummary;
      const keyTakeaways =
        overrides?.keyTakeaways ??
        minutesTakeawaysText
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean);
      const decisions = overrides?.decisions ?? minutesDecisions;
      const followUps = overrides?.followUps ?? minutesFollowUps;
      const publish = overrides?.publish ?? (meeting?.minutes?.status === "published");

      const res = await api.clarionCircleSaveMinutes(circleId, meetingId, {
        summary,
        keyTakeaways,
        decisions,
        followUps,
        publish,
      });
      setMinutesSummary(res.minutes.summary);
      setMinutesTakeawaysText(res.minutes.keyTakeaways.join("\n"));
      setMinutesDecisions(res.minutes.decisions);
      setMinutesFollowUps(res.minutes.followUps);
      setEditingMinutes(false);
      await loadMeeting();
      setNotice(publish ? "Minutes published to the Circle." : "Minutes updated.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save minutes.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCiteAgendaInMinutes(agendaItem: ClarionCircleMeetingAgendaItem) {
    if (!meeting?.canHost) return;
    const nextDecisions = [
      ...minutesDecisions,
      { text: `Discussed: ${agendaItem.text}`, agendaRef: agendaItem.id },
    ];
    setMinutesDecisions(nextDecisions);
    await persistMinutes({ decisions: nextDecisions });
  }

  async function handleAddActionItem(e: React.FormEvent) {
    e.preventDefault();
    if (!meeting?.canHost || !newActionText.trim()) return;
    const chosen = members.find((m) => m.userId === newActionUserId) ?? members[0];
    const nextFollowUps: ClarionCircleMeetingFollowUp[] = [
      ...minutesFollowUps,
      {
        item: newActionText.trim(),
        assigneeUserId: chosen?.userId ?? null,
        assigneeName: chosen?.displayName ?? null,
        dueDate: newActionDue.trim() || null,
        agendaRef: newActionRef || null,
      },
    ];
    setNewActionText("");
    setNewActionDue("");
    setMinutesFollowUps(nextFollowUps);
    await persistMinutes({ followUps: nextFollowUps });
  }

  async function handleReassignActionItem(index: number, userId: string) {
    if (!meeting?.canHost) return;
    const chosen = members.find((m) => m.userId === userId);
    if (!chosen) return;
    const nextFollowUps = minutesFollowUps.map((f, idx) =>
      idx === index ? { ...f, assigneeUserId: chosen.userId, assigneeName: chosen.displayName } : f,
    );
    setMinutesFollowUps(nextFollowUps);
    await persistMinutes({ followUps: nextFollowUps });
  }

  function agendaLabel(refId?: string | null): string {
    if (!refId || !meeting) return "";
    const idx = meeting.agenda.findIndex((a) => a.id === refId);
    return idx >= 0 ? `Agenda #${idx + 1}: ${meeting.agenda[idx].text}` : "";
  }

  function handlePrintPdf() {
    if (typeof window !== "undefined") window.print();
  }

  function handleDownloadMinutes() {
    if (!meeting) return;
    const m = meeting.minutes;
    const lines = [
      "PEEBEE CLARION · CIRCLE MEETING RECORD",
      `Circle: ${circleName}`,
      `Meeting: ${meeting.title}`,
      `Date & time: ${formatLocalDateTime(meeting.scheduledStartAt)}`,
      `Duration: ${formatDuration(meeting.durationMinutes)}`,
      `Attendees: ${meeting.attendeeCount}`,
      "",
      "AGENDA",
      ...meeting.agenda.map((a, i) => `${i + 1}. [${a.done ? "Discussed" : "Deferred"}] ${a.text}`),
      "",
      "EXECUTIVE SUMMARY",
      m?.summary || "No summary recorded.",
      "",
      "KEY TAKEAWAYS",
      ...(m?.keyTakeaways?.length ? m.keyTakeaways.map((t) => `- ${t}`) : ["None"]),
      "",
      "KEY DECISIONS",
      ...(m?.decisions?.length
        ? m.decisions.map((d) => `- ${d.text}${d.agendaRef ? ` (${agendaLabel(d.agendaRef)})` : ""}`)
        : ["None"]),
      "",
      "ACTION ITEMS",
      ...(m?.followUps?.length
        ? m.followUps.map(
            (f, i) =>
              `${i + 1}. ${f.item}${f.assigneeName ? ` — ${f.assigneeName}` : ""}${f.dueDate ? ` (Due ${f.dueDate})` : ""}${f.agendaRef ? ` [${agendaLabel(f.agendaRef)}]` : ""}`,
          )
        : ["None"]),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${circleName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-minutes.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
    setNotice("Minutes downloaded.");
  }

  async function handleShareMinutes() {
    if (!meeting) return;
    const text = `${circleName} · ${meeting.title}\n${meeting.minutes?.summary || "Meeting concluded."}`;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: `${circleName} Minutes`, text });
        return;
      } catch {
        /* user cancelled */
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Minutes summary copied for sharing.");
    } catch {
      setNotice("Use Print PDF or Download to save and share the minutes.");
    }
  }

  function renderAgendaList({ allowCheckmark }: { allowCheckmark: boolean }) {
    if (!meeting) return null;
    return (
      <div className="clm-stack">
        {meeting.agenda.length === 0 ? (
          <p className="clr-meeting-muted" style={{ margin: 0 }}>No agenda points added yet.</p>
        ) : (
          meeting.agenda.map((item, idx) => {
            const comments = item.comments ?? [];
            const showComments = Boolean(openComments[item.id]);
            const showReply = Boolean(openReply[item.id]);
            const isEditing = editingAgendaId === item.id;
            return (
              <div key={item.id} className="clm-agenda-card">
                <div className="clm-agenda-top">
                  {allowCheckmark ? (
                    <button
                      type="button"
                      className="clm-check-btn"
                      aria-pressed={Boolean(item.done)}
                      aria-label={item.done ? "Unmark discussed" : "Mark discussed"}
                      disabled={!meeting.canHost || busyAction === "agenda"}
                      onClick={() => handleToggleAgendaDone(item.id)}
                    >
                      {item.done ? <Check size={14} aria-hidden /> : null}
                    </button>
                  ) : (
                    <strong style={{ color: "rgb(var(--color-gold))", fontSize: ".8rem", marginTop: 2 }}>
                      {idx + 1}.
                    </strong>
                  )}

                  <div style={{ flex: 1, minWidth: 0 }}>
                    {isEditing ? (
                      <form onSubmit={(e) => handleSaveAgendaEdit(e, item.id)}>
                        <div className="clm-pill-box">
                          <input
                            type="text"
                            value={editingAgendaText}
                            maxLength={240}
                            onChange={(e) => setEditingAgendaText(e.target.value)}
                            aria-label="Edit agenda point"
                            autoFocus
                          />
                          <button type="submit" aria-label="Save agenda point" title="Save">
                            <Check size={16} aria-hidden />
                          </button>
                          <button
                            type="button"
                            aria-label="Cancel edit"
                            title="Cancel"
                            style={{ color: "rgb(var(--color-ink-500))" }}
                            onClick={() => setEditingAgendaId(null)}
                          >
                            <X size={16} aria-hidden />
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
                        <span
                          style={{
                            fontSize: ".88rem",
                            fontWeight: 650,
                            textDecoration: item.done && allowCheckmark ? "line-through" : "none",
                            opacity: item.done && allowCheckmark ? 0.7 : 1,
                          }}
                        >
                          {item.text}
                        </span>
                        {meeting.canManageSchedule && (
                          <div style={{ display: "flex", gap: 2, flex: "none" }}>
                            <button
                              type="button"
                              className="clm-icon-btn clm-icon-btn--ghost"
                              aria-label="Edit agenda point"
                              title="Edit"
                              onClick={() => {
                                setEditingAgendaId(item.id);
                                setEditingAgendaText(item.text);
                              }}
                            >
                              <Pencil size={14} aria-hidden />
                            </button>
                            <button
                              type="button"
                              className="clm-icon-btn clm-icon-btn--ghost"
                              aria-label="Remove agenda point"
                              title="Remove"
                              onClick={() => handleDeleteAgendaItem(item.id)}
                            >
                              <Trash2 size={14} aria-hidden />
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Distinct Comments count button vs Reply button (with "Reply" text label) */}
                    <div className="clm-agenda-actions">
                      {item.done && allowCheckmark && (
                        <span style={{ fontSize: ".74rem", fontWeight: 750, color: "rgb(var(--color-gold))" }}>
                          ✓ Discussed
                        </span>
                      )}
                      {comments.length > 0 && (
                        <button
                          type="button"
                          className="clm-link-btn"
                          aria-expanded={showComments}
                          aria-label={`View ${comments.length} comments`}
                          onClick={() =>
                            setOpenComments((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                          }
                        >
                          <MessageCircle size={14} aria-hidden />
                          <span>{comments.length}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="clm-link-btn clm-link-btn--gold"
                        aria-expanded={showReply}
                        onClick={() =>
                          setOpenReply((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                        }
                      >
                        <Reply size={14} aria-hidden />
                        <span>Reply</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Modern Comments Thread (only shown when Comments count is clicked) */}
                {showComments && comments.length > 0 && (
                  <div className="clm-stack" style={{ gap: 8, paddingTop: 6, borderTop: "1px solid var(--border-faint)" }}>
                    {comments.map((c) => (
                      <div key={c.id} className="clm-comment-row">
                        <span className="clm-person-avatar" style={{ width: 28, height: 28, fontSize: ".68rem" }} aria-hidden>
                          {initials(c.authorName)}
                        </span>
                        <div className="clm-comment-bubble">
                          <header>
                            <strong>{c.authorName}</strong>
                            <time dateTime={c.createdAt}>{formatLocalDateTime(c.createdAt)}</time>
                          </header>
                          <p>{c.body}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Reply Composer with Send icon inside the single-solid-colour pill box (only shown when Reply is clicked) */}
                {showReply && (
                  <form
                    onSubmit={(e) => handlePostAgendaComment(e, item.id)}
                    style={{ display: "flex", alignItems: "center", gap: 8, paddingLeft: 18, paddingTop: 6, borderTop: "1px solid var(--border-faint)" }}
                  >
                    <span
                      className="clm-person-avatar"
                      style={{ width: 28, height: 28, fontSize: ".68rem", background: "rgb(var(--color-gold))", color: "rgb(var(--color-ink-gold))" }}
                      aria-hidden
                    >
                      {initials(currentUserName)}
                    </span>
                    <div className="clm-pill-box" style={{ flex: 1 }}>
                      <input
                        type="text"
                        value={commentDrafts[item.id] ?? ""}
                        maxLength={500}
                        placeholder="Add a comment…"
                        onChange={(e) =>
                          setCommentDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        autoFocus
                      />
                      <button
                        type="submit"
                        aria-label="Post reply"
                        title="Post reply"
                        disabled={busyAction === `comment-${item.id}`}
                      >
                        <Send size={16} aria-hidden />
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })
        )}

        {/* Circle Admin: Add agenda item (single-solid-colour pill box with Plus inside) */}
        {meeting.canManageSchedule && (
          <form onSubmit={handleAddAgendaItem}>
            <div className="clm-pill-box clm-pill-box--muted">
              <input
                type="text"
                value={newAgendaText}
                maxLength={240}
                placeholder="Admin: add agenda point…"
                onChange={(e) => setNewAgendaText(e.target.value)}
              />
              <button type="submit" aria-label="Add agenda point" title="Add agenda point" disabled={busyAction === "agenda"}>
                <Plus size={18} aria-hidden />
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  const serverNowMs = tickNow + serverOffsetMs;
  const scheduled = meeting?.status === "scheduled";
  const live = meeting?.status === "active";
  const concluded = meeting?.status === "concluded";
  const cancelled = meeting?.status === "cancelled";
  const inRoom = Boolean(live && joinedMode);
  const openLobby = Boolean(live && !joinedMode);

  const activeParticipants = (meeting?.participants ?? []).filter((p) => p.status !== "left");
  const speakingParticipant = activeParticipants.find((p) => p.isSpeaking && !p.isMuted);
  const discussedCount = (meeting?.agenda ?? []).filter((a) => a.done).length;
  const totalAgenda = meeting?.agenda.length ?? 0;

  return (
    <dialog
      ref={dialogRef}
      className="clr-meeting-room clm-room-dialog"
      aria-labelledby={titleId}
      onClose={() => {
        if (joinedMode) void handleLeave();
        onClose();
      }}
    >
      <div className="clr-meeting-frame">
        {/* Clean Room Header — NO top tabs */}
        <header className="clr-meeting-header" style={{ borderBottom: "none" }}>
          <div style={{ minWidth: 0 }}>
            <p
              className="clr-meeting-kicker"
              style={{ color: live ? "rgb(var(--color-gold))" : undefined }}
            >
              {live
                ? `ROOM OPEN · ${circleName.toUpperCase()}`
                : scheduled
                  ? `ROOM CLOSED · UPCOMING`
                  : concluded
                    ? `ROOM CLOSED · CONCLUDED`
                    : `MEETING CANCELLED`}
            </p>
            <h2 id={titleId}>{meeting?.title || "Circle Meeting"}</h2>
          </div>
          <button
            className="clr-meeting-close clm-no-print"
            type="button"
            aria-label="Close meeting room"
            onClick={() => dialogRef.current?.close()}
          >
            <X size={20} aria-hidden />
          </button>
        </header>

        <div className="clr-meeting-scroll">
          {loading && !meeting ? (
            <p className="clr-meeting-muted" role="status">Loading private room…</p>
          ) : meeting ? (
            <div className="clm-stack">
              {notice && (
                <div className="clm-banner clm-no-print" role="status">
                  <span>{notice}</span>
                  <button
                    type="button"
                    className="clm-icon-btn clm-icon-btn--ghost"
                    aria-label="Dismiss"
                    onClick={() => setNotice(null)}
                  >
                    <X size={16} aria-hidden />
                  </button>
                </div>
              )}

              {error && (
                <div className="clm-banner clm-banner--warn clm-no-print" role="alert">
                  <span>{error}</span>
                </div>
              )}

              {/* PHASE 1: BEFORE MEETING (Closed room + Agenda preview; NO Minutes, NO Discussion) */}
              {scheduled && (
                <>
                  <section className="clm-hero clm-hero--closed">
                    <div className="clm-hero-row">
                      <span className="clm-glass-chip"><Lock size={14} aria-hidden /> Room closed</span>
                      <span className="clm-glass-chip" style={{ color: "rgb(var(--color-gold))" }}>
                        {formatCountdown(meeting.scheduledStartAt, serverNowMs)}
                      </span>
                    </div>
                    <div>
                      <strong style={{ fontSize: "1.12rem", display: "block" }}>
                        {formatLocalDateTime(meeting.scheduledStartAt)}
                      </strong>
                      <p style={{ margin: "4px 0 0", fontSize: ".8rem", opacity: 0.78 }}>
                        Host: {meeting.designatedHostName || "Circle Admin"}
                        {meeting.autoStart ? " · Auto-opens on time (mics muted)" : ""}
                      </p>
                    </div>
                  </section>

                  <section className="clm-panel" aria-label="Meeting agenda">
                    <div className="clm-hero-row">
                      <strong style={{ fontSize: "1rem" }}>Agenda</strong>
                      <span style={{ fontSize: ".76rem", color: "rgb(var(--color-ink-500))" }}>
                        {totalAgenda} {totalAgenda === 1 ? "item" : "items"}
                      </span>
                    </div>
                    {renderAgendaList({ allowCheckmark: false })}
                  </section>
                </>
              )}

              {/* PHASE 2: ROOM OPEN, NOT YET INSIDE (Door open + Agenda; NO Discussion until inside, NO Minutes) */}
              {openLobby && (
                <>
                  <section className="clm-hero" style={{ textAlign: "center" }}>
                    <div style={{ display: "flex", justifyContent: "center" }}>
                      <span className="clm-glass-chip">
                        <span className="clm-live-dot" aria-hidden />
                        Room is open · {activeParticipants.length} inside
                      </span>
                    </div>
                    <div>
                      <strong style={{ fontSize: "1.25rem", display: "block" }}>Step inside to join the Circle</strong>
                      <p style={{ margin: "6px 0 0", fontSize: ".82rem", opacity: 0.78 }}>
                        Room discussion is visible once you enter. Your microphone starts muted.
                      </p>
                    </div>
                  </section>

                  <section className="clm-panel" aria-label="Meeting agenda">
                    <strong style={{ fontSize: ".95rem" }}>Agenda</strong>
                    {renderAgendaList({ allowCheckmark: false })}
                  </section>
                </>
              )}

              {/* PHASE 3: INSIDE THE OPEN ROOM (Room has full preeminence; Agenda & Discussion in bottom dock) */}
              {inRoom && (
                <>
                  <section className="clm-hero">
                    <div className="clm-hero-row">
                      <span className="clm-glass-chip">
                        <span className="clm-live-dot" aria-hidden />
                        {offline || audioState === "reconnecting"
                          ? "Reconnecting…"
                          : audioState === "connected"
                            ? "Live audio"
                            : "Connected"}
                      </span>
                      <span className="clm-glass-chip">{activeParticipants.length} in room</span>
                    </div>

                    <div className="clm-speak-stage">
                      <div
                        className="clm-speak-avatar"
                        data-speaking={speakingParticipant ? "true" : "false"}
                        aria-hidden
                      >
                        {speakingParticipant ? initials(speakingParticipant.displayName) : "•"}
                      </div>
                      <strong style={{ fontSize: "1.05rem" }}>
                        {speakingParticipant ? speakingParticipant.displayName : "Room is quiet"}
                      </strong>
                      <small style={{ fontSize: ".78rem", opacity: 0.75 }}>
                        {offline || audioState === "reconnecting" ? (
                          <>
                            <WifiOff size={13} style={{ display: "inline", marginRight: 4 }} aria-hidden />
                            Restoring connection…
                          </>
                        ) : speakingParticipant ? (
                          "Speaking live"
                        ) : (
                          "Tap the mic icon below when ready to speak"
                        )}
                      </small>
                    </div>
                  </section>

                  <section className="clm-panel" aria-label="Connected participants">
                    <div className="clm-hero-row">
                      <strong style={{ fontSize: ".95rem" }}>In the room</strong>
                      <span style={{ fontSize: ".76rem", color: "rgb(var(--color-ink-500))" }}>
                        {meeting.canHost ? "Tap a member to moderate" : `Host: ${meeting.activeHostName || meeting.designatedHostName || "Circle Admin"}`}
                      </span>
                    </div>

                    <ul className="clm-people-grid">
                      {activeParticipants.map((p) => {
                        const isSelf = p.userId === currentUserId;
                        const canMod = meeting.canHost && !isSelf;
                        return (
                          <li key={p.userId}>
                            <button
                              type="button"
                              className="clm-person-tile"
                              data-speaking={p.isSpeaking && !p.isMuted ? "true" : "false"}
                              disabled={!canMod}
                              onClick={() => {
                                if (canMod) {
                                  setSelectedParticipant(p);
                                  setActiveSheet("host_controls");
                                }
                              }}
                            >
                              <span className="clm-person-avatar" aria-hidden>{initials(p.displayName)}</span>
                              <b style={{ fontSize: ".78rem", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {p.displayName}{isSelf ? " (You)" : ""}
                              </b>
                              <small style={{ fontSize: ".7rem", color: p.isSpeaking && !p.isMuted ? "rgb(var(--color-gold))" : "rgb(var(--color-ink-500))" }}>
                                {p.status === "reconnecting"
                                  ? "Reconnecting"
                                  : p.joinMode === "listen"
                                    ? "Listening"
                                    : p.isSpeaking && !p.isMuted
                                      ? "Speaking"
                                      : "Muted"}
                                {p.isMeetingHost ? " · Host" : ""}
                              </small>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                </>
              )}

              {/* PHASE 4: CONCLUDED / ARCHIVE RECORD (Date/time, Duration, Attendees, Agenda Ref ON TOP, Summary, Key Takeaways, Decisions, Numbered Action Items, Print PDF/Download/Share) */}
              {concluded && (
                <>
                  <section className="clm-hero">
                    <div className="clm-hero-row">
                      <span className="clm-glass-chip"><Lock size={14} aria-hidden /> Meeting Record</span>
                      <div className="clm-no-print" style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="clm-icon-btn clm-icon-btn--gold"
                          aria-label="Print to PDF"
                          title="Print to PDF"
                          onClick={handlePrintPdf}
                        >
                          <Printer size={18} aria-hidden />
                        </button>
                        <button
                          type="button"
                          className="clm-icon-btn clm-icon-btn--glass"
                          aria-label="Download minutes"
                          title="Download minutes"
                          onClick={handleDownloadMinutes}
                        >
                          <Download size={18} aria-hidden />
                        </button>
                        <button
                          type="button"
                          className="clm-icon-btn clm-icon-btn--glass"
                          aria-label="Share minutes"
                          title="Share minutes"
                          onClick={handleShareMinutes}
                        >
                          <Share2 size={18} aria-hidden />
                        </button>
                      </div>
                    </div>

                    <div>
                      <p style={{ margin: 0, fontSize: ".72rem", fontWeight: 750, letterSpacing: ".08em", textTransform: "uppercase", opacity: 0.65 }}>
                        {circleName} · Host: {meeting.activeHostName || meeting.designatedHostName || "Circle Admin"}
                      </p>
                      <strong style={{ fontSize: "1.3rem", display: "block", marginTop: 2 }}>{meeting.title}</strong>
                      <p style={{ margin: "3px 0 0", fontSize: ".78rem", opacity: 0.78 }}>
                        {formatLocalDateTime(meeting.startedAt || meeting.scheduledStartAt)}
                      </p>
                    </div>

                    <div className="clm-metrics-3">
                      <div className="clm-metric-box">
                        <small>Duration</small>
                        <strong>{formatDuration(meeting.durationMinutes)}</strong>
                      </div>
                      <button
                        type="button"
                        className="clm-metric-box"
                        style={{ border: "1px solid rgb(255 255 255 / .14)", minHeight: "auto" }}
                        onClick={() => setShowAttendees((s) => !s)}
                      >
                        <small>Attendees</small>
                        <strong style={{ color: "rgb(var(--color-gold))" }}>
                          {meeting.attendeeCount} / {Math.max(members.length, meeting.attendeeCount)}
                        </strong>
                      </button>
                      <div className="clm-metric-box">
                        <small>Agenda</small>
                        <strong>{discussedCount} / {totalAgenda}</strong>
                      </div>
                    </div>
                  </section>

                  {/* Collapsible Attendees Record (never shows phone numbers) */}
                  <section className="clm-panel" aria-label="Meeting attendees">
                    <div className="clm-hero-row">
                      <div>
                        <strong style={{ fontSize: ".92rem", display: "block" }}>Attendees</strong>
                        <span style={{ fontSize: ".75rem", color: "rgb(var(--color-ink-500))" }}>
                          {meeting.attendeeCount} {meeting.attendeeCount === 1 ? "member" : "members"} joined
                        </span>
                      </div>
                      <button
                        type="button"
                        className="clm-icon-btn clm-no-print"
                        aria-label="Toggle attendees"
                        onClick={() => setShowAttendees((s) => !s)}
                      >
                        {showAttendees ? <ChevronUp size={17} aria-hidden /> : <ChevronDown size={17} aria-hidden />}
                      </button>
                    </div>
                    {showAttendees && (
                      meeting.participants.length > 0 ? (
                        <ul className="clm-people-grid">
                          {meeting.participants.map((p) => (
                            <li key={p.userId} className="clm-agenda-card" style={{ padding: 10 }}>
                              <strong style={{ fontSize: ".8rem" }}>{p.displayName}</strong>
                              <small style={{ fontSize: ".7rem", color: "rgb(var(--color-ink-500))" }}>
                                {p.isMeetingHost ? "Host" : p.joinMode === "listen" ? "Listened" : "Member"}
                              </small>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="clr-meeting-muted" style={{ margin: 0 }}>No attendance recorded.</p>
                      )
                    )}
                  </section>

                  {/* 1. AGENDA REFERENCE ON TOP */}
                  {meeting.agenda.length > 0 && (
                    <section className="clm-panel" aria-label="Agenda reference">
                      <div className="clm-hero-row">
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <span className="clr-meeting-card-icon" style={{ width: 36, height: 36, borderRadius: 12 }}>
                            <ListChecks size={18} aria-hidden />
                          </span>
                          <div>
                            <strong style={{ fontSize: ".92rem", display: "block" }}>Agenda Reference</strong>
                            <span style={{ fontSize: ".74rem", color: "rgb(var(--color-ink-500))" }}>
                              {discussedCount} of {totalAgenda} discussed
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="clm-icon-btn clm-no-print"
                          aria-label="Toggle agenda reference"
                          onClick={() => setShowAgendaRef((s) => !s)}
                        >
                          {showAgendaRef ? <ChevronUp size={17} aria-hidden /> : <ChevronDown size={17} aria-hidden />}
                        </button>
                      </div>

                      {showAgendaRef && (
                        <div className="clm-stack" style={{ gap: 8 }}>
                          {meeting.agenda.map((a, i) => (
                            <div
                              key={a.id}
                              className="clm-agenda-card"
                              style={{ display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}
                            >
                              <div style={{ display: "flex", alignItems: "flex-start", gap: 10, minWidth: 0 }}>
                                <span
                                  className="clm-num-badge"
                                  style={
                                    a.done
                                      ? undefined
                                      : { background: "rgb(var(--surface-card))", color: "rgb(var(--color-ink-500))", border: "1px solid var(--border-faint)" }
                                  }
                                >
                                  {a.done ? <Check size={13} aria-hidden /> : i + 1}
                                </span>
                                <div style={{ minWidth: 0 }}>
                                  <strong style={{ fontSize: ".82rem", display: "block" }}>
                                    Agenda #{i + 1} · {a.text}
                                  </strong>
                                  <small style={{ fontSize: ".72rem", color: a.done ? "rgb(var(--color-gold))" : "rgb(var(--color-ink-500))" }}>
                                    {a.done ? "Discussed during meeting" : "Deferred"}
                                  </small>
                                </div>
                              </div>
                              {meeting.canHost && (
                                <button
                                  type="button"
                                  className="clm-icon-btn clm-no-print"
                                  style={{ background: "rgb(var(--color-gold) / .2)" }}
                                  aria-label={`Reference Agenda #${i + 1} in minutes`}
                                  title="Reference in minutes"
                                  onClick={() => handleCiteAgendaInMinutes(a)}
                                >
                                  <BookmarkPlus size={16} aria-hidden />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  )}

                  {/* 2. EXECUTIVE SUMMARY */}
                  <section className="clm-panel" aria-label="Executive summary">
                    <div className="clm-hero-row">
                      <span className="clr-meeting-kicker" style={{ color: "rgb(var(--color-gold))" }}>EXECUTIVE SUMMARY</span>
                      {meeting.canHost && (
                        <button
                          type="button"
                          className="clm-icon-btn clm-icon-btn--ghost clm-no-print"
                          aria-label="Edit minutes"
                          title="Edit minutes"
                          onClick={() => setEditingMinutes((s) => !s)}
                        >
                          <Pencil size={15} aria-hidden />
                        </button>
                      )}
                    </div>
                    {editingMinutes && meeting.canHost ? (
                      <form
                        className="clm-field-grid clm-no-print"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void persistMinutes({ publish: true });
                        }}
                      >
                        <label>
                          Summary
                          <textarea
                            value={minutesSummary}
                            maxLength={4000}
                            onChange={(e) => setMinutesSummary(e.target.value)}
                            placeholder="Write the official meeting summary…"
                            required
                          />
                        </label>
                        <label>
                          Key takeaways (one per line)
                          <textarea
                            value={minutesTakeawaysText}
                            maxLength={2000}
                            onChange={(e) => setMinutesTakeawaysText(e.target.value)}
                            placeholder="Key outcomes members should remember"
                          />
                        </label>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button type="button" onClick={() => persistMinutes({ publish: false })} disabled={busyAction === "minutes"}>
                            Save draft
                          </button>
                          <button type="submit" className="clr-meeting-primary" disabled={busyAction === "minutes"}>
                            Publish minutes
                          </button>
                        </div>
                      </form>
                    ) : (
                      <p className="clm-summary-quote">
                        {meeting.minutes?.summary || (meeting.canHost ? "Tap the edit icon to record and publish official minutes." : "Minutes have not been published yet.")}
                      </p>
                    )}
                  </section>

                  {/* 3. KEY TAKEAWAYS */}
                  {(meeting.minutes?.keyTakeaways?.length ?? 0) > 0 && (
                    <section className="clm-panel" aria-label="Key takeaways">
                      <div className="clm-hero-row">
                        <span className="clr-meeting-kicker" style={{ color: "rgb(var(--color-gold))" }}>KEY TAKEAWAYS</span>
                        <span style={{ fontSize: ".76rem", fontWeight: 700, color: "rgb(var(--color-ink-500))" }}>
                          {meeting.minutes!.keyTakeaways.length}
                        </span>
                      </div>
                      <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 8 }}>
                        {meeting.minutes!.keyTakeaways.map((t, i) => (
                          <li key={i} className="clm-agenda-card" style={{ display: "flex", flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
                            <span style={{ width: 8, height: 8, borderRadius: 999, background: "rgb(var(--color-gold))", marginTop: 6, flex: "none" }} aria-hidden />
                            <span style={{ fontSize: ".86rem", fontWeight: 550 }}>{t}</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {/* 4. KEY DECISIONS (Single-line truncated Agenda Reference pill ON TOP) */}
                  <section className="clm-panel" aria-label="Key decisions">
                    <div className="clm-hero-row">
                      <span className="clr-meeting-kicker">KEY DECISIONS</span>
                      <span style={{ fontSize: ".76rem", fontWeight: 750, color: "rgb(var(--color-gold))" }}>
                        {minutesDecisions.length}
                      </span>
                    </div>
                    {minutesDecisions.length > 0 ? (
                      <div className="clm-stack" style={{ gap: 8 }}>
                        {minutesDecisions.map((d, i) => (
                          <div key={i} className="clm-agenda-card">
                            {d.agendaRef && agendaLabel(d.agendaRef) && (
                              <div className="clm-ref-wrap">
                                <span className="clm-ref-pill" title={agendaLabel(d.agendaRef)}>
                                  {agendaLabel(d.agendaRef)}
                                </span>
                              </div>
                            )}
                            <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                              <span className="clm-num-badge" style={{ width: 20, height: 20 }} aria-hidden>
                                <Check size={12} />
                              </span>
                              <span style={{ fontSize: ".86rem", fontWeight: 650 }}>{d.text}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="clr-meeting-muted" style={{ margin: 0 }}>No decisions recorded yet.</p>
                    )}

                    {meeting.canHost && (
                      <form
                        className="clm-no-print clm-stack"
                        style={{ gap: 8, paddingTop: 8, borderTop: "1px solid var(--border-faint)" }}
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!newDecisionText.trim()) return;
                          const next = [...minutesDecisions, { text: newDecisionText.trim(), agendaRef: newDecisionRef || null }];
                          setNewDecisionText("");
                          setMinutesDecisions(next);
                          void persistMinutes({ decisions: next });
                        }}
                      >
                        <div className="clm-pill-box clm-pill-box--muted">
                          <input
                            type="text"
                            value={newDecisionText}
                            placeholder="Record a decision…"
                            onChange={(e) => setNewDecisionText(e.target.value)}
                          />
                          <button type="submit" aria-label="Add decision" title="Add decision">
                            <Plus size={18} aria-hidden />
                          </button>
                        </div>
                        {meeting.agenda.length > 0 && (
                          <CcNativeSelect
                            aria-label="Reference agenda point for decision"
                            value={newDecisionRef}
                            onChange={(e) => setNewDecisionRef(e.target.value)}
                            style={{ minHeight: 38, borderRadius: 12, padding: "0 10px", background: "rgb(var(--surface-muted))", border: "1px solid var(--border-faint)", color: "rgb(var(--color-ink))", fontSize: ".76rem" }}
                          >
                            <option value="">No agenda reference</option>
                            {meeting.agenda.map((a, idx) => (
                              <option key={a.id} value={a.id}>Agenda #{idx + 1}: {a.text}</option>
                            ))}
                          </CcNativeSelect>
                        )}
                      </form>
                    )}
                  </section>

                  {/* 5. NUMBERED ACTION ITEMS ASSIGNED TO SPECIFIC USERS (Single-line truncated Agenda Reference pill ON TOP) */}
                  <section className="clm-panel" aria-label="Action items">
                    <div className="clm-hero-row">
                      <span className="clr-meeting-kicker">ACTION ITEMS</span>
                      <span style={{ fontSize: ".76rem", fontWeight: 750, color: "rgb(var(--color-gold))" }}>
                        {minutesFollowUps.length}
                      </span>
                    </div>
                    {minutesFollowUps.length > 0 ? (
                      <div className="clm-stack" style={{ gap: 8 }}>
                        {minutesFollowUps.map((f, i) => (
                          <div key={i} className="clm-agenda-card">
                            {f.agendaRef && agendaLabel(f.agendaRef) && (
                              <div className="clm-ref-wrap">
                                <span className="clm-ref-pill" title={agendaLabel(f.agendaRef)}>
                                  {agendaLabel(f.agendaRef)}
                                </span>
                              </div>
                            )}
                            <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                              <span className="clm-num-badge">{i + 1}</span>
                              <strong style={{ fontSize: ".86rem" }}>{f.item}</strong>
                            </div>
                            <div className="clm-hero-row" style={{ paddingLeft: 34 }}>
                              {meeting.canHost && members.length > 0 ? (
                                <CcNativeSelect
                                  className="clm-no-print"
                                  aria-label={`Assign action item ${i + 1}`}
                                  value={f.assigneeUserId || ""}
                                  onChange={(e) => handleReassignActionItem(i, e.target.value)}
                                  style={{ minHeight: 34, borderRadius: 999, padding: "0 10px", background: "rgb(var(--surface-card))", border: "1px solid var(--border-faint)", color: "rgb(var(--color-ink))", fontSize: ".75rem", fontWeight: 650 }}
                                >
                                  <option value="">Unassigned</option>
                                  {members.map((m) => (
                                    <option key={m.userId} value={m.userId}>{m.displayName}</option>
                                  ))}
                                </CcNativeSelect>
                              ) : (
                                <span style={{ fontSize: ".76rem", fontWeight: 650 }}>
                                  {f.assigneeName || "Unassigned"}
                                </span>
                              )}
                              {f.dueDate && (
                                <span style={{ fontSize: ".72rem", fontWeight: 700, padding: "4px 10px", borderRadius: 999, background: "rgb(var(--surface-card))", border: "1px solid var(--border-faint)", color: "rgb(var(--color-ink-500))" }}>
                                  Due {f.dueDate}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="clr-meeting-muted" style={{ margin: 0 }}>No action items assigned yet.</p>
                    )}

                    {meeting.canHost && (
                      <form
                        onSubmit={handleAddActionItem}
                        className="clm-no-print clm-stack"
                        style={{ gap: 8, paddingTop: 8, borderTop: "1px solid var(--border-faint)" }}
                      >
                        <div className="clm-pill-box clm-pill-box--muted">
                          <input
                            type="text"
                            value={newActionText}
                            placeholder="Add action item…"
                            onChange={(e) => setNewActionText(e.target.value)}
                          />
                          <button type="submit" aria-label="Add action item" title="Add action item">
                            <Plus size={18} aria-hidden />
                          </button>
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 6 }}>
                          <CcNativeSelect
                            aria-label="Assign to Circle member"
                            value={newActionUserId || members[0]?.userId || ""}
                            onChange={(e) => setNewActionUserId(e.target.value)}
                            style={{ minHeight: 38, borderRadius: 12, padding: "0 8px", background: "rgb(var(--surface-muted))", border: "1px solid var(--border-faint)", color: "rgb(var(--color-ink))", fontSize: ".74rem" }}
                          >
                            {members.map((m) => (
                              <option key={m.userId} value={m.userId}>{m.displayName}</option>
                            ))}
                          </CcNativeSelect>
                          <CcNativeSelect
                            aria-label="Reference agenda item"
                            value={newActionRef}
                            onChange={(e) => setNewActionRef(e.target.value)}
                            style={{ minHeight: 38, borderRadius: 12, padding: "0 8px", background: "rgb(var(--surface-muted))", border: "1px solid var(--border-faint)", color: "rgb(var(--color-ink))", fontSize: ".74rem" }}
                          >
                            <option value="">No ref</option>
                            {meeting.agenda.map((a, idx) => (
                              <option key={a.id} value={a.id}>Agenda #{idx + 1}</option>
                            ))}
                          </CcNativeSelect>
                          <input
                            type="text"
                            value={newActionDue}
                            placeholder="Due date"
                            onChange={(e) => setNewActionDue(e.target.value)}
                            style={{ minHeight: 38, borderRadius: 12, padding: "0 10px", background: "rgb(var(--surface-muted))", border: "1px solid var(--border-faint)", color: "rgb(var(--color-ink))", fontSize: ".74rem" }}
                          />
                        </div>
                      </form>
                    )}
                  </section>
                </>
              )}

              {cancelled && (
                <section className="clm-hero clm-hero--closed">
                  <span className="clm-glass-chip"><Lock size={14} aria-hidden /> Meeting cancelled</span>
                  <p style={{ margin: 0, fontSize: ".84rem", opacity: 0.8 }}>
                    This meeting was cancelled by a Circle administrator.
                  </p>
                </section>
              )}
            </div>
          ) : null}
        </div>

        {/* Hidden live audio bridge */}
        {inRoom && media && (
          <CircleMeetingAudio
            ref={audioRef}
            media={media}
            displayName={currentUserName}
            mode={joinedMode!}
            muteEnforcedAt={myParticipant?.muteEnforcedAt ?? null}
            onStateChange={setAudioState}
            onMuteChange={setMuted}
            onSpeakingChange={setSpeaking}
            onLocalParticipantId={setJitsiPid}
            onConferenceEnded={() => {
              setJoinedMode(null);
              setMedia(null);
              void loadMeeting();
            }}
          />
        )}

        {/* ICON-FIRST BOTTOM DOCK (NO financial Contribution button inside the room) */}
        {meeting && !concluded && !cancelled && (
          <div className="clm-dock-wrap clm-no-print">
            <div className="clm-dock">
              {scheduled && (
                meeting.canHost ? (
                  <button
                    type="button"
                    className="clm-dock-pill clm-dock-pill--grow clm-dock-pill--gold"
                    disabled={busyAction === "start"}
                    onClick={handleStartMeeting}
                  >
                    <Phone size={18} aria-hidden />
                    Open room
                  </button>
                ) : (
                  <p style={{ margin: "6px auto", fontSize: ".8rem", color: "rgba(255,255,255,.75)", fontWeight: 600 }}>
                    Waiting for host or scheduled start time…
                  </p>
                )
              )}

              {openLobby && (
                <>
                  <button
                    type="button"
                    className="clm-dock-pill clm-dock-pill--grow clm-dock-pill--gold"
                    disabled={busyAction === "participate"}
                    onClick={() => handleJoin("participate")}
                  >
                    <Phone size={18} aria-hidden />
                    Join
                  </button>
                  <button
                    type="button"
                    className="clm-icon-btn clm-icon-btn--glass"
                    style={{ width: 48, height: 48 }}
                    aria-label="Listen only"
                    title="Listen only"
                    disabled={busyAction === "listen"}
                    onClick={() => handleJoin("listen")}
                  >
                    <Headphones size={20} aria-hidden />
                  </button>
                </>
              )}

              {inRoom && (
                <>
                  {joinedMode === "participate" ? (
                    <button
                      type="button"
                      className={`clm-dock-pill clm-dock-pill--grow ${muted ? "clm-dock-pill--dark" : "clm-dock-pill--gold"}`}
                      aria-pressed={muted}
                      aria-label={muted ? "Unmute microphone" : "Mute microphone"}
                      title={muted ? "Unmute" : "Mute"}
                      onClick={handleToggleMute}
                    >
                      {muted ? <MicOff size={20} aria-hidden /> : <Mic size={20} aria-hidden />}
                    </button>
                  ) : (
                    <span className="clm-icon-btn clm-icon-btn--glass" style={{ display: "grid", placeItems: "center", width: 48, height: 48 }} title="Listening only">
                      <Headphones size={19} aria-hidden />
                    </span>
                  )}

                  <button
                    type="button"
                    className={`clm-dock-pill ${activeSheet === "agenda" ? "clm-dock-pill--gold" : "clm-dock-pill--dark"}`}
                    aria-label="Live agenda"
                    title="Live agenda"
                    onClick={() => setActiveSheet((s) => (s === "agenda" ? null : "agenda"))}
                  >
                    <ListChecks size={19} aria-hidden />
                    <span>{discussedCount}/{totalAgenda}</span>
                  </button>

                  <button
                    type="button"
                    className={`clm-dock-pill ${activeSheet === "discussion" ? "clm-dock-pill--gold" : "clm-dock-pill--dark"}`}
                    aria-label="Room discussion"
                    title="Room discussion"
                    onClick={() => setActiveSheet((s) => (s === "discussion" ? null : "discussion"))}
                  >
                    <MessageCircle size={18} aria-hidden />
                    <span>{meeting.messages.length}</span>
                  </button>

                  <button
                    type="button"
                    className="clm-icon-btn clm-icon-btn--glass"
                    style={{ width: 48, height: 48 }}
                    aria-label="Leave room"
                    title="Leave room"
                    onClick={handleLeave}
                  >
                    <PhoneOff size={19} aria-hidden />
                  </button>

                  {meeting.canHost && (
                    <button
                      type="button"
                      className="clm-icon-btn clm-icon-btn--danger"
                      style={{ width: 48, height: 48 }}
                      aria-label="End meeting"
                      title="End meeting"
                      disabled={busyAction === "end"}
                      onClick={handleEndMeeting}
                    >
                      <Power size={19} aria-hidden />
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* IN-ROOM BOTTOM SHEETS */}
        {inRoom && activeSheet === "agenda" && (
          <div className="clm-sheet-backdrop clm-no-print" onClick={(e) => e.target === e.currentTarget && setActiveSheet(null)}>
            <div className="clm-sheet" role="region" aria-label="Live meeting agenda">
              <div className="clm-sheet-handle" />
              <div className="clm-hero-row">
                <div>
                  <strong style={{ fontSize: "1rem", display: "block" }}>Live Agenda</strong>
                  <span style={{ fontSize: ".75rem", color: "rgb(var(--color-ink-500))" }}>
                    {meeting?.canHost ? "Checkmark discussed items" : "Track discussed items"}
                  </span>
                </div>
                <button type="button" className="clm-icon-btn" aria-label="Close" onClick={() => setActiveSheet(null)}>
                  <X size={18} aria-hidden />
                </button>
              </div>
              {renderAgendaList({ allowCheckmark: true })}
            </div>
          </div>
        )}

        {inRoom && activeSheet === "discussion" && meeting && (
          <div className="clm-sheet-backdrop clm-no-print" onClick={(e) => e.target === e.currentTarget && setActiveSheet(null)}>
            <div className="clm-sheet" role="region" aria-label="Room discussion">
              <div className="clm-sheet-handle" />
              <div className="clm-hero-row">
                <strong style={{ fontSize: "1rem" }}>Room Discussion</strong>
                <button type="button" className="clm-icon-btn" aria-label="Close" onClick={() => setActiveSheet(null)}>
                  <X size={18} aria-hidden />
                </button>
              </div>
              <div className="clm-stack" style={{ gap: 8 }}>
                {meeting.messages.length === 0 ? (
                  <p className="clr-meeting-muted" style={{ margin: 0 }}>No room messages yet.</p>
                ) : (
                  meeting.messages.map((msg) => (
                    <div key={msg.id} className="clm-comment-bubble" style={{ background: "rgb(var(--surface-muted))" }}>
                      <header>
                        <strong>{msg.authorName}</strong>
                        <time dateTime={msg.createdAt}>{formatLocalDateTime(msg.createdAt)}</time>
                      </header>
                      <p>{msg.body}</p>
                    </div>
                  ))
                )}
              </div>
              <form onSubmit={handlePostMessage}>
                <div className="clm-pill-box clm-pill-box--muted">
                  <input
                    type="text"
                    value={draftMessage}
                    maxLength={1000}
                    placeholder="Message everyone in the room…"
                    onChange={(e) => setDraftMessage(e.target.value)}
                    required
                  />
                  <button type="submit" aria-label="Send message" title="Send message" disabled={busyAction === "message"}>
                    <Send size={17} aria-hidden />
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {inRoom && activeSheet === "host_controls" && selectedParticipant && meeting?.canHost && (
          <div
            className="clm-sheet-backdrop clm-no-print"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setActiveSheet(null);
                setSelectedParticipant(null);
              }
            }}
          >
            <div className="clm-sheet" role="region" aria-label="Host controls">
              <div className="clm-sheet-handle" />
              <div className="clm-hero-row">
                <strong style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: "1rem" }}>
                  <Shield size={18} aria-hidden />
                  {selectedParticipant.displayName}
                </strong>
                <button
                  type="button"
                  className="clm-icon-btn"
                  aria-label="Close"
                  onClick={() => {
                    setActiveSheet(null);
                    setSelectedParticipant(null);
                  }}
                >
                  <X size={18} aria-hidden />
                </button>
              </div>
              <p className="clr-meeting-muted" style={{ margin: 0 }}>
                Mute or delegate host authority for this meeting only. No host can remotely unmute another member.
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 10 }}>
                <button
                  type="button"
                  style={{ borderRadius: 999, minHeight: 48, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                  disabled={busyAction === `mute-${selectedParticipant.userId}`}
                  onClick={() => handleMuteParticipant(selectedParticipant.userId)}
                >
                  <MicOff size={18} aria-hidden />
                  <span>Mute</span>
                </button>
                {selectedParticipant.circleRole !== "admin" && (
                  <button
                    type="button"
                    className="clr-meeting-primary"
                    style={{ borderRadius: 999, minHeight: 48, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                    disabled={busyAction === `host-${selectedParticipant.userId}`}
                    onClick={() => handleToggleHost(selectedParticipant.userId, !selectedParticipant.isMeetingHost)}
                  >
                    {selectedParticipant.isMeetingHost ? <ShieldOff size={18} aria-hidden /> : <Shield size={18} aria-hidden />}
                    <span>{selectedParticipant.isMeetingHost ? "Revoke host" : "Make host"}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
