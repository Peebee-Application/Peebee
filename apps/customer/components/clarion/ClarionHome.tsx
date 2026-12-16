"use client";

import type { CauseView } from "@peebee/shared";
import { ArrowUpRight, HandHeart, LayoutGrid, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "../../lib/api";
import { useChannelsConfig } from "../../lib/channels";
import { CLARION_SECTIONS, clarionSectionForPath, type ClarionSection } from "../../lib/clarion-nav";
import { useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { CauseCard } from "../channels/CauseCard";
import { FilterSearchBar, FilterSearchDock } from "../FilterSearchBar";
import { ProjectCard } from "./ClarionCards";
import { ClarionPractice } from "./ClarionPractice";
import { ClarionPracticeReviewProvider } from "./ClarionPracticeReview";

type Projects = { status: "loading" | "unavailable" } | { status: "ready"; causes: CauseView[] };

// Practice enters and exits through document navigation. Keep demo state separate
// from the live catalogue, including during the first render.
const subscribePracticeDocument = () => () => {};

const TABS = [
  { id: "all", label: "All", icon: <LayoutGrid aria-hidden /> },
  ...CLARION_SECTIONS.map(({ id, label, icon: Icon }) => ({ id, label, icon: <Icon aria-hidden /> })),
];

export function ClarionHome() {
  const pathname = usePathname();
  const router = useRouter();
  // On /clarion itself no section is chosen, even though the path helper falls back to Projects.
  const section = clarionSectionForPath(pathname);
  const onHome = pathname === "/clarion" || pathname === "/clarion/";
  const title = onHome ? "Clarion" : CLARION_SECTIONS.find(item => item.id === section)!.label;
  const practice = useSyncExternalStore<boolean | null>(subscribePracticeDocument, isCustomerUiPractice, () => null);
  const [query, setQuery] = useState("");
  // Keep the selected section tab in view, and clear of the search button drawn over the track's right end.
  useEffect(() => {
    const timers = [120, 400, 900].map(delay => window.setTimeout(() => {
      const tab = document.querySelector<HTMLElement>(".clr .filter-search-tab.is-on");
      const track = tab?.parentElement;
      if (!tab || !track) return;
      const trackRect = track.getBoundingClientRect();
      const tabRect = tab.getBoundingClientRect();
      const search = tab.closest(".filter-search")?.querySelector<HTMLElement>(".filter-search-drawer");
      const limit = search ? Math.min(trackRect.right, search.getBoundingClientRect().left) : trackRect.right;
      const max = track.scrollWidth - track.clientWidth;
      let target = track.scrollLeft;
      if (tabRect.right > limit - 8) target += tabRect.right - (limit - 8);
      else if (tabRect.left < trackRect.left + 8) target -= trackRect.left + 8 - tabRect.left;
      target = Math.max(0, Math.min(target, max));
      if (Math.abs(target - track.scrollLeft) > 1) track.scrollLeft = target;
    }, delay));
    return () => timers.forEach(timer => window.clearTimeout(timer));
  }, [pathname, practice]);

  const introduction = (
    <>
      <div className="clr-titlerow"><h1 className="page-title">{title}</h1></div>
      <FilterSearchDock className="mt-4">
        <FilterSearchBar
          tabs={TABS}
          activeId={onHome ? "all" : section}
          onSelect={id => router.push(id === "all" ? "/clarion" : CLARION_SECTIONS.find(item => item.id === id)!.href)}
          query={query}
          onQueryChange={setQuery}
          maxLength={60}
          placeholder="Search Clarion"
          ariaLabel="Clarion sections"
          searchAriaLabel="Search Clarion"
        />
      </FilterSearchDock>
    </>
  );
  return (
    <div className="clr">
      {practice ? (
        <ClarionPracticeReviewProvider>{introduction}<ClarionPractice section={section} onHome={onHome} query={query} /></ClarionPracticeReviewProvider>
      ) : (
        <>{introduction}{practice === null ? null : <ClarionLive section={section} onHome={onHome} query={query} />}</>
      )}
    </div>
  );
}

// Keep the legacy directory’s title and project list without the Clarion layout.
export function ClarionLiveHome() {
  return <div className="space-y-5 px-5 pb-8 pt-6"><h1 className="page-title">Give</h1><LegacyProjects /></div>;
}

function useLiveProjects() {
  const [projects, setProjects] = useState<Projects>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void api.publicCauses().then(
      ({ causes }) => { if (active) setProjects({ status: "ready", causes: causes.filter(cause => cause.status === "live") }); },
      () => { if (active) setProjects({ status: "unavailable" }); },
    );
    return () => { active = false; };
  }, [attempt]);
  return { projects, retry: () => { setProjects({ status: "loading" }); setAttempt(current => current + 1); } };
}

const causeCard = (cause: CauseView) => ({
  id: cause.id, title: cause.title, image: cause.coverUrl ?? "/clarion/school-kits.webp", organizer: cause.channel?.displayName ?? cause.beneficiary ?? undefined,
  raised: cause.raisedUgx, goal: cause.goalUgx, supporters: cause.donorCount, daysLeft: cause.daysLeft, stage: "Fundraising",
});

function ClarionLive({ section, onHome, query }: { section: ClarionSection; onHome: boolean; query: string }) {
  const router = useRouter();
  const { config } = useChannelsConfig();
  const { projects, retry } = useLiveProjects();
  const canStart = !!(config?.enabled && config.causes?.enabled);
  useRegisterNavPrimaryAction(canStart
    ? { tone: "gold", label: "Start a fundraiser", icon: Plus, onClick: () => router.push("/studio/causes") }
    : { tone: "gold", label: "Give", icon: HandHeart, onClick: () => router.push("/give") });

  if (!onHome && section !== "projects") {
    const { icon: Icon } = CLARION_SECTIONS.find(item => item.id === section)!;
    return <p className="clr-empty clr-empty--card"><span className="ph-icon-chip"><Icon size={24} aria-hidden /></span>Coming soon</p>;
  }
  const q = query.trim().toLowerCase();
  const causes = projects.status === "ready" ? projects.causes.filter(cause => !q || cause.title.toLowerCase().includes(q)) : [];
  return (
    <section aria-label="Projects" className={onHome ? "clr-home" : undefined}>
      {onHome && <div className="clr-sec"><h2><HandHeart aria-hidden />Projects</h2><Link href="/clarion/projects">See all <span aria-hidden>›</span></Link></div>}
      {projects.status === "loading" && <p role="status" className="clr-empty">Loading…</p>}
      {projects.status === "unavailable" && <p className="clr-empty"><span role="status">Projects couldn’t load.</span> <button type="button" className="font-semibold underline" onClick={retry}>Try again</button></p>}
      {projects.status === "ready" && (causes.length
        ? <ul className={onHome ? "clr-rail" : "clr-list"}>{causes.map(cause => <li key={cause.id}><ProjectCard item={causeCard(cause)} href={`/give/${cause.slug}`} /></li>)}</ul>
        : <p className="clr-empty">No projects right now</p>)}
    </section>
  );
}

function LegacyProjects() {
  const { config } = useChannelsConfig();
  const { projects, retry } = useLiveProjects();
  return (
    <section aria-labelledby="clarion-projects" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="clarion-projects" className="flex items-center gap-2 font-bold text-ink"><HandHeart size={18} aria-hidden /> Community projects</h2>
        {config?.enabled && config.causes?.enabled && (
          <Link href="/studio/causes" className="inline-flex min-h-11 items-center gap-1 rounded-full bg-[rgb(var(--surface-muted))] px-4 text-sm font-semibold text-ink">
            Start a fundraiser <ArrowUpRight size={15} aria-hidden />
          </Link>
        )}
      </div>
      {projects.status === "loading" && <p role="status" className="text-sm text-ink-500">Loading projects…</p>}
      {projects.status === "unavailable" && <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-sm text-ink"><p role="status">Projects couldn’t load right now.</p><button type="button" className="mt-2 font-semibold underline" onClick={retry}>Try again</button></div>}
      {projects.status === "ready" && (projects.causes.length > 0
        ? <ul className="space-y-3">{projects.causes.map(cause => <li key={cause.id}><CauseCard cause={cause} /></li>)}</ul>
        : <p className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-sm text-ink-500">No projects are accepting donations right now.</p>)}
    </section>
  );
}
