"use client";

import {
  friendlyErrorMessage,
  type SignerReceiptView,
  type PublicPetitionView,
  type StructuredUgandaAddress,
} from "@peebee/shared";
import { CheckCircle2, FileCheck2, RefreshCw } from "lucide-react";
import { useState } from "react";
import { api } from "../../lib/api";
import { UgandaAddressFields } from "./UgandaAddressFields";
import { PetitionSheet } from "./PetitionUi";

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

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api.clarionPetitionLookupReceipt(lookupRef.trim(), lookupCode.trim());
      setReceipt({ ...res.receipt, receiptCode: lookupCode.trim() });
      setEditName(res.receipt.legalName);
      setEditAddr(res.receipt.address);
      setMessage("Private receipt verified and loaded.");
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleCorrect(e: React.FormEvent) {
    e.preventDefault();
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

  async function handleAppeal(e: React.FormEvent) {
    e.preventDefault();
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
      setMessage(`Appeal submitted for audited review (Ref: ${res.reviewId}).`);
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {!receipt&&<form onSubmit={handleLookup} className="cp-pet-card">
        <h3 className="flex items-center gap-2 text-base font-extrabold text-ink">
          <FileCheck2 size={18} aria-hidden /> Reopen private signer receipt
        </h3>
        <p className="text-xs text-ink-500">
          Reopen your receipt on any device using your Signer Reference and secret Receipt Code to check status,
          correct details, re-consent, appeal, or withdraw.
        </p>
        <div className="cp-pet-field-grid cp-pet-field-grid--2">
          <label className="cp-pet-label" htmlFor="rcpt-ref">
            Signer reference
            <input
              id="rcpt-ref"
              placeholder="e.g. CLR-A1B2C3D4"
              value={lookupRef}
              onChange={(e) => setLookupRef(e.target.value)}
            />
          </label>
          <label className="cp-pet-label" htmlFor="rcpt-code">
            Private receipt code
            <input
              id="rcpt-code"
              placeholder="12-character code"
              value={lookupCode}
              onChange={(e) => setLookupCode(e.target.value)}
            />
          </label>
        </div>
        <button type="submit" className="cp-pet-btn cp-pet-btn--ink" disabled={busy || !lookupRef.trim() || !lookupCode.trim()}>
          {busy ? "Checking…" : "Load private receipt"}
        </button>
      </form>}

      {message && (
        <div className="cp-pet-alert cp-pet-alert--ok" role="status">
          {message}
        </div>
      )}
      {error && (
        <div className="cp-pet-alert cp-pet-alert--error" role="alert">
          {error}
        </div>
      )}

      {receipt && (
        <section className="cp-pet-card" aria-label="Your durable private receipt">
          <div className="cp-pet-pills">
            <span className="cp-pet-pill cp-pet-pill--gold">
              <CheckCircle2 size={14} aria-hidden /> State: {receipt.signatureState.replace(/_/g, " ")}
            </span>
            <span className="cp-pet-pill">Private receipt</span>
            {receipt.receiptCode && (
              <span className="cp-pet-pill">
                Save secret code: <span className="cp-pet-code">{receipt.receiptCode}</span>
              </span>
            )}
          </div>

          <h4 className="text-base font-extrabold text-ink">{receipt.petitionTitle}</h4><strong className="cp-pet-receipt-ref">{receipt.signerRef}</strong><p className="cp-pet-mode">Keep the secret receipt code private. It is required to reopen or change a signature.</p><div className="filter-bar cp-pet-segments" role="tablist" aria-label="Receipt views"><button role="tab" aria-selected={tab==="details"} onClick={()=>setTab("details")}>Details</button><button role="tab" aria-selected={tab==="history"} onClick={()=>setTab("history")}>History</button></div>
          {tab==="details"&&<>

          <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
            <div>
              <strong>Legal name:</strong> {receipt.legalName}
            </div>
            <div>
              <strong>Phone:</strong> {receipt.phoneMasked} ({receipt.phoneStatus.replace(/_/g, " ")})
            </div>
            <div className="sm:col-span-2">
              <strong>Structured address:</strong> {receipt.formattedAddress}
            </div>
            <div>
              <strong>Residency tier:</strong> {receipt.residencyStatus.replace(/_/g, " ")}
            </div>
            <div>
              <strong>Identity tier:</strong> {receipt.identityStatus.replace(/_/g, " ")}
            </div>
            <div>
              <strong>Petition version:</strong> v{receipt.versionNumber} (
              <span className="cp-pet-code">{receipt.versionHash.slice(0, 12)}</span>)
            </div>
            <div>
              <strong>Signed at:</strong> {receipt.signedAt}
            </div>
            <div className="sm:col-span-2">
              <strong>Intended recipient snapshot:</strong> {receipt.recipientSnapshot}
            </div>
          </div>

          {receipt.duplicateReason && (
            <div className="cp-pet-banner cp-pet-banner--warn">
              <strong>Review notice:</strong> {receipt.duplicateReason}
            </div>
          )}

          {receipt.postSubmissionNote && (
            <div className="cp-pet-banner cp-pet-banner--warn">
              <strong>Post-submission notice:</strong> {receipt.postSubmissionNote}
            </div>
          )}

          {receipt.signatureState === "superseded_reconsent_required" && (
            <div className="cp-pet-banner cp-pet-banner--warn">
              <div>
                <strong>Renewed consent needed:</strong> The petition wording or receiving authority changed after you
                signed. Review the updated petition and confirm renewed consent if you still support it.
              </div>
              {renewal&&<div><strong>{renewal.title}</strong><p>{renewal.summary}</p><p>{renewal.requestedAction}</p><p>{renewal.authorityName} {renewal.authorityOffice}</p><p>{renewal.dataDisclosureNotice}</p><label><input type="checkbox" checked={renewAssent} onChange={e=>setRenewAssent(e.target.checked)}/> I support this exact updated petition.</label><label><input type="checkbox" checked={renewDisclosure} onChange={e=>setRenewDisclosure(e.target.checked)}/> I consent to the stated disclosure.</label></div>}
              <button type="button" className="cp-pet-btn cp-pet-btn--gold" disabled={busy|| (!!renewal&&(!renewAssent||!renewDisclosure))} onClick={()=>void handleReconsent()}>
                <RefreshCw size={15} aria-hidden /> {renewal?"Confirm renewed consent":"Read updated petition"}
              </button>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            {receipt.signatureState !== "withdrawn" && (
              <>
                <button
                  type="button"
                  className="cp-pet-btn cp-pet-btn--muted"
                  onClick={() => {
                    setEditName(receipt.legalName);
                    setEditAddr(receipt.address);
                    setEditing((v) => !v);
                  }}
                >
                  {editing ? "Cancel edit" : receipt.canEditOrWithdrawDirectly ? "Correct my details" : "File post-submission correction"}
                </button>
                <button
                  type="button"
                  className="cp-pet-btn cp-pet-btn--muted"
                  disabled={busy}
                  onClick={()=>setConfirmWithdraw(true)}
                >
                  {receipt.canEditOrWithdrawDirectly ? "Withdraw signature" : "Record withdrawal addendum"}
                </button>
              </>
            )}
          </div>

          {editing && (
            <form onSubmit={handleCorrect} className="space-y-3 rounded-2xl bg-[rgb(var(--surface-muted))] p-4">
              <label className="cp-pet-label" htmlFor="edit-legal-name">
                Corrected legal name
                <input
                  id="edit-legal-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </label>
              <UgandaAddressFields value={editAddr} onChange={setEditAddr} idPrefix="edit-addr" />
              <label className="cp-pet-label" htmlFor="edit-reason">
                Reason for correction
                <input
                  id="edit-reason"
                  placeholder="e.g. Fixed spelling of village name"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <button type="submit" className="cp-pet-btn cp-pet-btn--gold" disabled={busy}>
                Save correction
              </button>
            </form>
          )}

          {(receipt.signatureState === "pending_review" || receipt.signatureState === "ineligible") && (
            <form onSubmit={handleAppeal} className="space-y-2 rounded-2xl bg-[rgb(var(--surface-muted))] p-4">
              <label className="cp-pet-label" htmlFor="appeal-reason">
                Request review / appeal
                <input
                  id="appeal-reason"
                  placeholder="Explain your residency or shared-phone household context"
                  value={appealReason}
                  onChange={(e) => setAppealReason(e.target.value)}
                />
              </label>
              <button type="submit" className="cp-pet-btn cp-pet-btn--ink" disabled={busy || appealReason.trim().length < 5}>
                Submit appeal
              </button>
            </form>
          )}

          </>}
          {tab==="history"&&receipt.amendments.length===0&&<p>No corrections or withdrawals recorded yet.</p>}
          {tab==="history"&&receipt.amendments.length > 0 && (
            <div className="space-y-1 pt-2">
              <p className="text-xs font-bold text-ink">Receipt history &amp; addenda</p>
              <div className="cp-pet-timeline">
                {receipt.amendments.map((a) => (
                  <div key={a.id} className="cp-pet-timeline-item">
                    <strong>
                      {a.kind.toUpperCase()} {a.postSubmission ? "(Post-submission addendum)" : "(Pre-submission)"}
                    </strong>
                    {a.reason && <span>{a.reason}</span>}
                    <time>{a.createdAt}</time>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
      {confirmWithdraw&&<PetitionSheet title="Withdraw signature?" close={()=>setConfirmWithdraw(false)}><p>{receipt?.canEditOrWithdrawDirectly?"Your signature will be withdrawn and the eligible count recomputed.":"A dated withdrawal addendum will be recorded; previously delivered copies cannot be erased."}</p><div className="cp-pet-action-row"><button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={()=>setConfirmWithdraw(false)}>Keep</button><button type="button" className="cp-pet-btn cp-pet-danger" disabled={busy} onClick={()=>{setConfirmWithdraw(false);void handleWithdraw()}}>Withdraw</button></div></PetitionSheet>}
      {receipt&&<button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={()=>{setReceipt(null);setLookupCode("");setLookupRef("");setEditing(false)}}>Open another private receipt</button>}
    </div>
  );
}
