"use client";

import { startLearnCatalogRequest, type LearnStudioCourseSummary } from "@peebee/shared";
import { CourseCard, CourseGlassBadge } from "@peebee/shared/course-card";
import { providerHosted } from "@peebee/shared/provider-path";
import { ButtonLink, PageHeader, Tabs } from "@peebee/shared/provider-ui";
import { ChevronLeft, Globe, Play, Plus, Search, Sparkles, User, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MyCoursesLibrary } from "../../components/learn-studio/MyCoursesLibrary";
import { api } from "../../lib/api";
import { useLearnAuth } from "../../lib/auth-context";

type LibraryTab = "mine" | "global";

const MY_COURSES_FILTER_THRESHOLD = 10;

export default function MyCoursesArchivePage() {
  const { user } = useLearnAuth();
  const [activeTab, setActiveTab] = useState<LibraryTab>("mine");
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [mineCategory, setMineCategory] = useState("All");
  const [globalCategory, setGlobalCategory] = useState("All");
  const inputRef = useRef<HTMLInputElement>(null);

  const [createdCourses, setCreatedCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [enrolledCourses, setEnrolledCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [globalCourses, setGlobalCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [globalCategories, setGlobalCategories] = useState<string[]>([]);
  const [loadingMine, setLoadingMine] = useState(true);
  const [loadingGlobal, setLoadingGlobal] = useState(true);
  const [globalError, setGlobalError] = useState(false);
  const [globalRetry, setGlobalRetry] = useState(0);

  const handleTabChange = useCallback(
    (next: LibraryTab) => {
      if (next === activeTab) return;
      setActiveTab(next);
      setQuery("");
      setSearchOpen(false);
    },
    [activeTab],
  );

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

  useEffect(() => {
    void loadMine();
  }, [loadMine]);

  useEffect(() => {
    if (activeTab !== "global") return;
    return startLearnCatalogRequest({
      delayMs: 180,
      load: () => api.learnStudioMarketplace({
        q: query.trim() || undefined,
        category: globalCategory !== "All" ? globalCategory : undefined,
      }),
      onStart: () => { setLoadingGlobal(true); setGlobalError(false); },
      onSuccess: (res) => {
        setGlobalCourses(res.courses ?? []);
        if (Array.isArray(res.categories) && res.categories.length > 0) {
          setGlobalCategories(res.categories);
        }
      },
      onError: () => setGlobalError(true),
      onFinish: () => setLoadingGlobal(false),
    });
  }, [activeTab, query, globalCategory, globalRetry]);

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

  const myCategoryList = useMemo(() => {
    const set = new Set<string>();
    for (const c of allMyCourses) {
      const cat = (c.category || "").trim();
      if (cat && cat !== "All") set.add(cat);
    }
    return ["All", ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [allMyCourses]);

  const globalCategoryList = useMemo(() => {
    const unique = Array.from(
      new Set(globalCategories.map((c) => c.trim()).filter((c) => c && c !== "All")),
    );
    return ["All", ...unique];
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

  const activeCategoryList = activeTab === "global" ? globalCategoryList : myCategoryList;
  const activeCategory = activeTab === "global" ? globalCategory : mineCategory;
  const hasMineActiveFilter = showMineFilterBar && (query.trim().length > 0 || mineCategory !== "All");
  const expanded = searchOpen || query.trim().length > 0;

  return (
    <div className={providerHosted ? "pz-page" : "mx-auto max-w-4xl px-4 pb-24 pt-4 space-y-4"}>
      {providerHosted ? (
        <PageHeader
          kicker="Learn"
          title="AI Courses"
          actions={
            <ButtonLink href="/create" variant="primary">
              <Plus className="h-5 w-5" aria-hidden /> New course
            </ButtonLink>
          }
        />
      ) : (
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
      )}

      {/* Primary Two-Tab Navigation */}
      {providerHosted ? (
        <Tabs
          ariaLabel="AI course libraries"
          activeId={activeTab}
          onSelect={(id) => handleTabChange(id as LibraryTab)}
          className="pv-tabs--grid"
          tabs={[
            { id: "mine", label: "My AI courses", icon: <Sparkles aria-hidden /> },
            { id: "global", label: "Global AI library", icon: <Globe aria-hidden /> },
          ]}
        />
      ) : (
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
      )}

      {/* Category Filter & Right-End Expanding Search Bar (always on Global; only on My AI courses when 10+ courses) */}
      {(activeTab === "global" || showMineFilterBar) && (
        <div className={`filter-search ${expanded ? "is-open" : ""}`}>
          <div role="tablist" aria-label="Filter by category" className="filter-search-tabs">
            {activeCategoryList.map((cat) => (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={activeCategory === cat}
                onClick={() => {
                  if (activeTab === "global") setGlobalCategory(cat);
                  else setMineCategory(cat);
                }}
                className={`filter-search-tab ${activeCategory === cat ? "is-on" : ""}`}
              >
                <span>{cat}</span>
              </button>
            ))}
          </div>
          <div className={`filter-search-drawer ${expanded ? "field-box" : ""}`}>
            <button
              type="button"
              aria-label={
                activeTab === "global" ? "Search global AI courses" : "Search your AI courses"
              }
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
                    setSearchOpen(false);
                  }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-2xl bg-gold px-5 text-sm font-extrabold text-ink-gold"
                >
                  <span>Clear filters</span>
                </button>
              ) : (
                <Link
                  href="/create"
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
          {loadingGlobal ? (
            <div className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-sm text-ink-500">
              Loading Global AI library…
            </div>
          ) : globalError ? (
            <div role="alert" className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-sm text-ink">
              <p>Couldn’t load the Global AI library.</p>
              <button type="button" onClick={() => setGlobalRetry((n) => n + 1)} className="mt-2 min-h-11 font-bold text-gold">Try again</button>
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
                const isPaid = course.monetizationType === "paid" && course.priceAmount > 0;
                const priceLabel = isPaid
                  ? `${course.currency} ${course.priceAmount.toLocaleString()}`
                  : "Free";
                return (
                  <CourseCard
                    key={course.id}
                    href={href}
                    title={course.title}
                    description={course.description}
                    coverUrl={thumbUrl}
                    coverAccess={{api,courseId:course.id}}
                    badge={course.category}
                    topRightBadges={
                      <>
                        {course.language && (
                          <CourseGlassBadge tone="dark">{course.language}</CourseGlassBadge>
                        )}
                        <CourseGlassBadge tone={isPaid ? "gold" : "green"}>
                          {priceLabel}
                        </CourseGlassBadge>
                      </>
                    }
                    fallbackHeader={
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-gold/20 px-2.5 py-0.5 text-[11px] font-bold text-ink">
                          {course.category}
                        </span>
                        {course.language && (
                          <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2.5 py-0.5 text-[11px] font-semibold text-ink-500">
                            {course.language}
                          </span>
                        )}
                      </div>
                    }
                    bylineLeft={
                      <span className="inline-flex items-center gap-1 truncate">
                        <User className="h-3.5 w-3.5 shrink-0 text-gold" aria-hidden />
                        <span className="truncate">{course.creatorName || "Peebee Creator"}</span>
                      </span>
                    }
                    bylineRight={`${course.moduleCount} modules · ${course.lessonCount} lessons`}
                    footer={
                      <div className="flex flex-nowrap items-center justify-between gap-2">
                        <span className="truncate text-xs font-extrabold text-ink">
                          {isPaid ? priceLabel : "Free to study"}
                        </span>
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
        </section>
      )}
    </div>
  );
}
