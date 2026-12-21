"use client";
import { Check, ChevronRight, Coins, Headphones, Mic, MicOff, Phone, PhoneOff, UsersRound, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { MAX_PRACTICE_SHARES, ME, ugx, type DsLaGroup } from "../../lib/dsla-practice";
import "./circle-meeting.css";

export type PracticeMeeting = { status: "ready" | "open" | "ended"; messages: string[]; minutes: string[] };
export function initialMeeting(group: DsLaGroup): PracticeMeeting {
  return { status: group.id === "katabi" && group.cycle === 1 && group.phase === "open" ? "open" : "ready", messages: [], minutes: [] };
}
const samplePeers = (group: DsLaGroup) => group.members.filter(name => name !== ME).slice(0, 3);
export function CircleMeetingCard({ group, meeting, onOpen }: { group: DsLaGroup; meeting: PracticeMeeting; onOpen: () => void }) {
  const live = meeting.status === "open";
  const title = live ? "Meeting in session" : meeting.status === "ended" ? "Meeting concluded" : "Next Circle meeting";
  return <button className="clr-meeting-card" type="button" onClick={onOpen}>
    <span className="clr-meeting-card-icon"><UsersRound size={22} aria-hidden /></span>
    <span className="clr-meeting-card-copy"><small>{group.name} · Practice</small><strong>{title}</strong>
      <span>{live ? samplePeers(group).length + " connected in rehearsal" : group.meets ? "Usual meeting day: " + group.meets : "No next meeting announced"}</span></span>
    <ChevronRight size={19} aria-hidden />
  </button>;
}

export function CircleMeetingPractice({ group, admin, meeting, update, initiallyOpen, onContribute }: {
  group: DsLaGroup; admin: boolean; meeting: PracticeMeeting; update: (next: PracticeMeeting) => void;
  initiallyOpen: boolean; onContribute?: (shares: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const contributionField = useRef<HTMLInputElement>(null);
  const [joined, setJoined] = useState<"listen" | "participate" | null>(null);
  const [muted, setMuted] = useState(true);
  const [tab, setTab] = useState<"room" | "discussion" | "minutes">("room");
  const [draft, setDraft] = useState("");
  const [minutesDraft, setMinutesDraft] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [contribution, setContribution] = useState<"edit" | "review" | "sent" | null>(null);
  useEffect(() => { if (contribution === "edit") contributionField.current?.focus(); }, [contribution]);
  const open = () => {
    const panel = dialog.current;
    if (panel && !panel.open) panel.showModal();
  };
  useEffect(() => { if (initiallyOpen) open(); }, [initiallyOpen]);
  function leaveRoom() {
    setJoined(null); setMuted(true); setContribution(null); setTab("room");
  }
  const live = meeting.status === "open";
  const ended = meeting.status === "ended";
  const peers = live ? samplePeers(group) : [];
  const connected = peers.length + Number(!!joined && live);
  const active = Math.min(2, peers.length) + Number(joined === "participate" && live);
  const speaker = joined === "participate" && !muted ? "You" : peers[0];
  const count = Number(quantity);
  const total = count * group.rules.sharePrice;
  const valid = Number.isSafeInteger(count) && count > 0 && count <= MAX_PRACTICE_SHARES && Number.isSafeInteger(total);

  return <section className="clr-circle-meeting" aria-label="Private Circle meeting">
    <CircleMeetingCard group={group} meeting={meeting} onOpen={open} />
    <dialog ref={dialog} className="clr-meeting-room" aria-labelledby={titleId} onClose={leaveRoom}>
      <div className="clr-meeting-frame">
        <header className="clr-meeting-header">
          <div><p className="clr-meeting-kicker">PRIVATE CIRCLE · PRACTICE</p><h2 id={titleId}>{group.name}</h2></div>
          <button className="clr-meeting-close" type="button" aria-label="Close meeting room" onClick={() => dialog.current?.close()}><X size={22} aria-hidden /></button>
        </header>
        <div className="clr-meeting-scroll">
          <div className="clr-meeting-metrics" aria-label="Meeting attendance">
            <span className={live ? "clr-meeting-live" : undefined}>{live ? "Meeting in session" : ended ? "Meeting concluded" : "Waiting for the host"}</span>
            {live && <><span>{connected} connected</span><span>{active} active</span></>}
          </div>
          <p className="clr-meeting-muted">Rehearsal only. No live audio, recording, or real payments.</p>
          <div className="clr-meeting-tabs" role="group" aria-label="Meeting sections">
            {([["room", "Room"], ["discussion", "Discussion"], ["minutes", "Minutes"]] as const).map(([id,label]) =>
              <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}
          </div>
          {tab === "room" && live && <div className="clr-meeting-stage">
            <div className="clr-meeting-speaker"><span aria-hidden>{speaker?.slice(0,1) || "•"}</span><strong>{speaker ? speaker : "No one speaking"}</strong><small>{speaker ? "Speaking in rehearsal" : "The room is quiet"}</small></div>
            <ul className="clr-meeting-people" aria-label="Connected participants">
              {peers.map((name,index) => <li key={name}><span aria-hidden>{name.slice(0,1)}</span><b>{name}</b><small>{speaker === name ? "Speaking" : index < 2 ? "Participant" : "Listening"}</small></li>)}
              {joined && <li><span aria-hidden>Y</span><b>You</b><small>{joined === "listen" ? "Listening" : muted ? "Mic muted" : "Speaking"}</small></li>}
            </ul>
          </div>}
          {tab === "room" && !live && <div className="clr-meeting-summary"><h3>{ended ? "This meeting has concluded" : "The meeting hasn’t started"}</h3>
            <p>{group.meets ? "Usual meeting day: " + group.meets : "No next meeting announced."}</p>
            {ended && <button type="button" onClick={() => setTab("minutes")}>View meeting minutes</button>}
          </div>}
          {tab === "discussion" && <div className="clr-meeting-notes">
            {meeting.messages.length ? <ul>{meeting.messages.map((message,i) => <li key={i}>{message}</li>)}</ul> : <p>No Practice discussion yet.</p>}
            {!ended && <form onSubmit={e => { e.preventDefault(); if (!draft.trim()) return; update({...meeting,messages:[...meeting.messages,draft.trim()]});setDraft(""); }}>
              <label>Add to the discussion<textarea value={draft} maxLength={500} onChange={e => setDraft(e.target.value)} required /></label>
              <button type="submit">Post Practice message</button>
            </form>}
          </div>}
          {tab === "minutes" && <div className="clr-meeting-notes">
            {meeting.minutes.length ? <ul>{meeting.minutes.map((entry,i) => <li key={i}>{entry}</li>)}</ul> : <p>No minutes posted yet.</p>}
            {admin && ended && <form onSubmit={e => { e.preventDefault(); if (!minutesDraft.trim()) return; update({...meeting,minutes:[minutesDraft.trim(),...meeting.minutes]});setMinutesDraft(""); }}>
              <label>Meeting minutes<textarea value={minutesDraft} maxLength={1600} onChange={e => setMinutesDraft(e.target.value)} required /></label>
              <button type="submit">Post minutes to the Circle</button>
            </form>}
          </div>}
          {contribution && <section className="clr-meeting-notes clr-meeting-contribution" aria-label="Meeting contribution">
            <h3>{contribution === "sent" ? "Practice contribution submitted" : "Make a contribution"}</h3>
            {contribution === "sent" ? <p role="status">Awaiting Circle confirmation. No money moved.</p> :
              <form onSubmit={e => {
                e.preventDefault();if (!valid || !onContribute) return;
                if (contribution === "edit") setContribution("review");
                else { onContribute(count);setContribution("sent"); }
              }}>
                {contribution === "edit" ? <label>Number of shares<input ref={contributionField} type="number" value={quantity} min={1} max={MAX_PRACTICE_SHARES} step={1} required onChange={e => setQuantity(e.target.value)} /></label> : <p>{count} {count === 1 ? "share" : "shares"} at {ugx(group.rules.sharePrice)} each.</p>}
                <p>Total: {valid ? ugx(total) : "Choose a valid quantity"} · Practice only</p>
                <button type="submit" disabled={!valid || !onContribute}>{contribution === "edit" ? "Review contribution" : "Submit Practice contribution"}</button>
              </form>}
            <button type="button" onClick={() => setContribution(null)}>{contribution === "sent" ? "Done" : "Cancel contribution"}</button>
          </section>}
        </div>
        <footer className="clr-meeting-controls">
          {live && !joined && <><button type="button" className="clr-meeting-primary" onClick={() => setJoined("participate")}><Phone size={18} aria-hidden />Join meeting</button><button type="button" onClick={() => setJoined("listen")}><Headphones size={18} aria-hidden />Listen only</button></>}
          {live && joined && <><span className="clr-meeting-mode"><Check size={16} aria-hidden />{joined === "listen" ? "Listening only" : "Joined"}</span>
            {joined === "participate" && <button type="button" aria-pressed={muted} onClick={() => setMuted(!muted)}>{muted ? <MicOff size={18} aria-hidden /> : <Mic size={18} aria-hidden />}{muted ? "Unmute" : "Mute"}</button>}
            <button type="button" onClick={leaveRoom}><PhoneOff size={18} aria-hidden />Leave</button></>}
          {live && !!joined && onContribute && !contribution && <button className="clr-meeting-primary" type="button" onClick={() => {setQuantity("1");setContribution("edit");}}><Coins size={18} aria-hidden />Contribution</button>}
          {!live && !ended && admin && <button className="clr-meeting-primary" type="button" onClick={() => { update({...meeting,status:"open"});setJoined("participate");setTab("room"); }}>Start Practice meeting</button>}
          {live && admin && <button type="button" onClick={() => { update({...meeting,status:"ended"});leaveRoom(); }}>End Practice meeting</button>}
        </footer>
      </div>
    </dialog>
  </section>;
}
