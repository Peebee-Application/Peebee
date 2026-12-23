"use client";

import type {
  ClarionCircleInAppReminderView,
  ClarionCircleMeetingSummary,
  ClarionCircleMemberView,
  ClarionCircleView,
} from "@peebee/shared";
import { ArrowRight, Bell, Calendar, CalendarPlus, ChevronLeft, ChevronRight, Plus, UsersRound } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { CircleInvitationInbox,CircleInviteManager } from "./CircleInvitations";
import { CircleElections } from "./CircleElections";
import { CircleOfflineOutbox,CircleOfflineSaved } from "./CircleOfflineOutbox";
import { CircleFinanceLive, type FinancePanel } from "./CircleFinanceLive";
import { CircleMeetingLive, formatCountdown, formatLocalDateTime } from "./CircleMeetingLive";
import { CircleCashStatement } from "./CircleCashRecords";
import "./circle-meeting.css";

function durationLabel(mins: number | null): string {
  if (!mins || mins < 1) return "";
  return mins < 60 ? ` · ${mins} min` : ` · ${Math.floor(mins / 60)}h ${mins % 60}m`;
}

/**
 * Live Clarion Circles experience (Peebee Home UI style).
 * - Private membership only (no public discovery of private Circles).
 * - Meeting Archive lists past concluded meetings with date/time, duration, attendees, and minutes.
 * - Retains Buy shares & Request loan in the Circle home bottom bar, outside the meeting room.
 */
export function ClarionCirclesLive({ query }: { query: string }) {
  const { user, ready } = useAuth();
  const authLoading = !ready;
  const [circles, setCircles] = useState<ClarionCircleView[]>([]);
  const [reminders, setReminders] = useState<ClarionCircleInAppReminderView[]>([]);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [tickNow, setTickNow] = useState(() => Date.now());
  const [liveMeetingsEnabled, setLiveMeetingsEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedCircleId, setSelectedCircleId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("circle");
  });
  const [members, setMembers] = useState<ClarionCircleMemberView[]>([]);
  const [meetings, setMeetings] = useState<ClarionCircleMeetingSummary[]>([]);
  const [openMeetingId, setOpenMeetingId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("meeting");
  });

  const [showCreateCircle, setShowCreateCircle] = useState(false);
  const [newCircleName, setNewCircleName] = useState("");
  const [newCircleCadence, setNewCircleCadence] = useState("");
  const [showScheduleForm, setShowScheduleForm] = useState(false);
  const [schedTitle, setSchedTitle] = useState("");
  const [schedStartLocal, setSchedStartLocal] = useState("");
  const [schedAutoStart, setSchedAutoStart] = useState(true);
  const [schedHostId, setSchedHostId] = useState("");
  const [schedAgendaText, setSchedAgendaText] = useState("");
  const [formerCashCircles,setFormerCashCircles]=useState<{id:string;name:string;membership_status:string}[]>([]);
  const [formerCircles,setFormerCircles]=useState<{id:string;name:string;membership_status:string}[]>([]);
  const [formerSelected,setFormerSelected]=useState<string|null>(null);
  const [leaveReview,setLeaveReview]=useState(false);
  const [financePanel, setFinancePanel] = useState<FinancePanel>("summary");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setTickNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const loadCircles = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    try {
      const res = await api.clarionCirclesList();
      void api.circleFormerFinanceList().then(r=>setFormerCircles(r.circles)).catch(()=>setFormerCircles([]));
      void api.circleCashFormerList().then(r=>setFormerCashCircles(r.circles)).catch(()=>setFormerCashCircles([]));
      setCircles(res.circles);
      setReminders(res.reminders);
      setLiveMeetingsEnabled(res.liveMeetingsEnabled);
      const srvMs = Date.parse(res.serverNow);
      if (Number.isFinite(srvMs)) setServerOffsetMs(srvMs - Date.now());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your private Circles.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    let active = true;
    if (!user) {
      void Promise.resolve().then(() => {
        if (active) setLoading(false);
      });
      return () => {
        active = false;
      };
    }
    void api
      .clarionCirclesList()
      .then((res) => {
        if (!active) return;
        setCircles(res.circles);
        setReminders(res.reminders);
        setLiveMeetingsEnabled(res.liveMeetingsEnabled);
        const srvMs = Date.parse(res.serverNow);
        if (Number.isFinite(srvMs)) setServerOffsetMs(srvMs - Date.now());
        setError(null);
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "Could not load your private Circles.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authLoading, user]);

  useEffect(()=>{let active=true; if(user)void api.circleFormerFinanceList().then(r=>{if(active){setFormerCircles(r.circles);const linked=new URLSearchParams(window.location.search).get("circle");if(linked&&r.circles.some(c=>c.id===linked)){setFormerSelected(linked);setSelectedCircleId(null);}}}).catch(()=>{if(active)setFormerCircles([]);});return()=>{active=false;};},[user]);
  useEffect(()=>{let active=true;if(user)void api.circleCashFormerList().then(r=>{if(active)setFormerCashCircles(r.circles);}).catch(()=>{if(active)setFormerCashCircles([]);});return()=>{active=false;};},[user]);
  const loadSelectedCircle = useCallback(async (circleId: string) => {
    try {
      const [memRes, mtgRes] = await Promise.all([
        api.clarionCircleMembers(circleId),
        api.clarionCircleMeetings(circleId),
      ]);
      setMembers(memRes.members);
      setMeetings(mtgRes.meetings);
      const srvMs = Date.parse(mtgRes.serverNow);
      if (Number.isFinite(srvMs)) setServerOffsetMs(srvMs - Date.now());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load Circle details.");
    }
  }, []);

  useEffect(() => {
    if (!selectedCircleId || !user) return;
    let active = true;
    void Promise.all([
      api.clarionCircleMembers(selectedCircleId),
      api.clarionCircleMeetings(selectedCircleId),
    ])
      .then(([memRes, mtgRes]) => {
        if (!active) return;
        setMembers(memRes.members);
        setMeetings(mtgRes.meetings);
        const srvMs = Date.parse(mtgRes.serverNow);
        if (Number.isFinite(srvMs)) setServerOffsetMs(srvMs - Date.now());
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "Could not load Circle details.");
      });
    return () => {
      active = false;
    };
  }, [selectedCircleId, user]);

  const selectedCircle = circles.find((c) => c.id === selectedCircleId) ?? null;

  // Keep Buy shares & Request loan in the Circle home bottom bar, outside the meeting room.
  useRegisterNavPrimaryAction(
    selectedCircle && !openMeetingId
      ? {
          tone: "gold",
          label: "Buy shares",
          onClick: () =>
            setFinancePanel("shares"),
          companion: {
            label: "Request loan",
            onClick: () =>
              setFinancePanel("loan"),
          },
        }
      : null,
    2,
  );

  async function handleCreateCircle(e: React.FormEvent) {
    e.preventDefault();
    if (!newCircleName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.clarionCircleCreate({
        name: newCircleName.trim(),
        meetingCadence: newCircleCadence.trim() || null,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Kampala",
      });
      setNewCircleName("");
      setNewCircleCadence("");
      setShowCreateCircle(false);
      await loadCircles();
      setSelectedCircleId(res.circle.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create Circle.");
    } finally {
      setBusy(false);
    }
  }

  async function handleScheduleMeeting(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCircle || !schedTitle.trim() || !schedStartLocal) return;
    setBusy(true);
    setError(null);
    try {
      const startIso = new Date(schedStartLocal).toISOString();
      const agenda = schedAgendaText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((text, idx) => ({ id: `ag-${idx + 1}`, text }));

      const res = await api.clarionCircleScheduleMeeting(selectedCircle.id, {
        title: schedTitle.trim(),
        scheduledStartAt: startIso,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || selectedCircle.timezone,
        autoStart: schedAutoStart,
        designatedHostUserId: schedHostId || user?.id || null,
        agenda,
      });
      setSchedTitle("");
      setSchedStartLocal("");
      setSchedAgendaText("");
      setShowScheduleForm(false);
      await loadSelectedCircle(selectedCircle.id);
      await loadCircles();
      setOpenMeetingId(res.meeting.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not schedule meeting.");
    } finally {
      setBusy(false);
    }
  }

  if (authLoading || loading) {
    return <p className="clr-empty" role="status">Loading your private Circles…</p>;
  }

  if (!user) {
    return (
      <div className="clr-empty clr-empty--card">
        <span className="ph-icon-chip"><UsersRound size={24} aria-hidden /></span>
        Sign in to access your private Clarion Circles and live meetings.
      </div>
    );
  }

  const serverNowMs = tickNow + serverOffsetMs;
  const q = query.trim().toLowerCase();
  const visibleCircles = circles.filter((c) => !q || c.name.toLowerCase().includes(q));

  if(formerSelected&&!selectedCircle){const previous=[...formerCircles,...formerCashCircles].find(c=>c.id===formerSelected);return <section className="clm-stack"><button type="button" className="clr-btn" onClick={()=>{setFormerSelected(null);setFinancePanel("summary");}}>Back to Circles</button><strong>{previous?.name??"Former Circle"} · Your retained statement</strong>{formerCircles.some(c=>c.id===formerSelected)&&<CircleFinanceLive key={formerSelected+":"+user.id} circleId={formerSelected} userId={user.id} members={[]} panel={financePanel} onPanel={setFinancePanel}/>}
 {formerCashCircles.some(c=>c.id===formerSelected)&&<CircleCashStatement key={"cash:"+formerSelected+":"+user.id} circleId={formerSelected} currentUserId={user.id}/>}</section>;}
  // Circle Detail View (Peebee Home style)
  if (selectedCircle) {
    const activeMeeting = meetings.find((m) => m.status === "active") ?? null;
    const upcomingMeeting = meetings.find((m) => m.status === "scheduled") ?? null;
    const heroMeeting = activeMeeting ?? upcomingMeeting;
    const archivedMeetings = meetings.filter((m) => m.status === "concluded");

    return (
      <section aria-label={selectedCircle.name} className="clm-stack" style={{ marginTop: 16 }}>
        <div className="clm-hero-row">
          <button
            type="button"
            className="clr-meeting-card"
            style={{ width: "auto", padding: "8px 14px", borderRadius: 999 }}
            onClick={() => {
              setSelectedCircleId(null);
              setLeaveReview(false);
              setOpenMeetingId(null);
              setFinancePanel("summary");
            }}
          >
            <ChevronLeft size={18} aria-hidden />
            <span>Circles</span>
          </button>
          <span className="clr-meeting-kicker">
            {selectedCircle.myRole === "admin" ? "CIRCLE ADMIN" : "MEMBER"} · {selectedCircle.memberCount} MEMBERS
          </span>
        </div>

        {!openMeetingId&&<div className="clm-panel">{leaveReview?<><strong>Leave this Circle?</strong><p>You lose meeting access and cannot buy new shares or request loans. Existing savings, loan repayments and share-out entitlement remain on your private statement.</p><div className="clm-hero-row"><button className="clr-btn" disabled={busy} onClick={()=>{setLeaveReview(false);}}>Stay</button><button className="clr-btn" disabled={busy} onClick={()=>{setBusy(true);void api.clarionCircleLeave(selectedCircle.id).then(async()=>{setSelectedCircleId(null);setLeaveReview(false);await loadCircles();}).catch(e=>setError(e instanceof Error?e.message:"Could not leave Circle.")).finally(()=>setBusy(false));}}>Confirm leave</button></div></>:<button className="clr-btn" type="button" onClick={()=>setLeaveReview(true)}>Leave Circle</button>}</div>}
        {!openMeetingId && <CircleFinanceLive key={selectedCircle.id+":"+user.id} circleId={selectedCircle.id} userId={user.id} members={members} panel={financePanel} onPanel={setFinancePanel}/>}
        {!openMeetingId&&<CircleOfflineOutbox key={"offline:"+selectedCircle.id+":"+user.id} circleId={selectedCircle.id} userId={user.id}/>}
        {!openMeetingId&&<CircleCashStatement key={"cash:"+selectedCircle.id+":"+user.id} circleId={selectedCircle.id} currentUserId={user.id} members={members}/>}

        {error && (
          <div className="clm-banner clm-banner--warn" role="alert">
            <span>{error}</span>
          </div>
        )}

        {/* Peebee Home Dark Hero Card for Active / Next Meeting */}
        {heroMeeting ? (
          <section className={heroMeeting.status === "active" ? "clm-hero" : "clm-hero clm-hero--closed"}>
            <div className="clm-hero-row">
              <span className="clm-glass-chip">
                {heroMeeting.status === "active" ? (
                  <>
                    <span className="clm-live-dot" aria-hidden />
                    Room open · {heroMeeting.connectedCount} inside
                  </>
                ) : (
                  formatCountdown(heroMeeting.scheduledStartAt, serverNowMs)
                )}
              </span>
              <span className="clm-glass-chip">
                Host: {heroMeeting.activeHostName || heroMeeting.designatedHostName || "Circle Admin"}
              </span>
            </div>
            <div>
              <p style={{ margin: 0, fontSize: ".76rem", opacity: 0.72 }}>{selectedCircle.name} · Private</p>
              <strong style={{ fontSize: "1.45rem", display: "block", marginTop: 2 }}>{heroMeeting.title}</strong>
              <p style={{ margin: "4px 0 0", fontSize: ".84rem", color: "rgb(var(--color-gold))", fontWeight: 700 }}>
                {heroMeeting.status === "active"
                  ? "Live audio room is open"
                  : formatLocalDateTime(heroMeeting.scheduledStartAt)}
              </p>
            </div>
            <button
              type="button"
              className="ph-primary"
              style={{ width: "100%", minHeight: 52 }}
              onClick={() => setOpenMeetingId(heroMeeting.id)}
            >
              {heroMeeting.status === "active" ? "Enter room" : "View agenda & countdown"}
              <ArrowRight size={18} aria-hidden />
            </button>
          </section>
        ) : (
          <div className="clm-panel">
            <strong>No upcoming Circle meeting</strong>
            <p className="clr-meeting-muted" style={{ margin: 0 }}>
              {selectedCircle.myRole === "admin"
                ? "Schedule a private meeting and choose a host."
                : "Your Circle administrator will announce the next meeting."}
            </p>
          </div>
        )}

        {/* Circle Admin: Schedule Meeting */}
        {selectedCircle.myRole === "admin" && (
          <div className="clm-panel">
            {!showScheduleForm ? (
              <button
                type="button"
                className="ph-primary"
                style={{ width: "100%", minHeight: 48 }}
                onClick={() => setShowScheduleForm(true)}
              >
                <CalendarPlus size={18} aria-hidden />
                Schedule meeting
              </button>
            ) : (
              <form onSubmit={handleScheduleMeeting} className="clm-field-grid">
                <strong>Schedule a private Circle meeting</strong>
                <label>
                  Meeting title
                  <input
                    type="text"
                    value={schedTitle}
                    onChange={(e) => setSchedTitle(e.target.value)}
                    placeholder="Monthly SACCO Review"
                    maxLength={140}
                    required
                  />
                </label>
                <label>
                  Start date & time (local)
                  <input
                    type="datetime-local"
                    value={schedStartLocal}
                    onChange={(e) => setSchedStartLocal(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Designated host (this meeting only)
                  <select value={schedHostId || user.id} onChange={(e) => setSchedHostId(e.target.value)}>
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.displayName} ({m.role === "admin" ? "Circle Admin" : "Member"})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="clm-check-row">
                  <span>Open room automatically on time (mics stay muted)</span>
                  <input
                    type="checkbox"
                    checked={schedAutoStart}
                    onChange={(e) => setSchedAutoStart(e.target.checked)}
                  />
                </label>
                <label>
                  Agenda points (one per line)
                  <textarea
                    value={schedAgendaText}
                    onChange={(e) => setSchedAgendaText(e.target.value)}
                    placeholder={"Attendance roll call\nMonthly savings cycle\nNext meeting date"}
                  />
                </label>
                <div style={{ display: "flex", gap: 8 }}>
                  <button type="submit" className="ph-primary" style={{ flex: 1, minHeight: 48 }} disabled={busy}>
                    Save & schedule
                  </button>
                  <button type="button" className="clr-btn" onClick={() => setShowScheduleForm(false)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        )}


        {/* Past Meetings Archive (Date/time, Duration, Attendees, Minutes) */}
        <section className="clm-stack" style={{ gap: 10 }} aria-label="Meeting archive">
          <div className="clm-hero-row">
            <h2 className="clr-h3" style={{ margin: 0 }}>Meeting Archive</h2>
            <span style={{ fontSize: ".76rem", color: "rgb(var(--color-ink-500))" }}>
              {archivedMeetings.length} {archivedMeetings.length === 1 ? "record" : "records"}
            </span>
          </div>
          {archivedMeetings.length === 0 ? (
            <p className="clr-meeting-muted" style={{ margin: 0 }}>Concluded meetings and their minutes will appear here.</p>
          ) : (
            <ul style={{ display: "grid", gap: 10, margin: 0, padding: 0, listStyle: "none" }}>
              {archivedMeetings.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className="clr-meeting-card"
                    onClick={() => setOpenMeetingId(m.id)}
                  >
                    <span className="clr-meeting-card-icon"><Calendar size={19} aria-hidden /></span>
                    <span className="clr-meeting-card-copy">
                      <strong>{m.title}</strong>
                      <small>{formatLocalDateTime(m.startedAt || m.scheduledStartAt)}{durationLabel(m.durationMinutes)}</small>
                      <span style={{ color: "rgb(var(--color-gold))", fontWeight: 700 }}>
                        {m.attendeeCount} attended · View record & minutes
                      </span>
                    </span>
                    <ChevronRight size={18} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {!openMeetingId&&<CircleElections key={selectedCircle.id+":"+user.id} circleId={selectedCircle.id} userId={user.id} admin={selectedCircle.myRole==="admin"}/>}
        {!openMeetingId&&selectedCircle.myRole==="admin"&&<CircleInviteManager circleId={selectedCircle.id}/>}
        {/* Active Members (never exposes phone numbers) */}
        <section className="clm-panel" aria-label="Circle members">
          <strong>Circle members ({members.length})</strong>
          <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 8 }}>
            {members.map((m) => (
              <li key={m.userId} className="clm-agenda-card" style={{ padding: "10px 12px" }}>
                <strong style={{ fontSize: ".82rem" }}>{m.displayName}</strong>
                <small style={{ fontSize: ".72rem", color: "rgb(var(--color-ink-500))" }}>
                  {m.role === "admin" ? "Admin" : "Member"}
                </small>
                {selectedCircle.myRole === "admin" && m.userId !== user.id && (
                  <button
                    type="button"
                    className="clr-btn"
                    style={{ marginTop: 6, fontSize: ".72rem", padding: "4px 8px" }}
                    onClick={() => {
                      if (!window.confirm(`Remove ${m.displayName} from ${selectedCircle.name}? Their officer mandates and pending votes will be revoked while their financial history is retained.`)) return;
                      void api
                        .clarionCircleRemoveMember(selectedCircle.id, m.userId)
                        .then(() => loadSelectedCircle(selectedCircle.id))
                        .catch((err) => setError(errorMessage(err)));
                    }}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>

        {openMeetingId && (
          <CircleMeetingLive
            key={openMeetingId}
            circleId={selectedCircle.id}
            circleName={selectedCircle.name}
            meetingId={openMeetingId}
            currentUserId={user.id}
            currentUserName={user.name || "Circle Member"}
            members={members}
            open={Boolean(openMeetingId)}
            onClose={() => setOpenMeetingId(null)}
            onMeetingChanged={() => {
              void loadSelectedCircle(selectedCircle.id);
              void loadCircles();
            }}
          />
        )}
      </section>
    );
  }

  // A previously cached Circle can retain its device outbox during a failed
  // network read without presenting cached records as server balances.
  if(selectedCircleId&&!selectedCircle)return <section className="clm-stack"><button className="clr-btn" onClick={()=>setSelectedCircleId(null)}>Back to Circles</button><p>Circle unavailable from the current server listing. Only previously saved device requests are shown.</p><CircleOfflineOutbox key={"offline:"+selectedCircleId+":"+user.id} circleId={selectedCircleId} userId={user.id}/></section>;
  // Circles List View
  return (
    <section aria-label="Your private Clarion Circles" className="clm-stack" style={{ marginTop: 16 }}>
      <CircleOfflineSaved userId={user.id} onSelect={setSelectedCircleId}/>
      <CircleInvitationInbox onAccepted={id=>{void loadCircles();setSelectedCircleId(id);}}/>
      {(formerCircles.length>0||formerCashCircles.length>0)&&<section className="clm-panel" aria-label="Former Circle statements"><strong>Former Circles · retained statements</strong>{[...new Map([...formerCircles,...formerCashCircles].map(c=>[c.id,c])).values()].map(c=><button key={c.id} className="clr-btn" onClick={()=>{setFormerSelected(c.id);setFinancePanel("summary");}}>{c.name} · View statement</button>)}</section>}
      {reminders.map((rem) => (
        <button
          key={rem.id}
          type="button"
          className="clr-meeting-card"
          onClick={() => {
            setSelectedCircleId(rem.circleId);
            setOpenMeetingId(rem.meetingId);
          }}
        >
          <span className="clr-meeting-card-icon"><Bell size={19} aria-hidden /></span>
          <span className="clr-meeting-card-copy">
            <small style={{ color: "rgb(var(--color-gold))", fontWeight: 750 }}>
              {rem.offsetMinutes}-min system reminder
            </small>
            <strong>{rem.circleName} · {rem.meetingTitle}</strong>
            <span>{formatCountdown(rem.scheduledStartAt, serverNowMs)}</span>
          </span>
          <ChevronRight size={18} aria-hidden />
        </button>
      ))}

      {!liveMeetingsEnabled && (
        <p className="clr-meeting-muted" style={{ margin: 0 }}>
          Live audio rooms are currently paused by Peebee Admin. You can still schedule meetings and review agendas & minutes.
        </p>
      )}

      {error && (
        <div className="clm-banner clm-banner--warn" role="alert">
          <span>{error}</span>
        </div>
      )}

      <div className="clm-hero-row">
        <strong style={{ fontSize: "1.05rem" }}>Your Private Circles</strong>
        <button
          type="button"
          className="clr-meeting-card"
          style={{ width: "auto", padding: "8px 14px", borderRadius: 999, fontWeight: 750 }}
          aria-label="Create Circle"
          onClick={() => setShowCreateCircle((s) => !s)}
        >
          <Plus size={16} aria-hidden />
          <span>New Circle</span>
        </button>
      </div>

      {showCreateCircle && (
        <form onSubmit={handleCreateCircle} className="clm-panel clm-field-grid">
          <label>
            Circle name
            <input
              type="text"
              value={newCircleName}
              onChange={(e) => setNewCircleName(e.target.value)}
              placeholder="e.g. Katabi Neighbours Circle"
              maxLength={120}
              required
            />
          </label>
          <label>
            Usual meeting cadence (optional)
            <input
              type="text"
              value={newCircleCadence}
              onChange={(e) => setNewCircleCadence(e.target.value)}
              placeholder="e.g. First Saturday at 10:00 AM"
              maxLength={120}
            />
          </label>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="submit" className="ph-primary" style={{ flex: 1, minHeight: 48 }} disabled={busy}>
              Create Circle
            </button>
            <button type="button" className="clr-btn" onClick={() => setShowCreateCircle(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {visibleCircles.length === 0 ? (
        <div className="clr-empty clr-empty--card">
          <span className="ph-icon-chip"><UsersRound size={24} aria-hidden /></span>
          You are not in any private Circle yet. Create one or ask your Circle administrator to add you.
        </div>
      ) : (
        <ul style={{ display: "grid", gap: 12, margin: 0, padding: 0, listStyle: "none" }}>
          {visibleCircles.map((circle) => {
            const nm = circle.nextMeeting;
            return (
              <li key={circle.id}>
                <button
                  type="button"
                  className="clr-meeting-card"
                  onClick={() => {setLeaveReview(false);setSelectedCircleId(circle.id);}}
                >
                  <span className="clr-meeting-card-icon"><UsersRound size={21} aria-hidden /></span>
                  <span className="clr-meeting-card-copy">
                    <small>{circle.memberCount} members · {circle.myRole === "admin" ? "Admin" : "Member"}</small>
                    <strong>{circle.name}</strong>
                    <span>
                      {nm
                        ? nm.status === "active"
                          ? `Room open · ${nm.connectedCount} inside`
                          : nm.status === "scheduled"
                            ? `${formatLocalDateTime(nm.scheduledStartAt)} · ${formatCountdown(nm.scheduledStartAt, serverNowMs)}`
                            : "View meeting archive & minutes"
                        : circle.meetingCadence || "No meeting scheduled"}
                    </span>
                  </span>
                  <ChevronRight size={19} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
