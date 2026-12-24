"use client";
/* eslint-disable @next/next/no-img-element */

import {
  friendlyErrorMessage,
  type PetitionPackageView,
  type PublicPetitionView,
  type SubmissionChannel,
  type RestrictedSignerRow,
} from "@peebee/shared";
import { Archive, CalendarDays, CheckCircle2, Globe2, Handshake, Mail, MailCheck, Truck, ChevronRight, Download, Eye, FileText, LockKeyhole, Megaphone, PenLine, Send, type LucideIcon } from "lucide-react";
import { CcChoices, CcConfirm, CcDateTime, CcTextField } from "../clarion/circles/controls";
import { PetitionResults } from "./PetitionResults";
import { PetitionDock, PetitionProgress, PetitionSheet, PetitionStatus, PetitionTabs } from "./PetitionUi";
import { useState } from "react";
import { api,getStoredToken } from "../../lib/api";

interface Props {
  petition: PublicPetitionView;
  onUpdated: (next: PublicPetitionView) => void;
  onBack?: () => void;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";

export function PetitionOrganizerPanel({ petition, onUpdated, onBack }: Props) {
  const [sheet,setSheet]=useState<"update"|"wording"|"results"|"deliver"|null>(null);
  const [channel,setChannel]=useState<SubmissionChannel>(petition.environment==="practice"?"practice_simulation":"in_person");
  const [deliveredAt,setDeliveredAt]=useState<Date|null>(()=>new Date());
  const [deliverRef,setDeliverRef]=useState("");
  const [dateOpen,setDateOpen]=useState(false);
  const [busy, setBusy] = useState(false);
  const [tab,setTab]=useState<"overview"|"signers">("overview");
  const [confirmClose,setConfirmClose]=useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Version amendment
  const [amendAction, setAmendAction] = useState(petition.requestedAction);
  const [amendReason, setAmendReason] = useState("");

  // Evidence upload (metadata + URL)
  const [evTitle, setEvTitle] = useState("");
  const [evDesc, setEvDesc] = useState("");

  // Restricted register & packages
  const [registerPurpose, setRegisterPurpose] = useState("Review signer eligibility");
  const [registerRows, setRegisterRows] = useState<RestrictedSignerRow[] | null>(null);
  const [lastPkg, setLastPkg] = useState<{ pkg: PetitionPackageView; downloadPath: string } | null>(null);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }



  const closed=["submitted","acknowledged","resolved","partly_resolved","declined","not_submitted"].includes(petition.status);
  const draft=petition.status==="draft";
  const collecting=petition.status==="collecting"||petition.status==="target_reached";
  const row=(Icon:LucideIcon,title:string,sub:string|null,onClick:()=>void,opts:{danger?:boolean;disabled?:boolean}={})=><button type="button" className={"cc-row-btn"+(opts.danger?" cp-pet-danger-row":"")} disabled={busy||opts.disabled} onClick={onClick}><span className={"cc-ico sm "+(opts.danger?"red":"grey")} aria-hidden><Icon size={20}/></span><span className="cc-sp"><span className="cc-t">{title}</span>{sub&&<span className="cc-s">{sub}</span>}</span><ChevronRight size={20} aria-hidden className="cp-pet-chev"/></button>;
  const download=async()=>{if(!lastPkg)return;try{
    const token=getStoredToken();if(!token) throw new Error("Sign in to download.");
    const response=await fetch(`${API_BASE}${lastPkg.downloadPath}`,{headers:{Authorization:`Bearer ${token}`},cache:"no-store"});
    if(!response.ok) throw new Error("Export unavailable; generate another.");
    const url=URL.createObjectURL(await response.blob());const a=document.createElement("a");a.href=url;a.download=`${lastPkg.pkg.packageCode}.pdf`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){setError(friendlyErrorMessage(e));}};
  const postUpdate=()=>void run(async()=>{
    await api.clarionPetitionAddEvidence(petition.id,{title:evTitle.trim(),description:evDesc.trim()||null,kind:"photo",publicUrl:petition.environment==="practice"?"/clarion/update-streetlights.webp":null});
    const fresh=await api.clarionPetitionGet(petition.id);onUpdated(fresh.petition);setEvTitle("");setEvDesc("");setSheet(null);setNotice("Update sent for review.");
  });
  const amend=()=>void run(async()=>{
    const res=await api.clarionPetitionAmendVersion(petition.id,{requestedAction:amendAction.trim(),changeReason:amendReason.trim(),requiresReconsent:true});
    onUpdated(res.petition);setAmendReason("");setSheet(null);
    setNotice(`Version ${res.petition.currentVersionNumber} published. ${res.invalidatedConsents} ${res.invalidatedConsents===1?"signer needs":"signers need"} to confirm again.`);
  });
  const deliver=()=>void run(async()=>{
    let pkg=lastPkg?.pkg.packageKind==="restricted_register"?lastPkg.pkg:null;
    if(!pkg) pkg=(await api.clarionPetitionListPackages(petition.id)).packages.filter(p=>p.packageKind==="restricted_register").at(-1)??null;
    if(!pkg){const made=await api.clarionPetitionCreatePackage(petition.id,{packageKind:"restricted_register",purpose:"Delivery to receiver"});setLastPkg(made);pkg=made.pkg;}
    const res=await api.clarionPetitionRecordSubmission(petition.id,{packageId:pkg.id,recipientAuthorityName:petition.authorityName??"Receiver",recipientOffice:petition.authorityOffice,channel,submittedAt:(deliveredAt??new Date()).toISOString(),provenanceNote:deliverRef.trim()||null});
    onUpdated(res.petition);setSheet(null);setDeliverRef("");setNotice("Delivery recorded.");
  });
  const channels:{value:SubmissionChannel;label:string;icon:LucideIcon}[]=petition.environment==="practice"
    ?[{value:"practice_simulation",label:"Practice delivery",icon:Handshake}]
    :[{value:"in_person",label:"In person",icon:Handshake},{value:"registered_mail",label:"Post",icon:Mail},{value:"official_portal",label:"Portal",icon:Globe2},{value:"email_and_physical",label:"Email + copy",icon:MailCheck}];
  const publish=()=>{void run(async()=>{const res=await api.clarionPetitionPublish(petition.id);onUpdated(res.petition);setNotice("Petition published.");})};

  return (
    <div className="cc cp-pet-manage">
      <div className="cp-pet-toolbar"><h2>Manage</h2></div>
      <div className="cc-card cp-pet-manage-head"><img src={petition.coverUrl} alt=""/><div><strong>{petition.title}</strong><small>{petition.affectedAreaLabel}</small><PetitionProgress petition={petition}/></div></div>
      <PetitionTabs label="Manage petition" value={tab} onChange={setTab} options={[{value:"overview",label:"Overview"},{value:"signers",label:"Signers",count:petition.counts.pendingReview}]}/>
      {notice&&<PetitionStatus tone="ok">{notice}</PetitionStatus>}
      {error&&<PetitionStatus tone="error">{error}</PetitionStatus>}
      {tab==="overview"&&<>
        <div className="cp-pet-stats"><div className="cp-pet-stat"><strong>{petition.counts.eligible.toLocaleString("en-UG")}</strong><span>Signed</span></div><div className="cp-pet-stat"><strong>{petition.counts.pendingReview.toLocaleString("en-UG")}</strong><span>To review</span></div></div>
        <div className="cc-card cp-pet-rows">
          {collecting&&row(CheckCircle2,"Mark results ready",petition.statusLabel,()=>void run(async()=>{const res=await api.clarionPetitionSetStatus(petition.id,{status:"ready"});onUpdated(res.petition);setNotice("Results ready.");}))}
          {!draft&&!closed&&petition.viewerHasRegisterAccess&&row(Truck,"Deliver to receiver",petition.authorityName,()=>setSheet("deliver"))}
          {petition.viewerCanManage&&row(FileText,draft?"Results preview":"Results",null,()=>setSheet("results"))}
          {!draft&&!closed&&row(PenLine,"Change wording","Signers confirm again",()=>setSheet("wording"))}
          {row(LockKeyhole,"Backup organizer",(petition.backupOrganizerName??"None")+" · "+petition.backupOrganizerStatus.replace(/_/g," "),()=>{},{disabled:true})}
          {!closed&&row(Archive,"Close petition","Signing stops",()=>setConfirmClose(true),{danger:true})}
        </div>
      </>}
      {tab==="signers"&&<>
        <CcTextField label="Reason for access" value={registerPurpose} onChange={setRegisterPurpose}/>
        <div className="cc-card cp-pet-rows">
          {row(Eye,"View signers",petition.viewerHasRegisterAccess?"Logged":"Locked",()=>void run(async()=>{const res=await api.clarionPetitionRegister(petition.id,registerPurpose);setRegisterRows(res.signers);setNotice(`${res.total} ${res.total===1?"signer":"signers"} loaded.`);}),{disabled:!petition.viewerHasRegisterAccess})}
          {row(Download,"Signatures PDF",lastPkg?lastPkg.pkg.packageCode:"Restricted",()=>void (lastPkg?download():run(async()=>{const res=await api.clarionPetitionCreatePackage(petition.id,{packageKind:"restricted_register",purpose:registerPurpose});setLastPkg(res);setNotice("PDF ready: "+res.pkg.packageCode);})),{disabled:!petition.viewerHasRegisterAccess})}
        </div>
        {registerRows&&(registerRows.length?<div className="cp-pet-signers">{registerRows.map(r=><div key={r.signatureId} className="cc-card cp-pet-signer"><strong>{r.legalName}</strong><small>{r.formattedAddress}</small><div className="cp-pet-pills"><span className="cp-pet-pill">{r.signerRef}</span><span className="cp-pet-pill">{r.signatureState.replace(/_/g," ")}</span><span className="cp-pet-pill">Phone {r.phoneStatus.replace(/_/g," ")}</span></div></div>)}</div>:<div className="cp-pet-empty"><span><FileText size={30}/></span><strong>No signers yet</strong></div>)}
      </>}
      {closed?<PetitionDock back={onBack} action={()=>onBack?.()} label="Done"/>
        :draft?<PetitionDock back={onBack} icon={Send} confirm action={publish} disabled={busy} label="Publish petition"/>
        :<PetitionDock back={onBack} icon={Megaphone} action={()=>setSheet("update")} disabled={busy} label="Post update"/>}
      {sheet==="update"&&<PetitionSheet title="Post update" close={()=>setSheet(null)}>
        <CcTextField label="Title" value={evTitle} onChange={setEvTitle} placeholder="Council meets on 15 Jan"/>
        <CcTextField label="Message" value={evDesc} onChange={setEvDesc} multiline/>
        <PetitionDock action={postUpdate} icon={Send} disabled={busy||evTitle.trim().length<2} busy={busy} label="Post"/>
      </PetitionSheet>}
      {sheet==="wording"&&<PetitionSheet title="Change wording" close={()=>setSheet(null)}>
        <CcTextField label="What should change?" value={amendAction} onChange={setAmendAction} multiline/>
        <CcTextField label="Reason" value={amendReason} onChange={setAmendReason}/>
        <PetitionDock action={amend} disabled={busy||amendReason.trim().length<4} busy={busy} label="Publish new version"/>
      </PetitionSheet>}
      {sheet==="deliver"&&<PetitionSheet title="Deliver to receiver" sub={petition.authorityName??undefined} icon={Truck} close={()=>setSheet(null)}>
        <CcChoices label="How" value={channel} columns={2} onChange={setChannel} options={channels}/>
        <div className="cc-fieldwrap"><span className="cc-label">Delivered on</span><button type="button" className="cc-field" onClick={()=>setDateOpen(true)}><CalendarDays size={20} aria-hidden/><span className="cc-field-text">{(deliveredAt??new Date()).toLocaleString("en-UG",{weekday:"short",day:"numeric",month:"short",hour:"numeric"})}</span><ChevronRight size={20} aria-hidden className="cp-pet-chev"/></button></div>
        {dateOpen&&<PetitionSheet title="Delivered on" icon={CalendarDays} close={()=>setDateOpen(false)}><CcDateTime value={deliveredAt} onChange={setDeliveredAt}/><PetitionDock icon={CalendarDays} action={()=>setDateOpen(false)} label="Done"/></PetitionSheet>}
        <CcTextField label="Stamp or receipt number" value={deliverRef} onChange={setDeliverRef} maxLength={500} placeholder="Optional"/>
        <PetitionDock action={deliver} icon={Truck} confirm disabled={busy} busy={busy} label="Record delivery"/>
      </PetitionSheet>}
      {sheet==="results"&&<PetitionSheet title={draft?"Results preview":"Results"} close={()=>setSheet(null)}><PetitionResults key={petition.id} petition={petition}/><PetitionDock action={()=>setSheet(null)} label="Done"/></PetitionSheet>}
      <CcConfirm open={confirmClose} icon={Archive} title="Close this petition?" body="Signing stops for everyone." confirmLabel="Close" onCancel={()=>setConfirmClose(false)} busy={busy}
        onConfirm={()=>{setConfirmClose(false);void run(async()=>{const res=await api.clarionPetitionSetStatus(petition.id,{status:"not_submitted",note:"Closed without submission."});onUpdated(res.petition);setNotice("Petition closed.")})}}/>
    </div>
  );
}
