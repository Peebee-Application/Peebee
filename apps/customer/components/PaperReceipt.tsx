import type { ReactNode } from "react";

export type ReceiptStamp = {
  label: string;
  tone: "paid" | "cancelled" | "pending";
};

const STAMP_IMAGES: Record<
  ReceiptStamp["tone"],
  { src: string; width: number; height: number; defaultLabel: string }
> = {
  paid: { src: "/stamps/paid.webp", width: 260, height: 146, defaultLabel: "PAID" },
  pending: { src: "/stamps/pending.webp", width: 260, height: 146, defaultLabel: "PENDING" },
  cancelled: { src: "/stamps/cancelled.webp", width: 260, height: 127, defaultLabel: "CANCELLED" },
};

function stampColorClass(tone: ReceiptStamp["tone"]): string {
  if (tone === "paid") return "text-green";
  if (tone === "cancelled") return "text-danger";
  return "text-gold";
}

/**
 * Tactile modern paper receipt with true die-cut inward notches (whose drop-shadow
 * follows the curve), serrated tear-off bottom edge, and an optional diagonal rubber
 * ink stamp overlapping the top-right of the header.
 */
export function PaperReceipt({
  eyebrow = "Peebee Receipt",
  title,
  meta,
  stamp,
  hero,
  referenceCode,
  footerNote,
  children,
  "aria-label": ariaLabel,
  "aria-live": ariaLive,
}: {
  eyebrow?: string;
  title?: string | null;
  meta?: string | null;
  stamp?: ReceiptStamp | null;
  hero?: ReactNode;
  referenceCode?: string | null;
  footerNote?: string | null;
  children: ReactNode;
  "aria-label"?: string;
  "aria-live"?: "polite" | "assertive" | "off";
}) {
  const stampImage = stamp ? STAMP_IMAGES[stamp.tone] : null;
  const useStampImage = Boolean(
    stamp && stampImage && stamp.label.toUpperCase() === stampImage.defaultLabel,
  );

  return (
    <section className="receipt-shell" aria-label={ariaLabel} aria-live={ariaLive}>
      {/* Upper Header Section (curves inward at bottom-left & bottom-right) */}
      <div className="receipt-top px-5 pb-4 pt-5">
        <div className="absolute left-6 right-6 top-0 h-[3px] rounded-b-full bg-gold" aria-hidden />
        {stamp &&
          (useStampImage && stampImage ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={stampImage.src}
              alt={stamp.label}
              width={stampImage.width}
              height={stampImage.height}
              decoding="async"
              draggable={false}
              className="receipt-stamp-img receipt-stamp-img-overlay"
            />
          ) : (
            <span
              className={`receipt-stamp receipt-stamp-overlay ${stampColorClass(stamp.tone)}`}
              aria-label={stamp.label}
            >
              {stamp.label}
            </span>
          ))}
        {hero ? (
          hero
        ) : (
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-ink-500">{eyebrow}</p>
            {title && <p className="mt-0.5 text-sm font-extrabold text-ink">{title}</p>}
            {meta && <p className="mt-0.5 font-mono text-[11px] text-ink-500">{meta}</p>}
          </div>
        )}
      </div>

      {/* Lower Details Section (curves inward at top-left & top-right) */}
      <div className="receipt-body pb-4">
        <div className="receipt-tear-rule" aria-hidden />
        <div className="px-5 pt-4">
          {children}

          {(referenceCode || footerNote) && (
            <div className="receipt-rule mt-3 space-y-2 pt-3 text-center">
              {referenceCode && <div className="receipt-barcode mx-auto w-4/5" aria-hidden />}
              <p className="font-mono text-[10px] uppercase tracking-widest text-ink-500">
                {referenceCode ? `${referenceCode} · ` : ""}
                {footerNote ?? "VERIFIED BY PEEBEE"}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Serrated paper bottom edge */}
      <div className="receipt-serrated" aria-hidden />
    </section>
  );
}

/** Single receipt key-value row with a dotted leader and right-aligned tabular figure. */
export function ReceiptRow({
  label,
  value,
  mono = false,
  bold = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
  bold?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-1 text-xs">
      <span className={bold ? "font-bold text-ink" : "text-ink-500"}>{label}</span>
      <span className="receipt-leader" aria-hidden />
      <span
        className={`shrink-0 text-right ${mono ? "font-mono tabular-nums" : ""} ${
          bold ? "font-extrabold text-ink" : "font-bold text-ink"
        }`}
      >
        {value}
      </span>
    </div>
  );
}
