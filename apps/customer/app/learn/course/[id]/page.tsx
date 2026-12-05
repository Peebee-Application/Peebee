"use client";

import type { CohortInfo, CourseOffers, CourseReview, LearnerCourse, LearnerLesson } from "@peebee/shared";
import { ApiError } from "@peebee/shared";
import { LearnThumb } from "@peebee/shared/learn-thumb";
import { Award, CheckCircle2, ChevronRight, GraduationCap, Lock, MessageCircle, Play, Sparkles, Star } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { homeFont } from "../../../../components/home/home-font";
import { KIND_ICON, KIND_LABEL, metaLine } from "../../../../components/learn/kinds";
import { api, errorMessage } from "../../../../lib/api";
import { useChatDrawer } from "../../../../lib/chat-drawer";
import { useRegisterNavPrimaryAction } from "../../../../lib/nav-primary-action";

const ugx = (n: number) => (n > 0 ? `UGX ${n.toLocaleString("en-UG")}` : "Free");

function MessageSchoolRow({ schoolId, schoolName }: { schoolId?: string; schoolName: string }) {
  const { openThread } = useChatDrawer();
  if (!schoolId) return null;
  return (
    <li>
      <button type="button" onClick={() => openThread({ type: "school", id: schoolId })}>
        <span className="ph-icon-chip" aria-hidden>
          <GraduationCap size={20} />
        </span>
        <span>
          <strong>Message the school</strong>
          <small>{schoolName}</small>
        </span>
        <ChevronRight size={20} className="shrink-0 text-ink-500" aria-hidden />
      </button>
    </li>
  );
}

type Preview = { schoolId?: string; title: string; summary: string; priceUgx: number; schoolName: string; outcomes: string[]; lessonCount: number };

function Ring({ percent }: { percent: number }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <div className="ln-ring" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Course progress">
      <svg viewBox="0 0 64 64" aria-hidden>
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="5.5" stroke="rgba(255,255,255,0.18)" />
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="5.5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - percent / 100)} className="stroke-gold" style={{ transition: "stroke-dashoffset .6s ease" }} />
      </svg>
      <span>{percent}%</span>
    </div>
  );
}

function LessonRow({ courseId, lesson }: { courseId: string; lesson: LearnerLesson }) {
  const Icon = KIND_ICON[lesson.contentType];
  const assessment = lesson.contentType === "quiz" || lesson.contentType === "exam";
  if (lesson.locked) {
    return (
      <li>
        <div className="flex min-h-[74px] items-center gap-3 px-4 py-3 opacity-55" aria-disabled="true">
          <span className="ph-icon-chip is-muted">
            <Lock size={19} aria-label="Locked" />
          </span>
          <span className="min-w-0 flex-1">
            <strong className="block truncate text-[16px] font-semibold text-ink">{lesson.title}</strong>
            <small className="block truncate text-[13.5px] text-ink-500">{lesson.locked.message}</small>
          </span>
        </div>
      </li>
    );
  }
  return (
    <li>
      <Link href={`/learn/course/${courseId}/lesson/${lesson.id}`}>
        <span className={`ph-icon-chip ${lesson.completed ? "is-green" : assessment ? "is-gold" : ""}`}>
          {lesson.completed ? <CheckCircle2 size={20} aria-label="Done" /> : <Icon size={20} aria-hidden />}
        </span>
        <span>
          <strong>{lesson.title}</strong>
          <small>
            {KIND_LABEL[lesson.contentType]} · {metaLine(lesson)}
            {lesson.bestScorePercent !== null && assessment ? ` · best ${lesson.bestScorePercent}%` : ""}
          </small>
        </span>
        <ChevronRight size={20} className="shrink-0 text-ink-500" aria-hidden />
      </Link>
    </li>
  );
}

export default function LearnCoursePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { openThread } = useChatDrawer();

  useEffect(() => {
    let active = true;
    api
      .learningPublication(id)
      .then((res) => {
        if (active && res.publication && Array.isArray(res.publication.modules) && res.publication.modules.length > 0) {
          router.replace(`/learn/study/${encodeURIComponent(id)}`);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [id, router]);

  const [course, setCourse] = useState<LearnerCourse | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enrolError, setEnrolError] = useState<string | null>(null);
  const [needsFunds, setNeedsFunds] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [prerequisite, setPrerequisite] = useState<{ id: string; title: string } | null>(null);
  const [offers, setOffers] = useState<CourseOffers>({ bundles: [], plans: [] });
  const [rating, setRating] = useState<{ average: number | null; count: number }>({ average: null, count: 0 });
  const [reviews, setReviews] = useState<CourseReview[]>([]);
  const [cohorts, setCohorts] = useState<CohortInfo[]>([]);
  const [cohortId, setCohortId] = useState("");
  const [myStars, setMyStars] = useState(0);
  const [myReview, setMyReview] = useState("");
  const [reviewNote, setReviewNote] = useState<string | null>(null);
  const [coupon, setCoupon] = useState("");
  const [quote, setQuote] = useState<{ valid: boolean; message?: string; discountUgx: number; finalUgx: number } | null>(null);
  const [activePass, setActivePass] = useState<{ id: string; title: string; expiresAt: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.learnCourse(id);
      setCourse(res.course);
      setPreview(null);
      setActivePass(null);
      setError(null);
    } catch (err) {
      setCourse(null);
      if (err instanceof ApiError && err.status === 403) {
        try {
          const [info, subs] = await Promise.all([
            api.getCatalogCourse(id),
            api.learnSubscriptions().catch(() => ({ subscriptions: [] })),
          ]);
          const c = info.course;
          setPrerequisite(c.prerequisite ?? null);
          setOffers({ bundles: c.bundles ?? [], plans: c.plans ?? [] });
          setRating(c.rating ?? { average: null, count: 0 });
          setReviews(c.reviews ?? []);
          setCohorts(c.cohorts ?? []);
          const matchingPass = c.schoolId ? subs.subscriptions.find((s) => s.schoolId === c.schoolId) : undefined;
          setActivePass(matchingPass ? { id: matchingPass.id, title: matchingPass.title, expiresAt: matchingPass.expiresAt } : null);
          setPreview({
            schoolId: c.schoolId,
            title: c.title,
            summary: c.summary,
            priceUgx: c.priceUgx,
            schoolName: c.schoolName,
            outcomes: c.outcomes,
            lessonCount: c.modules.reduce((n, m) => n + m.lessons.length, 0),
          });
          setError(null);
        } catch (inner) {
          setError(errorMessage(inner));
        }
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setLoaded(true);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function enrol() {
    const payable = preview ? (quote?.valid ? quote.finalUgx : preview.priceUgx) : 0;
    if (preview && payable > 0 && !activePass) {
      const query = new URLSearchParams({
        kind: "course",
        id,
        course: id,
        ...(quote?.valid && coupon.trim() ? { coupon: coupon.trim().toUpperCase() } : {}),
        ...(cohortId ? { cohort: cohortId } : {}),
      });
      router.push(`/learn/checkout?${query.toString()}`);
      return;
    }
    setBusy(true);
    setEnrolError(null);
    setNeedsFunds(false);
    try {
      await api.learnEnroll(id, { ...(quote?.valid ? { coupon } : {}), ...(cohortId ? { cohortId } : {}) });
      setLoaded(false);
      await load();
    } catch (err) {
      setEnrolError(errorMessage(err));
      setNeedsFunds(err instanceof ApiError && err.status === 402);
    } finally {
      setBusy(false);
    }
  }

  async function sendReview() {
    setReviewNote(null);
    try {
      await api.learnSaveReview(id, myStars, myReview);
      setReviewNote("Thank you for your review!");
    } catch (err) {
      setReviewNote(errorMessage(err));
    }
  }

  async function applyCoupon() {
    if (!coupon.trim()) return;
    setEnrolError(null);
    try {
      setQuote(await api.learnQuote(id, coupon.trim()));
    } catch (err) {
      setEnrolError(errorMessage(err));
    }
  }

  async function buy(kind: "bundle" | "plan", targetId: string) {
    const query = new URLSearchParams({
      kind,
      id: targetId,
      course: id,
      ...(cohortId ? { cohort: cohortId } : {}),
    });
    router.push(`/learn/checkout?${query.toString()}`);
  }

  const payable = preview ? (quote?.valid ? quote.finalUgx : preview.priceUgx) : 0;

  useRegisterNavPrimaryAction(
    preview
      ? {
          tone: "step",
          label: busy
            ? "Enrolling…"
            : activePass
              ? "Enrol with your pass"
              : payable > 0
                ? "Continue to payment"
                : "Enrol for free",
          sublabel: activePass ? activePass.title : payable > 0 ? ugx(payable) : preview.schoolName,
          busy,
          disabled: busy || Boolean(prerequisite),
          onClick: () => void enrol(),
        }
      : null,
  );

  const items = useMemo(() => course?.modules.flatMap((m) => m.lessons) ?? [], [course]);
  const resume = items.find((l) => !l.completed && !l.locked) ?? items.find((l) => !l.locked) ?? null;
  const completedCount = items.filter((l) => l.completed).length;
  const started = completedCount > 0;
  const allDone = items.length > 0 && completedCount === items.length;

  if (!loaded) {
    return (
      <div className={`ln-page ${homeFont.className}`}>
        <div className="ph-skeleton h-10 w-2/3" />
        <div className="ph-skeleton h-64" />
      </div>
    );
  }

  return (
    <div className={`ln-page ${homeFont.className}`}>
      <header>
        <h1 className="page-title">{course?.title ?? preview?.title ?? "Course"}</h1>
      </header>

      {error && (
        <p role="alert" className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-ink">
          {error}
        </p>
      )}

      {preview && (
        <>
          <section className="ln-course-card !rounded-[28px]">
            <LearnThumb src={api.learnArtUrl("course", id)} ratio="16 / 10" className="w-full" />
            <div className="flex flex-col gap-4 p-5">
              <div className="space-y-1.5">
                <p className="text-xs font-bold uppercase tracking-wider text-gold">{preview.schoolName}</p>
                {preview.summary && <p className="text-sm leading-relaxed text-ink-500">{preview.summary}</p>}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-sm">
                {rating.count > 0 && (
                  <span className="inline-flex items-center gap-1 font-bold text-ink">
                    <Star size={15} className="fill-gold text-gold" aria-hidden /> {rating.average}{" "}
                    <span className="font-normal text-ink-500">({rating.count})</span>
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 text-ink-500">
                  <Lock size={14} aria-hidden /> {preview.lessonCount} items unlock on enrolment
                </span>
              </div>

              {preview.outcomes.length > 0 && (
                <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
                  {preview.outcomes.map((o) => (
                    <li key={o}>{o}</li>
                  ))}
                </ul>
              )}

              {prerequisite && (
                <div className="ln-alert-row">
                  <span className="ln-alert-copy">
                    <strong>Prerequisite required</strong>
                    <small>
                      Finish{" "}
                      <Link href={`/learn/course/${prerequisite.id}`} className="font-bold text-gold underline">
                        {prerequisite.title}
                      </Link>{" "}
                      before joining.
                    </small>
                  </span>
                </div>
              )}

              {cohorts.length > 0 && (
                <fieldset className="space-y-2">
                  <legend className="text-sm font-bold text-ink">Choose your start date</legend>
                  <div className="flex flex-col gap-2">
                    {cohorts.map((h) => {
                      const on = cohortId === h.id;
                      return (
                        <button
                          key={h.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setCohortId(h.id)}
                          className={`ln-tile !min-h-[68px] ${on ? "is-on" : ""}`}
                        >
                          <span className="ln-tile-copy">
                            <strong>{h.name}</strong>
                            <small>
                              Starts {new Date(h.startsAt).toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" })}
                              {h.seatsLeft !== null ? ` · ${h.seatsLeft} seat${h.seatsLeft === 1 ? "" : "s"} left` : ""}
                            </small>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              )}

              {activePass && (
                <div className="ln-alert-row !border-[rgb(var(--color-green)/0.45)]">
                  <span className="ph-icon-chip is-green" aria-hidden>
                    <CheckCircle2 size={20} />
                  </span>
                  <span className="ln-alert-copy">
                    <strong>Included in {activePass.title}</strong>
                    <small>Active pass — enrol in this course at no extra charge.</small>
                  </span>
                </div>
              )}

              {preview.priceUgx > 0 && !activePass && (
                <div className="space-y-1.5">
                  <div className="field-box ln-field !min-h-[50px]">
                    <input
                      aria-label="Coupon code"
                      value={coupon}
                      onChange={(e) => {
                        setCoupon(e.target.value.toUpperCase());
                        setQuote(null);
                      }}
                      placeholder="Coupon code"
                      maxLength={40}
                    />
                    <button type="button" onClick={applyCoupon} className="shrink-0 text-sm font-bold text-gold">
                      Apply
                    </button>
                  </div>
                  {quote &&
                    (quote.valid ? (
                      <p className="text-xs font-semibold text-green">Coupon applied: you save {ugx(quote.discountUgx)}.</p>
                    ) : (
                      <p className="text-xs text-red-600 dark:text-red-400">{quote.message}</p>
                    ))}
                </div>
              )}

              {enrolError && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                  {enrolError}{" "}
                  {needsFunds && (
                    <Link href="/wallet" className="font-semibold underline">
                      Open your wallet
                    </Link>
                  )}
                </p>
              )}

              {preview.schoolId && (
                <button type="button" onClick={() => openThread({ type: "school", id: preview.schoolId! })} className="ph-secondary !min-h-[48px] !text-base">
                  <MessageCircle size={18} aria-hidden /> Message school
                </button>
              )}
            </div>
          </section>

          {(offers.bundles.length > 0 || offers.plans.length > 0) && (
            <section className="ln-section">
              <h2 className="ln-section-title">Better value</h2>
              <ul className="ph-list-rows">
                {offers.bundles.map((b) => (
                  <li key={b.id}>
                    <button type="button" disabled={busy} onClick={() => void buy("bundle", b.id)}>
                      <span className="ph-icon-chip" aria-hidden>
                        <Sparkles size={20} />
                      </span>
                      <span>
                        <strong>{b.title}</strong>
                        <small>{b.courseCount} courses together</small>
                      </span>
                      <span className="ln-pill-soft">{ugx(b.priceUgx)}</span>
                    </button>
                  </li>
                ))}
                {offers.plans.map((p) => (
                  <li key={p.id}>
                    <button type="button" disabled={busy} onClick={() => void buy("plan", p.id)}>
                      <span className="ph-icon-chip" aria-hidden>
                        <Sparkles size={20} />
                      </span>
                      <span>
                        <strong>{p.title}</strong>
                        <small>Every course of this school for {p.days} days</small>
                      </span>
                      <span className="ln-pill-soft">{ugx(p.priceUgx)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {reviews.length > 0 && (
            <section className="ln-section" aria-label="Reviews">
              <h2 className="ln-section-title">Learner reviews</h2>
              <ul className="ph-list-rows">
                {reviews.slice(0, 4).map((r, i) => (
                  <li key={i} className="flex flex-col gap-1 px-4 py-3.5">
                    <div className="flex items-center justify-between gap-2 text-sm font-bold text-ink">
                      <span>{r.name}</span>
                      <span className="text-gold">{"★".repeat(r.rating)}</span>
                    </div>
                    {r.body && <p className="text-sm text-ink-500">{r.body}</p>}
                    {r.reply && <p className="text-xs font-medium text-ink-500">Tutor: {r.reply}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {course && (
        <>
          <section className="ln-active-card" aria-label="Course progress">
            <div className="ln-active-top">
              <Ring percent={course.progressPercent} />
              <div className="ln-active-meta">
                <small>{course.schoolName}</small>
                <h2>
                  {completedCount} of {items.length} items done
                </h2>
                <p>
                  {course.modules.length} section{course.modules.length === 1 ? "" : "s"}
                  {resume ? ` · Next: ${resume.title}` : ""}
                </p>
              </div>
            </div>
            {course.summary && <p className="text-sm leading-relaxed text-white/75">{course.summary}</p>}
            {resume && (
              <Link href={`/learn/course/${id}/lesson/${resume.id}`} className="ph-primary">
                <Play size={18} className="fill-current" aria-hidden /> {allDone ? "Review from the start" : started ? "Continue learning" : "Start learning"}
              </Link>
            )}
          </section>

          {course.certificateId && (
            <Link href={`/learn/certificates/${course.certificateId}`} className="ln-alert-row">
              <span className="ph-icon-chip is-gold" aria-hidden>
                <Award size={21} />
              </span>
              <span className="ln-alert-copy">
                <strong>You finished this class!</strong>
                <small>View and print your certificate</small>
              </span>
              <ChevronRight size={20} className="shrink-0 text-ink-500" aria-hidden />
            </Link>
          )}

          <ul className="ph-list-rows">
            <li>
              <Link href={`/learn/course/${id}/discuss`}>
                <span className="ph-icon-chip" aria-hidden>
                  <MessageCircle size={20} />
                </span>
                <span>
                  <strong>Questions &amp; announcements</strong>
                  <small>Ask your tutor and classmates</small>
                </span>
                <ChevronRight size={20} className="shrink-0 text-ink-500" aria-hidden />
              </Link>
            </li>
            <MessageSchoolRow schoolId={course.schoolId} schoolName={course.schoolName} />
          </ul>

          {items.length === 0 && <p className="ph-empty text-sm text-ink-500">This class has no lessons yet.</p>}

          {course.modules.map((m, mi) => {
            const done = m.lessons.filter((l) => l.completed).length;
            return (
              <section key={m.id} aria-label={m.title} className="ln-section">
                <div className="ln-section-head">
                  <div className="min-w-0">
                    <h2>
                      Section {mi + 1} · {m.title}
                    </h2>
                    {m.opensAt && (
                      <p className="mt-0.5 text-xs text-ink-500">
                        Opens {new Date(m.opensAt).toLocaleDateString("en-UG", { weekday: "short", day: "numeric", month: "short" })}
                      </p>
                    )}
                  </div>
                  <span className={done === m.lessons.length && m.lessons.length > 0 ? "ln-pill-green" : "ln-pill-soft"}>
                    {done}/{m.lessons.length}
                  </span>
                </div>
                <ul className="ph-list-rows">
                  {m.lessons.map((l) => (
                    <LessonRow key={l.id} courseId={id} lesson={l} />
                  ))}
                </ul>
              </section>
            );
          })}

          {!course.certificateId && started && (
            <section className="ln-card" aria-label="Rate this class">
              <strong className="text-base font-bold text-ink">How is this class?</strong>
              <div className="flex gap-1.5" role="radiogroup" aria-label="Rating">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={myStars === n} aria-label={`${n} star${n === 1 ? "" : "s"}`} onClick={() => setMyStars(n)}>
                    <Star className={`h-8 w-8 ${n <= myStars ? "fill-gold text-gold" : "text-ink-500"}`} />
                  </button>
                ))}
              </div>
              <div className="field-box ln-field !items-start">
                <textarea
                  aria-label="Your review"
                  rows={2}
                  value={myReview}
                  onChange={(e) => setMyReview(e.target.value)}
                  maxLength={1500}
                  placeholder="Say a little about it (optional)"
                />
              </div>
              <button type="button" disabled={myStars === 0} onClick={sendReview} className="ph-primary !min-h-[50px] !text-base disabled:opacity-50">
                Send review
              </button>
              {reviewNote && <p className="text-xs font-semibold text-ink-500">{reviewNote}</p>}
            </section>
          )}
        </>
      )}
    </div>
  );
}
