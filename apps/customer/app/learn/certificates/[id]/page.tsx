"use client";

import type { LearnerCertificate } from "@peebee/shared";
import { Award, Printer } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { homeFont } from "../../../../components/home/home-font";
import { api, errorMessage } from "../../../../lib/api";

export default function CertificatePage() {
  const { id } = useParams<{ id: string }>();
  const [cert, setCert] = useState<LearnerCertificate | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.learnCertificate(id).then((r) => setCert(r.certificate)).catch((err) => setError(errorMessage(err)));
  }, [id]);

  return (
    <div className={`ln-page ${homeFont.className}`}>
      <header className="print:hidden">
        <h1 className="page-title">Certificate</h1>
      </header>

      {error && (
        <p role="alert" className="ln-alert-row !border-red-500/40 text-sm text-ink">
          {error}
        </p>
      )}

      {!cert && !error && <div className="h-80 animate-pulse rounded-[28px] bg-[rgb(var(--surface-muted))]" />}

      {cert && (
        <>
          <article className="ln-cert-plaque" aria-label="Certificate">
            <span className="ph-icon-chip is-gold" aria-hidden>
              <Award size={22} />
            </span>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.26em] text-gold">
              Certificate of completion
            </p>
            <p className="text-xs text-white/70 print:text-neutral-600">This certifies that</p>
            <h2 className="text-3xl font-extrabold tracking-tight text-white print:text-neutral-950">
              {cert.learnerName}
            </h2>
            <p className="text-xs text-white/70 print:text-neutral-600">has successfully completed</p>
            <h3 className="text-xl font-bold leading-snug text-white print:text-neutral-950">{cert.courseTitle}</h3>
            <p className="text-sm font-medium text-white/75 print:text-neutral-700">{cert.schoolName}</p>
            {cert.scorePercent !== null && (
              <span className="ln-pill-gold mt-1">Average score {cert.scorePercent}%</span>
            )}
            <div className="mt-2 flex flex-col items-center gap-2 border-t border-white/15 pt-4 print:border-neutral-300">
              <p className="text-xs text-white/70 print:text-neutral-600">
                Issued{" "}
                {new Date(cert.issuedAt.replace(" ", "T") + "Z").toLocaleDateString("en-UG", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </p>
              <span className="ln-cert-code">{cert.code}</span>
            </div>
          </article>

          <button type="button" onClick={() => window.print()} className="ph-primary print:hidden">
            <Printer size={18} aria-hidden /> Print or save as PDF
          </button>
        </>
      )}
    </div>
  );
}
