"use client";

import type { LiveMeetingConfig, LivePhoneMember } from "@peebee/shared";
import { Hand, MessageSquare, Mic, MicOff, PhoneOff, Users, Video, VideoOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface JitsiApi {
  executeCommand: (command: string, ...args: unknown[]) => void;
  addListener: (event: string, listener: (...args: unknown[]) => void) => void;
  dispose: () => void;
}

type JitsiCtor = new (domain: string, options: Record<string, unknown>) => JitsiApi;

declare global {
  interface Window {
    JitsiMeetExternalAPI?: JitsiCtor;
  }
}

const loadedScripts = new Map<string, Promise<JitsiCtor>>();

function loadJitsiExternalApi(domain: string): Promise<JitsiCtor> {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser only"));
  if (window.JitsiMeetExternalAPI) return Promise.resolve(window.JitsiMeetExternalAPI);
  const existing = loadedScripts.get(domain);
  if (existing) return existing;

  const promise = new Promise<JitsiCtor>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://${domain}/external_api.js`;
    script.async = true;
    script.onload = () => {
      if (window.JitsiMeetExternalAPI) resolve(window.JitsiMeetExternalAPI);
      else reject(new Error("Jitsi Meet API did not initialize"));
    };
    script.onerror = () => reject(new Error(`Could not load Jitsi Meet from ${domain}`));
    document.head.appendChild(script);
  });
  loadedScripts.set(domain, promise);
  return promise;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/** Pre-join green room preview (camera + mic toggle before joining live classroom). */
export function LivePreJoinPreview({
  displayName,
  muted,
  camOff,
  onToggleMute,
  onToggleCam,
}: {
  displayName: string;
  muted: boolean;
  camOff: boolean;
  onToggleMute: () => void;
  onToggleCam: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [hasStream, setHasStream] = useState(false);

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    if (camOff || typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setHasStream(false);
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "user" }, audio: false })
      .then((s) => {
        if (!active) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        setHasStream(true);
        if (videoRef.current) videoRef.current.srcObject = s;
      })
      .catch(() => {
        if (active) setHasStream(false);
      });
    return () => {
      active = false;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [camOff]);

  return (
    <div className="ln-meet-stage">
      <div className="ln-meet-video" style={{ minHeight: 204 }}>
        <div className="ln-meet-top">
          <span className="ln-meet-pill">
            <span className="ln-live-dot" style={{ width: 7, height: 7, boxShadow: "none" }} aria-hidden />
            {camOff ? "Camera off" : hasStream ? "Camera ready" : "Preview"}
          </span>
          <span className="ln-meet-pill">{muted ? "Mic muted" : "Mic on"}</span>
        </div>

        {!camOff && hasStream ? (
          <video ref={videoRef} autoPlay playsInline muted style={{ height: 204, objectFit: "cover", transform: "scaleX(-1)" }} />
        ) : (
          <div className="flex h-[204px] flex-col items-center justify-center gap-2.5 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gold text-xl font-extrabold text-ink-gold">
              {initials(displayName || "You")}
            </span>
            <p className="text-sm font-semibold text-white/85">{displayName || "You"}</p>
          </div>
        )}
      </div>

      <div className="ln-meet-dock is-center">
        <button
          type="button"
          onClick={onToggleMute}
          aria-pressed={muted}
          aria-label={muted ? "Unmute microphone" : "Mute microphone"}
          className={`ln-meet-ctrl ${muted ? "is-muted" : ""}`}
        >
          {muted ? <MicOff size={20} aria-hidden /> : <Mic size={20} aria-hidden />}
        </button>
        <button
          type="button"
          onClick={onToggleCam}
          aria-pressed={camOff}
          aria-label={camOff ? "Turn camera on" : "Turn camera off"}
          className={`ln-meet-ctrl ${camOff ? "is-muted" : ""}`}
        >
          {camOff ? <VideoOff size={20} aria-hidden /> : <Video size={20} aria-hidden />}
        </button>
      </div>
    </div>
  );
}

/**
 * Peebee-branded Zoom / Google Meet classroom stage powered by Jitsi Meet External API
 * (configured from Admin -> Settings -> Peebee Learn).
 */
export function JitsiClassroom({
  meeting,
  title,
  hostName,
  displayName,
  initialMuted,
  initialCamOff,
  handRaised,
  onToggleHand,
  onLeave,
  cueBadge,
  onOpenPanel,
  memberCount,
  members,
}: {
  meeting: LiveMeetingConfig | null;
  title: string;
  hostName: string;
  displayName: string;
  initialMuted: boolean;
  initialCamOff: boolean;
  handRaised: boolean;
  onToggleHand: () => void;
  onLeave: () => void;
  cueBadge: number;
  onOpenPanel: () => void;
  memberCount: number;
  members: LivePhoneMember[];
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<JitsiApi | null>(null);
  const [muted, setMuted] = useState(initialMuted);
  const [camOff, setCamOff] = useState(initialCamOff);
  const [jitsiState, setJitsiState] = useState<"idle" | "connecting" | "ready" | "fallback">(meeting ? "connecting" : "fallback");
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!meeting || !hostRef.current) {
      setJitsiState("fallback");
      return;
    }
    let cancelled = false;
    setJitsiState("connecting");

    loadJitsiExternalApi(meeting.domain)
      .then((JitsiMeetExternalAPI) => {
        if (cancelled || !hostRef.current) return;
        hostRef.current.innerHTML = "";
        const instance = new JitsiMeetExternalAPI(meeting.domain, {
          roomName: meeting.roomName,
          ...(meeting.jwt ? { jwt: meeting.jwt } : {}),
          parentNode: hostRef.current,
          width: "100%",
          height: 252,
          userInfo: { displayName: displayName || "Peebee Learner" },
          configOverwrite: {
            prejoinPageEnabled: false,
            startWithAudioMuted: initialMuted,
            startWithVideoMuted: initialCamOff,
            disableDeepLinking: true,
            hideConferenceSubject: true,
            hideConferenceTimer: true,
            disableThirdPartyRequests: true,
            toolbarButtons: [],
          },
          interfaceConfigOverwrite: {
            SHOW_JITSI_WATERMARK: false,
            SHOW_WATERMARK_FOR_GUESTS: false,
            SHOW_BRAND_WATERMARK: false,
            SHOW_POWERED_BY: false,
            DEFAULT_BACKGROUND: "#141414",
            DEFAULT_LOCAL_DISPLAY_NAME: displayName || "You",
            TOOLBAR_BUTTONS: [],
            MOBILE_APP_PROMO: false,
          },
        });
        apiRef.current = instance;
        setJitsiState("ready");

        instance.addListener("audioMuteStatusChanged", (ev: unknown) => {
          const data = ev as { muted?: boolean } | undefined;
          if (typeof data?.muted === "boolean") setMuted(data.muted);
        });
        instance.addListener("videoMuteStatusChanged", (ev: unknown) => {
          const data = ev as { muted?: boolean } | undefined;
          if (typeof data?.muted === "boolean") setCamOff(data.muted);
        });
        instance.addListener("readyToClose", () => onLeave());
      })
      .catch(() => {
        if (!cancelled) setJitsiState("fallback");
      });

    return () => {
      cancelled = true;
      try {
        apiRef.current?.dispose();
      } catch {
        /* ignore */
      }
      apiRef.current = null;
    };
  }, [meeting, displayName, initialMuted, initialCamOff, onLeave]);

  function toggleAudio() {
    if (apiRef.current) {
      apiRef.current.executeCommand("toggleAudio");
    } else {
      setMuted((m) => !m);
    }
  }

  function toggleVideo() {
    if (apiRef.current) {
      apiRef.current.executeCommand("toggleVideo");
    } else {
      setCamOff((v) => !v);
    }
  }

  function toggleHand() {
    if (apiRef.current) {
      try {
        apiRef.current.executeCommand("toggleRaiseHand");
      } catch {
        /* optional */
      }
    }
    onToggleHand();
  }

  function hangup() {
    try {
      apiRef.current?.executeCommand("hangup");
    } catch {
      /* ignore */
    }
    onLeave();
  }

  const clock = `${Math.floor(elapsedSec / 60)}:${String(elapsedSec % 60).padStart(2, "0")}`;
  const shownMembers = members.slice(0, 3);
  const overflow = Math.max(0, memberCount - shownMembers.length);

  return (
    <div className="ln-meet-stage">
      <div className="ln-meet-video">
        <div className="ln-meet-top">
          <span className="ln-meet-pill">
            <span className="ln-live-dot" style={{ width: 7, height: 7, boxShadow: "none" }} aria-hidden />
            LIVE · {clock}
          </span>
          <span className="ln-meet-pill">
            <Users size={14} aria-hidden /> {Math.max(1, memberCount)}
          </span>
        </div>

        {/* Jitsi Meet container */}
        <div
          ref={hostRef}
          className="ln-meet-jitsi-host"
          style={{ display: jitsiState === "ready" ? "block" : "none", minHeight: 252 }}
        />

        {/* Peebee branded stage shown while connecting or when video meetings are switched off in Admin */}
        {jitsiState !== "ready" && (
          <div className="flex min-h-[240px] flex-col items-center justify-center gap-3 px-6 py-12 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gold text-xl font-extrabold text-ink-gold">
              {initials(hostName || title)}
            </span>
            <div>
              <p className="text-base font-bold text-white">{hostName ? `${hostName} · Host` : title}</p>
              <p className="mt-1 text-xs text-white/70">
                {jitsiState === "connecting" ? "Connecting to Peebee Live Meeting…" : "Live classroom audio & interactive session"}
              </p>
            </div>
          </div>
        )}
      </div>

      {shownMembers.length > 0 && (
        <div className="ln-meet-tiles" aria-label="Participants">
          {shownMembers.map((m, idx) => (
            <div key={`${m.name}-${idx}`} className={`ln-meet-tile ${m.handRaised ? "is-raised" : ""}`}>
              <b>{initials(m.name)}</b>
              <small>{m.name}</small>
            </div>
          ))}
          <div className="ln-meet-tile">
            <b>{overflow > 0 ? `+${overflow}` : "You"}</b>
            <small>{overflow > 0 ? "Others" : displayName.split(" ")[0] || "Joined"}</small>
          </div>
        </div>
      )}

      <div className="ln-meet-dock" role="toolbar" aria-label="Live class controls">
        <button
          type="button"
          onClick={toggleAudio}
          aria-pressed={muted}
          aria-label={muted ? "Unmute microphone" : "Mute microphone"}
          className={`ln-meet-ctrl ${muted ? "is-muted" : ""}`}
        >
          {muted ? <MicOff size={20} aria-hidden /> : <Mic size={20} aria-hidden />}
        </button>
        <button
          type="button"
          onClick={toggleVideo}
          aria-pressed={camOff}
          aria-label={camOff ? "Turn camera on" : "Turn camera off"}
          className={`ln-meet-ctrl ${camOff ? "is-muted" : ""}`}
        >
          {camOff ? <VideoOff size={20} aria-hidden /> : <Video size={20} aria-hidden />}
        </button>
        <button
          type="button"
          onClick={toggleHand}
          aria-pressed={handRaised}
          aria-label={handRaised ? "Lower hand" : "Raise hand"}
          className={`ln-meet-ctrl ${handRaised ? "is-gold" : ""}`}
        >
          <Hand size={20} aria-hidden />
        </button>
        <button
          type="button"
          onClick={onOpenPanel}
          aria-label="Open polls and classroom activity"
          className="ln-meet-ctrl"
        >
          <MessageSquare size={20} aria-hidden />
          {cueBadge > 0 && <span className="ln-meet-badge">{cueBadge}</span>}
        </button>
        <button
          type="button"
          onClick={hangup}
          aria-label="Leave live class"
          className="ln-meet-ctrl is-leave"
        >
          <PhoneOff size={20} aria-hidden />
        </button>
      </div>
    </div>
  );
}
