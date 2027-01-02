"use client";

import {
  detectMobileMoneyNetwork,
  mobileMoneyNetworkLabel,
  type LearnStudioCourseDetail,
  type LearnStudioExamSubmissionResult,
} from "@peebee/shared";
import { Award, CheckCircle2, Clock, Star, XCircle } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Chip, Notice, Skeleton, cardCls } from "../../../../components/ui";
import { api, errorMessage } from "../../../../lib/api";

export default function FinalExamPage() {
  const params = useParams<{ id: string }>();
  const courseId = String(params?.id || "");

  const [course, setCourse] = useState<LearnStudioCourseDetail | null>(null);
  const [phase, setPhase] = useState<"intro" | "taking" | "result">("intro");
  const [timedMode, setTimedMode] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<LearnStudioExamSubmissionResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Certificate checkout state for pay-per-certificate courses
  const [payMethod, setPayMethod] = useState<"mobile_money" | "wallet">("wallet");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [payingCert, setPayingCert] = useState(false);

  // Course rating state
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState("");
  const [ratedNotice, setRatedNotice] = useState<string | null>(null);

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
        if (active) setError(errorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [courseId]);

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
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }, [course, answers, submitting]);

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

  const handleCheckoutCertificate = async () => {
    if (!course) return;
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
      setError(errorMessage(err));
    } finally {
      setPayingCert(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (!course || !course.finalExam) {
    return (
      <div className="space-y-4">
        <Notice tone="error">
          <p className="text-sm">{error || "Final exam is not available for this course."}</p>
        </Notice>
        <Link href={`/play/${encodeURIComponent(courseId)}`} className="inline-flex min-h-11 items-center rounded-xl bg-gold px-4 text-sm font-bold text-ink-gold">
          Back to course
        </Link>
      </div>
    );
  }

  const exam = course.finalExam;
  const certEligible =
    course.certificateEligible ??
    (course.monetizationType !== "free" || course.canClaimCertificate);
  const detectedNet = phoneNumber ? detectMobileMoneyNetwork(phoneNumber) : null;

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-10">
      <header className={`${cardCls} space-y-2 p-5`}>
        <p className="text-xs font-bold uppercase tracking-wider text-gold">
          {certEligible ? "Final Comprehensive Exam" : "Final Check"}
        </p>
        <h1 className="text-2xl font-black text-ink">{course.title}</h1>
        <p className="text-sm text-ink-500">
          {exam.questions.length} questions · Pass score {exam.passScorePct}% · Grades: Pass, Merit, Distinction
        </p>
      </header>

      {error && (
        <Notice tone="error" onClose={() => setError(null)}>
          <p className="text-sm">{error}</p>
        </Notice>
      )}

      {phase === "intro" && (
        <section className={`${cardCls} space-y-4 p-5`}>
          {certEligible && course.certificate && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-green/40 bg-green/10 p-4">
              <div>
                <p className="text-sm font-extrabold text-green">
                  Certificate already earned ({course.certificate.rating} · {course.certificate.scorePct}%)
                </p>
                <p className="text-xs text-ink-500">Code: {course.certificate.verificationCode}</p>
              </div>
              <Link
                href={`/verify/${encodeURIComponent(course.certificate.verificationCode)}`}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-gold px-4 text-sm font-bold text-ink-gold"
              >
                <Award className="h-4 w-4" aria-hidden /> View certificate
              </Link>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-sm font-bold text-ink">Choose exam pacing</p>
            <div className="filter-bar grid grid-cols-2 gap-2" role="radiogroup" aria-label="Exam mode">
              <button
                type="button"
                role="radio"
                aria-checked={!timedMode}
                onClick={() => setTimedMode(false)}
                className={`min-h-14 rounded-2xl border p-3 text-left text-sm font-bold ${
                  !timedMode ? "border-gold bg-gold text-ink-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink"
                }`}
              >
                Untimed Practice
                <span className="block text-xs font-normal opacity-80">Take your time to review each question</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={timedMode}
                onClick={() => setTimedMode(true)}
                className={`min-h-14 rounded-2xl border p-3 text-left text-sm font-bold ${
                  timedMode ? "border-gold bg-gold text-ink-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink"
                }`}
              >
                Timed Exam ({exam.timeLimitMinutes || 25} min)
                <span className="block text-xs font-normal opacity-80">Auto-submits when timer ends</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              href={`/play/${encodeURIComponent(course.id)}`}
              className="inline-flex min-h-12 items-center justify-center rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-4 text-sm font-bold text-ink"
            >
              Back to lessons
            </Link>
            <button
              type="button"
              onClick={() => {
                setAnswers({});
                setSecondsLeft((exam.timeLimitMinutes || 25) * 60);
                setPhase("taking");
              }}
              className="inline-flex min-h-12 flex-1 items-center justify-center rounded-2xl bg-gold px-5 text-base font-extrabold text-ink-gold"
            >
              {certEligible ? "Start Final Exam" : "Start Final Check"}
            </button>
          </div>
        </section>
      )}

      {phase === "taking" && (
        <div className="space-y-4">
          <div className={`${cardCls} sticky top-16 z-20 flex items-center justify-between gap-2 p-3.5`}>
            <span className="text-sm font-bold text-ink">
              Answered {Object.keys(answers).length} / {exam.questions.length}
            </span>
            {timedMode && (
              <span className="inline-flex items-center gap-1 rounded-full bg-gold/20 px-3 py-1 text-xs font-extrabold text-ink">
                <Clock className="h-3.5 w-3.5 text-gold" aria-hidden />
                {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
              </span>
            )}
          </div>

          {exam.questions.map((q, qi) => (
            <fieldset key={q.id} className={`${cardCls} space-y-2.5 p-4`}>
              <legend className="text-base font-bold text-ink">
                {qi + 1}. {q.prompt}
              </legend>
              <p className="text-xs font-semibold text-ink-500">Topic: {q.topicTag}</p>
              <div className="space-y-2">
                {q.options.map((opt, oi) => {
                  const chosen = answers[q.id] === oi;
                  return (
                    <button
                      key={oi}
                      type="button"
                      onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: oi }))}
                      className={`min-h-11 w-full rounded-xl border px-3.5 py-2 text-left text-sm font-semibold transition ${
                        chosen
                          ? "border-gold bg-gold text-ink-gold"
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
            disabled={submitting}
            onClick={() => void handleSubmitExam()}
            className="inline-flex min-h-14 w-full items-center justify-center rounded-2xl bg-gold px-5 text-base font-extrabold text-ink-gold disabled:opacity-50"
          >
            {submitting ? "Grading…" : certEligible ? "Submit Final Exam" : "Submit Final Check"}
          </button>
        </div>
      )}

      {phase === "result" && result && (
        <div className="space-y-5">
          <section className={`${cardCls} space-y-4 p-6 text-center`}>
            {result.passed ? (
              <CheckCircle2 className="mx-auto h-12 w-12 text-green" aria-hidden />
            ) : (
              <XCircle className="mx-auto h-12 w-12 text-red-600" aria-hidden />
            )}
            <div className="space-y-1">
              <Chip tone={result.passed ? "green" : "gold"}>{result.rating}</Chip>
              <h2 className="text-3xl font-black text-ink">{result.scorePct}%</h2>
              <p className="text-sm text-ink-500">
                {result.passed
                  ? "Congratulations! You met the mastery standard for this course."
                  : `You need at least ${exam.passScorePct}% to pass. Review the highlighted weak areas and try again.`}
              </p>
            </div>

            {certEligible && result.certificate && (
              <Link
                href={`/verify/${encodeURIComponent(result.certificate.verificationCode)}`}
                className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-gold px-6 text-base font-extrabold text-ink-gold"
              >
                <Award className="h-5 w-5" aria-hidden />
                <span>Claim Certificate ({result.certificate.verificationCode})</span>
              </Link>
            )}

            {certEligible && result.requiresCertificateCheckout && !result.certificate && (
              <div className="space-y-3 rounded-2xl border border-gold bg-gold/10 p-4 text-left">
                <h3 className="text-base font-extrabold text-ink">
                  Unlock Your Verified Certificate · UGX {result.certificatePriceAmount.toLocaleString("en-UG")}
                </h3>
                <div className="filter-bar flex gap-2" role="tablist" aria-label="Payment method">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={payMethod === "mobile_money"}
                    disabled
                    title="Direct Mobile Money checkout is awaiting verified settlement; top up your wallet first."
                    onClick={() => setPayMethod("mobile_money")}
                    className={`min-h-10 flex-1 rounded-xl px-3 text-xs font-bold ${
                      payMethod === "mobile_money" ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-card))] text-ink"
                    }`}
                  >
                    MTN / Airtel Money
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={payMethod === "wallet"}
                    onClick={() => setPayMethod("wallet")}
                    className={`min-h-10 flex-1 rounded-xl px-3 text-xs font-bold ${
                      payMethod === "wallet" ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-card))] text-ink"
                    }`}
                  >
                    Peebee Wallet
                  </button>
                </div>
                {payMethod === "mobile_money" && (
                  <label className="block space-y-1 text-xs font-bold text-ink">
                    <span>Mobile Money number {detectedNet ? `(${mobileMoneyNetworkLabel(detectedNet)})` : ""}</span>
                    <input
                      type="tel"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="e.g. 0772123456"
                      className="min-h-11 w-full rounded-xl border border-[var(--border-faint)] text-sm text-ink"
                    />
                  </label>
                )}
                <button
                  type="button"
                  disabled={payingCert}
                  onClick={() => void handleCheckoutCertificate()}
                  className="inline-flex min-h-12 w-full items-center justify-center rounded-2xl bg-gold font-extrabold text-ink-gold"
                >
                  {payingCert ? "Processing…" : "Pay & Claim Certificate"}
                </button>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setAnswers({});
                  setResult(null);
                  setPhase("intro");
                }}
                className="min-h-11 flex-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-4 text-sm font-bold text-ink"
              >
                Retake Exam
              </button>
              <Link
                href={`/play/${encodeURIComponent(course.id)}`}
                className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-4 text-sm font-bold text-ink"
              >
                Review Lessons
              </Link>
            </div>
          </section>

          {result.weakAreas.length > 0 && (
            <section className={`${cardCls} space-y-2 p-4`}>
              <h3 className="text-base font-extrabold text-ink">Weak areas to review</h3>
              <div className="flex flex-wrap gap-2">
                {result.weakAreas.map((area) => (
                  <Chip key={area} tone="gold">{area}</Chip>
                ))}
              </div>
            </section>
          )}

          <section className={`${cardCls} space-y-3 p-4`}>
            <h3 className="text-base font-extrabold text-ink">Question Breakdown</h3>
            {result.feedback.map((f, idx) => (
              <div key={f.questionId} className="space-y-1 border-t border-[var(--border-faint)] pt-3 text-sm">
                <p className="font-bold text-ink">
                  {idx + 1}. {f.prompt}
                </p>
                <p className={f.correct ? "font-semibold text-green" : "font-semibold text-red-600"}>
                  {f.correct ? "Correct" : "Incorrect"} · {f.topicTag}
                </p>
                <p className="text-xs text-ink-500">{f.explanation}</p>
              </div>
            ))}
          </section>

          {/* Course rating card */}
          <section className={`${cardCls} space-y-3 p-4`}>
            <h3 className="text-base font-extrabold text-ink">Rate this course</h3>
            <div className="flex gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setStars(n)}
                  aria-label={`${n} star`}
                  className="p-1"
                >
                  <Star className={`h-7 w-7 ${n <= stars ? "fill-gold text-gold" : "text-ink-500"}`} />
                </button>
              ))}
            </div>
            <input
              type="text"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Optional feedback for the creator…"
              className="min-h-11 w-full rounded-xl border border-[var(--border-faint)] text-sm text-ink"
            />
            <button
              type="button"
              onClick={async () => {
                await api.learnStudioRateCourse(course.id, stars, comment);
                setRatedNotice("Thanks! Your rating has been recorded.");
              }}
              className="min-h-11 rounded-xl bg-gold px-4 text-sm font-bold text-ink-gold"
            >
              Submit Rating
            </button>
            {ratedNotice && <p className="text-xs font-semibold text-green">{ratedNotice}</p>}
          </section>
        </div>
      )}
    </div>
  );
}
