"use client";

import { Award, CheckCircle2, Clock, Download, ExternalLink, Printer, XCircle } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { QrCode } from "./QrCode.js";
import { buildCertificateVerifyUrl } from "./certificate-studio.js";
import type { LearnStudioCourseDetail, LearnStudioExamSubmissionResult } from "./ai/providers.js";
import { friendlyErrorMessage } from "./api-client.js";
import type { learnStudioMethods } from "./learn-studio-client.js";
import { detectMobileMoneyNetwork, mobileMoneyNetworkLabel } from "./mobile-money.js";

type LearnStudioApi = ReturnType<typeof learnStudioMethods>;

export function LearnCourseExam({
  api,
  courseId,
  customerTitleOnly = false,
  playerHref,
  verifyHref,
}: {
  api: LearnStudioApi;
  courseId: string;
  customerTitleOnly?: boolean;
  playerHref: (courseId: string) => string;
  verifyHref: (code: string) => string;
}) {
  const [course, setCourse] = useState<LearnStudioCourseDetail | null>(null);
  const [phase, setPhase] = useState<"intro" | "taking" | "result">("intro");
  const [timedMode, setTimedMode] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<LearnStudioExamSubmissionResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [payMethod, setPayMethod] = useState<"mobile_money" | "wallet">("wallet");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [payingCert, setPayingCert] = useState(false);

  useEffect(() => {
    if (!courseId) return;
    let active = true;
    (async () => {
      try {
        const res = await api.learnStudioCourseDetail(courseId);
        if (active) {
          setCourse(res.course);
          setError(null);
        }
      } catch (err) {
        if (active) setError(friendlyErrorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [api, courseId]);

  const handleSubmitExam = useCallback(async () => {
    if (!course?.finalExam || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.learnStudioSubmitAssessment(course.finalExam.id, answers);
      setResult(res);
      setPhase("result");
      if (res.certificate) {
        setCourse((prev) => (prev ? { ...prev, certificate: res.certificate } : prev));
      }
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }, [api, course, answers, submitting]);

  const submitRef = useRef(handleSubmitExam);
  useEffect(() => {
    submitRef.current = handleSubmitExam;
  }, [handleSubmitExam]);

  useEffect(() => {
    if (phase !== "taking" || !timedMode) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          window.clearInterval(timer);
          queueMicrotask(() => void submitRef.current());
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, timedMode]);

  const cardCls =
    "rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-sm";

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-[24px] bg-[rgb(var(--surface-muted))]" />
        <div className="h-72 animate-pulse rounded-[24px] bg-[rgb(var(--surface-muted))]" />
      </div>
    );
  }

  if (!course?.finalExam) {
    return (
      <div className="space-y-4">
        <header>
          <h1 className={customerTitleOnly ? "page-title" : "text-2xl font-black text-ink"}>Final Exam</h1>
        </header>
        <div className={`${cardCls} p-5`}>
          <p className="text-sm text-ink-500">{error || "Final exam is not available yet."}</p>
        </div>
      </div>
    );
  }

  const exam = course.finalExam;
  const certEligible =
    course.certificateEligible ??
    (course.monetizationType !== "free" || course.canClaimCertificate);
  const cert = certEligible ? (result?.certificate ?? course.certificate) : null;
  const detectedNet = phoneNumber ? detectMobileMoneyNetwork(phoneNumber) : null;
  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;

  const startExam = () => {
    setAnswers({});
    setResult(null);
    setSecondsLeft(exam.timeLimitMinutes * 60);
    setPhase("taking");
  };

  const handleCheckoutCert = async () => {
    setPayingCert(true);
    setError(null);
    try {
      const res = await api.learnStudioCheckout({
        courseId: course.id,
        purchaseKind: "certificate",
        paymentMethod: payMethod,
        phoneNumber: payMethod === "mobile_money" ? phoneNumber : undefined,
      });
      if (res.certificate) {
        setResult((prev) =>
          prev
            ? { ...prev, certificate: res.certificate ?? null, requiresCertificateCheckout: false }
            : prev,
        );
        setCourse((prev) => (prev ? { ...prev, certificate: res.certificate ?? null } : prev));
      }
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setPayingCert(false);
    }
  };

  const verifyUrl = cert
    ? buildCertificateVerifyUrl(cert.verificationCode)
    : "";

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-10">
      <header>
        <h1 className={customerTitleOnly ? "page-title" : "text-2xl font-black text-ink sm:text-3xl"}>
          Final Exam
        </h1>
      </header>

      {error && (
        <p role="alert" className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-ink">
          {error}
        </p>
      )}

      {phase === "intro" && (
        <div className="space-y-4">
          {cert && (
            <section className={`${cardCls} space-y-4 border-2 border-gold p-5`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-gold">Peebee Learn Certificate</p>
                  <h2 className="text-xl font-black text-ink">{cert.learnerName}</h2>
                  <p className="text-sm text-ink-500">{cert.courseTitle}</p>
                  <p className="mt-1 text-sm font-bold text-green">
                    {cert.scorePct}% · {cert.rating} · Code {cert.verificationCode}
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
                <Link
                  href={verifyHref(cert.verificationCode)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] px-4 text-xs font-bold text-ink"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden /> Verify link
                </Link>
              </div>
            </section>
          )}

          <section className={`${cardCls} space-y-4 p-5`}>
            <p className="text-sm font-bold text-ink">{course.title}</p>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-[rgb(var(--surface-muted))] p-3">
                <p className="text-lg font-black text-ink">{exam.questions.length}</p>
                <p className="text-xs text-ink-500">Questions</p>
              </div>
              <div className="rounded-xl bg-[rgb(var(--surface-muted))] p-3">
                <p className="text-lg font-black text-ink">{exam.passScorePct}%</p>
                <p className="text-xs text-ink-500">Pass Score</p>
              </div>
              <div className="rounded-xl bg-[rgb(var(--surface-muted))] p-3">
                <p className="text-lg font-black text-ink">{exam.timeLimitMinutes}m</p>
                <p className="text-xs text-ink-500">Timer</p>
              </div>
            </div>

            <div className="filter-bar grid grid-cols-2 gap-2" role="radiogroup" aria-label="Exam mode">
              <button
                type="button"
                role="radio"
                aria-checked={!timedMode}
                onClick={() => setTimedMode(false)}
                className={`min-h-11 rounded-xl border px-3 text-sm font-bold ${
                  !timedMode ? "border-gold bg-gold text-ink-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink"
                }`}
              >
                Untimed Practice
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={timedMode}
                onClick={() => setTimedMode(true)}
                className={`min-h-11 rounded-xl border px-3 text-sm font-bold ${
                  timedMode ? "border-gold bg-gold text-ink-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink"
                }`}
              >
                Timed ({exam.timeLimitMinutes} min)
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={startExam}
                className="inline-flex min-h-12 flex-1 items-center justify-center rounded-2xl bg-gold px-5 font-extrabold text-ink-gold"
              >
                {cert ? "Retake Final Exam" : certEligible ? "Start Final Exam" : "Start Final Check"}
              </button>
              <Link
                href={playerHref(course.id)}
                className="inline-flex min-h-12 items-center justify-center rounded-2xl border border-[var(--border-faint)] px-5 text-sm font-bold text-ink"
              >
                Back to lessons
              </Link>
            </div>
          </section>
        </div>
      )}

      {phase === "taking" && (
        <div className="space-y-4">
          <div className={`${cardCls} sticky top-16 z-20 flex items-center justify-between gap-2 p-4`}>
            <span className="text-sm font-bold text-ink">
              Answered {Object.keys(answers).length} of {exam.questions.length}
            </span>
            {timedMode && (
              <span className="inline-flex items-center gap-1 rounded-full bg-gold/20 px-3 py-1 text-xs font-bold tabular-nums text-ink">
                <Clock className="h-3.5 w-3.5" aria-hidden />
                {mins}:{String(secs).padStart(2, "0")}
              </span>
            )}
          </div>

          {exam.questions.map((q, qi) => (
            <fieldset key={q.id} className={`${cardCls} space-y-2.5 p-4`}>
              <legend className="text-sm font-extrabold text-ink">
                {qi + 1}. {q.prompt}
              </legend>
              <div className="space-y-1.5">
                {q.options.map((opt, oi) => {
                  const chosen = answers[q.id] === oi;
                  return (
                    <button
                      key={oi}
                      type="button"
                      onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: oi }))}
                      className={`min-h-11 w-full rounded-xl border px-3.5 py-2 text-left text-sm font-medium ${
                        chosen
                          ? "border-gold bg-gold/20 font-bold text-ink"
                          : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink"
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}

          <button
            type="button"
            disabled={submitting || Object.keys(answers).length < exam.questions.length}
            onClick={() => void handleSubmitExam()}
            className="inline-flex min-h-14 w-full items-center justify-center rounded-2xl bg-gold px-6 text-base font-extrabold text-ink-gold disabled:opacity-50"
          >
            {submitting ? "Grading…" : certEligible ? "Submit Final Exam" : "Submit Final Check"}
          </button>
        </div>
      )}

      {phase === "result" && result && (
        <div className="space-y-5">
          <section className={`${cardCls} space-y-3 p-5 text-center`}>
            {result.passed ? (
              <CheckCircle2 className="mx-auto h-10 w-10 text-green" aria-hidden />
            ) : (
              <XCircle className="mx-auto h-10 w-10 text-red-600" aria-hidden />
            )}
            <h2 className="text-2xl font-black text-ink">
              {result.scorePct}% · {result.rating}
            </h2>
            <p className="text-sm text-ink-500">
              {result.passed
                ? certEligible
                  ? "You passed the final exam."
                  : "You passed the final check."
                : `You need ${exam.passScorePct}% to pass. Review the topics below and retake any time.`}
            </p>
            {result.weakAreas.length > 0 && (
              <div className="flex flex-wrap justify-center gap-1.5">
                {result.weakAreas.map((topic) => (
                  <span key={topic} className="rounded-full bg-[rgb(var(--surface-muted))] px-3 py-1 text-xs font-bold text-ink">
                    Review: {topic}
                  </span>
                ))}
              </div>
            )}
          </section>

          {certEligible && result.requiresCertificateCheckout && !cert && (
            <section className={`${cardCls} space-y-4 p-5`}>
              <div className="flex items-center gap-2">
                <Award className="h-5 w-5 text-gold" aria-hidden />
                <h2 className="text-base font-extrabold text-ink">
                  Unlock Verified Certificate (UGX {result.certificatePriceAmount.toLocaleString("en-UG")})
                </h2>
              </div>
              <div className="filter-bar flex gap-2" role="tablist" aria-label="Payment method">
                <button
                  type="button"
                  role="tab"
                  aria-selected={payMethod === "mobile_money"}
                  disabled
                    title="Direct Mobile Money checkout is awaiting verified settlement; top up your wallet first."
                    onClick={() => setPayMethod("mobile_money")}
                  className={`min-h-10 flex-1 rounded-xl px-3 text-xs font-bold ${
                    payMethod === "mobile_money" ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink"
                  }`}
                >
                  Mobile Money
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={payMethod === "wallet"}
                  onClick={() => setPayMethod("wallet")}
                  className={`min-h-10 flex-1 rounded-xl px-3 text-xs font-bold ${
                    payMethod === "wallet" ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink"
                  }`}
                >
                  Peebee Wallet
                </button>
              </div>
              {payMethod === "mobile_money" && (
                <label className="block space-y-1 text-xs font-bold text-ink">
                  <span>Phone number {detectedNet ? `(${mobileMoneyNetworkLabel(detectedNet)})` : ""}</span>
                  <input
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="e.g. 0772123456"
                    className="min-h-12 w-full rounded-xl border border-[var(--border-faint)] text-sm text-ink"
                  />
                </label>
              )}
              <button
                type="button"
                disabled={payingCert}
                onClick={() => void handleCheckoutCert()}
                className="min-h-12 w-full rounded-2xl bg-gold font-extrabold text-ink-gold disabled:opacity-50"
              >
                {payingCert ? "Processing…" : "Pay & Unlock Certificate"}
              </button>
            </section>
          )}

          {cert && (
            <section className={`${cardCls} space-y-4 border-2 border-gold p-5`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-gold">Peebee Learn Certificate</p>
                  <h2 className="text-xl font-black text-ink">{cert.learnerName}</h2>
                  <p className="text-sm text-ink-500">{cert.courseTitle}</p>
                  <p className="mt-1 text-sm font-bold text-green">
                    {cert.scorePct}% · {cert.rating} · Code {cert.verificationCode}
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
                <Link
                  href={verifyHref(cert.verificationCode)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] px-4 text-xs font-bold text-ink"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden /> Verify link
                </Link>
              </div>
            </section>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={startExam}
              className="min-h-12 flex-1 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] font-bold text-ink"
            >
              Retake Exam
            </button>
            <Link
              href={playerHref(course.id)}
              className="inline-flex min-h-12 flex-1 items-center justify-center rounded-2xl bg-gold font-extrabold text-ink-gold"
            >
              Back to Course
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
