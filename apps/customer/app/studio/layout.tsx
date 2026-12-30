"use client";

import type { PostView } from "@peebee/shared";
import { ChevronRight, Clapperboard, FileText, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useMyChannel } from "@peebee/shared/creator-studio/useMyChannel";
import { FilterSearchBar, FilterSearchDock } from "../../components/FilterSearchBar";
import { CustomerStudioRuntime } from "../../components/studio/CustomerStudioRuntime";
import "@peebee/shared/creator-studio.css";
import "../../components/studio/studio.css";
import { api } from "../../lib/api";
import { useChannelsConfig } from "../../lib/channels";
import { useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { STUDIO_TABS, studioSection } from "../../lib/studio-nav";

const TAB_ITEMS = STUDIO_TABS.map(({ id, label, icon: Icon }) => ({ id, label, icon: <Icon aria-hidden /> }));

/** The Creator Studio lives inside the customer app: no separate login, no separate app. */
export default function StudioLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { config, loading } = useChannelsConfig();
  const [query, setQuery] = useState("");
  const { tab, title } = studioSection(pathname);

  // Keep the selected tab in view, clear of the search button over the track's right end.
  useEffect(() => {
    const timers = [120, 400, 900].map((delay) => window.setTimeout(() => {
      const active = document.querySelector<HTMLElement>(".sth .filter-search-tab.is-on");
      const track = active?.parentElement;
      if (!active || !track) return;
      const trackRect = track.getBoundingClientRect();
      const tabRect = active.getBoundingClientRect();
      const search = active.closest(".filter-search")?.querySelector<HTMLElement>(".filter-search-drawer");
      const limit = search ? Math.min(trackRect.right, search.getBoundingClientRect().left) : trackRect.right;
      const max = track.scrollWidth - track.clientWidth;
      let target = track.scrollLeft;
      if (tabRect.right > limit - 8) target += tabRect.right - (limit - 8);
      else if (tabRect.left < trackRect.left + 8) target -= trackRect.left + 8 - tabRect.left;
      target = Math.max(0, Math.min(target, max));
      if (Math.abs(target - track.scrollLeft) > 1) track.scrollLeft = target;
    }, delay));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [pathname]);

  if (loading) {
    return (
      <div className="sth" aria-busy="true" aria-label="Loading Studio">
        <div className="sth-titlerow"><h1 className="page-title">{title}</h1></div>
        <div className="sth-body">
          <div className="sth-skel">
            <div className="sth-skel-hero">
              <div className="sth-skel-top">
                <span className="sth-skel-av" />
                <div className="sth-skel-lines"><span className="sth-skel-line" /><span className="sth-skel-line sth-skel-line--sm" /></div>
              </div>
              <div className="sth-skel-stats"><span /><span /><span /></div>
            </div>
            <span className="sth-skel-bar" />
            <span className="sth-skel-head" />
            <div className="sth-skel-grid"><span /><span /><span /><span /></div>
          </div>
        </div>
      </div>
    );
  }
  if (!config?.enabled) {
    return (
      <div className="sth">
        <div className="sth-titlerow"><h1 className="page-title">{title}</h1></div>
        <div className="sth-body">
          <div className="cs-empty-card">
            <span className="cs-empty-ico" aria-hidden><Clapperboard /></span>
            <b>Channels are coming soon</b>
            <Link href="/" className="cs-btn cs-btn--gold mt-1">Back home</Link>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="sth">
      <div className="sth-titlerow"><h1 className="page-title">{title}</h1></div>
      <FilterSearchDock className="mt-4">
        <FilterSearchBar
          tabs={TAB_ITEMS}
          activeId={tab}
          onSelect={(id) => { setQuery(""); router.push(STUDIO_TABS.find((t) => t.id === id)!.href); }}
          query={query}
          onQueryChange={setQuery}
          maxLength={60}
          placeholder="Search Studio"
          ariaLabel="Studio sections"
          searchAriaLabel="Search Studio"
        />
      </FilterSearchDock>
      <CustomerStudioRuntime>
        <StudioNavAction pathname={pathname} />
        <div className="sth-body">{query.trim() ? <StudioSearch query={query} onPick={() => setQuery("")} /> : children}</div>
      </CustomerStudioRuntime>
    </div>
  );
}

/**
 * "Create a post" is the bottom-nav action on Studio Home and Posts (never floating). Broadcasts, Money, Members and
 * Profile hand the nav their own action (Schedule broadcast, Withdraw, Add tier, Save changes).
 */
function StudioNavAction({ pathname }: { pathname: string }) {
  const router = useRouter();
  const { channel } = useMyChannel();
  const { tab } = studioSection(pathname);
  const createHere = tab === "home" || tab === "posts";
  useRegisterNavPrimaryAction(channel && createHere ? { tone: "gold", label: "Create a post", icon: Plus, onClick: () => router.push("/studio/new") } : null);
  return null;
}

/** Search the Studio sections and your own posts (Screen 46). */
function StudioSearch({ query, onPick }: { query: string; onPick: () => void }) {
  const [posts, setPosts] = useState<PostView[] | null>(null);
  useEffect(() => {
    let active = true;
    api.myPosts().then((r) => { if (active) setPosts(r.posts); }).catch(() => { if (active) setPosts([]); });
    return () => { active = false; };
  }, []);
  const q = query.trim().toLowerCase();
  const sections = STUDIO_TABS.filter((t) => t.label.toLowerCase().includes(q));
  const matches = (posts ?? []).filter((p) => (p.caption ?? "").toLowerCase().includes(q));
  if (posts === null && !sections.length) return <p role="status" className="sth-empty">Loading…</p>;
  if (!sections.length && !matches.length) return (
    <div className="cs-empty-card" role="status">
      <span className="cs-empty-ico" aria-hidden><FileText /></span>
      <b>No results</b>
    </div>
  );
  return (
    <ul className="sth-results" aria-label="Search results">
      {sections.map(({ id, href, label, icon: Icon }) => (
        <li key={id}>
          <Link href={href} onClick={onPick} className="sth-result">
            <span className="sth-result-ico" aria-hidden><Icon /></span>
            <span className="sth-result-copy"><b>{label}</b><small>Section</small></span>
            <span className="sth-result-chev" aria-hidden><ChevronRight /></span>
          </Link>
        </li>
      ))}
      {matches.map((p) => (
        <li key={p.id}>
          <Link href="/studio/posts" onClick={onPick} className="sth-result">
            <span className="sth-result-ico" aria-hidden><FileText /></span>
            <span className="sth-result-copy"><b>{p.caption || "Post"}</b><small>Post</small></span>
            <span className="sth-result-chev" aria-hidden><ChevronRight /></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
