"use client";

import {
  friendlyErrorMessage,
  isSandboxDemo,isServerPractice,
  PETITION_CATEGORIES,
  type PetitionEnvironment,
  type PublicPetitionView,
} from "@peebee/shared";
import { Bell, Plus, ScrollText, SlidersHorizontal, CheckCheck, MapPin, Lightbulb, GraduationCap, Droplets, Trees, Bus, Stethoscope, Store, LayoutGrid, Megaphone, Users, Target } from "lucide-react";
import { CcChoices, CcSelect } from "../clarion/circles/controls";
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useClarionSingleView } from "../clarion/clarion-single-view";
import { PetitionBack, PetitionDock, PetitionSheet, PetitionStatus, PetitionTabs, PetitionTile } from "./PetitionUi";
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
  const [filterOpen,setFilterOpen]=useState(false);
  const [area,setArea]=useState("all");
  const [status,setStatus]=useState("all");
  const [unreadOnly,setUnreadOnly]=useState(false);
  const [showAll,setShowAll]=useState(false);
  const [loading, setLoading] = useState(true);
  const [mySigned, setMySigned] = useState<Array<{ signatureId: string; signerRef: string; receiptCode: string; petitionId: string; petitionSlug: string; petitionTitle: string; signatureState: string; signedAt: string }>>([]);
  const [selectedSigned, setSelectedSigned] = useState<{ signerRef: string; receiptCode: string } | null>(null);
  useClarionSingleView(view==="notices"||view==="create"||!!openSlug);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if(!environment)return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.clarionPetitionsList({
        environment,
        q: query.trim() || undefined,
      });
      setPetitions(res.petitions);
      if (user) {
        const [mine,noticeRes,signedRes] = await Promise.all([
          api.clarionPetitionsMine().catch(() => ({ petitions: [] })),
          api.clarionPetitionNotices().catch(()=>({notices:[]})),
          api.clarionPetitionListSigned().catch(()=>({signatures:[]})),
        ]);
        setNotices(noticeRes.notices);
        setMyPetitions(mine.petitions.filter((p) => p.environment === environment));
        setMySigned(signedRes.signatures);
      } else {
        setMySigned([]);
      }
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [environment, query, user]);

  useEffect(() => { const timer=setTimeout(()=>void load(),150); return()=>clearTimeout(timer); }, [load]);

  if(!environment)return <section className="cp-pet-wrap cc" aria-label="Clarion Petitions"><div className="cp-pet-skeleton" role="status" aria-label="Loading petitions"><span/><span/><span/></div></section>;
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
  const match=(p:PublicPetitionView)=>(categoryFilter==="all"||p.category===categoryFilter)&&(area==="all"||p.affectedAreaLabel===area)&&(status==="all"||(status==="open"?["collecting","target_reached"].includes(p.status):p.submissions.length>0));
  const filtered=petitions.filter(match);
  const trending=[...filtered].sort((a,b)=>b.counts.eligible-a.counts.eligible);
  const icons=[Lightbulb,GraduationCap,Droplets,Trees,Bus,Stethoscope,Store];
  const empty=(title:string,sub?:string)=><div className="cp-pet-empty"><span><ScrollText size={32}/></span><strong>{title}</strong>{sub&&<p>{sub}</p>}</div>;
  const open=(p:PublicPetitionView)=>setOpenSlug(p.slug);
  const noticeList=unreadOnly?notices.filter(n=>!n.readAt):notices;
  const filterCount=(categoryFilter!=="all"?1:0)+(area!=="all"?1:0)+(status!=="all"?1:0);
  const ago=(iso:string)=>new Date(iso).toLocaleDateString("en-UG",{day:"numeric",month:"short"});
  const noticeIcon=(title:string)=>/signature|goal|target/i.test(title)?Target:/backup/i.test(title)?Users:Megaphone;
  async function markAll(){try{for(const n of notices.filter(n=>!n.readAt))await api.clarionPetitionMarkNoticeRead(n.id);await load()}catch(e){setError(friendlyErrorMessage(e))}}
  const mineStarted=myPetitions.filter(p=>!p.viewerIsBackup),mineBackup=myPetitions.filter(p=>p.viewerIsBackup);
  return <section className="cp-pet-wrap cp-pet-home cc" aria-label="Clarion Petitions">
    {view==="notices"&&<div className="cp-pet-toolbar"><h2>Notices</h2></div>}
    {view==="create"&&(user?<PetitionCreateWizard environment={environment} onCreated={p=>{setView("browse");open(p);void load()}} onCancel={()=>setView("browse")}/>:<>{empty("Sign in to start a petition")}<PetitionBack onBack={()=>setView("browse")}/></>)}
    {view==="notices"&&<>
      <PetitionTabs label="Notice filter" value={unreadOnly?"unread":"all"} onChange={v=>setUnreadOnly(v==="unread")} options={[{value:"all",label:"All"},{value:"unread",label:"Unread",count:unread}]}/>
      {!noticeList.length&&<div className="cp-pet-empty"><span><Bell size={30}/></span><strong>{unreadOnly?"All caught up":"No notices yet"}</strong></div>}
      <div className="cp-pet-notices">{noticeList.map(n=>{const Icon=noticeIcon(n.title);return <button type="button" key={n.id} className="cc-card cp-pet-notice" data-unread={!n.readAt} onClick={async()=>{try{if(!n.readAt)await api.clarionPetitionMarkNoticeRead(n.id);setOpenSlug(n.slug);setView("browse")}catch(e){setError(friendlyErrorMessage(e))}}}><span className="cc-ico sm" aria-hidden><Icon size={20}/>{!n.readAt&&<span className="cp-pet-dot"/>}</span><span className="cc-sp"><span className="cc-t">{n.title}</span><span className="cc-s">{n.body}</span></span><small>{ago(n.createdAt)}</small></button>})}</div>
      {unread>0?<PetitionDock back={()=>setView("browse")} icon={CheckCheck} action={()=>void markAll()} label="Mark all read"/>:<PetitionBack onBack={()=>setView("browse")}/>}
    </>}
    {["browse","mine","receipt"].includes(view)&&<>
      <div className="cp-pet-search-row"><PetitionTabs label="Petition views" value={view as "browse"|"receipt"|"mine"} onChange={setView} options={[{value:"browse",label:"Near me"},{value:"receipt",label:"Signed"},{value:"mine",label:"Mine",count:myPetitions.length}]}/><button type="button" className="cp-pet-icon cp-pet-filter" onClick={()=>setFilterOpen(true)} aria-label={filterCount?"Filters, "+filterCount+" on":"Filters"}><SlidersHorizontal size={22}/>{filterCount>0&&<span className="cp-pet-badge">{filterCount}</span>}</button>{user&&<button type="button" className="cp-pet-icon" aria-label={unread?"Notices, "+unread+" unread":"Notices"} onClick={()=>setView("notices")}><Bell size={22}/>{unread>0&&<span className="cp-pet-badge">{unread}</span>}</button>}</div>
      {view==="receipt"&&<>
        {user&&mySigned.length>0&&!selectedSigned&&<div className="cp-pet-list" style={{marginBottom:12}}>{mySigned.map(s=><button key={s.signatureId} type="button" className="cc-card cp-pet-row" onClick={()=>setSelectedSigned({signerRef:s.signerRef,receiptCode:s.receiptCode})} style={{textAlign:"left",width:"100%"}}><strong>{s.petitionTitle}</strong><small>{s.signatureState.replace(/_/g," ")} · {s.signerRef}</small></button>)}</div>}
        {selectedSigned&&<button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={()=>setSelectedSigned(null)} style={{marginBottom:8}}>All signed petitions</button>}
        <PetitionReceiptPanel key={selectedSigned?selectedSigned.signerRef:"lookup"} initialReceipt={selectedSigned?{signerRef:selectedSigned.signerRef,receiptCode:selectedSigned.receiptCode} as never:undefined} onChanged={()=>void load()}/>
      </>}
      {view==="mine"&&(!user?empty("Sign in to see your petitions"):loading?<div className="cp-pet-skeleton" role="status" aria-label="Loading petitions"><span/><span/></div>:!myPetitions.length?empty("No petitions yet","Start one for your area."):<>
        {mineStarted.length>0&&<h3>Started by me</h3>}{mineStarted.map(p=><PetitionTile key={p.id} petition={p} compact onOpen={()=>open(p)}/>)}
        {mineBackup.length>0&&<h3>Backup for</h3>}{mineBackup.map(p=><PetitionTile key={p.id} petition={p} compact onOpen={()=>open(p)}/>)}
      </>)}
      {view==="browse"&&<>{loading?<div className="cp-pet-skeleton" role="status" aria-label="Loading petitions"><span/><span/><span/></div>:!filtered.length?empty("No petitions yet",filterCount||query?"Try another topic or area.":"Start one for your area."):<>
        <div className="cp-pet-section-head"><h3>Trending</h3><button type="button" onClick={()=>setShowAll(v=>!v)}>{showAll?"Show less":"See all"}</button></div>
        <div className={showAll?"cp-pet-list":"cp-pet-carousel"}>{(showAll?trending:trending.slice(0,5)).map(p=><PetitionTile key={p.id} petition={p} onOpen={()=>open(p)}/>)}</div>
        <h3>{area==="all"?"Near you":area}</h3>{filtered.map(p=><PetitionTile key={p.id} petition={p} compact onOpen={()=>open(p)}/>)}
      </>}</>}
      <PetitionDock back={view!=="browse"?()=>setView("browse"):undefined} icon={Plus} action={()=>setView("create")} label="Start a petition"/>
    </>}
    {error&&<PetitionStatus tone="error">{error}</PetitionStatus>}
    {filterOpen&&<PetitionSheet title="Filter" close={()=>setFilterOpen(false)}>
      <CcChoices label="Topic" value={categoryFilter} columns={2} onChange={setCategoryFilter} options={[{value:"all",label:"All topics",icon:LayoutGrid},...PETITION_CATEGORIES.map((c,i)=>({value:c as string,label:c,icon:icons[i%icons.length]}))]}/>
      <CcSelect label="Area" sheetTitle="Area" icon={MapPin} value={area} onChange={setArea} options={[{value:"all",label:"All areas",icon:MapPin},...areas.map(a=>({value:a,label:a,icon:MapPin}))]}/>
      <PetitionTabs label="Status" value={status} onChange={setStatus} options={[{value:"open",label:"Open"},{value:"delivered",label:"Delivered"},{value:"all",label:"All"}]}/>
      <PetitionDock action={()=>setFilterOpen(false)} label={"Show "+filtered.length+" "+(filtered.length===1?"petition":"petitions")}/>
    </PetitionSheet>}
  </section>
}
