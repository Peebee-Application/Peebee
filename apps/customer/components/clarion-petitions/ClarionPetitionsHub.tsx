"use client";

import {
  friendlyErrorMessage,
  isSandboxDemo,isServerPractice,
  PETITION_CATEGORIES,
  type PetitionEnvironment,
  type PublicPetitionView,
} from "@peebee/shared";
import { Bell, Plus, ScrollText, SlidersHorizontal, CheckCircle2, MapPin, Lightbulb, GraduationCap, Droplets, Trees, Bus, Stethoscope, Store } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { PetitionDock, PetitionSheet, PetitionSearch, PetitionTile } from "./PetitionUi";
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
  useEffect(()=>{const timer=setTimeout(()=>setEnvironment(requestedEnvironment==="practice"||isSandboxDemo()||isServerPractice()?"practice":"live"),0);return()=>clearTimeout(timer);},[requestedEnvironment]);
  const [view, setView] = useState<HubView>(initialCreating ? "create" : "browse");
  const [openSlug, setOpenSlug] = useState<string | null>(initialOpenSlug ?? null);
  const [petitions, setPetitions] = useState<PublicPetitionView[]>([]);
  const [notices,setNotices]=useState<Awaited<ReturnType<typeof api.clarionPetitionNotices>>["notices"]>([]);
  const [myPetitions, setMyPetitions] = useState<PublicPetitionView[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [search,setSearch]=useState("");
  const [filterOpen,setFilterOpen]=useState(false);
  const [area,setArea]=useState("all");
  const [status,setStatus]=useState("all");
  const [unreadOnly,setUnreadOnly]=useState(false);
  const [showAll,setShowAll]=useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if(!environment)return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.clarionPetitionsList({
        environment,
        q: [query,search].filter(Boolean).join(" ").trim() || undefined,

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
  }, [environment, query, search, user]);

  useEffect(() => { const timer=setTimeout(()=>void load(),150); return()=>clearTimeout(timer); }, [load]);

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

  const unread=notices.filter(n=>!n.readAt).length;
  const areas=Array.from(new Set(petitions.map(p=>p.affectedAreaLabel))).sort();
  const filtered=petitions.filter(p=>(categoryFilter==="all"||p.category===categoryFilter)&&(area==="all"||p.affectedAreaLabel===area)&&(status==="all"||(status==="open"?["collecting","target_reached"].includes(p.status):p.submissions.length>0)));
  const trending=[...filtered].sort((a,b)=>b.counts.eligible-a.counts.eligible);
  const icons=[Lightbulb,GraduationCap,Droplets,Trees,Bus,Stethoscope,Store];
  const empty=(message:string)=><div className="cp-pet-empty"><span><ScrollText size={32}/></span><strong>No petitions yet</strong><p>{message}</p></div>;
  const open=(p:PublicPetitionView)=>setOpenSlug(p.slug);
  const noticeList=unreadOnly?notices.filter(n=>!n.readAt):notices;
  async function markAll(){try{for(const n of notices.filter(n=>!n.readAt))await api.clarionPetitionMarkNoticeRead(n.id);await load()}catch(e){setError(friendlyErrorMessage(e))}}
  return <section className="cp-pet-wrap cp-pet-home" aria-label="Clarion Petitions">
    {environment==="practice"&&<div className="cp-pet-mode"><strong>Clarion Petitions · Practice Pilot</strong><span>Fictional petitions and synthetic data only.</span></div>}
    {view!=="create"&&<div className="cp-pet-toolbar"><h2>{view==="notices"?"Notices":"Petitions"}</h2>{user&&<button type="button" className="cp-pet-icon" aria-label="Private notices" onClick={()=>setView(view==="notices"?"browse":"notices")}><Bell size={22}/>{unread>0&&<span className="cp-pet-badge">{unread}</span>}</button>}</div>}
    {view==="create"?user?<PetitionCreateWizard environment={environment} onCreated={p=>{setView("browse");open(p);void load()}} onCancel={()=>setView("browse")}/>:<div className="cp-pet-card"><h3>Sign in to organize a petition</h3><p>Organizing a petition requires a signed-in Peebee account.</p><button className="cp-pet-btn cp-pet-btn--muted" onClick={()=>setView("browse")}>Back to petitions</button></div>:null}
    {view==="notices"&&<>
      <div className="filter-bar" role="tablist" aria-label="Notice filter"><button role="tab" aria-selected={!unreadOnly} onClick={()=>setUnreadOnly(false)}>All</button><button role="tab" aria-selected={unreadOnly} onClick={()=>setUnreadOnly(true)}>Unread · {unread}</button></div>
      {!noticeList.length&&<div className="cp-pet-empty"><Bell size={30}/><strong>No notices</strong></div>}
      {noticeList.map(n=><button key={n.id} className="cp-pet-notice" onClick={async()=>{try{if(!n.readAt)await api.clarionPetitionMarkNoticeRead(n.id);setOpenSlug(n.slug);setView("browse")}catch(e){setError(friendlyErrorMessage(e))}}}><span className="cp-pet-notice-icon"><Bell size={22}/></span><span><strong>{n.title}</strong><small>{n.body}</small></span><small>{new Date(n.createdAt).toLocaleDateString("en-UG")}</small></button>)}
      <PetitionDock back={()=>setView("browse")} action={()=>void markAll()} disabled={!unread} label="Mark all read"><CheckCircle2 size={18}/></PetitionDock>
    </>}
    {["browse","mine","receipt"].includes(view)&&<>
      <div className="cp-pet-search-row"><PetitionSearch value={search} onChange={setSearch}/><button type="button" className="cp-pet-icon cp-pet-filter" onClick={()=>setFilterOpen(true)} aria-label="Filters"><SlidersHorizontal size={22}/></button></div>
      <div className="filter-bar cp-pet-segments" role="tablist" aria-label="Petition views">{([["browse","Near me"],["receipt","Signed"],["mine","Mine"]] as const).map(([v,label])=><button key={v} type="button" role="tab" aria-selected={view===v} onClick={()=>setView(v)}>{label}</button>)}</div>
      {view==="receipt"&&<PetitionReceiptPanel onChanged={()=>void load()}/>}
      {view==="mine"&&<>{!user?<div className="cp-pet-card"><strong>Sign in to see the petitions you organize.</strong></div>:<><h3>Started by me</h3>{myPetitions.filter(p=>!p.viewerIsBackup).map(p=><PetitionTile key={p.id} petition={p} compact onOpen={()=>open(p)}/>)}{myPetitions.some(p=>p.viewerIsBackup)&&<h3>Backup for</h3>}{myPetitions.filter(p=>p.viewerIsBackup).map(p=><PetitionTile key={p.id} petition={p} compact onOpen={()=>open(p)}/>)}{!myPetitions.length&&empty("Start one for your area.")}</>}</>}
      {view==="browse"&&<>{loading?<div className="cp-pet-skeleton" role="status" aria-label="Loading petitions"><span/><span/><span/></div>:!filtered.length?empty(environment==="live"?"Live petitions will appear here when available.":"Try another topic or area."):<>
        <div className="cp-pet-section-head"><h3>Trending</h3><button type="button" onClick={()=>setShowAll(v=>!v)}>{showAll?"Show less":"See all"}</button></div>
        <div className={showAll?"cp-pet-list":"cp-pet-carousel"}>{(showAll?trending:trending.slice(0,5)).map(p=><PetitionTile key={p.id} petition={p} onOpen={()=>open(p)}/>)}</div>
        <h3>{area==="all"?"Browse by area":area}</h3>{area==="all"&&<div className="cp-pet-mode">Select an area in filters to browse locally. No location access is assumed.</div>}{filtered.map(p=><PetitionTile key={p.id} petition={p} compact onOpen={()=>open(p)}/>)}
      </>}</>}
      <PetitionDock back={view!=="browse"?()=>setView("browse"):undefined} action={()=>setView("create")} label="Start a petition"><Plus size={21}/></PetitionDock>
    </>}
    {error&&<p className="cp-pet-alert cp-pet-alert--error" role="alert">{error}</p>}
    {filterOpen&&<PetitionSheet title="Filter" close={()=>setFilterOpen(false)}><p className="cp-pet-label">Topic</p><div className="cp-pet-choice-grid">{["all",...PETITION_CATEGORIES].map((c,i)=>{const Icon=icons[(i+icons.length-1)%icons.length];return <button type="button" className="cp-pet-choice" data-active={categoryFilter===c} key={c} onClick={()=>setCategoryFilter(c)}><span><Icon size={20}/></span>{c==="all"?"All topics":c}</button>})}</div><label className="cp-pet-label"><span><MapPin size={14} className="inline"/> Area</span><select value={area} onChange={e=>setArea(e.target.value)}><option value="all">All areas</option>{areas.map(a=><option key={a}>{a}</option>)}</select></label><div className="filter-bar" role="tablist" aria-label="Status">{["open","delivered","all"].map(s=><button key={s} role="tab" aria-selected={status===s} onClick={()=>setStatus(s)}>{s[0].toUpperCase()+s.slice(1)}</button>)}</div><PetitionDock action={()=>setFilterOpen(false)} label={"Show "+filtered.length+" petitions"}/></PetitionSheet>}
  </section>
}
