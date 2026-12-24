"use client";

import {
  PEEBEE_PUBLIC_AUTHOR_LABEL,
  detectMobileMoneyNetwork,
  mobileMoneyNetworkLabel,
  type LearnStudioCourseDetail,
} from "@peebee/shared";
import { AlertTriangle, Award, Check, Copy, Play, Share2, Star } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Chip, Notice, Skeleton, cardCls } from "../../../components/ui";
import { api, errorMessage } from "../../../lib/api";
import { useLearnAuth } from "../../../lib/auth-context";
import {LearnVisualImage} from "@peebee/shared/learn-stage";

export default function CourseSlugLandingPage() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const { user } = useLearnAuth();
  const slug = decodeURIComponent(String(params?.slug || ""));

  const [course, setCourse] = useState<LearnStudioCourseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [payMethod, setPayMethod] = useState<"mobile_money" | "wallet">("wallet");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    let active = true;
    (async () => {
      try {
        const res = await api.learnStudioCourseBySlug(slug);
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
  }, [slug]);

  const handleEnrollOrBuy = async () => {
    if (!course) return;
    if (!user) {
      router.push("/login");
      return;
    }
    if (course.hasAccess) {
      router.push(`/play/${encodeURIComponent(course.id)}`);
      return;
    }
    if (course.monetizationType === "paid" && course.priceAmount > 0) {
      setCheckoutOpen(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.learnStudioEnroll(course.id);
      router.push(`/play/${encodeURIComponent(course.id)}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCheckoutSubmit = async () => {
    if (!course) return;
    setBusy(true);
    setError(null);
    try {
      await api.learnStudioCheckout({
        courseId: course.id,
        purchaseKind: "course",
        paymentMethod: payMethod,
        phoneNumber: payMethod === "mobile_money" ? phoneNumber : undefined,
      });
      setCheckoutOpen(false);
      router.push(`/play/${encodeURIComponent(course.id)}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-52" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (!course) {
    return (
      <div className="space-y-4">
        <Notice tone="error">
          <p className="text-sm">{error || "Course not found."}</p>
        </Notice>
        <Link href="/explore" className="inline-flex min-h-11 items-center rounded-xl bg-gold px-4 text-sm font-bold text-ink-gold">
          Browse marketplace
        </Link>
      </div>
    );
  }

  const cover = api.learnStudioMediaUrl(course.coverImageUrl);
  const detectedNet = phoneNumber ? detectMobileMoneyNetwork(phoneNumber) : null;
  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/c/${encodeURIComponent(course.slug)}`
      : `https://learn.peebee.online/c/${encodeURIComponent(course.slug)}`;

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-10">
      <section className={`${cardCls} overflow-hidden`}>
        {cover && <LearnVisualImage api={api} courseId={course.id} src={cover} alt={course.title} className="max-h-64 w-full object-cover" />}
        <div className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <Chip tone="gold">{course.category}</Chip>
              <Chip tone="muted">{course.difficulty}</Chip>
              <Chip tone="muted">{course.language}</Chip>
              {course.schoolSlug && course.schoolName && (
                <Link
                  href={`/peebee-schools/${encodeURIComponent(course.schoolSlug)}`}
                  className="inline-flex items-center rounded-full border border-gold/50 bg-gold/15 px-3 py-0.5 text-xs font-extrabold text-ink hover:bg-gold/25"
                >
                  {course.schoolName}
                </Link>
              )}
            </div>
            <span className="inline-flex items-center gap-1 text-sm font-bold text-ink">
              <Star className="h-4 w-4 fill-gold text-gold" aria-hidden />
              {course.ratingCount > 0 ? `${course.ratingAvg} (${course.ratingCount})` : "New"}
            </span>
          </div>

          <h1 className="text-2xl font-black text-ink sm:text-3xl">{course.title}</h1>
          <p className="text-sm font-semibold text-ink-500">
            {course.isPeebeeAuthored || course.creatorName === PEEBEE_PUBLIC_AUTHOR_LABEL
              ? PEEBEE_PUBLIC_AUTHOR_LABEL
              : `Created by ${course.creatorName}`}{" "}
            · {course.moduleCount} modules · {course.lessonCount} lessons · {course.enrollCount} enrolled
          </p>
          <p className="text-base leading-relaxed text-ink">{course.description}</p>

          {course.safetyDisclaimer && (
            <div className="flex items-start gap-2 rounded-2xl border border-gold/40 bg-gold/10 p-3 text-xs text-ink">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden />
              <p>{course.safetyDisclaimer}</p>
            </div>
          )}

          {error && (
            <Notice tone="error" onClose={() => setError(null)}>
              <p className="text-sm">{error}</p>
            </Notice>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleEnrollOrBuy()}
              className="inline-flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-gold px-6 text-base font-extrabold text-ink-gold disabled:opacity-50"
            >
              <Play className="h-5 w-5" aria-hidden />
              <span>
                {!user
                  ? "Sign in to enroll"
                  : course.hasAccess
                    ? "Open Course Player"
                    : course.monetizationType === "paid" && course.priceAmount > 0
                      ? `Buy Course · UGX ${course.priceAmount.toLocaleString("en-UG")}`
                      : "Enroll Free & Start"}
              </span>
            </button>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(shareUrl).catch(() => undefined);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1800);
              }}
              className="inline-flex min-h-14 items-center gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-4 text-sm font-bold text-ink"
            >
              {copied ? <Check className="h-4 w-4 text-green" /> : <Copy className="h-4 w-4" />}
              <span>{copied ? "Copied" : "Copy link"}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                window.open(
                  `https://wa.me/?text=${encodeURIComponent(`Check out "${course.title}" on Peebee Learn: ${shareUrl}`)}`,
                  "_blank",
                  "noopener,noreferrer",
                )
              }
              className="inline-flex min-h-14 items-center gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-4 text-sm font-bold text-ink"
            >
              <Share2 className="h-4 w-4" aria-hidden />
              <span>Share</span>
            </button>
          </div>

          {course.monetizationType === "certificate_paid" && course.certificatePriceAmount > 0 && (
            <p className="flex items-center gap-1.5 text-xs font-bold text-green">
              <Award className="h-4 w-4" aria-hidden />
              Lessons are free to study. Verified certificate fee after passing exam: UGX{" "}
              {course.certificatePriceAmount.toLocaleString("en-UG")}.
            </p>
          )}
        </div>
      </section>

      {checkoutOpen && (
        <section className={`${cardCls} space-y-4 border-2 border-gold p-5`} aria-label="Course checkout">
          <h2 className="text-lg font-black text-ink">
            Complete Purchase · UGX {course.priceAmount.toLocaleString("en-UG")}
          </h2>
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
              MTN / Airtel Mobile Money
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
                placeholder="e.g. 0772123456 or 0701123456"
                className="min-h-12 w-full rounded-xl border border-[var(--border-faint)] text-sm text-ink"
              />
            </label>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setCheckoutOpen(false)}
              className="min-h-12 flex-1 rounded-2xl border border-[var(--border-faint)] font-bold text-ink"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCheckoutSubmit()}
              className="min-h-12 flex-1 rounded-2xl bg-gold font-extrabold text-ink-gold disabled:opacity-50"
            >
              {busy ? "Processing…" : "Pay & Unlock Course"}
            </button>
          </div>
        </section>
      )}

      {/* Curriculum preview */}
      <section className={`${cardCls} space-y-4 p-5`}>
        <h2 className="text-lg font-extrabold text-ink">Course Syllabus</h2>
        <div className="space-y-3">
          {course.modules.map((m, mi) => (
            <div key={m.id} className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4">
              <h3 className="text-base font-extrabold text-ink">
                Module {mi + 1}: {m.title}
              </h3>
              {m.summary && <p className="mt-0.5 text-xs text-ink-500">{m.summary}</p>}
              <ul className="mt-2 space-y-1">
                {m.lessons.map((l) => (
                  <li key={l.id} className="flex items-center justify-between text-xs font-semibold text-ink">
                    <span>{l.title}</span>
                    <span className="text-ink-500">~{l.estimatedMinutes} min</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
