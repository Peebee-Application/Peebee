"use client";
import { Check, ChevronRight, Headphones, ListChecks, Lock, MessageCircle, Mic, MicOff, Phone, PhoneOff, Power, Send, UsersRound, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { ME, MEMBER_FACES, type DsLaGroup } from "../../lib/dsla-practice";
import "./circle-meeting.css";

export type PracticeMeeting = { status: "ready" | "open" | "ended"; messages: string[]; minutes: string[]; agenda: { text: string; done: boolean }[] };
export function initialMeeting(group: DsLaGroup): PracticeMeeting {
  return { status: group.id === "katabi" && group.cycle === 1 && group.phase === "open" ? "open" : "ready", messages: [], minutes: [], agenda: ["Welcome and attendance", "Review Circle progress", "Agree next steps"].map(text => ({ text, done: false })) };
}
function Face({ name }: { name: string }) {
  const src = MEMBER_FACES[name];
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img className="clm-person-avatar" src={src} alt="" style={{ objectFit: "cover" }} /> : <span className="clm-person-avatar" aria-hidden>{name.slice(0, 1)}</span>;
}
const samplePeers = (group: DsLaGroup) => group.members.filter(name => name !== ME).slice(0, 3);
export function CircleMeetingCard({ group, meeting, onOpen }: { group: DsLaGroup; meeting: PracticeMeeting; onOpen: () => void }) {
  const live = meeting.status === "open";
  const title = live ? "Meeting in session" : meeting.status === "ended" ? "Meeting concluded" : "Next Circle meeting";
  return <button className="clr-meeting-card" type="button" onClick={onOpen}>
    <span className="clr-meeting-card-icon"><UsersRound size={22} aria-hidden /></span>
    <span className="clr-meeting-card-copy"><small>{group.name}</small><strong>{title}</strong>
      <span>{live ? samplePeers(group).length + " connected" : group.meets ? "Usual meeting day: " + group.meets : "No next meeting announced"}</span></span>
    <ChevronRight size={19} aria-hidden />
  </button>;
}

export function CircleMeetingPractice({ group, admin, meeting, update, initiallyOpen = false, trigger }: {
  group: DsLaGroup; admin: boolean; meeting: PracticeMeeting; update: (next: PracticeMeeting) => void;
  initiallyOpen?: boolean;
  /** When set, the room opens each time this changes (to a value above 0) and the summary card is left to the caller. */
  trigger?: number;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [joined, setJoined] = useState<"listen" | "participate" | null>(null);
  const [muted, setMuted] = useState(true);
  const [sheet, setSheet] = useState<"agenda" | "discussion" | null>(null);
  const [draft, setDraft] = useState("");
  const [minutesDraft, setMinutesDraft] = useState("");
  const open = () => {
    const panel = dialog.current;
    if (panel && !panel.open) panel.showModal();
  };
  useEffect(() => { if (initiallyOpen || (trigger ?? 0) > 0) open(); }, [initiallyOpen, trigger]);
  function leaveRoom() {
    setJoined(null); setMuted(true); setSheet(null); setDraft("");
  }
  const live = meeting.status === "open";
  const ended = meeting.status === "ended";
  const inside = live && !!joined;
  const peers = live ? samplePeers(group) : [];
  const connected = peers.length + Number(inside);
  const speaker = joined === "participate" && !muted ? "You" : peers[0];
  const done = meeting.agenda.filter(item => item.done).length;
  const agenda = (interactive: boolean) => <ul className="clm-stack list-none m-0 p-0">
    {meeting.agenda.map((item, i) => <li key={i} className="clm-agenda-card" style={{display:"flex",flexDirection:"row",alignItems:"flex-start",gap:10}}>
      {interactive && admin ? <button type="button" className="clm-check-btn" aria-label={item.text} aria-pressed={item.done}
        onClick={() => update({ ...meeting, agenda: meeting.agenda.map((a, j) => j === i ? { ...a, done: !a.done } : a) })}>{item.done && <Check size={16} aria-hidden />}</button>
        : <span className="clm-num-badge" aria-hidden>{item.done ? <Check size={14} /> : i + 1}</span>}
      <span>{item.text}</span>
    </li>)}
  </ul>;
  const enter = (mode: "listen" | "participate") => {setMuted(true); setJoined(mode); setSheet(null);};
  return <section className="clr-circle-meeting" aria-label="Private Circle meeting">
    {trigger === undefined && <CircleMeetingCard group={group} meeting={meeting} onOpen={open} />}
    <dialog ref={dialog} className="clr-meeting-room clm-room-dialog" aria-labelledby={titleId} onClose={leaveRoom}
      onCancel={event => { if(sheet) { event.preventDefault(); setSheet(null); } }}>
      <div className="clr-meeting-frame">
        <header className="clr-meeting-header">
          <div><p className="clr-meeting-kicker">PRIVATE CIRCLE</p><h2 id={titleId}>{group.name}</h2></div>
          <button className="clr-meeting-close" type="button" aria-label="Close meeting room" onClick={() => dialog.current?.close()}><X size={22} aria-hidden /></button>
        </header>
        <div className="clr-meeting-scroll">
          <div className="clm-stack">
            {!ended && !inside && <>
              <section className={live ? "clm-hero" : "clm-hero clm-hero--closed"} style={live ? {textAlign:"center"} : undefined}>
                <div className="clm-hero-row">
                  <span className="clm-glass-chip">{live ? <><span className="clm-live-dot" aria-hidden /> Room is open · {connected} inside</> : <><Lock size={14} aria-hidden /> Room closed</>}</span>
                  {!live && <span className="clm-glass-chip">Waiting for host</span>}
                </div>
                <div><strong style={{fontSize:"1.18rem",display:"block"}}>{live ? "Step inside to join the Circle" : "The meeting hasn’t started"}</strong>
                  <p style={{margin:"6px 0 0",fontSize:".82rem",opacity:.78}}>{live ? "Discussion is visible once you enter. Your microphone starts muted." : (group.meets ? "Usual meeting day: " + group.meets : "No next meeting announced.")}</p>
                </div>
              </section>
              <section className="clm-panel" aria-label="Meeting agenda"><div className="clm-hero-row"><strong>Agenda</strong><span className="clr-meeting-muted" style={{margin:0}}>{meeting.agenda.length} items</span></div>{agenda(false)}</section>
            </>}
            {inside && <>
              <section className="clm-hero">
                <div className="clm-hero-row"><span className="clm-glass-chip"><span className="clm-live-dot" aria-hidden />Connected</span><span className="clm-glass-chip">{connected} in room</span></div>
                <div className="clm-speak-stage"><div className="clm-speak-avatar" data-speaking={!!speaker} aria-hidden>{speaker?.slice(0,1) || "•"}</div><strong>{speaker || "Room is quiet"}</strong><small style={{opacity:.75}}>{speaker ? "Speaking" : "Tap the mic when ready"}</small></div>
              </section>
              <section className="clm-panel" aria-label="Connected participants">
                <div className="clm-hero-row"><strong>In the room</strong><small>Host: Circle Admin</small></div>
                <ul className="clm-people-grid">
                  {peers.map((name,index) => <li key={name}><div className="clm-person-tile" data-speaking={speaker === name}><Face name={name} /><b>{name}</b><small>{speaker === name ? "Speaking" : index < 2 ? "Muted" : "Listening"}</small></div></li>)}
                  <li><div className="clm-person-tile" data-speaking={!muted && joined === "participate"}><Face name={ME} /><b>You</b><small>{joined === "listen" ? "Listening only" : muted ? "Mic muted" : "Speaking"}</small></div></li>
                </ul>
              </section>
            </>}
            {ended && <>
              <section className="clm-hero clm-hero--closed"><span className="clm-glass-chip"><Lock size={14} aria-hidden />Meeting Record</span><strong style={{fontSize:"1.18rem"}}>This meeting has concluded</strong><p style={{margin:0,fontSize:".82rem",opacity:.78}}>The room is closed. Published minutes are attached to this meeting.</p></section>
              <section className="clm-panel" aria-label="Meeting minutes">
                <strong>Official meeting minutes</strong>
                {meeting.minutes.length ? meeting.minutes.map((entry,i) => <p className="clm-summary-quote" key={i}>{entry}</p>) : <p className="clr-meeting-muted">No minutes posted yet.</p>}
                {admin && <form className="clm-field-grid" onSubmit={e => { e.preventDefault(); if (!minutesDraft.trim()) return; update({...meeting,minutes:[minutesDraft.trim(),...meeting.minutes]});setMinutesDraft(""); }}>
                  <label>Meeting minutes<textarea value={minutesDraft} maxLength={1600} onChange={e => setMinutesDraft(e.target.value)} required /></label>
                  <button type="submit" className="clr-meeting-primary">Post minutes to the Circle</button>
                </form>}
              </section>
            </>}
          </div>
        </div>
        {!ended && <div className="clm-dock-wrap"><footer className="clm-dock clm-practice-dock" aria-label="Meeting controls">
          {!live && (admin ? <button type="button" className="clm-dock-pill clm-dock-pill--grow clm-dock-pill--gold" aria-label="Start meeting" onClick={() => {update({...meeting,status:"open"});enter("participate");}}><Phone size={18} aria-hidden />Open room</button> : <p style={{margin:"6px auto",color:"white",fontSize:".8rem"}}>Waiting for host or scheduled start time…</p>)}
          {live && !joined && <><button type="button" className="clm-dock-pill clm-dock-pill--grow clm-dock-pill--gold" aria-label="Join meeting" onClick={() => enter("participate")}><Phone size={18} aria-hidden />Join</button><button type="button" className="clm-icon-btn clm-icon-btn--glass" aria-label="Listen only" title="Listen only" onClick={() => enter("listen")}><Headphones size={20} aria-hidden /></button></>}
          {inside && <>
            {joined === "participate" ? <button type="button" className={"clm-dock-pill clm-dock-pill--grow "+(muted ? "clm-dock-pill--dark" : "clm-dock-pill--gold")} aria-pressed={muted} aria-label={muted ? "Unmute microphone" : "Mute microphone"} title={muted ? "Unmute" : "Mute"} onClick={() => setMuted(!muted)}>{muted ? <MicOff size={20} aria-hidden /> : <Mic size={20} aria-hidden />}</button> : <span className="clm-icon-btn clm-icon-btn--glass" style={{display:"grid",placeItems:"center"}} title="Listening only"><Headphones size={19} aria-hidden /></span>}
            <button type="button" className={"clm-dock-pill "+(sheet === "agenda" ? "clm-dock-pill--gold" : "clm-dock-pill--dark")} aria-label="Live agenda" title="Live agenda" onClick={() => setSheet(sheet === "agenda" ? null : "agenda")}><ListChecks size={19} aria-hidden /><span>{done}/{meeting.agenda.length}</span></button>
            <button type="button" className={"clm-dock-pill "+(sheet === "discussion" ? "clm-dock-pill--gold" : "clm-dock-pill--dark")} aria-label="Room discussion" title="Room discussion" onClick={() => setSheet(sheet === "discussion" ? null : "discussion")}><MessageCircle size={18} aria-hidden /><span>{meeting.messages.length}</span></button>
            <button type="button" className="clm-icon-btn clm-icon-btn--glass" aria-label="Leave room" title="Leave room" onClick={leaveRoom}><PhoneOff size={19} aria-hidden /></button>
          </>}
          {inside && admin && <button type="button" className="clm-icon-btn clm-icon-btn--danger" aria-label="End meeting" title="End meeting" onClick={() => {update({...meeting,status:"ended"});leaveRoom();}}><Power size={19} aria-hidden /></button>}
        </footer></div>}
        {inside && sheet && <div className="clm-sheet-backdrop" onClick={e => {if(e.target===e.currentTarget) setSheet(null);}}>
          <div className="clm-sheet" role="region" aria-label={sheet === "agenda" ? "Live meeting agenda" : "Room discussion"}>
            <div className="clm-sheet-handle" />
            <div className="clm-hero-row"><strong>{sheet === "agenda" ? "Live Agenda" : "Room Discussion"}</strong><button type="button" className="clm-icon-btn" aria-label="Close sheet" onClick={() => setSheet(null)}><X size={18} aria-hidden /></button></div>
            {sheet === "agenda" ? agenda(true) : <>
              <div className="clm-stack" style={{gap:8}}>{meeting.messages.length ? meeting.messages.map((message,i) => <div key={i} className="clm-comment-bubble"><header><strong>You</strong></header><p>{message}</p></div>) : <p className="clr-meeting-muted">No room messages yet.</p>}</div>
              <form onSubmit={e => { e.preventDefault(); if (!draft.trim()) return; update({...meeting,messages:[...meeting.messages,draft.trim()]});setDraft(""); }}>
                <div className="clm-pill-box clm-pill-box--muted field-box"><input aria-label="Add to the discussion" placeholder="Message everyone in the room…" value={draft} maxLength={500} onChange={e => setDraft(e.target.value)} required/><button type="submit" aria-label="Post message"><Send size={17} aria-hidden /></button></div>
              </form>
            </>}
          </div>
        </div>}
      </div>
    </dialog>
  </section>;
}
