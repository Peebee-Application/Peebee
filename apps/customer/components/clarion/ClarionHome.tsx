"use client";

import type { CauseView } from "@peebee/shared";
import { ArrowUpRight, HandHeart } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "../../lib/api";
import { useChannelsConfig } from "../../lib/channels";
import { CLARION_SECTIONS, clarionSectionForPath, type ClarionSection } from "../../lib/clarion-nav";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { CauseCard } from "../channels/CauseCard";
import { ClarionPractice } from "./ClarionPractice";
import { ClarionPracticeReviewProvider } from "./ClarionPracticeReview";

type Projects = { status: "loading" | "unavailable" } | { status: "ready"; causes: CauseView[] };

// Practice enters and exits through document navigation. Keep demo state separate
// from the live catalogue, including during the first render.
const subscribePracticeDocument = () => () => {};

const emptyCopy = {
  campaigns: "Rally neighbours around a community goal. Live campaigns, pledges and volunteer sign-ups aren’t available yet.",
  groups: "Find clubs, associations and other membership communities. Group pages and memberships aren’t available yet.",
  petitions: "Show support for a community proposal. Live petitions and signature collection aren’t available yet.",
  dsla: "A Circle is a Digital Saving and Loan Association (DSLA): a private, invitation-only group where members buy shares, lend to each other and share out the fund at the end of a cycle. Try a sample in Practice Mode. Live invitations and wallet transactions aren’t available yet.",
} satisfies Record<Exclude<ClarionSection, "projects">, string>;

export function ClarionHome() {
  const pathname = usePathname();
  const section = clarionSectionForPath(pathname);
  const onHome = pathname === "/clarion" || pathname === "/clarion/";
  const title = onHome ? "Clarion" : CLARION_SECTIONS.find(item => item.id === section)!.label;
  const practice = useSyncExternalStore<boolean | null>(subscribePracticeDocument, isCustomerUiPractice, () => null);
  const introduction = (
    <>
      <h1 className="page-title">{title}</h1>
      {onHome && (
        <nav aria-label="Explore Clarion" className="grid grid-cols-3 gap-3 min-[420px]:grid-cols-5">
          {CLARION_SECTIONS.map(({ id, label, href, icon: Icon }) => (
            <Link key={id} href={href} className="service-shortcut relative isolate flex min-w-0 flex-col items-center gap-1.5 transition-transform active:scale-95">
              <span className="service-glass relative z-[1] flex aspect-square w-full max-w-20 items-center justify-center rounded-2xl text-ink">
                <Icon size={26} strokeWidth={1.75} aria-hidden />
              </span>
              <span className="relative z-[2] text-center text-xs font-semibold text-ink">{label}</span>
            </Link>
          ))}
        </nav>
      )}
    </>
  );
  return (
    <div className="space-y-5 px-5 pb-8 pt-6">
      {practice ? (
        <ClarionPracticeReviewProvider>{introduction}<ClarionPractice section={section} /></ClarionPracticeReviewProvider>
      ) : (
        <>{introduction}{practice === null ? null : section === "projects" ? <ClarionProjects /> : <ClarionEmptySection section={section} />}</>
      )}
    </div>
  );
}

// Keep the legacy directory’s title and project list without the Clarion Practice UI.
export function ClarionLiveHome() {
  return <div className="space-y-5 px-5 pb-8 pt-6"><h1 className="page-title">Give</h1><ClarionProjects /></div>;
}

function ClarionEmptySection({ section }: { section: Exclude<ClarionSection, "projects"> }) {
  const { icon: Icon } = CLARION_SECTIONS.find(item => item.id === section)!;
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--surface-muted))] text-ink"><Icon size={22} strokeWidth={1.75} aria-hidden /></span>
      <p className="text-sm leading-relaxed text-ink-500">{emptyCopy[section]}</p>
    </div>
  );
}

function ClarionProjects() {
  const { config } = useChannelsConfig();
  const [projects, setProjects] = useState<Projects>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void api.publicCauses().then(
      ({ causes }) => {
        if (active) setProjects({ status: "ready", causes: causes.filter(cause => cause.status === "live") });
      },
      () => {
        if (active) setProjects({ status: "unavailable" });
      },
    );
    return () => { active = false; };
  }, [attempt]);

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
      {projects.status === "unavailable" && (
        <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-sm text-ink">
          <p role="status">Projects couldn’t load right now.</p>
          <button type="button" className="mt-2 font-semibold underline" onClick={() => {
            setProjects({ status: "loading" });
            setAttempt(current => current + 1);
          }}>Try again</button>
        </div>
      )}
      {projects.status === "ready" && (projects.causes.length > 0 ? (
        <ul className="space-y-3">
          {projects.causes.map(cause => <li key={cause.id}><CauseCard cause={cause} /></li>)}
        </ul>
      ) : (
        <p className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-sm text-ink-500">No projects are accepting donations right now.</p>
      ))}
    </section>
  );
}
