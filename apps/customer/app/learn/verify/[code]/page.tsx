"use client";

import { friendlyErrorMessage, type LearnStudioCertificate } from "@peebee/shared";
import { QrCode } from "@peebee/shared/qr-code";
import { CheckCircle2, Download, Printer, Search, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { homeFont } from "../../../../components/home/home-font";
import { api } from "../../../../lib/api";

export default function CustomerVerifyCertificatePage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = decodeURIComponent(String(params?.code || "")).trim().toUpperCase();

  const [lookup, setLookup] = useState(code);
  const [fetched, setFetched] = useState<{
    code: string;
    cert: LearnStudioCertificate | null;
    error: string | null;
  } | null>(null);

  useEffect(() => {
    if (!code) return;
    let active = true;
    api
      .learnStudioVerifyCertificate(code)
      .then((res) => {
        if (active) setFetched({ code, cert: res.certificate, error: null });
      })
      .catch((err) => {
        if (active) setFetched({ code, cert: null, error: friendlyErrorMessage(err) });
      });
    return () => {
      active = false;
    };
  }, [code]);

  const loading = Boolean(code) && fetched?.code !== code;
  const cert = fetched?.code === code ? fetched.cert : null;
  const error = fetched?.code === code ? fetched.error : null;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = lookup.trim().toUpperCase();
    if (!cleaned) return;
    router.push(`/learn/verify/${encodeURIComponent(cleaned)}`);
  };

  const cardCls =
    "rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-sm";
  const verifyUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/learn/verify/${encodeURIComponent(code)}`
      : `/learn/verify/${encodeURIComponent(code)}`;

  return (
    <div className={`mx-auto max-w-2xl space-y-5 px-4 pb-32 pt-5 ${homeFont.className}`}>
      <header>
        <h1 className="page-title">Certificate</h1>
      </header>

      <form onSubmit={handleSearch} className={`${cardCls} flex gap-2 p-4 print:hidden`}>
        <div className="field-box min-h-12 flex-1 rounded-2xl border border-[var(--border-faint)] px-2">
          <Search className="ml-1 h-4 w-4 shrink-0 text-ink-500" aria-hidden />
          <input
            type="text"
            value={lookup}
            onChange={(e) => setLookup(e.target.value.toUpperCase())}
            placeholder="Verification code"
            aria-label="Certificate verification code"
            className="w-full px-2 py-2 font-mono text-sm text-ink"
          />
        </div>
        <button
          type="submit"
          className="min-h-12 shrink-0 rounded-2xl bg-gold px-5 text-sm font-extrabold text-ink-gold"
        >
          Verify
        </button>
      </form>

      {loading ? (
        <div className="h-72 animate-pulse rounded-[24px] bg-[rgb(var(--surface-muted))]" />
      ) : cert ? (
        <section className={`${cardCls} space-y-4 border-2 border-gold p-5`}>
          <div className="print:hidden flex items-center gap-2 text-sm font-bold text-green">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />
            <span>Verified authentic · {cert.verificationCode}</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-gold">Peebee Learn</p>
              <h2 className="text-xl font-black text-ink">{cert.learnerName}</h2>
              <p className="text-base font-bold text-ink">{cert.courseTitle}</p>
              <p className="text-sm text-ink-500">
                {cert.scorePct}% · {cert.rating} · {new Date(cert.issuedAt).toLocaleDateString()}
              </p>
            </div>
            <QrCode value={verifyUrl} size={96} />
          </div>
          <div className="flex flex-wrap gap-2 print:hidden">
            <a
              href={api.learnStudioCertificateSvgUrl(cert.verificationCode)}
              download={`peebee-certificate-${cert.verificationCode}.svg`}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-gold px-4 text-xs font-bold text-ink-gold"
            >
              <Download className="h-3.5 w-3.5" aria-hidden /> Download
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-4 text-xs font-bold text-ink"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden /> Print
            </button>
          </div>
        </section>
      ) : (
        <div className={`${cardCls} space-y-3 p-6 text-center`}>
          <ShieldAlert className="mx-auto h-10 w-10 text-red-600" aria-hidden />
          <h2 className="text-lg font-extrabold text-ink">Certificate not found</h2>
          <p className="text-sm text-ink-500">{error || "Check the verification code and try again."}</p>
          <Link
            href="/learn"
            className="inline-flex min-h-11 items-center rounded-xl bg-gold px-4 text-sm font-bold text-ink-gold"
          >
            Back to Learn
          </Link>
        </div>
      )}
    </div>
  );
}
