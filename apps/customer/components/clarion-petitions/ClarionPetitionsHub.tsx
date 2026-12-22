"use client";

import {
  friendlyErrorMessage,
  isSandboxDemo,isServerPractice,
  PETITION_CATEGORIES,
  type PetitionEnvironment,
  type PublicPetitionView,
} from "@peebee/shared";
import { FileCheck2, Plus, ScrollText } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { PetitionCard } from "../clarion/ClarionCards";
import { PetitionCreateWizard } from "./PetitionCreateWizard";
import { PetitionDetailView } from "./PetitionDetailView";
import { PetitionReceiptPanel } from "./PetitionReceiptPanel";
import "./clarion-petitions.css";

interface Props {
  environment: PetitionEnvironment;
  query?: string;
  initialOpenSlug?: string;
  initialCreating?: boolean;
  webShareBasePath?: string;
}

type HubView = "browse" | "create" | "receipt" | "mine" | "notices";

export function ClarionPetitionsHub({
  environment:requestedEnvironment,
  query = "",
  initialOpenSlug,
  initialCreating = false,
  webShareBasePath = "/clarion-web/petitions",
}: Props) {
  const { user } = useAuth();
  const [environment,setEnvironment]=useState<PetitionEnvironment|null>(null);
  useEffect(()=>{setEnvironment(requestedEnvironment==="practice"||isSandboxDemo()||isServerPractice()?"practice":"live");},[requestedEnvironment]);
  const [view, setView] = useState<HubView>(initialCreating ? "create" : "browse");
  const [openSlug, setOpenSlug] = useState<string | null>(initialOpenSlug ?? null);
  const [petitions, setPetitions] = useState<PublicPetitionView[]>([]);
  const [notices,setNotices]=useState<Awaited<ReturnType<typeof api.clarionPetitionNotices>>["notices"]>([]);
  const [myPetitions, setMyPetitions] = useState<PublicPetitionView[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if(!environment)return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.clarionPetitionsList({
        environment,
        q: query.trim() || undefined,
        category: categoryFilter !== "all" ? categoryFilter : undefined,
      });
      setPetitions(res.petitions);
      if (user) {
        const [mine,noticeRes] = await Promise.all([api.clarionPetitionsMine().catch(() => ({ petitions: [] })),api.clarionPetitionNotices().catch(()=>({notices:[]}))]);
        setNotices(noticeRes.notices);
        setMyPetitions(mine.petitions.filter((p) => p.environment === environment));
      }
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [environment, query, categoryFilter, user]);

  useEffect(() => {
    void load();
  }, [load]);

  if(!environment)return <p role="status" className="text-sm text-ink-500">Loading petition environment…</p>;
  if (openSlug) {
    return (
      <PetitionDetailView
        slugOrId={openSlug}
        webShareBasePath={webShareBasePath}
        onBack={() => {
          setOpenSlug(null);
          void load();
        }}
      />
    );
  }

  return (
    <section className="cp-pet-wrap" aria-label="Clarion Petitions">
      <div className="cp-pet-banner cp-pet-banner--warn">
        <span>
          <strong>{environment === "practice" ? "Clarion Petitions · Practice Pilot" : "Clarion Petitions · Live"}</strong>
          {environment === "practice"
            ? " — Isolated Uganda Practice pilot (Streetlights for Nakiwogo). Synthetic residents & sample PDFs only."
            : " — Live petitions require admin enablement and confirmed authority procedures."}
        </span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="cp-pet-btn cp-pet-btn--gold"
            onClick={() => setView(view === "create" ? "browse" : "create")}
          >
            <Plus size={16} aria-hidden /> {view === "create" ? "Browse petitions" : "Start a Petition"}
          </button>
          <button
            type="button"
            className="cp-pet-btn cp-pet-btn--muted"
            onClick={() => setView(view === "receipt" ? "browse" : "receipt")}
          >
            <FileCheck2 size={16} aria-hidden /> My Receipt
          </button>
          {user && (
            <button
              type="button"
              className="cp-pet-btn cp-pet-btn--muted"
              onClick={() => setView(view === "mine" ? "browse" : "mine")}
            >
              My Petitions ({myPetitions.length})
            </button>
          )}
        </div>
      </div>

      {user&&<div className="cp-pet-card"><button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={()=>setView(view==="notices"?"browse":"notices")}>Private notices ({notices.filter(n=>!n.readAt).length} unread)</button>
      {view==="notices"&&<div>{!notices.length&&<p>No private notices yet.</p>}{notices.map(n=><div key={n.id} className="cp-pet-card"><strong>{n.title}</strong><p>{n.body}</p><p className="text-xs">{n.createdAt}</p><button type="button" className="cp-pet-btn cp-pet-btn--gold" onClick={async()=>{try{await api.clarionPetitionMarkNoticeRead(n.id);setOpenSlug(n.slug);setView("browse");}catch(e){setError(friendlyErrorMessage(e));}}}>Open petition</button></div>)}</div>}
      </div>}
      {view === "create" && (
        user ? (
          <PetitionCreateWizard
            environment={environment}
            onCreated={(created) => {
              setView("browse");
              setOpenSlug(created.slug);
              void load();
            }}
            onCancel={() => setView("browse")}
          />
        ) : (
          <div className="cp-pet-card">
            <h3 className="text-base font-extrabold text-ink">Sign in to organize a petition</h3>
            <p className="text-sm text-ink-500">
              Signing a petition works without an account or app install. Organizing a petition requires a signed-in
              Peebee account so drafts, backup organizers, and restricted register audits are tied to a responsible
              organizer.
            </p>
          </div>
        )
      )}

      {view === "receipt" && <PetitionReceiptPanel onChanged={() => void load()} />}

      {(view === "browse" || view === "mine") && (
        <>
          {view === "browse" && (
            <div className="filter-bar" role="group" aria-label="Filter petitions by category">
              <button
                type="button"
                aria-pressed={categoryFilter === "all"}
                onClick={() => setCategoryFilter("all")}
              >
                All categories
              </button>
              {PETITION_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={categoryFilter === cat}
                  onClick={() => setCategoryFilter(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {loading && <p role="status" className="text-sm text-ink-500">Loading petitions…</p>}
          {error && <div className="cp-pet-alert cp-pet-alert--error">{error}</div>}

          {!loading && !error && (
            <div className="cp-pet-grid cp-pet-grid--cards">
              {(view === "mine" ? myPetitions : petitions).map((p) => (
                <PetitionCard
                  key={p.id}
                  item={{
                    id: p.id,
                    title: p.title,
                    image: p.coverUrl,
                    tag: `${p.category} · ${p.statusLabel}`,
                    area: p.affectedAreaLabel,
                    organizer: p.organizerDisplayName,
                    target: p.targetSignatures ?? undefined,
                    supporters: p.counts.eligible,
                  }}
                  onOpen={() => setOpenSlug(p.slug)}
                />
              ))}
              {(view === "mine" ? myPetitions : petitions).length === 0 && (
                <div className="cp-pet-card">
                  <p className="flex items-center gap-2 text-sm text-ink-500">
                    <ScrollText size={18} aria-hidden />
                    {view === "mine"
                      ? "You have not created or been named backup on any petitions in this mode yet."
                      : environment === "live"
                        ? "No live petitions are open yet. Try Practice mode to inspect the Nakiwogo streetlights pilot."
                        : "No petitions match your search."}
                  </p>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
