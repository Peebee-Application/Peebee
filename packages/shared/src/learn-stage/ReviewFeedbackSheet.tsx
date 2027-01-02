"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { DEFAULT_PRO_CTA_ICON, DEFAULT_PRO_CTA_LABEL, resolveProCtaIcon } from "./proCtaIcon.js";

export interface ReviewFeedbackSheetProps {
  open: boolean;
  onClose: () => void;
  isDaylight?: boolean;
  /** Shows the compact Peebee Learn Pro card (free/explorer courses only). */
  showProCard?: boolean;
  proCtaLabel?: string;
  proCtaIcon?: string;
  onProAction?: () => void;
  children: ReactNode;
}

/**
 * Full-width bottom sheet for Review & feedback (Screen E).
 * Top at 92px, radius 28 at top, grab handle, 44px close button, plus optional compact Pro card.
 */
export function ReviewFeedbackSheet({
  open,
  onClose,
  isDaylight = true,
  showProCard = false,
  proCtaLabel = DEFAULT_PRO_CTA_LABEL,
  proCtaIcon = DEFAULT_PRO_CTA_ICON,
  onProAction,
  children,
}: ReviewFeedbackSheetProps) {
  const titleId = useId();
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const ProIcon = resolveProCtaIcon(proCtaIcon);

  return (
    <div className="fixed inset-0 z-[60] flex flex-col justify-end" role="presentation">
      <button
        type="button"
        aria-label="Close review and feedback"
        onClick={onClose}
        className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="review-feedback-sheet"
        className={`relative z-10 flex max-h-[calc(100dvh-92px)] w-full flex-col overflow-hidden rounded-t-[28px] shadow-[0_-12px_32px_-12px_rgba(0,0,0,0.4)] ${
          isDaylight ? "bg-[#FBF9F4] text-[#0A0A0A]" : "bg-[#171717] text-[#F5F5F5]"
        }`}
      >
        <div className="flex shrink-0 flex-col items-center pt-2.5">
          <span className={`h-1 w-10 rounded-full ${isDaylight ? "bg-black/15" : "bg-white/20"}`} aria-hidden />
        </div>
        <div className="flex shrink-0 items-center justify-between gap-3 px-5 pb-3 pt-2">
          <h2 id={titleId} className="text-[22px] font-extrabold tracking-[-0.02em]">
            Review &amp; feedback
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close review and feedback"
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition ${
              isDaylight ? "bg-black/5 text-[#0A0A0A] hover:bg-black/10" : "bg-white/10 text-[#F5F5F5] hover:bg-white/15"
            }`}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-[max(28px,env(safe-area-inset-bottom))] pt-1">
          {children}

          {showProCard && onProAction && (
            <section
              className="rounded-[20px] p-4"
              style={
                isDaylight
                  ? {
                      color: "#FFFFFF",
                      background:
                        "radial-gradient(120% 90% at 100% 0%, rgba(224,185,61,.14) 0%, rgba(224,185,61,.05) 45%, rgba(224,185,61,0) 70%), #222222",
                    }
                  : {
                      color: "#0A0A0A",
                      background:
                        "radial-gradient(120% 90% at 100% 0%, rgba(255,236,170,.32) 0%, rgba(255,236,170,.10) 45%, rgba(255,236,170,0) 70%), linear-gradient(160deg, #CDA62B 0%, #C9A227 55%, #BC9620 100%)",
                    }
              }
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className={`text-[10px] font-extrabold uppercase tracking-[0.12em] ${isDaylight ? "text-[#E0B93D]" : "text-[#0A0A0A]/80"}`}>
                    Go deeper
                  </p>
                  <p className="mt-0.5 text-[16px] font-extrabold leading-tight">Peebee Learn Pro</p>
                  <p className={`mt-0.5 text-[12px] font-medium ${isDaylight ? "text-white/75" : "text-[#0A0A0A]/75"}`}>
                    Study notes · Certificates
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onProAction}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-[14px] px-3.5 text-[13px] font-extrabold transition active:scale-95 ${
                    isDaylight ? "bg-[#E0B93D] text-[#0A0A0A]" : "bg-[#0A0A0A] text-[#E0B93D]"
                  }`}
                >
                  <ProIcon className="h-4 w-4" strokeWidth={2.2} aria-hidden />
                  <span>{proCtaLabel}</span>
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
