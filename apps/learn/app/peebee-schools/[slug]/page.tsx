"use client";

import {
  formatCourseAuthorLabel,
  type LearnStudioCourseSummary,
} from "@peebee/shared";
import { BookOpen, CheckCircle2, GraduationCap, Loader2, Play, ShieldCheck, Star } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Chip, EmptyState, Notice, Skeleton, cardCls } from "../../../components/ui";
import { api, errorMessage, getStoredToken } from "../../../lib/api";
import { useLearnAuth } from "../../../lib/auth-context";

type SchoolPlan = {
  id: string;
  title: string;
  summary: string;
  priceUgx: number;
  days: number;
  autoRenew: false;
};

type PeebeeSchoolPayload = {
  school: {
    id: string;
    name: string;
    slug: string;
    tagline: string;
    bio: string;
    motto: string;
    badge: string;
    location: string;
    publishedCourseCount: number;
  };
  plans: SchoolPlan[];
  activeSubscription: {
    id: string;
    startedAt: string;
    expiresAt: string;
    autoRenew: false;
  } | null;
  courses: LearnStudioCourseSummary[];
};

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000").replace(/\/$/, "");

export default function PeebeeSchoolPublicPage() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const { user } = useLearnAuth();
  const slug = decodeURIComponent(String(params?.slug || ""));

  const [data, setData] = useState<PeebeeSchoolPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [subscribingPlanId, setSubscribingPlanId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    try {
      const token = getStoredToken();
      const res = await fetch(`${API_BASE}/v1/learn/schools/${encodeURIComponent(slug)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      const body = (await res.json().catch(() => ({}))) as PeebeeSchoolPayload & { message?: string };
      if (!res.ok) {
        throw new Error(body.message || "Peebee school not found.");
      }
      setData(body);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSubscribe(plan: SchoolPlan) {
    if (!user) {
      router.push("/login");
      return;
    }
    setSubscribingPlanId(plan.id);
    setError(null);
    setNotice(null);
    try {
      const token = getStoredToken();
      // Uses Peebee's existing shared school-pass checkout endpoint (/v1/education/learn/plans/:id/subscribe).
      const res = await fetch(`${API_BASE}/v1/education/learn/plans/${encodeURIComponent(plan.id)}/subscribe`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({}),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; expiresAt?: string; message?: string };
      if (!res.ok) {
        throw new Error(body.message || "Could not complete school pass checkout.");
      }
      setNotice(
        `School pass activated! You now have full access to all published courses in ${data?.school.name ?? "this school"}${
          body.expiresAt ? ` until ${new Date(body.expiresAt).toLocaleDateString()}` : ""
        }. This pass is fixed-term and does not auto-renew.`,
      );
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubscribingPlanId(null);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 pb-10">
        <Skeleton className="h-44" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 pb-10">
        <Notice tone="error">
          <p className="text-sm">{error || "Peebee school not found."}</p>
        </Notice>
        <Link href="/explore" className="inline-flex min-h-11 items-center rounded-xl bg-gold px-4 text-sm font-bold text-ink-gold">
          Browse courses
        </Link>
      </div>
    );
  }

  const { school, plans, activeSubscription, courses } = data;

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-12">
      {/* School Hero */}
      <section className={`${cardCls} space-y-3 p-6`}>
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone="gold">{school.badge || "Official Peebee School"}</Chip>
          <Chip tone="muted">{school.publishedCourseCount} published {school.publishedCourseCount === 1 ? "course" : "courses"}</Chip>
          {school.location && <Chip tone="muted">{school.location}</Chip>}
        </div>

        <h1 className="flex items-center gap-2.5 text-2xl font-black text-ink sm:text-3xl">
          <GraduationCap className="h-7 w-7 text-gold shrink-0" aria-hidden />
          <span>{school.name}</span>
        </h1>
        {school.tagline && <p className="text-base font-bold text-ink">{school.tagline}</p>}
        {school.bio && <p className="text-sm leading-relaxed text-ink-500">{school.bio}</p>}
        {school.motto && <p className="text-xs italic text-ink-500">“{school.motto}”</p>}

        {activeSubscription && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs font-bold text-ink">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              Active School Pass — includes every published course in {school.name} (and new courses published during your term) until{" "}
              {new Date(activeSubscription.expiresAt).toLocaleDateString()}. Fixed-term pass (does not auto-renew).
            </span>
          </div>
        )}
      </section>

      {error && (
        <Notice tone="error" onClose={() => setError(null)}>
          <p className="text-sm">{error}</p>
        </Notice>
      )}

      {notice && (
        <Notice tone="success" onClose={() => setNotice(null)}>
          <p className="text-sm">{notice}</p>
        </Notice>
      )}

      {/* School Pass Plans via Shared Checkout */}
      {plans.length > 0 && (
        <section className="space-y-3">
          <div className="space-y-0.5">
            <h2 className="text-lg font-extrabold text-ink">School Pass — Growing Catalogue Access</h2>
            <p className="text-xs text-ink-500">
              Subscribe to unlock every published course in {school.name}, including new courses added while your pass is active. Fixed-term passes do not auto-renew.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {plans.map((plan) => (
              <div key={plan.id} className={`${cardCls} flex flex-col justify-between gap-3 p-4`}>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-extrabold text-ink">{plan.title}</span>
                    <Chip tone="muted">{plan.days} days</Chip>
                  </div>
                  <p className="text-xl font-black text-ink">
                    {plan.priceUgx > 0 ? `UGX ${plan.priceUgx.toLocaleString("en-UG")}` : "Free"}
                  </p>
                  {plan.summary && <p className="text-xs text-ink-500">{plan.summary}</p>}
                  <p className="flex items-center gap-1 text-[11px] font-semibold text-ink-500">
                    <ShieldCheck className="h-3.5 w-3.5 text-gold shrink-0" />
                    <span>Fixed-term pass · Does not auto-renew</span>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={subscribingPlanId === plan.id}
                  onClick={() => void handleSubscribe(plan)}
                  className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-gold px-4 text-xs font-extrabold text-ink-gold disabled:opacity-50"
                >
                  {subscribingPlanId === plan.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{activeSubscription ? `Extend pass (+${plan.days} days)` : "Subscribe via Peebee Wallet"}</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Published Courses Catalogue */}
      <section className="space-y-3">
        <h2 className="text-lg font-extrabold text-ink">Published Courses ({courses.length})</h2>
        {courses.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title="Courses coming soon"
            body={`${school.name} is preparing its first published courses. Check back soon.`}
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {courses.map((course) => {
              const cover = api.learnStudioMediaUrl(course.coverImageUrl);
              const priceLabel = activeSubscription
                ? "Included in your pass"
                : course.monetizationType === "paid" && course.priceAmount > 0
                  ? `UGX ${course.priceAmount.toLocaleString("en-UG")}`
                  : "Free";
              return (
                <Link
                  key={course.id}
                  href={`/c/${encodeURIComponent(course.slug)}`}
                  className={`${cardCls} flex flex-col overflow-hidden transition hover:border-gold`}
                >
                  {cover ? (
                    <img src={cover} alt={course.title} className="h-36 w-full object-cover" />
                  ) : (
                    <div className="flex h-28 items-center justify-center bg-[rgb(var(--surface-muted))]">
                      <BookOpen className="h-8 w-8 text-gold" aria-hidden />
                    </div>
                  )}
                  <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Chip tone="gold">{course.category}</Chip>
                        <span className="text-xs font-extrabold text-green">{priceLabel}</span>
                      </div>
                      <h3 className="line-clamp-2 text-base font-extrabold text-ink">{course.title}</h3>
                      <p className="line-clamp-2 text-xs text-ink-500">{course.description}</p>
                    </div>
                    <div className="flex items-center justify-between border-t border-[var(--border-faint)] pt-2.5 text-xs text-ink-500">
                      <span className="truncate font-semibold text-ink">
                        {formatCourseAuthorLabel(course.creatorName, course.isPeebeeAuthored)}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 font-bold">
                        <Star className="h-3.5 w-3.5 fill-gold text-gold" aria-hidden />
                        {course.moduleCount} modules
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
