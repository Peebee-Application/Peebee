"use client";

import type { LearnStudioCourseSummary } from "@peebee/shared";
import { SharedMyCoursesLibrary } from "@peebee/shared/my-courses-library";
import { ChevronLeft, Globe, Play, Plus, Sparkles, User } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FilterSearchBar, FilterSearchDock } from "../../../components/FilterSearchBar";
import { homeFont } from "../../../components/home/home-font";
import { api } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

type LibraryTab = "mine" | "global";

const MY_COURSES_FILTER_THRESHOLD = 10;

export default function AiCoursesArchivePage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<LibraryTab>("mine");
  const [query, setQuery] = useState("");
  const [mineCategory, setMineCategory] = useState("All");
  const [globalCategory, setGlobalCategory] = useState("All");

  const [createdCourses, setCreatedCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [enrolledCourses, setEnrolledCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [globalCourses, setGlobalCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [globalCategories, setGlobalCategories] = useState<string[]>([]);
  const [loadingMine, setLoadingMine] = useState(true);
  const [loadingGlobal, setLoadingGlobal] = useState(false);

  const handleTabChange = useCallback(
    (next: LibraryTab) => {
      if (next === activeTab) return;
      setActiveTab(next);
      setQuery("");
    },
    [activeTab],
  );

  const loadMine = useCallback(async () => {
    try {
      const res = await api.learnStudioMyCourses();
      setCreatedCourses(res.created ?? []);
      setEnrolledCourses(res.enrolled ?? []);
    } catch {
      /* signed-out or unavailable */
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
      void loadGlobal(query, globalCategory);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [activeTab, query, globalCategory, loadGlobal]);

  const allMyCourses = useMemo(() => {
    const seen = new Set<string>();
    const list: LearnStudioCourseSummary[] = [];
    for (const c of [...createdCourses, ...enrolledCourses]) {
      if (!seen.has(c.id)) {
        seen.add(c.id);
        list.push(c);
      }
    }
    return list;
  }, [createdCourses, enrolledCourses]);

  const showMineFilterBar = !loadingMine && allMyCourses.length >= MY_COURSES_FILTER_THRESHOLD;

  const myCategoryTabs = useMemo(() => {
    const set = new Set<string>();
    for (const c of allMyCourses) {
      const cat = (c.category || "").trim();
      if (cat && cat !== "All") set.add(cat);
    }
    return ["All", ...Array.from(set).sort((a, b) => a.localeCompare(b))].map((cat) => ({
      id: cat,
      label: cat,
    }));
  }, [allMyCourses]);

  const globalCategoryTabs = useMemo(() => {
    const unique = Array.from(
      new Set(globalCategories.map((c) => c.trim()).filter((c) => c && c !== "All")),
    );
    return ["All", ...unique].map((cat) => ({
      id: cat,
      label: cat,
    }));
  }, [globalCategories]);

  const filteredCreated = useMemo(() => {
    if (!showMineFilterBar) return createdCourses;
    const q = query.trim().toLowerCase();
    return createdCourses.filter((c) => {
      if (mineCategory !== "All" && (c.category || "").trim() !== mineCategory) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        (c.description || "").toLowerCase().includes(q)
      );
    });
  }, [createdCourses, showMineFilterBar, mineCategory, query]);

  const filteredEnrolled = useMemo(() => {
    if (!showMineFilterBar) return enrolledCourses;
    const q = query.trim().toLowerCase();
    return enrolledCourses.filter((c) => {
      if (mineCategory !== "All" && (c.category || "").trim() !== mineCategory) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        (c.description || "").toLowerCase().includes(q)
      );
    });
  }, [enrolledCourses, showMineFilterBar, mineCategory, query]);

  const hasMineActiveFilter = showMineFilterBar && (query.trim().length > 0 || mineCategory !== "All");

  return (
    <div className={`mx-auto max-w-4xl px-4 pb-32 pt-4 space-y-4 ${homeFont.className}`}>
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/learn"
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
          href="/learn/create"
          className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-2xl bg-gold px-3.5 text-xs font-extrabold text-ink-gold"
        >
          <Plus className="h-4 w-4" aria-hidden />
          <span>New course</span>
        </Link>
      </header>

      {/* Primary Full-Width Two-Tab Navigation (distinct underline UI, no search) */}
      <div
        role="tablist"
        aria-label="AI course libraries"
        className="grid w-full grid-cols-2 border-b border-[var(--border-faint)]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "mine"}
          onClick={() => handleTabChange("mine")}
          className={`relative flex min-h-12 w-full items-center justify-center gap-2 px-3 pb-3 pt-2 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/70 ${
            activeTab === "mine" ? "text-ink" : "text-ink-500 hover:text-ink"
          }`}
        >
          <Sparkles
            className={`h-4 w-4 shrink-0 ${activeTab === "mine" ? "text-gold" : ""}`}
            aria-hidden
          />
          <span className="truncate">My AI courses</span>
          {activeTab === "mine" && (
            <span aria-hidden className="absolute inset-x-3 bottom-0 h-[3px] rounded-full bg-gold" />
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "global"}
          onClick={() => handleTabChange("global")}
          className={`relative flex min-h-12 w-full items-center justify-center gap-2 px-3 pb-3 pt-2 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/70 ${
            activeTab === "global" ? "text-ink" : "text-ink-500 hover:text-ink"
          }`}
        >
          <Globe
            className={`h-4 w-4 shrink-0 ${activeTab === "global" ? "text-gold" : ""}`}
            aria-hidden
          />
          <span className="truncate">Global AI library</span>
          {activeTab === "global" && (
            <span aria-hidden className="absolute inset-x-3 bottom-0 h-[3px] rounded-full bg-gold" />
          )}
        </button>
      </div>

      {/* Category Filter & Right-End Search Bar (always on Global; only on My AI courses when 10+ courses) */}
      {(activeTab === "global" || showMineFilterBar) && (
        <FilterSearchDock>
          <FilterSearchBar
            tabs={activeTab === "global" ? globalCategoryTabs : myCategoryTabs}
            activeId={activeTab === "global" ? globalCategory : mineCategory}
            onSelect={(id) => {
              if (activeTab === "global") setGlobalCategory(id);
              else setMineCategory(id);
            }}
            query={query}
            onQueryChange={setQuery}
            placeholder={
              activeTab === "global" ? "Search global AI courses…" : "Search your AI courses…"
            }
            ariaLabel="Filter by category"
            searchAriaLabel={
              activeTab === "global" ? "Search global AI courses" : "Search your AI courses"
            }
          />
        </FilterSearchDock>
      )}

      {activeTab === "mine" ? (
        loadingMine ? (
          <div className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-sm text-ink-500">
            Loading your AI courses…
          </div>
        ) : filteredCreated.length === 0 && filteredEnrolled.length === 0 ? (
          <div className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-center space-y-3">
            <p className="text-base font-bold text-ink">
              {hasMineActiveFilter
                ? query.trim()
                  ? `No courses matching "${query.trim()}"`
                  : `No courses in ${mineCategory}`
                : "No AI courses yet"}
            </p>
            <p className="text-sm text-ink-500">
              {hasMineActiveFilter
                ? "Try clearing your filter or explore the Global AI library."
                : "Create your first AI-powered course in seconds and it will appear here."}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {hasMineActiveFilter ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setMineCategory("All");
                  }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-2xl bg-gold px-5 text-sm font-extrabold text-ink-gold"
                >
                  <span>Clear filters</span>
                </button>
              ) : (
                <Link
                  href="/learn/create"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-2xl bg-gold px-5 text-sm font-extrabold text-ink-gold"
                >
                  <Plus className="h-4 w-4" aria-hidden />
                  <span>Create a course</span>
                </Link>
              )}
              <button
                type="button"
                onClick={() => handleTabChange("global")}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-4 text-sm font-bold text-ink"
              >
                <Globe className="h-4 w-4 text-gold" aria-hidden />
                <span>Browse global library</span>
              </button>
            </div>
          </div>
        ) : (
          <SharedMyCoursesLibrary
            api={api}
            createdCourses={filteredCreated}
            enrolledCourses={filteredEnrolled}
            currentUserId={user?.id}
            playHref={(id) => `/learn/play/${encodeURIComponent(id)}`}
            shareBasePath="/learn/play"
            onRefresh={loadMine}
            layout="grid"
          />
        )
      ) : (
        <section className="space-y-4">
          {loadingGlobal ? (
            <div className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-sm text-ink-500">
              Loading Global AI library…
            </div>
          ) : globalCourses.length === 0 ? (
            <div className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-center space-y-2">
              <p className="text-base font-bold text-ink">
                {query.trim()
                  ? `No public AI courses matching "${query.trim()}"`
                  : "No public AI courses yet"}
              </p>
              <p className="text-sm text-ink-500">
                When creators share an AI course as Public, anyone on Peebee can discover and study it here.
              </p>
            </div>
          ) : (
            <div className="grid gap-3.5 sm:grid-cols-2">
              {globalCourses.map((course) => {
                const isLegacySvg = /svg-diagram/i.test(course.coverProvider || "");
                const thumbUrl = isLegacySvg ? null : api.learnStudioMediaUrl(course.coverImageUrl);
                const href = `/learn/play/${encodeURIComponent(course.id)}`;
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
