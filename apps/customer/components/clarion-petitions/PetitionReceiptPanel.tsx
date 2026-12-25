"use client";

import {
  friendlyErrorMessage,
  type SignerReceiptView,
  type PublicPetitionView,
  type StructuredUgandaAddress,
} from "@peebee/shared";
import { ChevronRight, Copy, FileCheck2, MapPin, PenLine, RefreshCw, Scale, Undo2, UserRound, type LucideIcon } from "lucide-react";
import { CcConfirm, CcTextField, CcToggle } from "../clarion/circles/controls";
import { useState } from "react";
import { api } from "../../lib/api";
import { UgandaAddressFields } from "./UgandaAddressFields";
import { PetitionDock, PetitionSheet, PetitionStatus, PetitionTabs } from "./PetitionUi";

interface Props {
  initialReceipt?: SignerReceiptView | null;
  onChanged?: () => void;
}

export function PetitionReceiptPanel({ initialReceipt, onChanged }: Props) {
  const [receipt, setReceipt] = useState<SignerReceiptView | null>(initialReceipt ?? null);
  const [lookupRef, setLookupRef] = useState(initialReceipt?.signerRef ?? "");
  const [lookupCode, setLookupCode] = useState(initialReceipt?.receiptCode ?? "");

  const [editing, setEditing] = useState(false);
  const [confirmWithdraw,setConfirmWithdraw]=useState(false);
  const [tab,setTab]=useState<"details"|"history">("details");
  const [editName, setEditName] = useState(initialReceipt?.legalName ?? "");
  const [editAddr, setEditAddr] = useState<StructuredUgandaAddress>(
    initialReceipt?.address ?? { districtCode: "UG-WKS", districtName: "Wakiso" },
  );
  const [reason, setReason] = useState("");
  const [appealReason, setAppealReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [renewal,setRenewal]=useState<PublicPetitionView|null>(null);
  const [renewAssent,setRenewAssent]=useState(false);
  const [renewDisclosure,setRenewDisclosure]=useState(false);
  const activeCode = lookupCode.trim() || receipt?.receiptCode || "";

  const [sheet,setSheet]=useState<"appeal"|null>(null);
  async function handleLookup() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api.clarionPetitionLookupReceipt(lookupRef.trim(), lookupCode.trim());
      setReceipt({ ...res.receipt, receiptCode: lookupCode.trim() });
      setEditName(res.receipt.legalName);
      setEditAddr(res.receipt.address);
      setMessage("Receipt opened.");
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleCorrect() {
    if (!receipt || !activeCode) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api.clarionPetitionUpdateReceipt(receipt.signerRef, {
        receiptCode: activeCode,
        legalName: editName.trim(),
        address: editAddr,
        reason: reason.trim() || undefined,
      });
      setReceipt({ ...res.receipt, receiptCode: activeCode });
      setEditing(false);
      setReason("");
      setMessage(
        res.receipt.canEditOrWithdrawDirectly
          ? "Details updated and eligibility recomputed."
          : "Dated correction addendum recorded and linked to the original submitted package.",
      );
      onChanged?.();
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdraw() {
    if (!receipt || !activeCode) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api.clarionPetitionWithdrawReceipt(receipt.signerRef, {
        receiptCode: activeCode,
        reason: reason.trim() || "Withdrawn by signer",
      });
      setReceipt({ ...res.receipt, receiptCode: activeCode });
      setMessage(
        res.receipt.canEditOrWithdrawDirectly
          ? "Signature withdrawn and petition counts recomputed."
          : "Dated withdrawal addendum recorded for the receiving authority. Copies already handed over cannot be physically erased.",
      );
      onChanged?.();
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleReconsent() {
    if (!receipt || !activeCode) return;
    setBusy(true);
    setError(null);
    try {
      if(!renewal||!renewAssent||!renewDisclosure){const res=await api.clarionPetitionGet(receipt.petitionSlug);setRenewal(res.petition);setRenewAssent(false);setRenewDisclosure(false);return;}
      const res=await api.clarionPetitionReconsentReceipt(receipt.signerRef,{receiptCode:activeCode,versionId:renewal.currentVersionId,versionHash:renewal.currentVersionHash,consentAssent:renewAssent,consentDisclosure:renewDisclosure});
      setReceipt({ ...res.receipt, receiptCode: activeCode });
      setMessage("Renewed consent recorded for the updated petition version.");
      onChanged?.();
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleAppeal() {
    if (!receipt || !activeCode || appealReason.trim().length < 5) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.clarionPetitionAppealReceipt(receipt.signerRef, {
        receiptCode: activeCode,
        reason: appealReason.trim(),
      });
      setReceipt({ ...res.receipt, receiptCode: activeCode });
      setAppealReason("");
      setSheet(null);
      setMessage(`Appeal submitted for audited review (Ref: ${res.reviewId}).`);
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const state=(s:string)=>s.replace(/_/g," ");
  const counted=receipt?.signatureState==="eligible";
  const row=(Icon:LucideIcon,title:string,sub:string|null,onClick?:()=>void,danger=false)=><button type="button" className={"cc-row-btn"+(danger?" cp-pet-danger-row":"")} disabled={!onClick||busy} onClick={onClick}><span className={"cc-ico sm "+(danger?"red":"grey")} aria-hidden><Icon size={20}/></span><span className="cc-sp"><span className="cc-t">{title}</span>{sub&&<span className="cc-s">{sub}</span>}</span>{onClick&&<ChevronRight size={20} aria-hidden className="cp-pet-chev"/>}</button>;
  return (
    <div className="cc cp-pet-receipt">
      {!receipt&&<>
        <div className="cp-pet-empty"><span><FileCheck2 size={30}/></span><strong>Open your receipt</strong></div>
        <CcTextField label="Signer reference" value={lookupRef} onChange={setLookupRef} placeholder="CLR-A1B2C3D4"/>
        <CcTextField label="Receipt code" value={lookupCode} onChange={setLookupCode} placeholder="12 characters"/>
        <PetitionDock icon={FileCheck2} action={()=>void handleLookup()} disabled={busy||!lookupRef.trim()||!lookupCode.trim()} busy={busy} label="Open receipt"/>
      </>}
      {message&&<PetitionStatus tone="ok">{message}</PetitionStatus>}
      {error&&<PetitionStatus tone="error">{error}</PetitionStatus>}
      {receipt&&<>
        <section className="cc-card cp-pet-receipt-card" aria-label="Your private receipt">
          <div className="cp-pet-pills"><span className={"cp-pet-pill "+(counted?"cp-pet-pill--ok":"cp-pet-pill--gold")}>{counted?"Counted":state(receipt.signatureState)}</span><small>{new Date(receipt.signedAt).toLocaleDateString("en-UG",{day:"numeric",month:"short"})}</small></div>
          <strong>{receipt.petitionTitle}</strong>
          <div className="cp-pet-ref"><span className="cp-pet-code">{receipt.signerRef}</span><button type="button" className="cc-x" aria-label="Copy reference" onClick={()=>void navigator.clipboard?.writeText(receipt.signerRef).then(()=>setMessage("Reference copied.")).catch(()=>{})}><Copy size={18} aria-hidden/></button></div>
          {receipt.receiptCode&&<div className="cp-pet-ref"><small>Receipt code</small><span className="cp-pet-code">{receipt.receiptCode}</span></div>}
        </section>
        <PetitionTabs label="Receipt views" value={tab} onChange={setTab} options={[{value:"details",label:"Details"},{value:"history",label:"History",count:receipt.amendments.length}]}/>
        {tab==="details"&&<>
          {(receipt.duplicateReason||receipt.postSubmissionNote)&&<PetitionStatus tone="error">{receipt.duplicateReason??receipt.postSubmissionNote}</PetitionStatus>}
          {receipt.disclosureSummary&&<div className="cc-card cp-pet-detail-list">
            <strong>Disclosure &amp; control summary</strong>
            <small>Already disclosed to: {receipt.disclosureSummary.alreadyDisclosedTo} ({receipt.disclosureSummary.disclosedFields.join(", ")})</small>
            <small>What Peebee changed: {receipt.disclosureSummary.peebeeChanged}</small>
            <small>Outside Peebee&apos;s control: {receipt.disclosureSummary.outsidePeebeeControl}</small>
          </div>}
          {receipt.postSubmissionRequests&&receipt.postSubmissionRequests.length>0&&<div className="cc-card cp-pet-detail-list">
            <strong>Documented authority requests</strong>
            {receipt.postSubmissionRequests.map(req=><div key={req.id} className="cp-pet-signer">
              <div className="cp-pet-pills"><span className="cp-pet-pill">{req.kind}</span><span className="cp-pet-pill cp-pet-pill--gold">{req.status.replace(/_/g," ")}</span></div>
              <small>{req.verifiedProcedure}</small>
              {req.authorityReference&&<small>Authority ref: {req.authorityReference}</small>}
              {req.dispositionNote&&<small>Disposition: {req.dispositionNote}</small>}
            </div>)}
          </div>}
          {receipt.signatureState==="superseded_reconsent_required"&&<div className="cc-card cp-pet-rows">
            {!renewal?row(RefreshCw,"Petition changed","Read the new version",()=>void handleReconsent()):<>
              <strong>{renewal.title}</strong><p>{renewal.requestedAction}</p>
              <CcToggle label="I support this new version" checked={renewAssent} onChange={setRenewAssent}/>
              <CcToggle label="Share my details with the receiver" checked={renewDisclosure} onChange={setRenewDisclosure}/>
              <PetitionDock icon={RefreshCw} action={()=>void handleReconsent()} disabled={busy||!renewAssent||!renewDisclosure} busy={busy} label="Confirm again"/>
            </>}
          </div>}
          <div className="cc-card cp-pet-rows">
            {row(UserRound,receipt.legalName,receipt.phoneMasked+" · "+state(receipt.phoneStatus))}
            {row(MapPin,receipt.formattedAddress,state(receipt.residencyStatus))}
            {receipt.signatureState!=="withdrawn"&&row(PenLine,receipt.canEditOrWithdrawDirectly?"Correct my details":"Add a correction",null,()=>{setEditName(receipt.legalName);setEditAddr(receipt.address);setEditing(true)})}
            {(receipt.signatureState==="pending_review"||receipt.signatureState==="ineligible")&&row(Scale,"Ask for a review",null,()=>setSheet("appeal"))}
            {receipt.signatureState!=="withdrawn"&&row(Undo2,"Withdraw signature",null,()=>setConfirmWithdraw(true),true)}
          </div>
        </>}
        {tab==="history"&&(receipt.amendments.length===0?<div className="cp-pet-empty"><span><FileCheck2 size={30}/></span><strong>No changes yet</strong></div>:<div className="cc-card"><div className="cp-pet-timeline">{receipt.amendments.map(a=><div key={a.id} className="cp-pet-timeline-item"><strong>{a.kind[0].toUpperCase()+a.kind.slice(1)}{a.postSubmission?" · after delivery":""}</strong>{a.reason&&<span>{a.reason}</span>}<time>{new Date(a.createdAt).toLocaleDateString("en-UG",{day:"numeric",month:"short"})}</time></div>)}</div></div>)}
      </>}
      {editing&&receipt&&<PetitionSheet title="Correct my details" close={()=>setEditing(false)}>
        <CcTextField label="Full legal name" value={editName} onChange={setEditName}/>
        <UgandaAddressFields value={editAddr} onChange={setEditAddr} idPrefix="edit-addr"/>
        <CcTextField label="Reason" value={reason} onChange={setReason}/>
        <PetitionDock action={()=>void handleCorrect()} disabled={busy||!editName.trim()} busy={busy} label="Save"/>
      </PetitionSheet>}
      {sheet==="appeal"&&<PetitionSheet title="Ask for a review" close={()=>setSheet(null)}>
        <CcTextField label="Reason" value={appealReason} onChange={setAppealReason} multiline/>
        <PetitionDock action={()=>void handleAppeal()} disabled={busy||appealReason.trim().length<5} busy={busy} label="Send"/>
      </PetitionSheet>}
      <CcConfirm open={confirmWithdraw} icon={Undo2} title="Withdraw signature?" body={receipt?.canEditOrWithdrawDirectly?"You can sign again later.":"A dated withdrawal note is added for the receiver."} confirmLabel="Withdraw" cancelLabel="Keep" busy={busy}
        onCancel={()=>setConfirmWithdraw(false)} onConfirm={()=>{setConfirmWithdraw(false);void handleWithdraw()}}/>
    </div>
  );
}
