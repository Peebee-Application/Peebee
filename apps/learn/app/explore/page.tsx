"use client";

import { formatCourseAuthorLabel, type LearnStudioCourseSummary } from "@peebee/shared";
import { providerHosted } from "@peebee/shared/provider-path";
import { PageHeader } from "@peebee/shared/provider-ui";
import { BookOpen, Compass, Search, Star } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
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

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.learnStudioMarketplace({
        q: query.trim() || undefined,
        category,
        price: priceFilter,
      });
      setCourses(res.courses);
      setCategories(["All", ...res.categories.filter((c) => c !== "All")]);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [query, category, priceFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 150);
    return () => window.clearTimeout(t);
  }, [load]);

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
            const priceLabel =
              course.monetizationType === "free"
                ? "Free"
                : course.monetizationType === "certificate_paid"
                  ? `Free study · Cert UGX ${course.certificatePriceAmount.toLocaleString("en-UG")}`
                  : `UGX ${course.priceAmount.toLocaleString("en-UG")}`;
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
                    <h2 className="line-clamp-2 text-lg font-extrabold text-ink">{course.title}</h2>
                    <p className="line-clamp-2 text-xs text-ink-500">{course.description}</p>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--border-faint)] pt-2.5 text-xs text-ink-500">
                    <span className="truncate font-semibold text-ink">
                      {formatCourseAuthorLabel(course.creatorName, course.isPeebeeAuthored)}
                    </span>
                    <span className="flex shrink-0 items-center gap-1 font-bold">
                      <Star className="h-3.5 w-3.5 fill-gold text-gold" aria-hidden />
                      {course.ratingCount > 0 ? `${course.ratingAvg} (${course.ratingCount})` : "New"} ·{" "}
                      {course.moduleCount} modules
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
