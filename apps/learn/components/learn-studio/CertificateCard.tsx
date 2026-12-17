"use client";

import type { LearnStudioCertificate } from "@peebee/shared";
import { QrCode } from "@peebee/shared/qr-code";
import { Award, Check, Copy, Download, Printer, Share2 } from "lucide-react";
import { useState } from "react";
import { api } from "../../lib/api";

export function CertificateCard({ certificate }: { certificate: LearnStudioCertificate }) {
  const [copied, setCopied] = useState(false);

  const verifyUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/verify/${encodeURIComponent(certificate.verificationCode)}`
      : `https://learn.peebee.online/verify/${encodeURIComponent(certificate.verificationCode)}`;

  const svgDownloadUrl = api.learnStudioCertificateSvgUrl(certificate.verificationCode);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(verifyUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore clipboard refusal */
    }
  };

  const shareWhatsApp = () => {
    const text = `I just earned a ${certificate.rating} certificate in "${certificate.courseTitle}" (${certificate.scorePct}%) on Peebee Learn! Verify here: ${verifyUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  };

  const nativeShare = async () => {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `${certificate.courseTitle} — Peebee Learn Certificate`,
          text: `${certificate.learnerName} achieved ${certificate.rating} (${certificate.scorePct}%)`,
          url: verifyUrl,
        });
        return;
      } catch {
        /* fallback */
      }
    }
    shareWhatsApp();
  };

  return (
    <div className="space-y-4">
      <article className="print:border-gold rounded-3xl border-2 border-gold bg-[rgb(var(--surface-card))] p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-faint)] pb-4">
          <div className="flex items-center gap-2">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-ink text-gold">
              <Award className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <p className="text-xs font-black uppercase tracking-widest text-gold">Peebee Learn</p>
              <p className="text-xs font-semibold text-ink-500">Certificate of Achievement</p>
            </div>
          </div>
          <span className="rounded-full bg-green/15 px-3 py-1 text-xs font-extrabold text-green">
            {certificate.rating} · {certificate.scorePct}%
          </span>
        </div>

        <div className="my-6 space-y-2 text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">This certifies that</p>
          <h2 className="text-3xl font-black text-ink sm:text-4xl">{certificate.learnerName}</h2>
          <p className="text-sm text-ink-500">successfully completed all modules and passed final assessment in</p>
          <p className="text-xl font-extrabold text-ink sm:text-2xl">{certificate.courseTitle}</p>
        </div>

        <div className="flex flex-col items-center justify-between gap-4 border-t border-[var(--border-faint)] pt-5 sm:flex-row">
          <div className="space-y-1 text-center sm:text-left">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">Instructor / Studio</p>
            <p className="text-base font-bold text-ink">{certificate.creatorName}</p>
            <p className="text-xs text-ink-500">Issued {certificate.issuedAt.slice(0, 10)}</p>
            <p className="font-mono text-xs font-bold text-green">ID: {certificate.verificationCode}</p>
          </div>
          <div className="flex flex-col items-center gap-1">
            <QrCode value={verifyUrl} size={112} label={`Verify certificate ${certificate.verificationCode}`} />
            <span className="text-[11px] text-ink-500">Scan to verify</span>
          </div>
        </div>
      </article>

      <div className="print:hidden flex flex-wrap gap-2">
        <a
          href={svgDownloadUrl}
          download={`peebee-certificate-${certificate.verificationCode}.svg`}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-ink-gold"
        >
          <Download className="h-4 w-4" aria-hidden />
          <span>Download SVG</span>
        </a>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-4 py-2 text-sm font-semibold text-ink"
        >
          <Printer className="h-4 w-4" aria-hidden />
          <span>Print / Save PDF</span>
        </button>
        <button
          type="button"
          onClick={() => void copyLink()}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-4 py-2 text-sm font-semibold text-ink"
        >
          {copied ? <Check className="h-4 w-4 text-green" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
          <span>{copied ? "Copied link" : "Copy link"}</span>
        </button>
        <button
          type="button"
          onClick={() => void nativeShare()}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-4 py-2 text-sm font-semibold text-ink"
        >
          <Share2 className="h-4 w-4" aria-hidden />
          <span>WhatsApp / Share</span>
        </button>
      </div>
    </div>
  );
}
