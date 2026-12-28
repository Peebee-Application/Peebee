"use client";

import { ClarionLink as Link, useClarionPathname as usePathname, useClarionRouter as useRouter } from "../../lib/clarion-web-surface";
import { Cake } from "lucide-react";
import { ClarionLanding, ClarionDiscoveryHeading } from "./ClarionLanding";
import { ClarionPracticeCelebrationsEntry, ClarionCelebrationsPractice } from "./ClarionCelebrationsPractice";
import type { CauseView } from "@peebee/shared";
import { ArrowUpRight, Bell, HandHeart, LayoutGrid, Plus } from "lucide-react";
import { ClarionHeaderProvider, useHasSeenClarionNotification, type ClarionHeaderConfig } from "./clarion-header-context";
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
import { CAMPAIGN_MINE, CAMPAIGN_NEW, campaignScreenForPath, ClarionCampaignCreate, ClarionManageCampaign, ClarionMyCampaigns } from "./ClarionCampaigns";
import { ChevronRight, Megaphone } from "lucide-react";
import { ClarionPracticeReviewProvider } from "./ClarionPracticeReview";
import { ClarionCirclesLive } from "./ClarionCirclesLive";
import { ClarionBirthdayReminders } from "./ClarionBirthdayReminders";
import { ClarionCelebrationsLive } from "./ClarionCelebrationsLive";
import { ClarionProjectsLive } from "./ClarionProjectsLive";
import { ClarionGroupsLive } from "./ClarionGroupsLive";
import { ClarionPetitionsHub } from "../clarion-petitions/ClarionPetitionsHub";
import { ClarionSingleViewContext } from "./clarion-single-view";
import { ClarionLivePracticeDiscovery } from "./ClarionLivePracticeDiscovery";
import { consumeLiveScrollRestore, restoreContentScrollTop } from "../../lib/practice/clarion-session";

type Projects = { status: "loading" | "unavailable" } | { status: "ready"; causes: CauseView[] };

// Practice enters and exits through document navigation. Keep demo state separate
// from the live catalogue, including during the first render.
const subscribePracticeDocument = () => () => {};

const TABS = [
  { id: "all", label: "All", icon: <LayoutGrid aria-hidden /> },
  ...CLARION_SECTIONS.map(({ id, label, icon: Icon }) => ({ id, label, icon: <Icon aria-hidden /> })),
  { id: "celebrations", label: "Celebrations", icon: <Cake aria-hidden /> },
];

export function ClarionHome({ initialOpen }: { initialOpen?: string } = {}) {
  const currentPath = usePathname();
  const pathname = initialOpen ? currentPath.split("/").slice(0, 3).join("/") : currentPath;
  const router = useRouter();
  // On /clarion itself no section is chosen, even though the path helper falls back to Projects.
  const section = clarionSectionForPath(pathname);
  const onHome = pathname === "/clarion" || pathname === "/clarion/";
  const celebrations = pathname.replace(/\/$/, "") === "/clarion/celebrations";
  const title = onHome ? "Clarion" : celebrations ? "Celebrations" : CLARION_SECTIONS.find(item => item.id === section)!.label;
  const practice = useSyncExternalStore<boolean | null>(subscribePracticeDocument, isCustomerUiPractice, () => null);
  const [search, setSearch] = useState({ path: "", text: "" });
  const query = search.path === pathname ? search.text : "";
  const setQuery = (text: string) => setSearch({ path: pathname, text });
  const [projectsHasFundraising, setProjectsHasFundraising] = useState(false);
  const [projectFilter, setProjectFilter] = useState("all");
  const [singleView, setSingleView] = useState(false);
  const [headerConfig, setHeaderConfig] = useState<ClarionHeaderConfig | null>(null);
  const sectionKey = celebrations ? "celebrations" : section;
  const showNotif = useHasSeenClarionNotification(sectionKey, headerConfig?.notifications?.count ?? 0) && !!headerConfig?.notifications;
  // Keep the selected tab in view, clear of both the left search trigger and right drawer.
  useEffect(() => {
    const timers = [120, 400, 900].map(delay => window.setTimeout(() => {
      const tab = document.querySelector<HTMLElement>(".clr .filter-search-tab.is-on");
      const track = tab?.parentElement;
      if (!tab || !track) return;
      const trackRect = track.getBoundingClientRect();
      const tabRect = tab.getBoundingClientRect();
      const root = tab.closest(".filter-search");
      const leftTrigger = root?.querySelector<HTMLElement>(".filter-search-left-trigger");
      const rightDrawer = root?.querySelector<HTMLElement>(".filter-search-drawer");
      const leftLimit = leftTrigger ? Math.max(trackRect.left, leftTrigger.getBoundingClientRect().right) : trackRect.left;
      const rightLimit = rightDrawer ? Math.min(trackRect.right, rightDrawer.getBoundingClientRect().left) : trackRect.right;
      const max = track.scrollWidth - track.clientWidth;
      let target = track.scrollLeft;
      if (tabRect.right > rightLimit - 8) target += tabRect.right - (rightLimit - 8);
      else if (tabRect.left < leftLimit) target -= leftLimit - tabRect.left;
      target = Math.max(0, Math.min(target, max));
      if (Math.abs(target - track.scrollLeft) > 1) track.scrollLeft = target;
    }, delay));
    return () => timers.forEach(timer => window.clearTimeout(timer));
  }, [pathname, practice, headerConfig?.activeTab]);

  // Restore live scroll position when returning from Practice Mode.
  useEffect(() => {
    if (practice !== false) return;
    const saved = consumeLiveScrollRestore(pathname);
    if (saved != null) restoreContentScrollTop(saved);
  }, [pathname, practice]);

  const workspace = campaignScreenForPath(pathname);
  const showFundraisingTab = Boolean(practice || projectsHasFundraising);
  const introduction = (
    <>
      {!singleView && (
        <div className="clr-titlerow">
          <h1 className="page-title">{workspace ? (workspace.kind === "new" ? "Start a Campaign" : workspace.kind === "mine" ? "My campaigns" : "My campaign") : title}</h1>
          {!onHome && !workspace && (showNotif || headerConfig?.createAction) && (
            <div className="clr-title-actions">
              {showNotif && headerConfig?.notifications && (
                <button
                  type="button"
                  className="clr-title-btn"
                  aria-label={headerConfig.notifications.label ?? "Notifications"}
                  onClick={headerConfig.notifications.onClick}
                >
                  <Bell size={20} aria-hidden />
                  {headerConfig.notifications.count > 0 && (
                    <span className="clr-title-badge">{headerConfig.notifications.count}</span>
                  )}
                </button>
              )}
              {headerConfig?.createAction && (
                <button
                  type="button"
                  className="clr-title-btn clr-title-btn--plus"
                  aria-label={headerConfig.createAction.label}
                  onClick={headerConfig.createAction.onClick}
                >
                  <Plus size={22} strokeWidth={2.4} aria-hidden />
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {!onHome && !workspace && !singleView && <FilterSearchDock className="mt-4">
        {section === "projects" && !celebrations ? <FilterSearchBar
          searchPosition="left"
          tabs={[
            { id: "all", label: "All projects", icon: <LayoutGrid aria-hidden /> },
            ...(showFundraisingTab ? [{ id: "give", label: "Fundraising", icon: <HandHeart aria-hidden /> }] : []),
            ...(practice ? [{ id: "volunteer", label: "Volunteer", icon: <Megaphone aria-hidden /> }] : []),
          ]}
          activeId={showFundraisingTab || projectFilter !== "give" ? projectFilter : "all"}
          onSelect={setProjectFilter}
          query={query}
          onQueryChange={setQuery}
          maxLength={60}
          placeholder="Search projects"
          ariaLabel="Project filters"
          searchAriaLabel="Search projects"
          onFilterClick={headerConfig?.onOpenFilter}
          filterCount={headerConfig?.filterCount}
          filterAriaLabel={headerConfig?.filterAriaLabel}
        /> : <FilterSearchBar
          searchPosition="left"
          tabs={headerConfig?.tabs ?? [{ id: "all", label: "All", icon: <LayoutGrid aria-hidden /> }]}
          activeId={headerConfig?.activeTab ?? "all"}
          onSelect={headerConfig?.onSelectTab ?? (() => {})}
          query={query}
          onQueryChange={setQuery}
          maxLength={60}
          placeholder={`Search ${title.toLowerCase()}`}
          ariaLabel={`${title} filters`}
          searchAriaLabel={`Search ${title.toLowerCase()}`}
          onFilterClick={headerConfig?.onOpenFilter}
          filterCount={headerConfig?.filterCount}
          filterAriaLabel={headerConfig?.filterAriaLabel}
        />}
      </FilterSearchDock>}
    </>
  );
  // /clarion/petitions/<slug> renders its own single petition; don't stack the list above it.
  if (!initialOpen && /^\/clarion\/petitions\/[^/]+/.test(currentPath)) return null;
  return (
    <div className={singleView ? "clr clr--single" : "clr"}>
      <ClarionHeaderProvider onConfig={setHeaderConfig}>
      <ClarionSingleViewContext.Provider value={setSingleView}>
      {workspace ? (
        <>{introduction}
          {workspace.kind === "new" ? <ClarionCampaignCreate /> : workspace.kind === "mine" ? <ClarionMyCampaigns /> : <ClarionManageCampaign key={workspace.id} id={workspace.id} />}
        </>
      ) : practice ? (
        <ClarionPracticeReviewProvider>{introduction}{celebrations ? <ClarionCelebrationsPractice query={query} initialOpen={initialOpen} /> : <ClarionPractice onQueryChange={setQuery} initialOpen={initialOpen} section={section} onHome={onHome} query={query} projectFilter={projectFilter} />}</ClarionPracticeReviewProvider>
      ) : (
        <>{introduction}{practice === null ? null : celebrations ? (
          <div className="space-y-6">
            <ClarionCelebrationsLive query={query} />
            {!singleView && <ClarionLivePracticeDiscovery module="celebrations" compact />}
          </div>
        ) : <ClarionLive section={section} onHome={onHome} query={query} onQueryChange={setQuery} projectFilter={projectFilter} onProjectsSandboxChange={setProjectsHasFundraising} />}</>
      )}
      </ClarionSingleViewContext.Provider>
      </ClarionHeaderProvider>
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
  raised: cause.raisedUgx, goal: cause.goalUgx, supporters: cause.donorCount, countKind: "donations" as const, daysLeft: cause.daysLeft, stage: "Fundraising",
});

function ClarionLive({ section, onHome, query, onQueryChange, projectFilter, onProjectsSandboxChange }: { section: ClarionSection; onHome: boolean; query: string; onQueryChange: (q:string)=>void; projectFilter: string; onProjectsSandboxChange: (sandbox: boolean) => void }) {
  const router = useRouter();
  const { config } = useChannelsConfig();
  const { projects, retry } = useLiveProjects();
  const canStart = !!(config?.enabled && config.causes?.enabled);
  const campaignsTab = !onHome && section === "campaigns";
  const circlesTab = !onHome && section === "dsla";
  const petitionsTab = !onHome && section === "petitions";
  useRegisterNavPrimaryAction(null);

  if (campaignsTab) return <div className="space-y-6"><ClarionLiveCampaigns query={query} /><ClarionLivePracticeDiscovery module="campaigns" compact /></div>;
  if (circlesTab) return <div className="space-y-6"><ClarionCirclesLive query={query} /></div>;
  if (!onHome && section === "groups") return <div className="space-y-6"><ClarionGroupsLive query={query} onQueryChange={onQueryChange} /><ClarionLivePracticeDiscovery module="groups" compact /></div>;
  if (petitionsTab) return <ClarionPetitionsHub environment="live" query={query} />;
  if (!onHome && section !== "projects") {
    const { icon: Icon } = CLARION_SECTIONS.find(item => item.id === section)!;
    return <p className="clr-empty clr-empty--card"><span className="ph-icon-chip"><Icon size={24} aria-hidden /></span>This section is available in Practice only.</p>;
  }
  const q = query.trim().toLowerCase();
  const causes = projects.status === "ready" ? projects.causes.filter(cause =>
    (!q || [cause.title, cause.beneficiary, cause.channel?.displayName].some(field => field?.toLowerCase().includes(q)))
    && (onHome || projectFilter !== "give" || cause.goalUgx > 0)
  ) : [];
  if (onHome) return <div className="clr-home">
    <ClarionLanding practice={false} canPublish={canStart} />
    <ClarionBirthdayReminders todayOnly/>
    <ClarionDiscoveryHeading />
    <section aria-label="Community projects">
      <div className="clr-sec"><h2><HandHeart aria-hidden />Community projects</h2><Link href="/clarion/projects">See all <span aria-hidden>›</span></Link></div>
      {projects.status === "loading" && <p className="clr-empty" role="status">Loading projects…</p>}
      {projects.status === "unavailable" && <p className="clr-empty"><span role="status">Projects couldn’t load.</span> <button type="button" className="underline" onClick={retry}>Try again</button></p>}
      {projects.status === "ready" && (causes.length ? <ul className="clr-rail">{causes.map(cause => <li key={cause.id}><ProjectCard item={causeCard(cause)} href={`/give/${cause.slug}?kind=project`} /></li>)}</ul> : <p className="clr-empty">No public projects to show right now.</p>)}
    </section>
    <ClarionLivePracticeDiscovery />
  </div>;
  return <div className="space-y-6">
    <ClarionProjectsLive query={query} filter={projectFilter} onSandboxChange={onProjectsSandboxChange} fallback={
      <section aria-label="Projects" className={onHome ? "clr-home" : undefined}>
        {onHome && <div className="clr-sec"><h2><HandHeart aria-hidden />Projects</h2><Link href="/clarion/projects">See all <span aria-hidden>›</span></Link></div>}
        {projects.status === "loading" && <p role="status" className="clr-empty">Loading…</p>}
        {projects.status === "unavailable" && <p className="clr-empty"><span role="status">Projects couldn’t load.</span> <button type="button" className="font-semibold underline" onClick={retry}>Try again</button></p>}
        {projects.status === "ready" && (causes.length
          ? <ul className={onHome ? "clr-rail" : "clr-list"}>{causes.map(cause => <li key={cause.id}><ProjectCard item={causeCard(cause)} href={`/give/${cause.slug}?kind=project`} /></li>)}</ul>
          : <p className="clr-empty">No projects right now</p>)}
      </section>
    } />
    <ClarionLivePracticeDiscovery module="projects" compact />
  </div>;
}

/** Live Campaigns tab: the public campaigns, plus a way into the person's own campaigns. */
function ClarionLiveCampaigns({ query }: { query: string }) {
  const { projects, retry } = useLiveProjects();
  const q = query.trim().toLowerCase();
  const causes = projects.status === "ready" ? projects.causes.filter(cause => !q || [cause.title, cause.channel?.displayName].some(text => text?.toLowerCase().includes(q))) : [];
  return (
    <section aria-label="Campaigns">
      <Link href={CAMPAIGN_MINE} className="clr-mine-link"><span><Megaphone size={20} aria-hidden style={{ display: "inline", verticalAlign: "-4px", marginRight: 8 }} />My campaigns</span><ChevronRight size={18} aria-hidden /></Link>
      <div style={{ marginTop: 16 }}>
        {projects.status === "loading" && <p role="status" className="clr-empty">Loading…</p>}
        {projects.status === "unavailable" && <p className="clr-empty"><span role="status">Campaigns couldn’t load.</span> <button type="button" className="font-semibold underline" onClick={retry}>Try again</button></p>}
        {projects.status === "ready" && (causes.length
          ? <ul className="clr-list">{causes.map(cause => <li key={cause.id}><ProjectCard item={causeCard(cause)} href={`/give/${cause.slug}`} /></li>)}</ul>
          : <p className="clr-empty">No campaigns right now</p>)}
      </div>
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
          <Link href={CAMPAIGN_NEW} className="inline-flex min-h-11 items-center gap-1 rounded-full bg-[rgb(var(--surface-muted))] px-4 text-sm font-semibold text-ink">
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
