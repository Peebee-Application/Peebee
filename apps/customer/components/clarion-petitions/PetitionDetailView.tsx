"use client";

/* eslint-disable @next/next/no-img-element */
import {
  friendlyErrorMessage,
  type PublicPetitionView,
  type SignerReceiptView,
} from "@peebee/shared";
import {
  AlertTriangle,
  Download,
  MapPin,
  Share2,
  ShieldCheck, MessageCircle, Megaphone, Target, Info, PenLine, Link2, FileText, Landmark, QrCode, CheckCircle2, Flag,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { PetitionResults } from "./PetitionResults";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { PetitionDock, PetitionSheet, PetitionProgress, goals } from "./PetitionUi";
import { PetitionOrganizerPanel } from "./PetitionOrganizerPanel";
import { PetitionReceiptPanel } from "./PetitionReceiptPanel";
import { PetitionSignSheet } from "./PetitionSignSheet";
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
  const [petition, setPetition] = useState<PublicPetitionView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>("overview");
  const [justSignedReceipt, setJustSignedReceipt] = useState<SignerReceiptView | null>(null);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [draftSummary, setDraftSummary] = useState("");
  const [draftAction, setDraftAction] = useState("");
  const [sheet,setSheet]=useState<"share"|"details"|"goals"|"comments"|null>(null);
  const [qr,setQr]=useState("");
  const [liveSigningAllowed,setLiveSigningAllowed]=useState(false);
  useEffect(()=>{void api.clarionPetitionsPublicConfig().then(c=>setLiveSigningAllowed(Boolean(c.liveSigningEnabled))).catch(()=>setLiveSigningAllowed(false));},[]);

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

  if (loading) return <p role="status" className="text-sm text-ink-500">Loading petition…</p>;
  if (error && !petition) {
    return (
      <div className="cp-pet-alert cp-pet-alert--error">
        {error}
        {onBack && (
          <div className="mt-2">
            <button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={onBack}>
              Back to petitions
            </button>
          </div>
        )}
      </div>
    );
  }
  if (!petition) return null;
  if (petition.environment === "live" && petition.status === "draft") return (
    <section className="cp-pet-wrap" aria-label="Private petition draft">
      <div className="cp-pet-card">
        <strong>Private draft preparation only</strong>
        <p>Publication, signing and invitations are locked pending release review. Peebee does not submit petitions. Do not include signer personal information.</p>
        <h2 className="text-lg font-extrabold text-ink">{petition.title}</h2>
        {error && <p role="alert">{error}</p>}
        {petition.viewerCanManage && <>
          <PetitionResults key={petition.id} petition={petition} />
          <label className="cp-pet-label" htmlFor="private-petition-summary">Summary<textarea id="private-petition-summary" value={draftSummary} onChange={e=>setDraftSummary(e.target.value)} /></label>
          <label className="cp-pet-label" htmlFor="private-petition-action">Requested action<textarea id="private-petition-action" value={draftAction} onChange={e=>setDraftAction(e.target.value)} /></label>
          <button type="button" className="cp-pet-btn cp-pet-btn--gold" disabled={pdfBusy || draftSummary.trim().length<10 || draftAction.trim().length<10} onClick={async()=>{setPdfBusy(true);setError(null);try{const res=await api.clarionPetitionUpdateDraft(petition.id,{summary:draftSummary,requestedAction:draftAction});setPetition(res.petition);setShareMsg("Private draft saved.");}catch(e){setError(friendlyErrorMessage(e));}finally{setPdfBusy(false);}}}>Save draft</button>
          {shareMsg && <p role="status">{shareMsg}</p>}
        </>}
        {onBack && <button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={onBack}>Back to petitions</button>}
      </div>
    </section>
  );

  const pct=petition.targetSignatures?Math.min(100,Math.round(100*petition.counts.eligible/petition.targetSignatures)):0;
  const collecting=["collecting","target_reached"].includes(petition.status)&&(petition.environment==="practice"||liveSigningAllowed);
  const shareUrl=()=>new URL(webShareBasePath+"/"+encodeURIComponent(petition.slug)+(petition.environment==="practice"?"?practice=server":""),window.location.origin).href;
  async function showQr(){try{const q=await import("qrcode");setQr(await q.toDataURL(shareUrl(),{width:240,margin:1}));}catch{setShareMsg("QR code unavailable. Copy the link instead.")}}
  const target=petition.targetSignatures;
  const milestones=goals(target);
  const tile=(label:string,Icon:typeof MessageCircle,fn:()=>void)=><button type="button" className="cp-pet-action-tile" onClick={fn}><span><Icon size={23}/></span><strong>{label}</strong></button>;
  const openSign=()=>{setSheet(null);setTab("sign")};
  return <article className="cp-pet-wrap cp-pet-detail" aria-label={petition.title}>
    {petition.environment==="practice"&&<div className="cp-pet-mode"><strong>Practice Pilot (Synthetic Data Only)</strong><span>No real resident data, signatures, or government communications.</span></div>}
    {tab==="sign"&&<><PetitionSignSheet petition={petition} isSignedIn={Boolean(user)} onSigned={r=>{setJustSignedReceipt(r);setTab("receipt");void load()}}/><button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={()=>setTab("overview")}>Back to petition</button></>}
    {tab==="receipt"&&<>{justSignedReceipt&&<div className="cp-pet-success"><span><CheckCircle2 size={42}/></span><h2>{justSignedReceipt.signatureState==="eligible"?"Signed!":"Signature recorded"}</h2><p>Save your private receipt. Never share the private code publicly.</p></div>}<PetitionReceiptPanel initialReceipt={justSignedReceipt} onChanged={()=>void load()}/><PetitionDock action={()=>setTab("overview")} label="Done"/></>}
    {tab==="organizer"&&petition.viewerCanManage&&<><div className="cp-pet-toolbar"><h2>Manage</h2></div><PetitionOrganizerPanel petition={petition} onUpdated={setPetition}/><PetitionDock action={()=>setTab("overview")} label="Back to petition"/></>}
    {["overview","updates","timeline"].includes(tab)&&<>
      {petition.viewerIsBackup&&petition.backupOrganizerStatus==="invited"&&<div className="cp-pet-card"><strong>Backup organizer invitation</strong><p>Accept responsibility for follow-through, not automatic access to private signer information.</p><div className="flex gap-2">{[true,false].map(accept=><button key={String(accept)} type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={async()=>{try{const r=await api.clarionPetitionBackupRespond(petition.id,accept);setPetition(r.petition)}catch(e){setError(friendlyErrorMessage(e))}}}>{accept?"Accept":"Decline"}</button>)}</div></div>}
      <div className="cp-pet-detail-hero"><img src={petition.coverUrl} alt=""/><div className="cp-pet-card cp-pet-hero-card"><div className="cp-pet-pills"><span className="cp-pet-pill cp-pet-pill--gold">{petition.statusLabel}</span><span className="cp-pet-pill">{petition.category}</span></div><h2>{petition.title}</h2><small><MapPin size={14} className="inline"/> {petition.affectedAreaLabel} · {petition.authorityName??"Authority unresolved"}</small><button type="button" className="cp-pet-plain" onClick={()=>setSheet("goals")} aria-label="Signature goals"><PetitionProgress petition={petition} markers/></button></div></div>
      <div className="cp-pet-action-row">{tile("Comments",MessageCircle,()=>setSheet("comments"))}{tile("Share",Share2,()=>setSheet("share"))}{tile("Updates",Megaphone,()=>setTab("updates"))}</div>
      <div className="filter-bar cp-pet-segments" role="tablist" aria-label="Petition views">{([["overview","About"],["updates","Updates"],["timeline","Timeline"]] as const).map(([v,label])=><button key={v} role="tab" aria-selected={tab===v} onClick={()=>setTab(v)}>{label}</button>)}</div>
      {petition.missedHandover&&<div className="cp-pet-alert cp-pet-alert--error"><AlertTriangle size={18}/>Target reached, not submitted. No automatic handover occurs.</div>}
      {tab==="overview"&&<><section className="cp-pet-card"><h3>What should change?</h3><p>{petition.requestedAction}</p><h3>About this petition</h3><p>{petition.summary}</p><small>Organized by {petition.organizerDisplayName} · Version {petition.currentVersionNumber}</small><button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={()=>setSheet("details")}><Info size={18}/> Details</button></section><section className="cp-pet-card"><h3>Signature verification</h3><div className="cp-pet-stats">{[["Eligible",petition.counts.eligible],["Pending review",petition.counts.pendingReview],["Withdrawn",petition.counts.withdrawn],["Awaiting re-consent",petition.counts.reconsentRequired]].map(([l,n])=><div key={l} className="cp-pet-stat"><strong>{n}</strong><span>{l}</span></div>)}</div><small><ShieldCheck size={16} className="inline"/> Phone confirmed {petition.counts.phoneConfirmed} · Assisted review {petition.counts.assistedReview} · Residency self-declared {petition.counts.residencySelfDeclared} · Independently verified {petition.counts.residencyIndependentlyVerified}. Signer addresses and phones are never public.</small></section></>}
      {tab==="updates"&&<section className="cp-pet-card"><h3>Updates & supporting evidence</h3>{!petition.evidence.length&&!petition.timeline.some(e=>e.visibility==="public")&&<p>No public updates yet.</p>}<div className="cp-pet-update-grid">{petition.evidence.filter(e=>e.privacyReviewed&&e.moderationStatus==="approved").map(e=><div key={e.id} className="cp-pet-update">{e.publicUrl&&<img src={e.publicUrl} alt={e.title}/>}<strong>{e.title}</strong><small>{e.description}</small></div>)}</div>{petition.timeline.filter(e=>e.visibility==="public").map(e=><div key={e.id} className="cp-pet-update"><strong>{e.title}</strong><p>{e.body}</p><small>{e.createdAt}</small></div>)}</section>}
      {tab==="timeline"&&<section className="cp-pet-card"><h3>Timeline</h3>{petition.outcomeSummary&&<div className="cp-pet-alert cp-pet-alert--ok">{petition.outcomeSummary}</div>}<div className="cp-pet-timeline">{petition.timeline.map(e=><div key={e.id} className="cp-pet-timeline-item"><strong>{e.title}</strong><span>{e.body}</span><time>{e.createdAt}</time></div>)}</div>{petition.submissions.map(s=><div className="cp-pet-update" key={s.id}><strong>Submitted to {s.recipientAuthorityName}</strong><p>{s.channel.replace(/_/g," ")} · {s.submittedAt}</p><small>Acknowledgment: {s.acknowledgmentStatus} {s.acknowledgmentReference??""}</small>{s.redirectedToAuthority&&<p>Redirected to {s.redirectedToAuthority}; renewed consent required.</p>}</div>)}</section>}
      <div className="cp-pet-action-row">{tile("My signature",FileText,()=>setTab("receipt"))}{petition.viewerCanManage&&tile("Manage",Landmark,()=>setTab("organizer"))}</div>
      <PetitionDock back={onBack} action={collecting?openSign:()=>setSheet("details")} label={collecting?"Sign petition":"Petition details"}>{collecting?<PenLine size={20}/>:<Info size={20}/>}</PetitionDock>
    </>}
    {error&&<p className="cp-pet-alert cp-pet-alert--error" role="alert">{error}</p>}
    {sheet==="share"&&<PetitionSheet title="Share" close={()=>{setSheet(null);setQr("")}}><div className="cp-pet-choice-grid"><button className="cp-pet-choice" type="button" onClick={()=>{window.open("https://wa.me/?text="+encodeURIComponent(shareUrl()),"_blank","noopener,noreferrer")}}><MessageCircle size={20}/> WhatsApp</button><a className="cp-pet-choice" href={"sms:?body="+encodeURIComponent(shareUrl())}><MessageCircle size={20}/> SMS</a><button className="cp-pet-choice" onClick={()=>void copyShareLink()}><Link2 size={20}/> Copy link</button><button className="cp-pet-choice" onClick={()=>void showQr()}><QrCode size={20}/> QR code</button><button className="cp-pet-choice" onClick={()=>void downloadPublicPdf()} disabled={pdfBusy}><Download size={20}/> Summary PDF</button></div>{qr&&<img src={qr} alt="Petition share QR code" className="cp-pet-qr"/>}{shareMsg&&<p role="status">{shareMsg}</p>}<PetitionDock action={()=>window.open("https://wa.me/?text="+encodeURIComponent(shareUrl()),"_blank","noopener,noreferrer")} label="Share on WhatsApp"/></PetitionSheet>}
    {sheet==="comments"&&<PetitionSheet title="Comments" drawer close={()=>setSheet(null)}><div className="cp-pet-empty"><MessageCircle size={32}/><strong>Comments are not enabled</strong><p>Petition comments and moderation require a verified server workflow. No public signer details are shown.</p></div></PetitionSheet>}
    {sheet==="details"&&<PetitionSheet title="Details" close={()=>setSheet(null)}><div className="cp-pet-card cp-pet-detail-list"><strong>Who can sign</strong><p>{petition.eligibilityDescription}</p><strong>Privacy</strong><p>{petition.dataDisclosureNotice}</p><strong>Receiver</strong><p>{petition.authorityName??"Unresolved"} {petition.authorityOffice??""} · {petition.authorityStatus}</p><strong>Legal format</strong><p>{petition.legalFormatProfile.name} · {petition.legalFormatProfile.confirmationStatus} — {petition.legalFormatProfile.disclaimer}</p><button className="cp-pet-btn cp-pet-btn--muted" disabled={pdfBusy} onClick={()=>void downloadPublicPdf()}>Summary PDF · Version {petition.currentVersionNumber}</button></div><PetitionDock action={()=>setSheet(null)} label="Done"/></PetitionSheet>}
    {sheet==="goals"&&<PetitionSheet title="Signature goals" close={()=>setSheet(null)}><div className="cp-pet-goal-summary"><div className="cp-pet-ring" style={{background:"conic-gradient(rgb(var(--gold)) "+pct+"%,rgb(var(--surface-muted)) 0)"}}><span>{pct}%</span></div><PetitionProgress petition={petition}/></div><div className="cp-pet-card">{milestones.length?milestones.map(m=><div className="cp-pet-goal" key={m}>{petition.counts.eligible>=m?<CheckCircle2 size={20}/>:m===target?<Flag size={20}/>:<Target size={20}/>}<strong>{m} signatures</strong><small>{petition.counts.eligible>=m?"Reached":m===target?"Goal":"Upcoming"}</small></div>):<p>No signature target set.</p>}</div><PetitionDock action={collecting?openSign:()=>setSheet(null)} label={collecting?"Sign petition":"Done"}/></PetitionSheet>}
  </article>;
}
