"use client";

import { startQrCamera, type QrCameraHandle } from "@peebee/shared/qr";
import { Camera, QrCode } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** Extracts a 6-character TV pairing code from either a raw code or a scanned pairing URL. */
export function extractTvPairCode(raw: string): string | null {
  const trimmed = raw.trim();
  try {
    const u = new URL(trimmed);
    const param = u.searchParams.get("code");
    if (param) {
      const cleaned = param.toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (cleaned.length === 6) return cleaned;
    }
  } catch {
    /* Not a URL — inspect raw string directly */
  }
  const match = trimmed.toUpperCase().match(/\b([A-Z0-9]{6})\b/);
  return match ? match[1] : null;
}

export function TvQrScanner({
  onCode,
  tvUrl,
}: {
  onCode: (code: string) => void;
  tvUrl: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCodeRef = useRef(onCode);
  useEffect(() => {
    onCodeRef.current = onCode;
  });
  const [cameraOk, setCameraOk] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let handle: QrCameraHandle | null = null;
    const video = videoRef.current;
    if (!video) return;

    startQrCamera(video, (value) => {
      const code = extractTvPairCode(value);
      if (code) {
        onCodeRef.current(code);
      } else {
        setStatusNote("That QR code doesn't look like a Peebee TV pairing code.");
      }
    })
      .then((started) => {
        if (cancelled) started.stop();
        else handle = started;
      })
      .catch(() => {
        if (!cancelled) {
          setCameraOk(false);
          setCameraError("Camera access is unavailable. Switch to Enter code to type the 6-character TV code.");
        }
      });

    return () => {
      cancelled = true;
      handle?.stop();
    };
  }, []);

  return (
    <div className="space-y-3">
      <div className="ln-qr-stage">
        {cameraOk ? (
          <>
            <video ref={videoRef} playsInline muted aria-label="TV QR scanner camera" />
            <div className="ln-qr-reticle" aria-hidden>
              <span className="ln-qr-corner tl" />
              <span className="ln-qr-corner tr" />
              <span className="ln-qr-corner bl" />
              <span className="ln-qr-corner br" />
              <div className="ln-qr-beam" />
            </div>
            <p className="ln-qr-hint">Point camera at the QR code on {tvUrl}</p>
          </>
        ) : (
          <div className="flex flex-col items-center gap-3 px-4 py-4 text-center">
            <span className="ph-icon-chip is-gold">
              <Camera size={22} aria-hidden />
            </span>
            <p className="text-sm font-semibold text-white">Camera unavailable</p>
            <p className="max-w-xs text-xs text-white/75">{cameraError}</p>
          </div>
        )}
      </div>
      {statusNote && (
        <p role="status" className="flex items-center gap-2 rounded-2xl bg-[rgb(var(--color-gold)/0.14)] px-3.5 py-2.5 text-xs font-semibold text-ink">
          <QrCode size={15} aria-hidden /> {statusNote}
        </p>
      )}
    </div>
  );
}
