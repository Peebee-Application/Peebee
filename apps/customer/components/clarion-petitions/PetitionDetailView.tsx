"use client";

/* eslint-disable @next/next/no-img-element */
import {
  friendlyErrorMessage,
  type PetitionReportView,
  type PublicPetitionView,
  type SignerReceiptView,
} from "@peebee/shared";
import {
  AlertTriangle, Download, MapPin, Share2, ShieldCheck, MessageCircle, Megaphone, Target, Info, PenLine, Link2, FileText,
  Landmark, QrCode, CheckCircle2, Flag, Save, Users, LockKeyhole, ChevronRight, Check, History,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { CcChoices, CcTextField } from "../clarion/circles/controls";
import { PetitionResults } from "./PetitionResults";
import { api } from "../../lib/api";
import { petitionGoalNotice } from "../../lib/petition-goal-status";
import { useAuth } from "../../lib/auth-context";
import { PetitionBack, PetitionDock, PetitionIconTile, PetitionProgress, PetitionRing, PetitionSheet, PetitionStatus, PetitionTabs, goals } from "./PetitionUi";
import { PetitionOrganizerPanel } from "./PetitionOrganizerPanel";
import { PetitionReceiptPanel } from "./PetitionReceiptPanel";
import { PetitionSignSheet } from "./PetitionSignSheet";
import { useClarionSingleView } from "../clarion/clarion-single-view";
import "./clarion-petitions.css";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";

interface Props {
  slugOrId: string;
  onBack?: () => void;
  webShareBasePath?: string;
}

type DetailTab = "overview" | "updates" | "timeline" | "receipt" | "organizer" | "sign";

export function PetitionDetailView({ slugOrId, onBack, webShareBasePath = "/clarion-web/petitions" }: Props) {
  const { user } = useAuth();
  useClarionSingleView(true);
  const [petition, setPetition] = useState<PublicPetitionView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>("overview");
  const [justSignedReceipt, setJustSignedReceipt] = useState<SignerReceiptView | null>(null);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [draftSummary, setDraftSummary] = useState("");
  const [draftAction, setDraftAction] = useState("");
  const [sheet,setSheet]=useState<"share"|"details"|"goals"|"comments"|"report"|null>(null);
  const [qr,setQr]=useState("");
  const [liveSigningAllowed,setLiveSigningAllowed]=useState(false);
  const [emergencyStopActive,setEmergencyStopActive]=useState(false);
  const [emergencyStopReason,setEmergencyStopReason]=useState<string|null>(null);
  const [reportCategory,setReportCategory]=useState<PetitionReportView["category"]>("misleading_claim");
  const [reportReason,setReportReason]=useState("");
  useEffect(()=>{void api.clarionPetitionsPublicConfig().then(c=>{setLiveSigningAllowed(Boolean(c.liveSigningEnabled));setEmergencyStopActive(Boolean(c.emergencyStopActive));setEmergencyStopReason(c.emergencyStopReason??null);}).catch(()=>setLiveSigningAllowed(false));},[]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.clarionPetitionGet(slugOrId);
      setPetition(res.petition);
      setDraftSummary(res.petition.summary);
      setDraftAction(res.petition.requestedAction);
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [slugOrId]);

  useEffect(() => { const timer=setTimeout(()=>void load(),0); return()=>clearTimeout(timer); }, [load]);

  async function copyShareLink() {
    if (!petition) return;
    const path = `${webShareBasePath}/${encodeURIComponent(petition.slug)}${petition.environment === "practice" ? "?practice=server" : ""}`;
    try {
      const url = new URL(path, window.location.origin).href;
      await navigator.clipboard.writeText(url);
      setShareMsg("No-install WhatsApp/web share link copied.");
    } catch {
      setShareMsg(`Share path: ${path}`);
    }
  }

  async function downloadPublicPdf() {
    if (!petition) return;
    setPdfBusy(true);
    setError(null);
    try {
      const res = await api.clarionPetitionCreatePackage(petition.id, {
        packageKind: "public_summary",
        purpose: "Public petition summary download",
      });
      window.open(`${API_BASE}${res.downloadPath}`, "_blank", "noopener,noreferrer");
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setPdfBusy(false);
    }
  }

  if (loading) return <section className="cp-pet-wrap cc" aria-label="Loading petition"><PetitionBack onBack={onBack}/><div className="cp-pet-skeleton" role="status" aria-label="Loading petition"><span/><span/><span/></div></section>;
  if (error && !petition) return <section className="cp-pet-wrap cc"><PetitionBack onBack={onBack}/><PetitionStatus tone="error">{error}</PetitionStatus></section>;
  if (!petition) return null;
  if (petition.environment === "live" && petition.status === "draft") {
    const canSave=!pdfBusy && draftSummary.trim().length>=10 && draftAction.trim().length>=10;
    const saveDraft=async()=>{setPdfBusy(true);setError(null);try{const res=await api.clarionPetitionUpdateDraft(petition.id,{summary:draftSummary,requestedAction:draftAction});setPetition(res.petition);setShareMsg("Private draft saved.");}catch(e){setError(friendlyErrorMessage(e));}finally{setPdfBusy(false);}};
    return <section className="cp-pet-wrap cc" aria-label="Private petition draft">
      <div className="cp-pet-toolbar"><h2>{petition.title}</h2></div>
      <div className="cp-pet-pills"><span className="cp-pet-pill cp-pet-pill--gold"><LockKeyhole size={14} aria-hidden/> Private draft</span><span className="cp-pet-pill">{petition.category}</span></div>
      {petition.viewerCanManage && <>
        <label className="cc-fieldwrap" htmlFor="private-petition-summary"><span className="cc-label">Summary</span><textarea className="cc-field cc-textarea" id="private-petition-summary" value={draftSummary} onChange={e=>setDraftSummary(e.target.value)} /></label>
        <label className="cc-fieldwrap" htmlFor="private-petition-action"><span className="cc-label">What should change?</span><textarea className="cc-field cc-textarea" id="private-petition-action" value={draftAction} onChange={e=>setDraftAction(e.target.value)} /></label>
        <PetitionResults key={petition.id} petition={petition} />
        <PetitionDock back={onBack} icon={Save} action={()=>void saveDraft()} disabled={!canSave} busy={pdfBusy} label="Save draft"/>
      </>}
      {!petition.viewerCanManage&&<PetitionBack onBack={onBack}/>}
      {shareMsg && <PetitionStatus tone="ok">{shareMsg}</PetitionStatus>}
      {error && <PetitionStatus tone="error">{error}</PetitionStatus>}
    </section>;
  }

  const pct=petition.targetSignatures?Math.min(100,Math.round(100*petition.counts.eligible/petition.targetSignatures)):0;
  const open=["collecting","target_reached"].includes(petition.status);
  const collecting=open&&!emergencyStopActive&&(petition.environment==="practice"||liveSigningAllowed);
  const shareUrl=()=>new URL(webShareBasePath+"/"+encodeURIComponent(petition.slug)+(petition.environment==="practice"?"?practice=server":""),window.location.origin).href;
  async function showQr(){try{const q=await import("qrcode");setQr(await q.toDataURL(shareUrl(),{width:240,margin:1}));}catch{setShareMsg("QR code unavailable. Copy the link instead.")}}
  const target=petition.targetSignatures;
  const milestones=goals(target);
  const openSign=()=>{setSheet(null);setTab("sign")};
  const publicUpdates=petition.timeline.filter(e=>e.visibility==="public");
  const goalNotice=petitionGoalNotice(petition.status,petition.counts.eligible,target,publicUpdates.some(e=>e.eventType==="target_reached"));
  const evidence=petition.evidence.filter(e=>e.privacyReviewed&&e.moderationStatus==="approved");
  const updateCount=publicUpdates.length+evidence.length;
  const toOverview=()=>setTab("overview");
  const whatsapp=()=>window.open("https://wa.me/?text="+encodeURIComponent(shareUrl()),"_blank","noopener,noreferrer");
  const row=(Icon:typeof Info,title:string,sub:string,onClick?:()=>void)=><button type="button" className="cc-row-btn" onClick={onClick} disabled={!onClick}><span className="cc-ico sm grey" aria-hidden><Icon size={20}/></span><span className="cc-sp"><span className="cc-t">{title}</span><span className="cc-s">{sub}</span></span>{onClick&&<ChevronRight size={20} aria-hidden className="cp-pet-chev"/>}</button>;
  return <article className="cp-pet-wrap cp-pet-detail cc" aria-label={petition.title}>
    {tab==="sign"&&<PetitionSignSheet petition={petition} isSignedIn={Boolean(user)} onBack={toOverview} onSigned={r=>{setJustSignedReceipt(r);setTab("receipt");void load()}}/>}
    {tab==="receipt"&&<>
      {justSignedReceipt?<div className="cp-pet-success"><span className="cp-pet-success-mark"><Check size={40} strokeWidth={3} aria-hidden/></span><h2>{justSignedReceipt.signatureState==="eligible"?"Signed!":"Signature recorded"}</h2><p>Receipt state: {justSignedReceipt.signatureState.replace(/_/g," ")}. The petition total is a separate count, not your signer number.</p></div>:<div className="cp-pet-toolbar"><h2>My signature</h2></div>}
      <PetitionDock back={toOverview} icon={justSignedReceipt?Check:undefined} action={toOverview} label="Done"/>
      <PetitionReceiptPanel initialReceipt={justSignedReceipt} onChanged={()=>void load()}/>
    </>}
    {tab==="organizer"&&petition.viewerCanManage&&<PetitionOrganizerPanel petition={petition} onUpdated={setPetition} onBack={toOverview}/>}
    {["overview","updates","timeline"].includes(tab)&&<>
      {petition.viewerIsBackup&&petition.backupOrganizerStatus==="invited"&&<div className="cc-card cp-pet-invite"><div className="cc-row"><span className="cc-ico sm" aria-hidden><Users size={20}/></span><span className="cc-sp"><span className="cc-t">Be the backup organizer?</span></span></div><div className="cp-pet-pair">{[false,true].map(accept=><button key={String(accept)} type="button" className={"cp-pet-btn "+(accept?"cp-pet-btn--gold":"cp-pet-btn--muted")} onClick={async()=>{try{const r=await api.clarionPetitionBackupRespond(petition.id,accept);setPetition(r.petition)}catch(e){setError(friendlyErrorMessage(e))}}}>{accept?"Accept":"Decline"}</button>)}</div></div>}
      <div className="cp-pet-detail-hero"><img src={petition.coverUrl} alt=""/><div className="cp-pet-card cp-pet-hero-card"><div className="cp-pet-pills"><span className="cp-pet-pill cp-pet-pill--gold">{petition.statusLabel}</span><span className="cp-pet-pill">{petition.category}</span></div><h2>{petition.title}</h2><small><MapPin size={14} className="inline"/> {petition.affectedAreaLabel}{petition.authorityName?" · "+petition.authorityName:""}</small><button type="button" className="cp-pet-plain" onClick={()=>setSheet("goals")} aria-label="Signature goals"><PetitionProgress petition={petition} markers/></button></div></div>
      <div className="cp-pet-tiles">
        <PetitionIconTile label="Share" icon={Share2} onClick={()=>setSheet("share")}/>
        <PetitionIconTile label="Updates" icon={Megaphone} count={updateCount} active={tab==="updates"} onClick={()=>setTab("updates")}/>
        <PetitionIconTile label="My signature" icon={FileText} onClick={()=>setTab("receipt")}/>
        {petition.viewerCanManage&&<PetitionIconTile label="Manage" icon={Landmark} onClick={()=>setTab("organizer")}/>}
      </div>
      <PetitionTabs label="Petition views" value={tab as "overview"|"updates"|"timeline"} onChange={setTab} options={[{value:"overview",label:"About"},{value:"updates",label:"Updates",count:updateCount},{value:"timeline",label:"Timeline"}]}/>
      {emergencyStopActive&&<PetitionStatus tone="error"><AlertTriangle size={18} className="inline"/> Signing is temporarily suspended ({emergencyStopReason??"Admin emergency stop"}). Private receipts, withdrawals, and reporting remain available.</PetitionStatus>}
      {goalNotice&&<p className="cc-card cp-pet-about">{goalNotice}</p>}
      {petition.missedHandover&&<PetitionStatus tone="error"><AlertTriangle size={18} className="inline"/> Goal reached, not delivered yet</PetitionStatus>}
      {tab==="overview"&&<section className="cc-card cp-pet-about"><h3>What should change?</h3><p>{petition.requestedAction}</p><h3>About</h3><p>{petition.summary}</p><div className="cp-pet-rows">{row(Users,petition.organizerDisplayName,"Organizer · Version "+petition.currentVersionNumber)}{row(Info,"Details","Who can sign · Privacy · Receiver",()=>setSheet("details"))}</div></section>}
      {tab==="updates"&&<>{!updateCount&&<div className="cp-pet-empty"><span><Megaphone size={30}/></span><strong>No updates yet</strong></div>}<div className="cp-pet-update-grid">{evidence.map(e=><div key={e.id} className="cp-pet-update">{e.publicUrl&&<img src={e.publicUrl} alt={e.title}/>}<strong>{e.title}</strong><small>{e.description}</small></div>)}</div>{publicUpdates.map(e=><div key={e.id} className="cc-card cp-pet-update"><strong>{e.title}</strong><p>{e.body}</p><small>{new Date(e.createdAt).toLocaleDateString("en-UG",{day:"numeric",month:"short"})}</small></div>)}</>}
      {tab==="timeline"&&<section className="cc-card"><div className="cp-pet-timeline">{petition.timeline.map(e=><div key={e.id} className="cp-pet-timeline-item"><strong>{e.title}</strong><span>{e.body}</span><time>{new Date(e.createdAt).toLocaleDateString("en-UG",{day:"numeric",month:"short"})}</time></div>)}{petition.submissions.map(s=><div className="cp-pet-timeline-item" key={s.id}><strong>Delivered to {s.recipientAuthorityName}</strong><span>{s.channel.replace(/_/g," ")} · {s.acknowledgmentStatus}{s.acknowledgmentReference?" · "+s.acknowledgmentReference:""}</span>{s.redirectedToAuthority&&<span>Redirected to {s.redirectedToAuthority}</span>}<time>{new Date(s.submittedAt).toLocaleDateString("en-UG",{day:"numeric",month:"short"})}</time></div>)}{petition.outcomeSummary&&<div className="cp-pet-timeline-item"><strong>Response</strong><span>{petition.outcomeSummary}</span></div>}</div></section>}
      {collecting?<PetitionDock back={onBack} icon={PenLine} action={openSign} label="Sign petition" sublabel={target?"Goal "+target.toLocaleString("en-UG"):undefined}/>
        :<PetitionDock back={onBack} icon={Share2} action={()=>setSheet("share")} label="Share petition"/>}
    </>}
    {error&&<PetitionStatus tone="error">{error}</PetitionStatus>}
    {sheet==="share"&&<PetitionSheet title="Share" close={()=>{setSheet(null);setQr("")}}><div className="cp-pet-choice-grid"><button className="cp-pet-choice" type="button" onClick={whatsapp}><span><MessageCircle size={20}/></span>WhatsApp</button><a className="cp-pet-choice" href={"sms:?body="+encodeURIComponent(shareUrl())}><span><MessageCircle size={20}/></span>SMS</a><button type="button" className="cp-pet-choice" onClick={()=>void copyShareLink()}><span><Link2 size={20}/></span>Copy link</button><button type="button" className="cp-pet-choice" onClick={()=>void showQr()}><span><QrCode size={20}/></span>QR code</button><button type="button" className="cp-pet-choice" onClick={()=>void downloadPublicPdf()} disabled={pdfBusy}><span><Download size={20}/></span>Summary PDF</button></div>{qr&&<img src={qr} alt="Petition share QR code" className="cp-pet-qr"/>}{shareMsg&&<PetitionStatus tone="ok">{shareMsg}</PetitionStatus>}<PetitionDock action={whatsapp} icon={MessageCircle} label="Share on WhatsApp"/></PetitionSheet>}
    {sheet==="details"&&<PetitionSheet title="Details" close={()=>setSheet(null)}><div className="cc-card cp-pet-rows">{row(Users,"Who can sign",petition.eligibilityDescription)}{row(LockKeyhole,"Privacy",petition.dataDisclosureNotice)}{row(Landmark,"Receiver",(petition.authorityName??"Not confirmed yet")+(petition.authorityOffice?" · "+petition.authorityOffice:"")+" ("+petition.authorityStatus+")")}{row(ShieldCheck,"Signature review",petition.counts.phoneConfirmed.toLocaleString("en-UG")+" phone confirmed · "+petition.counts.pendingReview.toLocaleString("en-UG")+" pending review. Phone confirmation is not independent identity or residency verification.")}{row(History,"Version "+petition.currentVersionNumber,petition.legalFormatProfile.name)}{row(Download,"Summary PDF","Version "+petition.currentVersionNumber,pdfBusy?undefined:()=>void downloadPublicPdf())}{row(Flag,"Report a concern","Privacy leak, impersonation, or misleading claim",()=>setSheet("report"))}</div><PetitionDock action={()=>setSheet(null)} label="Done"/></PetitionSheet>}
    {sheet==="report"&&<PetitionSheet title="Report a concern" close={()=>setSheet(null)}>
      <CcChoices label="Reason" value={reportCategory} columns={2} onChange={v=>setReportCategory(v as PetitionReportView["category"])} options={[
        {value:"privacy_leak",label:"Private info exposed",icon:LockKeyhole},
        {value:"impersonation",label:"Impersonation",icon:Users},
        {value:"misleading_claim",label:"Misleading claim",icon:AlertTriangle},
        {value:"unsafe_attachment",label:"Unsafe attachment",icon:FileText},
        {value:"abuse",label:"Abuse",icon:Flag},
        {value:"other",label:"Other",icon:Info},
      ]}/>
      <CcTextField label="Details" value={reportReason} onChange={setReportReason} multiline placeholder="Explain what needs review"/>
      <PetitionDock icon={Flag} disabled={pdfBusy||reportReason.trim().length<5} busy={pdfBusy} label="Submit report" action={async()=>{
        setPdfBusy(true);setError(null);
        try{await api.clarionPetitionReport(petition.id,{category:reportCategory,reason:reportReason.trim()});setReportReason("");setSheet(null);setShareMsg("Report logged for lawful moderation review.");}
        catch(e){setError(friendlyErrorMessage(e));}
        finally{setPdfBusy(false);}
      }}/>
    </PetitionSheet>}
    {sheet==="goals"&&<PetitionSheet title="Signature goals" close={()=>setSheet(null)}><div className="cp-pet-goal-summary"><PetitionRing pct={pct}/><div><strong>{petition.counts.eligible.toLocaleString("en-UG")}{target?" / "+target.toLocaleString("en-UG"):""}</strong>{target&&petition.counts.eligible<target&&<small>{(target-petition.counts.eligible).toLocaleString("en-UG")} eligible signatures remaining to the overall goal</small>}</div></div><div className="cc-card">{milestones.length?milestones.map(m=><div className="cp-pet-goal" data-reached={petition.counts.eligible>=m} key={m}>{petition.counts.eligible>=m?<CheckCircle2 size={20}/>:m===target?<Flag size={20}/>:<Target size={20}/>}<strong>{m.toLocaleString("en-UG")} {m===1?"signature":"signatures"}</strong><small>{petition.counts.eligible>=m?"Reached":m===target?"Goal":"Next"}</small></div>):<p>No goal set</p>}</div><PetitionDock action={collecting?openSign:()=>setSheet(null)} icon={collecting?PenLine:undefined} label={collecting?"Sign petition":"Done"}/></PetitionSheet>}
  </article>;
}
