"use client";

import type { LearnStudioCertificate } from "@peebee/shared";
import { CheckCircle2, Search, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CertificateCard } from "../../../components/learn-studio/CertificateCard";
import { Skeleton, cardCls } from "../../../components/ui";
import { api, errorMessage } from "../../../lib/api";

export default function VerifyCertificatePage() {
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
        if (active) {
          setFetched({ code, cert: null, error: errorMessage(err) });
        }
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
    router.push(`/verify/${encodeURIComponent(cleaned)}`);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-10">
      <div className={`${cardCls} space-y-3 p-4 print:hidden`}>
        <h1 className="text-xl font-black text-ink">Verify Peebee Learn Certificate</h1>
        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="field-box min-h-12 flex-1 px-2">
            <Search className="ml-1 h-4 w-4 shrink-0 text-ink-500" aria-hidden />
            <input
              type="text"
              value={lookup}
              onChange={(e) => setLookup(e.target.value.toUpperCase())}
              placeholder="Enter verification code (e.g. PB-LRN-...)"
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
      </div>

      {loading ? (
        <Skeleton className="h-96" />
      ) : cert ? (
        <div className="space-y-4">
          <div className="print:hidden flex items-center gap-2.5 rounded-2xl border border-green/40 bg-green/10 px-4 py-3 text-sm font-bold text-green">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />
            <span>Verified authentic Peebee Learn credential · {cert.verificationCode}</span>
          </div>
          <CertificateCard certificate={cert} />
        </div>
      ) : (
        <div className={`${cardCls} space-y-3 p-6 text-center`}>
          <ShieldAlert className="mx-auto h-10 w-10 text-red-600" aria-hidden />
          <h2 className="text-lg font-extrabold text-ink">Certificate not found</h2>
          <p className="text-sm text-ink-500">{error || "Check the verification ID and try again."}</p>
          <Link
            href="/explore"
            className="inline-flex min-h-11 items-center rounded-xl bg-gold px-4 text-sm font-bold text-ink-gold"
          >
            Explore courses
          </Link>
        </div>
      )}
    </div>
  );
}
