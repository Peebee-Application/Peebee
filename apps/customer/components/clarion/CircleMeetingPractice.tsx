"use client";

import { MessageSquare, Mic, MicOff, Phone, PhoneOff, UsersRound } from "lucide-react";
import { useState } from "react";
import type { DsLaGroup } from "../../lib/dsla-practice";
import "./circle-meeting.css";

export function CircleMeetingPractice({ group, admin }: { group: DsLaGroup; admin: boolean }) {
  const [tab, setTab] = useState<"room" | "discussion" | "minutes">("room");
  const [meeting, setMeeting] = useState<"ready" | "open" | "ended">("ready");
  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(true);
  const [messages, setMessages] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [minutes, setMinutes] = useState<string[]>([]);
  const [minutesDraft, setMinutesDraft] = useState("");
  return <section className="clr-circle-meeting clr-panel space-y-3" aria-label="Private Circle meeting">
    <div><p className="clr-meta"><UsersRound size={16} aria-hidden /> Members only · Practice</p><h3 className="clr-h3">Circle meeting</h3>
      <p className="text-sm text-ink-500">A rehearsal of the room. No real call, recording or microphone access.</p></div>
    <div className="filter-bar" role="group" aria-label="Meeting sections">
      <button type="button" aria-pressed={tab === "room"} onClick={() => setTab("room")}>Meeting room</button>
      <button type="button" aria-pressed={tab === "discussion"} onClick={() => setTab("discussion")}>Discussion</button>
      <button type="button" aria-pressed={tab === "minutes"} onClick={() => setTab("minutes")}>Minutes</button>
    </div>
    {tab === "room" && <div className="clr-circle-stage">
      <strong>{meeting === "ended" ? "Practice meeting ended" : meeting === "open" ? "Practice room open" : "Waiting for the host"}</strong>
      {group.meets && <p>Usual meeting day: {group.meets}</p>}
      {admin && meeting !== "open" && <button type="button" className="clr-btn clr-btn--gold" onClick={() => { setMeeting("open"); setJoined(true); setMuted(true); }}><Phone size={18} aria-hidden />Start Practice meeting</button>}
      {!admin && meeting === "open" && !joined && <button type="button" className="clr-btn clr-btn--gold" onClick={() => { setJoined(true); setMuted(true); }}>Join Practice meeting</button>}
      {joined && meeting === "open" && <div className="flex flex-wrap gap-2">
        <button type="button" className="clr-btn" aria-pressed={muted} onClick={() => setMuted(!muted)}>{muted ? <MicOff size={18} aria-hidden /> : <Mic size={18} aria-hidden />}{muted ? "Unmute in Practice" : "Mute in Practice"}</button>
        <button type="button" className="clr-btn" onClick={() => { setJoined(false); setMuted(true); if (admin) { setMeeting("ended"); setTab("minutes"); } }}><PhoneOff size={18} aria-hidden />{admin ? "End Practice meeting" : "Leave Practice meeting"}</button>
      </div>}
    </div>}
    {tab === "discussion" && <div className="space-y-3">
      {!messages.length && <p>No Practice discussion yet.</p>}
      <ul className="space-y-2">{messages.map((message, i) => <li className="clr-inset break-words" key={i}><strong>You (Practice)</strong><p>{message}</p></li>)}</ul>
      <form className="space-y-2" onSubmit={event => { event.preventDefault(); if (draft.trim()) { setMessages([...messages, draft.trim()]); setDraft(""); } }}>
        <label className="block">Add to the discussion<textarea className="clr-field" value={draft} maxLength={500} onChange={event => setDraft(event.target.value)} required /></label>
        <button type="submit" className="clr-btn"><MessageSquare size={18} aria-hidden />Post Practice message</button>
      </form>
    </div>}
    {tab === "minutes" && <div className="space-y-3">
      {minutes.length ? <ol className="space-y-2">{minutes.map((entry, i) => <li key={i} className="clr-inset whitespace-pre-wrap break-words">{entry}</li>)}</ol> : <p>No minutes posted yet.</p>}
      {admin && meeting === "ended" && <form className="space-y-2" onSubmit={event => { event.preventDefault(); if (minutesDraft.trim()) { setMinutes([minutesDraft.trim(), ...minutes]); setMinutesDraft(""); } }}>
        <label className="block">Meeting minutes<textarea className="clr-field" value={minutesDraft} maxLength={1600} onChange={event => setMinutesDraft(event.target.value)} required /></label>
        <button type="submit" className="clr-btn clr-btn--gold">Post minutes to the Circle</button>
      </form>}
    </div>}
  </section>;
}
