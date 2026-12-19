"use client";

import type { LearnStudioCourseSummary } from "@peebee/shared";
import { ChevronLeft, Globe, Play, Plus, Search, Sparkles, User, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MyCoursesLibrary } from "../../components/learn-studio/MyCoursesLibrary";
import { api } from "../../lib/api";
import { useLearnAuth } from "../../lib/auth-context";

type LibraryTab = "mine" | "global";

export default function MyCoursesArchivePage() {
  const { user } = useLearnAuth();
  const [activeTab, setActiveTab] = useState<LibraryTab>("mine");
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [category, setCategory] = useState("All");
  const inputRef = useRef<HTMLInputElement>(null);

  const [createdCourses, setCreatedCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [enrolledCourses, setEnrolledCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [globalCourses, setGlobalCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [globalCategories, setGlobalCategories] = useState<string[]>([]);
  const [loadingMine, setLoadingMine] = useState(true);
  const [loadingGlobal, setLoadingGlobal] = useState(false);

  const loadMine = useCallback(async () => {
    try {
      const res = await api.learnStudioMyCourses();
      setCreatedCourses(res.created ?? []);
      setEnrolledCourses(res.enrolled ?? []);
    } catch {
      /* ignore */
    } finally {
      setLoadingMine(false);
    }
  }, []);

  const loadGlobal = useCallback(async (q: string, cat: string) => {
    setLoadingGlobal(true);
    try {
      const res = await api.learnStudioMarketplace({
        q: q.trim() || undefined,
        category: cat !== "All" ? cat : undefined,
      });
      setGlobalCourses(res.courses ?? []);
      if (Array.isArray(res.categories) && res.categories.length > 0) {
        setGlobalCategories(res.categories);
      }
    } catch {
      setGlobalCourses([]);
    } finally {
      setLoadingGlobal(false);
    }
  }, []);

  useEffect(() => {
    void loadMine();
  }, [loadMine]);

  useEffect(() => {
    if (activeTab !== "global") return;
    const timer = window.setTimeout(() => {
      void loadGlobal(query, category);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [activeTab, query, category, loadGlobal]);

  const filteredCreated = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return createdCourses;
    return createdCourses.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        (c.description || "").toLowerCase().includes(q),
    );
  }, [createdCourses, query]);

  const filteredEnrolled = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return enrolledCourses;
    return enrolledCourses.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        (c.description || "").toLowerCase().includes(q),
    );
  }, [enrolledCourses, query]);

  const expanded = searchOpen || query.trim().length > 0;

  return (
    <div className="mx-auto max-w-4xl px-4 pb-24 pt-4 space-y-4">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/"
            aria-label="Back to Learn"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink"
          >
            <ChevronLeft className="h-5 w-5" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-black text-ink">AI Courses</h1>
            <p className="text-xs text-ink-500">Your archive &amp; global community library</p>
          </div>
        </div>
        <Link
          href="/create"
          className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-2xl bg-gold px-3.5 text-xs font-extrabold text-ink-gold"
        >
          <Plus className="h-4 w-4" aria-hidden />
          <span>New course</span>
        </Link>
      </header>

      {/* Peebee Unified Filter & Right-End Expanding Search Bar */}
      <div className={`filter-search ${expanded ? "is-open" : ""}`}>
        <div role="tablist" aria-label="AI course libraries" className="filter-search-tabs">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "mine"}
            onClick={() => setActiveTab("mine")}
            className={`filter-search-tab ${activeTab === "mine" ? "is-on" : ""}`}
          >
            <Sparkles aria-hidden />
            <span>My AI courses</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "global"}
            onClick={() => setActiveTab("global")}
            className={`filter-search-tab ${activeTab === "global" ? "is-on" : ""}`}
          >
            <Globe aria-hidden />
            <span>Global AI library</span>
          </button>
        </div>
        <div className={`filter-search-drawer ${expanded ? "field-box" : ""}`}>
          <button
            type="button"
            aria-label="Search AI courses"
            onClick={() => {
              setSearchOpen(true);
              window.setTimeout(() => inputRef.current?.focus(), 40);
            }}
            className="filter-search-trigger"
          >
            <Search className="h-[18px] w-[18px]" aria-hidden />
          </button>
          {expanded && (
            <>
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onBlur={() => {
                  if (!query.trim()) setSearchOpen(false);
                }}
                placeholder={
                  activeTab === "global" ? "Search global AI courses…" : "Search your AI courses…"
                }
                className="filter-search-input"
              />
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery("");
                  setSearchOpen(false);
                }}
                className="filter-search-clear"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </>
          )}
        </div>
      </div>

      {activeTab === "mine" ? (
        loadingMine ? (
          <div className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-sm text-ink-500">
            Loading your AI courses…
          </div>
        ) : (
          <MyCoursesLibrary
            createdCourses={filteredCreated}
            enrolledCourses={filteredEnrolled}
            currentUserId={user?.id}
            onRefresh={loadMine}
            layout="grid"
          />
        )
      ) : (
        <section className="space-y-4">
          {globalCategories.length > 0 && (
            <div className="filter-bar" role="tablist" aria-label="Filter by category">
              {["All", ...globalCategories].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={category === cat}
                  onClick={() => setCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {loadingGlobal ? (
            <div className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-sm text-ink-500">
              Loading Global AI library…
            </div>
          ) : globalCourses.length === 0 ? (
            <div className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-center space-y-2">
              <p className="text-base font-bold text-ink">No public AI courses yet</p>
              <p className="text-sm text-ink-500">
                When creators share an AI course as Public, anyone on Peebee can discover and study it here.
              </p>
            </div>
          ) : (
            <div className="grid gap-3.5 sm:grid-cols-2">
              {globalCourses.map((course) => {
                const isLegacySvg = /svg-diagram/i.test(course.coverProvider || "");
                const thumbUrl = isLegacySvg ? null : api.learnStudioMediaUrl(course.coverImageUrl);
                const href = `/play/${encodeURIComponent(course.id)}`;
                return (
                  <div
                    key={course.id}
                    className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-sm flex flex-col justify-between overflow-hidden transition hover:border-gold"
                  >
                    {thumbUrl && (
                      <Link
                        href={href}
                        className="relative block aspect-[16/10] w-full overflow-hidden bg-[rgb(var(--surface-muted))]"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={thumbUrl}
                          alt={course.title}
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                        />
                      </Link>
                    )}

                    <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-gold/20 px-2.5 py-0.5 text-[11px] font-bold text-ink">
                            {course.category}
                          </span>
                          <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2.5 py-0.5 text-[11px] font-semibold text-ink-500">
                            {course.language}
                          </span>
                        </div>
                        <Link href={href} className="block group">
                          <h3 className="line-clamp-2 text-base font-extrabold text-ink group-hover:text-gold transition">
                            {course.title}
                          </h3>
                          {course.description && (
                            <p className="mt-1 line-clamp-2 text-xs text-ink-500">
                              {course.description}
                            </p>
                          )}
                        </Link>
                        <div className="flex items-center justify-between gap-2 text-xs text-ink-500 pt-1">
                          <span className="inline-flex items-center gap-1 truncate">
                            <User className="h-3.5 w-3.5 text-gold shrink-0" aria-hidden />
                            <span className="truncate">{course.creatorName || "Peebee Creator"}</span>
                          </span>
                          <span className="shrink-0 font-semibold">
                            {course.moduleCount} modules · {course.lessonCount} lessons
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-faint)]">
                        <span className="text-xs font-extrabold text-ink">
                          {course.monetizationType === "paid" && course.priceAmount > 0
                            ? `${course.currency} ${course.priceAmount.toLocaleString()}`
                            : "Free to study"}
                        </span>
                        <Link
                          href={href}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-gold px-3.5 text-xs font-extrabold text-ink-gold"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" aria-hidden />
                          <span>Study</span>
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
