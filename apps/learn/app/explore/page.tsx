"use client";

import { formatCourseAuthorLabel, startLearnCatalogRequest, type LearnStudioCourseSummary } from "@peebee/shared";
import { CourseCard, CourseGlassBadge } from "@peebee/shared/course-card";
import { providerHosted } from "@peebee/shared/provider-path";
import { PageHeader } from "@peebee/shared/provider-ui";
import { BookOpen, Compass, Play, Search, Star } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { VoiceMicButton } from "../../components/learn-studio/VoiceMicButton";
import { Chip, EmptyState, Skeleton, cardCls } from "../../components/ui";
import { api, errorMessage } from "../../lib/api";

const PRICE_FILTERS = [
  { id: "all" as const, label: "All" },
  { id: "free" as const, label: "Free" },
  { id: "paid" as const, label: "Paid" },
  { id: "certificate_paid" as const, label: "Pay per certificate" },
];

export default function ExplorePage() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [priceFilter, setPriceFilter] = useState<"all" | "free" | "paid" | "certificate_paid">("all");
  const [categories, setCategories] = useState<string[]>([]);
  const [courses, setCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => startLearnCatalogRequest({
    delayMs: 150,
    load: () => api.learnStudioMarketplace({ q: query.trim() || undefined, category, price: priceFilter }),
    onStart: () => { setLoading(true); setLoadError(null); },
    onSuccess: (res) => {
      setCourses(res.courses);
      setCategories(["All", ...res.categories.filter((c) => c !== "All")]);
    },
    onError: (err) => setLoadError(errorMessage(err)),
    onFinish: () => setLoading(false),
  }), [query, category, priceFilter, retry]);

  return (
    <div className={providerHosted ? "pz-page" : "space-y-5 pb-8"}>
      {providerHosted ? (
        <PageHeader kicker="Learn" title="Explore Courses" />
      ) : (
        <header className="space-y-1">
          <h1 className="text-2xl font-black text-ink sm:text-3xl">Explore Courses</h1>
          <p className="text-sm text-ink-500">
            Learn practical skills, earn verifiable certificates, or build and publish your own course.
          </p>
        </header>
      )}

      <div className="field-box min-h-14 px-2">
        <Search className="ml-2 h-5 w-5 shrink-0 text-ink-500" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search Malaria, bookkeeping, first aid…"
          aria-label="Search marketplace courses"
          className="w-full px-2 py-2.5 text-base text-ink"
        />
        <VoiceMicButton
          inline
          label="Voice search"
          onTranscript={(spoken) => setQuery(spoken)}
          onError={setError}
        />
      </div>

      {categories.length > 1 && (
        <div role="tablist" aria-label="Course categories" className="filter-bar flex gap-2 overflow-x-auto pb-1">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={category === cat}
              onClick={() => setCategory(cat)}
              className={`min-h-10 shrink-0 rounded-full border px-4 text-xs font-bold transition ${
                category === cat
                  ? "border-gold bg-gold text-ink-gold"
                  : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      <div role="tablist" aria-label="Price filter" className="filter-bar flex gap-1.5 overflow-x-auto rounded-2xl bg-[rgb(var(--surface-muted))] p-1">
        {PRICE_FILTERS.map((pf) => (
          <button
            key={pf.id}
            type="button"
            role="tab"
            aria-selected={priceFilter === pf.id}
            onClick={() => setPriceFilter(pf.id)}
            className={`min-h-10 flex-1 whitespace-nowrap rounded-xl px-3 text-xs font-bold ${
              priceFilter === pf.id ? "bg-gold text-ink-gold shadow-sm" : "text-ink-500"
            }`}
          >
            {pf.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-600">{error}</div>
      )}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      ) : loadError ? (
        <div role="alert" className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm">
          <p>{loadError}</p>
          <button type="button" onClick={() => setRetry((n) => n + 1)} className="mt-2 min-h-11 font-bold text-gold">Try again</button>
        </div>
      ) : courses.length === 0 ? (
        <EmptyState
          icon={Compass}
          title="No published courses match yet"
          body="Be the first creator to publish a course on this topic in AI Course Studio."
          action={
            <Link
              href="/create"
              className="inline-flex min-h-12 items-center rounded-2xl bg-gold px-5 text-sm font-extrabold text-ink-gold"
            >
              Create a course
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {courses.map((course) => {
            const cover = api.learnStudioMediaUrl(course.coverImageUrl);
            const href = `/c/${encodeURIComponent(course.slug)}`;
            const isPaid = course.monetizationType === "paid" && course.priceAmount > 0;
            const priceLabel =
              course.monetizationType === "free"
                ? "Free"
                : course.monetizationType === "certificate_paid"
                  ? `Free study · Cert UGX ${course.certificatePriceAmount.toLocaleString("en-UG")}`
                  : `UGX ${course.priceAmount.toLocaleString("en-UG")}`;
            const coverBadgePrice =
              course.monetizationType === "free"
                ? "Free"
                : course.monetizationType === "certificate_paid"
                  ? "Free study"
                  : `UGX ${course.priceAmount.toLocaleString("en-UG")}`;
            return (
              <CourseCard
                key={course.id}
                href={href}
                title={course.title}
                description={course.description}
                coverUrl={cover}
                    coverAccess={{api,courseId:course.id}}
                coverNode={
                  !cover ? (
                    <div className="flex h-full w-full items-center justify-center bg-[rgb(var(--surface-muted))]">
                      <BookOpen className="h-8 w-8 text-gold" aria-hidden />
                    </div>
                  ) : undefined
                }
                badge={course.category}
                className={cardCls}
                topRightBadges={
                  <CourseGlassBadge tone={isPaid ? "gold" : "green"}>
                    {coverBadgePrice}
                  </CourseGlassBadge>
                }
                bylineLeft={formatCourseAuthorLabel(course.creatorName, course.isPeebeeAuthored)}
                bylineRight={
                  <span className="inline-flex items-center gap-1">
                    <Star className="h-3.5 w-3.5 fill-gold text-gold" aria-hidden />
                    {course.ratingCount > 0 ? `${course.ratingAvg} (${course.ratingCount})` : "New"} ·{" "}
                    {course.moduleCount} modules
                  </span>
                }
                footer={
                  <div className="flex flex-nowrap items-center justify-between gap-2">
                    <span className="truncate text-xs font-extrabold text-green">{priceLabel}</span>
                    <Link
                      href={href}
                      className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-gold px-3.5 text-xs font-extrabold text-ink-gold shadow-sm transition hover:brightness-95 active:scale-[0.97]"
                    >
                      <Play className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden />
                      <span>Study</span>
                    </Link>
                  </div>
                }
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
