"use client";

import QRCode from "qrcode";
import { Copy, Share2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

type CodeQrProps = {
  value: string;
  size?: number;
  zoomable?: boolean;
  code?: string;
  onCopy?: () => void;
  onShare?: () => void;
  canShare?: boolean;
};

/** A QR image of a short code (e.g. a relay collection code or invite link). */
export function CodeQr({ value, size = 200, zoomable = false, code, onCopy, onShare, canShare = false }: CodeQrProps) {
  const [src, setSrc] = useState<string | null>(null);
  const [largeSrc, setLargeSrc] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(value, { width: size, margin: 3, errorCorrectionLevel: "M" })
      .then((url) => { if (!cancelled) setSrc(url); })
      .catch(() => { if (!cancelled) setSrc(null); });
    return () => { cancelled = true; };
  }, [value, size]);

  useEffect(() => {
    if (!zoomed) return;
    let cancelled = false;
    QRCode.toDataURL(value, { width: 512, margin: 3, errorCorrectionLevel: "M" })
      .then((url) => { if (!cancelled) setLargeSrc(url); })
      .catch(() => { if (!cancelled) setLargeSrc(null); });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setZoomed(false); };
    window.addEventListener("keydown", onKey);
    return () => { cancelled = true; window.removeEventListener("keydown", onKey); };
  }, [zoomed, value]);

  if (!src) return <div style={{ width: size, height: size }} className="rounded-xl bg-white" aria-hidden />;

  if (!zoomable) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} width={size} height={size} alt={`QR code ${value}`} className="rounded-xl bg-white" />;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setZoomed(true)}
        aria-label="Zoom QR code"
        className="group relative block shrink-0 cursor-zoom-in rounded-2xl bg-white p-1 transition-transform active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} width={size} height={size} alt={`QR code ${code ?? value}`} className="block rounded-xl bg-white" />
      </button>

      {zoomed && typeof document !== "undefined" && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Invite QR code"
          className="qr-zoom-backdrop"
          onClick={() => setZoomed(false)}
        >
          <button
            type="button"
            onClick={() => setZoomed(false)}
            aria-label="Close QR code"
            className="absolute right-5 top-5 flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink shadow-md"
          >
            <X size={20} aria-hidden />
          </button>

          <div
            className="qr-zoom-panel flex flex-col items-center gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="rounded-3xl bg-white p-4 shadow-2xl">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={largeSrc ?? src}
                alt={`Large QR code ${code ?? value}`}
                className="block h-[min(74vw,300px)] w-[min(74vw,300px)] rounded-2xl bg-white"
              />
            </div>

            {code && (
              <button
                type="button"
                onClick={() => onCopy?.()}
                className="rounded-full bg-[#171718] px-5 py-2 font-mono text-xl font-bold tracking-[0.14em] text-[#E6C56B] shadow-lg transition-transform active:scale-95"
              >
                {code}
              </button>
            )}

            {(onCopy || (canShare && onShare)) && (
              <div className="flex flex-wrap justify-center gap-2">
                {onCopy && (
                  <button
                    type="button"
                    onClick={onCopy}
                    className="inline-flex items-center gap-1.5 rounded-full bg-gold px-4 py-2 text-sm font-semibold text-[#171718] shadow-sm"
                  >
                    <Copy size={15} aria-hidden />Copy link
                  </button>
                )}
                {canShare && onShare && (
                  <button
                    type="button"
                    onClick={onShare}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-4 py-2 text-sm font-semibold text-ink shadow-sm"
                  >
                    <Share2 size={15} aria-hidden />Share
                  </button>
                )}
              </div>
            )}

            <p className="text-xs text-ink-500">Tap outside to close</p>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
