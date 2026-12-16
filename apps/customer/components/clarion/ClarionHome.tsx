"use client";

import type { CauseView } from "@peebee/shared";
import { ArrowUpRight, Building2, HandHeart, Megaphone, UsersRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "../../lib/api";
import { useChannelsConfig } from "../../lib/channels";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { CauseCard } from "../channels/CauseCard";
import { ClarionPractice } from "./ClarionPractice";

type Projects = { status: "loading" | "unavailable" } | { status: "ready"; causes: CauseView[] };

// Practice enters and exits through document navigation, so the snapshot never
// changes within a mounted document. Read it after hydration rather than parsing
// query parameters or allowing this demo to touch the live catalogue.
const subscribePracticeDocument = () => () => {};

export function ClarionHome() {
  const practice = useSyncExternalStore<boolean | null>(subscribePracticeDocument, isCustomerUiPractice, () => null);
  if (practice === null) return <h1 className="page-title px-5 pt-6">PB Clarion</h1>;
  return practice ? <ClarionPractice /> : <ClarionLiveHome />;
}

export function ClarionLiveHome() {
  const { config } = useChannelsConfig();
  const [projects, setProjects] = useState<Projects>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [section, setSection] = useState<"projects" | "campaigns" | "organizations">("projects");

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
    <div className="space-y-5 px-5 pb-8 pt-6">
      <h1 className="page-title">PB Clarion</h1>
      <div className="rounded-3xl bg-[rgb(var(--surface-card))] p-5 shadow-sm">
        <div className="mb-3 flex size-10 items-center justify-center rounded-2xl bg-gold/20 text-ink">
          <Megaphone size={21} aria-hidden />
        </div>
        <p className="text-lg font-bold text-ink">Good things happen when people answer the call.</p>
        <p className="mt-1 text-sm leading-relaxed text-ink-500">Find local development projects and rally around causes that help your community.</p>
      </div>

      <div className="filter-bar" role="group" aria-label="Clarion sections">
        <button type="button" aria-pressed={section === "projects"} onClick={() => setSection("projects")}>Projects</button>
        <button type="button" aria-pressed={section === "campaigns"} onClick={() => setSection("campaigns")}>Campaigns</button>
        <button type="button" aria-pressed={section === "organizations"} onClick={() => setSection("organizations")}>Organizations</button>
      </div>

      {section === "projects" && (
        <section aria-labelledby="clarion-projects" className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="clarion-projects" className="flex items-center gap-2 font-bold text-ink"><HandHeart size={18} aria-hidden /> Community projects</h2>
              <p className="mt-1 text-sm text-ink-500">Help fund a project with a clear goal.</p>
            </div>
            {config?.enabled && config.causes?.enabled && (
              <Link href="/studio/causes" className="inline-flex items-center gap-1 rounded-full bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm font-semibold text-ink">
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
      )}

      {section === "campaigns" && (
        <section aria-labelledby="clarion-campaigns" className="rounded-3xl bg-[rgb(var(--surface-card))] p-5 shadow-sm">
          <h2 id="clarion-campaigns" className="flex items-center gap-2 font-bold text-ink"><UsersRound size={18} aria-hidden /> Campaigns</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-500">Rally people around a nonpolitical community goal. Signatures, pledges of support and volunteer sign-ups aren’t available yet.</p>
        </section>
      )}

      {section === "organizations" && (
        <section aria-labelledby="clarion-organizations" className="rounded-3xl bg-[rgb(var(--surface-card))] p-5 shadow-sm">
          <h2 id="clarion-organizations" className="flex items-center gap-2 font-bold text-ink"><Building2 size={18} aria-hidden /> Organizations &amp; movements</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-500">Find groups doing ongoing community work. Organization pages and membership aren’t available yet.</p>
        </section>
      )}
    </div>
  );
}
