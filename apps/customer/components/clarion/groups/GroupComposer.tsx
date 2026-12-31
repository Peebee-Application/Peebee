"use client";
import { Lock, Mic, Pause, Play, Plus, Send, Square, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { GROUP_TOPIC_MESSAGE_MAX, GROUP_TOPIC_VOICE_MAX_BYTES, GROUP_TOPIC_VOICE_MAX_MS } from "@peebee/shared";

/**
 * The Group chat composer. It lives in the bottom nav (see lib/nav-slot.ts): the nav keeps its back button on the
 * left and this one message field fills the rest. "+" (attach an audio file) sits inside on the left and the mic
 * inside on the right, as bare icons; typing swaps the mic for Send. The mic records a voice message: the field
 * turns into a live waveform (Web Audio AnalyserNode) with a red dot and timer on the left and Stop and Send on the
 * right. Stop previews the recording; Send posts it.
 */
type Mode = "idle" | "starting" | "recording" | "preview" | "sending";
const BARS = 32;

function pickMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const type of ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"]) if (MediaRecorder.isTypeSupported?.(type)) return type;
  return "";
}
const clock = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
/** Squeezes a long level history into a fixed number of bars for the preview. */
function squeeze(levels: number[], n = BARS): number[] {
  if (!levels.length) return Array(n).fill(0.08);
  return Array.from({ length: n }, (_, i) => {
    const from = Math.floor((i * levels.length) / n), to = Math.max(from + 1, Math.floor(((i + 1) * levels.length) / n));
    return Math.max(0.08, ...levels.slice(from, to));
  });
}

export function GroupComposer({ placeholder, locked, onSendText, onSendVoice }: {
  placeholder: string;
  /** Shown instead of the field when the member can't post here (closed or leaders-only topic). */
  locked?: string | null;
  onSendText: (text: string) => Promise<boolean>;
  onSendVoice: (audio: Blob, durationMs: number) => Promise<boolean>;
}) {
  const [text, setText] = useState(""), [mode, setMode] = useState<Mode>("idle"), [elapsed, setElapsed] = useState(0);
  const [bars, setBars] = useState<number[]>(() => Array(BARS).fill(0.08)), [hint, setHint] = useState("");
  const [clip, setClip] = useState<{ blob: Blob; ms: number; levels: number[] } | null>(null), [playing, setPlaying] = useState(false), [progress, setProgress] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null), stream = useRef<MediaStream | null>(null), ctx = useRef<AudioContext | null>(null);
  const raf = useRef<number | null>(null), started = useRef(0), history = useRef<number[]>([]), chunks = useRef<Blob[]>([]), discard = useRef(false);
  const sendAfterStop = useRef(false), sending = useRef(false);
  const audio = useRef<HTMLAudioElement | null>(null), url = useRef<string | null>(null), fileInput = useRef<HTMLInputElement | null>(null);

  function stopMeter() {
    if (raf.current != null) cancelAnimationFrame(raf.current);
    raf.current = null;
    stream.current?.getTracks().forEach(t => t.stop()); stream.current = null;
    void ctx.current?.close().catch(() => undefined); ctx.current = null;
  }
  function clearClip() {
    audio.current?.pause(); audio.current = null;
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null; setClip(null); setPlaying(false); setProgress(0);
  }
  useEffect(() => () => { discard.current = true; try { recorder.current?.stop(); } catch { /* already stopped */ } stopMeter(); if (url.current) URL.revokeObjectURL(url.current); audio.current?.pause(); }, []);
  useEffect(() => { if (!hint) return; const t = setTimeout(() => setHint(""), 4000); return () => clearTimeout(t); }, [hint]);

  async function startRecording() {
    if (mode !== "idle") return;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { setHint("Voice isn't supported here"); return; }
    setMode("starting"); clearClip();
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      stream.current = media;
      const type = pickMime();
      const rec = new MediaRecorder(media, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32000 });
      recorder.current = rec; chunks.current = []; history.current = []; discard.current = false;
      rec.ondataavailable = e => { if (e.data.size) chunks.current.push(e.data); };
      rec.onstop = () => {
        const ms = Date.now() - started.current;
        stopMeter();
        if (discard.current) { setMode("idle"); return; }
        const blob = new Blob(chunks.current, { type: (rec.mimeType || type || "audio/webm").split(";")[0] });
        if (blob.size < 200 || ms < 600) { setHint("Too short"); setMode("idle"); return; }
        if (blob.size > GROUP_TOPIC_VOICE_MAX_BYTES) { setHint("Too long to send"); setMode("idle"); return; }
        const next = { blob, ms, levels: squeeze(history.current) };
        setClip(next); setMode("preview");
        if (sendAfterStop.current) { sendAfterStop.current = false; void sendClip(next); }
      };
      // Live waveform: an AnalyserNode on the mic, sampled every frame.
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        const audioCtx = new AC(); ctx.current = audioCtx;
        const analyser = audioCtx.createAnalyser(); analyser.fftSize = 512; analyser.smoothingTimeConstant = 0.6;
        audioCtx.createMediaStreamSource(media).connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        let last = 0;
        const tick = (now: number) => {
          analyser.getByteTimeDomainData(data);
          let sum = 0; for (const v of data) { const d = (v - 128) / 128; sum += d * d; }
          const level = Math.min(1, Math.sqrt(sum / data.length) * 3.2);
          if (now - last > 60) { last = now; history.current.push(level); setBars(b => [...b.slice(1), Math.max(0.08, level)]); setElapsed(Date.now() - started.current); }
          if (Date.now() - started.current >= GROUP_TOPIC_VOICE_MAX_MS) { try { rec.stop(); } catch { /* stopped */ } return; }
          raf.current = requestAnimationFrame(tick);
        };
        raf.current = requestAnimationFrame(tick);
      }
      started.current = Date.now(); setElapsed(0); setBars(Array(BARS).fill(0.08));
      rec.start(250); setMode("recording");
    } catch (e) {
      stopMeter();
      const name = (e as { name?: string })?.name;
      setHint(name === "NotAllowedError" || name === "SecurityError" ? "Mic blocked. Allow it in settings" : "Mic unavailable");
      setMode("idle");
    }
  }
  function stopRecording(send = false) {
    const rec = recorder.current;
    if (!rec || rec.state === "inactive") return;
    // Send straight from recording: onstop gets the final chunk, then posts it.
    sendAfterStop.current = send;
    rec.stop();
  }

  async function sendClip(target = clip) {
    if (!target || sending.current) return;
    sending.current = true; setMode("sending"); audio.current?.pause();
    const ok = await onSendVoice(target.blob, target.ms).catch(() => false);
    sending.current = false;
    if (ok) { clearClip(); setMode("idle"); } else { setMode("preview"); setHint("Not sent. Try again"); }
  }
  async function sendText() {
    const body = text.trim();
    if (!body || mode === "sending") return;
    setMode("sending");
    const ok = await onSendText(body).catch(() => false);
    if (ok) setText("");
    setMode("idle");
  }
  function togglePlay() {
    if (!clip) return;
    if (!audio.current) {
      url.current = URL.createObjectURL(clip.blob);
      const a = new Audio(url.current); audio.current = a;
      a.ontimeupdate = () => setProgress(a.duration && Number.isFinite(a.duration) ? a.currentTime / a.duration : a.currentTime * 1000 / clip.ms);
      a.onended = () => { setPlaying(false); setProgress(0); };
    }
    if (playing) { audio.current.pause(); setPlaying(false); } else { void audio.current.play().then(() => setPlaying(true)).catch(() => setHint("Can't play this")); }
  }
  async function attach(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("audio/")) { setHint("Choose an audio file"); return; }
    if (file.size > GROUP_TOPIC_VOICE_MAX_BYTES) { setHint("That file is too large"); return; }
    const ms = await new Promise<number>(resolve => { const u = URL.createObjectURL(file), a = new Audio(); a.preload = "metadata"; a.onloadedmetadata = () => { resolve(Number.isFinite(a.duration) ? a.duration * 1000 : 0); URL.revokeObjectURL(u); }; a.onerror = () => { resolve(0); URL.revokeObjectURL(u); }; a.src = u; });
    clearClip(); setClip({ blob: file, ms: Math.min(ms, GROUP_TOPIC_VOICE_MAX_MS), levels: squeeze([]) }); setMode("preview");
  }

  if (locked) return <div className="gx-cmp" data-mode="locked"><div className="gx-cmp-field gx-cmp-field--locked"><Lock size={18} aria-hidden /><span>{locked}</span></div></div>;

  const recording = mode === "recording" || (mode === "starting" && !clip);
  return <div className="gx-cmp" data-mode={mode}>
    <div className={"gx-cmp-field field-box" + (recording ? " is-recording" : clip ? " is-preview" : "")} role="group" aria-label="Message">
      {recording ? <>
        <span className="gx-cmp-rec" aria-live="polite"><span className="gx-cmp-dot" aria-hidden />{clock(elapsed)}</span>
        <span className="gx-cmp-wave" aria-hidden>{bars.map((b, i) => <i key={i} style={{ height: Math.round(6 + b * 30) + "px" }} />)}</span>
        <span className="gx-cmp-acts">
          <button type="button" className="gx-cmp-ic" aria-label="Stop recording" onClick={() => stopRecording(false)} disabled={mode !== "recording"}><Square size={20} aria-hidden /></button>
          <button type="button" className="gx-cmp-ic gx-cmp-send" aria-label="Send voice message" onClick={() => stopRecording(true)} disabled={mode !== "recording"}><Send size={20} aria-hidden /></button>
        </span>
      </> : clip ? <>
        <button type="button" className="gx-cmp-ic" aria-label={playing ? "Pause" : "Play"} onClick={togglePlay}>{playing ? <Pause size={20} aria-hidden /> : <Play size={20} aria-hidden />}</button>
        <span className="gx-cmp-wave gx-cmp-wave--clip" aria-hidden>{clip.levels.map((b, i) => <i key={i} className={i / clip.levels.length < progress ? "on" : undefined} style={{ height: Math.round(6 + b * 30) + "px" }} />)}</span>
        <span className="gx-cmp-time">{clock(clip.ms)}</span>
        <span className="gx-cmp-acts">
          <button type="button" className="gx-cmp-ic" aria-label="Delete recording" onClick={() => { clearClip(); setMode("idle"); }} disabled={mode === "sending"}><Trash2 size={20} aria-hidden /></button>
          <button type="button" className="gx-cmp-ic gx-cmp-send" aria-label="Send voice message" onClick={() => void sendClip()} disabled={mode === "sending"}><Send size={20} aria-hidden /></button>
        </span>
      </> : <>
        <button type="button" className="gx-cmp-ic" aria-label="Attach audio" onClick={() => fileInput.current?.click()} disabled={mode !== "idle"}><Plus size={22} aria-hidden /></button>
        <input ref={fileInput} type="file" accept="audio/*" hidden onChange={e => void attach(e)} />
        <label className="sr-only" htmlFor="gx-cmp-input">{placeholder}</label>
        <input id="gx-cmp-input" className="gx-cmp-input" value={text} maxLength={GROUP_TOPIC_MESSAGE_MAX} placeholder={hint || placeholder} enterKeyHint="send" autoComplete="off"
          onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void sendText(); } }} />
        {text.trim()
          ? <button type="button" className="gx-cmp-ic gx-cmp-send" aria-label="Send" onClick={() => void sendText()} disabled={mode === "sending"}><Send size={20} aria-hidden /></button>
          : <button type="button" className="gx-cmp-ic" aria-label="Record voice message" onClick={() => void startRecording()} disabled={mode !== "idle"}><Mic size={22} aria-hidden /></button>}
      </>}
    </div>
    {hint && (recording || clip) && <span className="sr-only" role="status">{hint}</span>}
  </div>;
}
