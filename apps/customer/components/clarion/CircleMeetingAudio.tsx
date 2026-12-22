"use client";

import type { CircleMeetingJoinMode, ClarionCircleMeetingMediaCredentials } from "@peebee/shared";
import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react";

interface JitsiExternalApi {
  executeCommand: (command: string, ...args: unknown[]) => void;
  addListener: (event: string, listener: (...args: unknown[]) => void) => void;
  dispose: () => void;
}

type JitsiCtor = new (domain: string, options: Record<string, unknown>) => JitsiExternalApi;

declare global {
  interface Window {
    JitsiMeetExternalAPI?: JitsiCtor;
  }
}

const loadedDomains = new Map<string, Promise<JitsiCtor>>();

function loadJitsiScript(domain: string): Promise<JitsiCtor> {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser only"));
  if (window.JitsiMeetExternalAPI) return Promise.resolve(window.JitsiMeetExternalAPI);
  const existing = loadedDomains.get(domain);
  if (existing) return existing;

  const promise = new Promise<JitsiCtor>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://${domain}/external_api.js`;
    script.async = true;
    script.onload = () => {
      if (window.JitsiMeetExternalAPI) resolve(window.JitsiMeetExternalAPI);
      else reject(new Error("Jitsi Meet API failed to initialize"));
    };
    script.onerror = () => reject(new Error(`Unable to load calling provider from ${domain}`));
    document.head.appendChild(script);
  });
  loadedDomains.set(domain, promise);
  return promise;
}

export interface CircleMeetingAudioHandle {
  setLocalMuted: (muted: boolean) => Promise<boolean>;
  muteAllParticipants: () => void;
  endConference: () => void;
  hangup: () => void;
}

export type AudioConnectionState = "idle" | "connecting" | "connected" | "reconnecting" | "unavailable";

interface CircleMeetingAudioProps {
  media: ClarionCircleMeetingMediaCredentials | null;
  displayName: string;
  mode: CircleMeetingJoinMode;
  muteEnforcedAt: string | null;
  onStateChange: (state: AudioConnectionState) => void;
  onMuteChange: (muted: boolean) => void;
  onSpeakingChange: (speaking: boolean) => void;
  onLocalParticipantId?: (id: string) => void;
  onConferenceEnded?: () => void;
}

/**
 * Audio-first 8x8 JaaS Jitsi bridge for live Clarion Circle meetings.
 * - Always starts muted (startWithAudioMuted: true, startWithVideoMuted: true, startAudioOnly: true).
 * - Never auto-activates microphones; unmuting requires explicit user gesture + browser mic permission.
 * - Enforces remote host mute immediately when muteEnforcedAt advances; never supports remote unmute.
 */
export const CircleMeetingAudio = forwardRef<CircleMeetingAudioHandle, CircleMeetingAudioProps>(
  function CircleMeetingAudio(
    {
      media,
      displayName,
      mode,
      muteEnforcedAt,
      onStateChange,
      onMuteChange,
      onSpeakingChange,
      onLocalParticipantId,
      onConferenceEnded,
    },
    ref,
  ) {
    const mountRef = useRef<HTMLDivElement>(null);
    const apiRef = useRef<JitsiExternalApi | null>(null);
    const localIdRef = useRef<string | null>(null);
    const mutedRef = useRef<boolean>(true);
    const lastEnforcedRef = useRef<string | null>(muteEnforcedAt);
    const [connected, setConnected] = useState(false);

    // Enforce remote mute from host/admin immediately (one-way: mute only)
    useEffect(() => {
      if (!muteEnforcedAt || muteEnforcedAt === lastEnforcedRef.current) return;
      lastEnforcedRef.current = muteEnforcedAt;
      if (!mutedRef.current) {
        mutedRef.current = true;
        onMuteChange(true);
        onSpeakingChange(false);
        try {
          apiRef.current?.executeCommand("toggleAudio");
        } catch {
          /* ignore */
        }
      }
    }, [muteEnforcedAt, onMuteChange, onSpeakingChange]);

    // Network online/offline reconnect signaling
    useEffect(() => {
      if (!media) return;
      const onOffline = () => onStateChange("reconnecting");
      const onOnline = () => onStateChange(connected ? "connected" : "connecting");
      window.addEventListener("offline", onOffline);
      window.addEventListener("online", onOnline);
      return () => {
        window.removeEventListener("offline", onOffline);
        window.removeEventListener("online", onOnline);
      };
    }, [media, connected, onStateChange]);

    useEffect(() => {
      if (!media || !mountRef.current) {
        setConnected(false);
        onStateChange(media ? "connecting" : "unavailable");
        return;
      }

      let cancelled = false;
      onStateChange("connecting");

      loadJitsiScript(media.domain)
        .then((JitsiMeetExternalAPI) => {
          if (cancelled || !mountRef.current) return;
          mountRef.current.innerHTML = "";

          const instance = new JitsiMeetExternalAPI(media.domain, {
            roomName: media.roomName,
            jwt: media.jwt,
            parentNode: mountRef.current,
            width: 1,
            height: 1,
            userInfo: { displayName: displayName || "Circle Member" },
            configOverwrite: {
              prejoinPageEnabled: false,
              startAudioOnly: true,
              startWithAudioMuted: true,
              startWithVideoMuted: true,
              disableDeepLinking: true,
              disableThirdPartyRequests: true,
              hideConferenceSubject: true,
              hideConferenceTimer: true,
              toolbarButtons: [],
              notifications: [],
              fileRecordingsEnabled: false,
              liveStreamingEnabled: false,
            },
            interfaceConfigOverwrite: {
              SHOW_JITSI_WATERMARK: false,
              SHOW_WATERMARK_FOR_GUESTS: false,
              SHOW_BRAND_WATERMARK: false,
              SHOW_POWERED_BY: false,
              TOOLBAR_BUTTONS: [],
              MOBILE_APP_PROMO: false,
            },
          });

          apiRef.current = instance;
          mutedRef.current = true;
          onMuteChange(true);
          onSpeakingChange(false);

          instance.addListener("videoConferenceJoined", (ev: unknown) => {
            const data = ev as { id?: string } | undefined;
            if (data?.id) {
              localIdRef.current = data.id;
              onLocalParticipantId?.(data.id);
            }
            setConnected(true);
            onStateChange("connected");
          });

          instance.addListener("audioMuteStatusChanged", (ev: unknown) => {
            const data = ev as { muted?: boolean } | undefined;
            if (typeof data?.muted === "boolean") {
              // Listen-only members stay muted
              if (mode === "listen" && !data.muted) {
                try {
                  instance.executeCommand("toggleAudio");
                } catch {
                  /* ignore */
                }
                mutedRef.current = true;
                onMuteChange(true);
                onSpeakingChange(false);
                return;
              }
              mutedRef.current = data.muted;
              onMuteChange(data.muted);
              if (data.muted) onSpeakingChange(false);
            }
          });

          instance.addListener("dominantSpeakerChanged", (ev: unknown) => {
            const data = ev as { id?: string } | undefined;
            const isLocal = Boolean(data?.id && localIdRef.current && data.id === localIdRef.current);
            onSpeakingChange(isLocal && !mutedRef.current);
          });

          instance.addListener("readyToClose", () => {
            setConnected(false);
            onConferenceEnded?.();
          });
        })
        .catch(() => {
          if (!cancelled) {
            setConnected(false);
            onStateChange("unavailable");
          }
        });

      return () => {
        cancelled = true;
        try {
          apiRef.current?.dispose();
        } catch {
          /* ignore */
        }
        apiRef.current = null;
        localIdRef.current = null;
        setConnected(false);
      };
    }, [media?.domain, media?.roomName, media?.jwt, displayName, mode]);

    useImperativeHandle(
      ref,
      () => ({
        async setLocalMuted(nextMuted: boolean): Promise<boolean> {
          if (mode === "listen" && !nextMuted) return true;
          if (!nextMuted && typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
            // Explicit microphone consent check before unmuting
            try {
              const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
              stream.getTracks().forEach((t) => t.stop());
            } catch {
              mutedRef.current = true;
              onMuteChange(true);
              return true;
            }
          }
          if (mutedRef.current !== nextMuted) {
            mutedRef.current = nextMuted;
            onMuteChange(nextMuted);
            if (nextMuted) onSpeakingChange(false);
            try {
              apiRef.current?.executeCommand("toggleAudio");
            } catch {
              /* ignore */
            }
          }
          return mutedRef.current;
        },
        muteAllParticipants() {
          try {
            apiRef.current?.executeCommand("muteEveryone", "audio");
          } catch {
            /* ignore */
          }
        },
        endConference() {
          try {
            apiRef.current?.executeCommand("endConference");
          } catch {
            /* ignore */
          }
        },
        hangup() {
          try {
            apiRef.current?.executeCommand("hangup");
          } catch {
            /* ignore */
          }
        },
      }),
      [mode, onMuteChange, onSpeakingChange],
    );

    // Hidden 1x1 audio host container (audio-only, no video tiles)
    return (
      <div
        ref={mountRef}
        aria-hidden="true"
        style={{ position: "fixed", width: 1, height: 1, opacity: 0, pointerEvents: "none", overflow: "hidden" }}
      />
    );
  },
);
