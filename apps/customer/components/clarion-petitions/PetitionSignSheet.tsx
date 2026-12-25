"use client";

import {
  friendlyErrorMessage,
  matchesGeographicEligibility,
  SIGNER_RELATIONSHIP_LABELS,
  type PublicPetitionView,
  type SignerReceiptView,
  type SignerRelationship,
  type StructuredUgandaAddress,
} from "@peebee/shared";
import { CheckCircle2, Eye, Info, PenLine, Phone, RotateCcw, ShieldCheck, UserRound, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { UgandaAddressFields } from "./UgandaAddressFields";
import { CcChoices, CcTextField, CcToggle } from "../clarion/circles/controls";
import { PetitionCodeInput, PetitionDock, PetitionSheet, PetitionSteps } from "./PetitionUi";

interface Props {
  petition: PublicPetitionView;
  isSignedIn: boolean;
  onSigned: (receipt: SignerReceiptView) => void;
  /** Leaves the flow from its first step. */
  onBack?: () => void;
}

function getStableIdempotencyKey(petitionId: string, versionId: string): string {
  const storageKey = `clarion.petition.idem.${petitionId}.${versionId}`;
  try {
    const existing = sessionStorage.getItem(storageKey);
    if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
    const created = crypto.randomUUID();
    sessionStorage.setItem(storageKey, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

export function PetitionSignSheet({ petition, isSignedIn, onSigned, onBack }: Props) {
  const [shared,setShared]=useState(false);
  const [step,setStep]=useState(1);
  const [legalName, setLegalName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState<StructuredUgandaAddress>({
    districtCode: "UG-WKS",
    districtName: "Wakiso",
    municipalityCode: "UG-WKS-ENT-DIVB",
    municipalityName: "Entebbe Division B",
    ward: "Nakiwogo",
    village: "",
    landmark: "",
    streetAddress: "",
  });
  const [saveToProfile, setSaveToProfile] = useState(false);
  const [loadedProfile, setLoadedProfile] = useState(false);
  const [signerRelationship, setSignerRelationship] = useState<SignerRelationship>("resident");

  // Phone verification state (or Assisted Verification for shared phones)
  const [assistedVerification, setAssistedVerification] = useState(false);
  const [assistedNote, setAssistedNote] = useState("");
  const [otpChallenge, setOtpChallenge] = useState<string | null>(null);
  const [otpInput, setOtpInput] = useState("");
  const [phoneProofToken, setPhoneProofToken] = useState<string | null>(null);
  const [otpBusy, setOtpBusy] = useState(false);

  // Explicit assent & disclosure consent
  const [consentAssent, setConsentAssent] = useState(false);
  const [consentDisclosure, setConsentDisclosure] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if(!isSignedIn||petition.environment==="practice") return;
    let active = true;
    void api
      .clarionUserAddressGet()
      .then(({ address: saved }) => {
        if (!active || !saved) return;
        setLegalName(saved.legalName);
        setAddress({
          districtCode: saved.districtCode,
          districtName: saved.districtName,
          municipalityCode: saved.municipalityCode ?? "",
          municipalityName: saved.municipalityName ?? "",
          ward: saved.ward ?? "",
          village: saved.village ?? "",
          landmark: saved.landmark ?? "",
          streetAddress: saved.streetAddress ?? "",
        });
        setLoadedProfile(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isSignedIn,petition.environment]);

  const geoCheck =
    petition.eligibilityMode === "area_restricted"
      ? matchesGeographicEligibility(petition.eligibilityAreaCode, address)
      : { eligible: true, reason: "Open to eligible Uganda residents." };

  async function requestCode() {
    if (!phone.trim()) {
      setError("Enter your phone number first.");
      return;
    }
    setOtpBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.clarionPetitionRequestPhoneCode(petition.slug, phone.trim());
      setOtpChallenge(res.challenge);
      setStep(2);
      // Practice has no SMS: the simulated code fills the boxes.
      setOtpInput(res.practiceCode ?? "");
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setOtpBusy(false);
    }
  }

  async function verifyCode() {
    if (!otpChallenge || !/^\d{6}$/.test(otpInput.trim())) {
      setError("Enter the 6-digit verification code.");
      return;
    }
    setOtpBusy(true);
    setError(null);
    try {
      const res = await api.clarionPetitionVerifyPhoneCode(petition.slug, otpChallenge, otpInput.trim());
      setPhoneProofToken(res.proof);
      setStep(3);

    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setOtpBusy(false);
    }
  }

  async function submitSignature() {
    if(step!==4 || !canSign)return;
    setError(null);
    setStatusMsg(null);

    if (!consentAssent || !consentDisclosure) {
      setError("Turn on both confirmations to sign.");
      return;
    }
    if (!geoCheck.eligible) {
      setError(geoCheck.reason);
      return;
    }
    if (!assistedVerification && !phoneProofToken) {
      setError("Verify control of your phone number with a code, or select Assisted Verification for a shared phone.");
      return;
    }

    setBusy(true);
    try {
      const idempotencyKey = getStableIdempotencyKey(petition.id, petition.currentVersionId);
      const res = await api.clarionPetitionSign(petition.slug, {
        idempotencyKey,
        versionId:petition.currentVersionId,
        versionHash:petition.currentVersionHash,
        legalName: legalName.trim(),
        address,
        phone: phone.trim(),
        phoneProofToken,
        assistedVerification,
        assistedNote: assistedVerification ? assistedNote.trim() || "Shared phone / OTP unavailable" : null,
        consentAssent,
        consentDisclosure,
        saveToProfile: isSignedIn && saveToProfile,
        signerRelationship,
      });
      // Clear idempotency key after confirmed receipt so a future distinct test/signer starts fresh
      try {
        sessionStorage.removeItem(`clarion.petition.idem.${petition.id}.${petition.currentVersionId}`);
      } catch {
        /* ignore */
      }
      onSigned(res.receipt);
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const canSign = petition.status === "collecting" || petition.status === "target_reached";
  const ready1=canSign&&!otpBusy&&!!legalName.trim()&&!!phone.trim();

  return <section className="cp-pet-wrap cp-pet-wizard cc" aria-label="Sign this petition">
    <PetitionSteps kind="Sign petition" step={step} total={4}/>
    <h2 className="cp-pet-step-title">{["Your name & phone",assistedVerification?"Shared phone":"Enter the code","Where you live","Confirm"][step-1]}</h2>
    {!canSign&&<p className="cp-pet-alert cp-pet-alert--error" role="alert">This petition is closed.</p>}
    {step===1&&<>
      {loadedProfile&&<div className="cc-card"><CcToggle icon={UserRound} label="Use my Peebee profile" checked={!!legalName} onChange={on=>{if(!on){setLegalName("");setLoadedProfile(false)}}}/></div>}
      <label className="cc-fieldwrap" htmlFor="sign-legal-name"><span className="cc-label">Full legal name</span><span className="cc-field"><UserRound size={20} aria-hidden/><input className="cc-input-bare" id="sign-legal-name" value={legalName} onChange={e=>setLegalName(e.target.value)} required placeholder="Full legal name" autoComplete="name"/></span></label>
      <label className="cc-fieldwrap" htmlFor="sign-phone"><span className="cc-label">Phone</span><span className="cc-field"><Phone size={20} aria-hidden/><input className="cc-input-bare" id="sign-phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} disabled={Boolean(phoneProofToken)} onChange={e=>{setPhone(e.target.value);setPhoneProofToken(null);setOtpChallenge(null);setOtpInput("")}} required placeholder="+256 7XX XXX XXX"/></span></label>
      <button type="button" className="cp-pet-link" disabled={!ready1} onClick={()=>{setAssistedVerification(true);setStep(2)}}><Users size={18} aria-hidden/> Shared phone?</button>
      <PetitionDock back={onBack} icon={Phone} action={()=>{setAssistedVerification(false);if(phoneProofToken)setStep(3);else void requestCode()}} disabled={!ready1} busy={otpBusy} label={phoneProofToken?"Next":"Send 6-digit code"}/>
    </>}
    {step===2&&<>
      {assistedVerification?<>
        <CcTextField label="Note for reviewer (optional)" value={assistedNote} onChange={setAssistedNote} multiline/>
        <button type="button" className="cp-pet-link" onClick={()=>{setAssistedVerification(false);setStep(1)}}><Phone size={18} aria-hidden/> Use a phone code</button>
        <PetitionDock back={()=>setStep(1)} action={()=>setStep(3)} label="Next"/>
      </>:<>
        <p className="cp-pet-sub">{phone}</p>
        <PetitionCodeInput id="sign-otp-code" value={otpInput} onChange={setOtpInput}/>
        <button type="button" className="cp-pet-link" disabled={otpBusy} onClick={()=>void requestCode()}><RotateCcw size={18} aria-hidden/> Resend code</button>
        <PetitionDock back={()=>setStep(1)} icon={ShieldCheck} action={()=>void verifyCode()} disabled={otpBusy||otpInput.trim().length!==6} busy={otpBusy} label="Confirm code"/>
      </>}
    </>}
    {step===3&&<>
      {phoneProofToken&&<span className="cp-pet-pill cp-pet-pill--gold"><CheckCircle2 size={15} aria-hidden/>Phone confirmed</span>}
      <p className="cp-pet-sub">Self-declared Ugandan address — phone verification confirms phone control, not legal residence or identity.</p>
      <CcChoices
        label="Your connection to this area"
        value={signerRelationship}
        columns={2}
        onChange={(v) => setSignerRelationship(v as SignerRelationship)}
        options={(Object.keys(SIGNER_RELATIONSHIP_LABELS) as SignerRelationship[]).map((k) => ({
          value: k,
          label: SIGNER_RELATIONSHIP_LABELS[k],
          icon: Users,
        }))}
      />
      <UgandaAddressFields value={address} onChange={setAddress} disabled={!canSign||busy} idPrefix="sign-addr"/>
      {!geoCheck.eligible&&<p className="cp-pet-alert cp-pet-alert--error" role="alert">{geoCheck.reason}</p>}
      {isSignedIn&&petition.environment==="live"&&<div className="cc-card"><CcToggle label="Save to my profile" checked={saveToProfile} onChange={setSaveToProfile}/></div>}
      <PetitionDock back={()=>setStep(2)} action={()=>setStep(4)} disabled={!geoCheck.eligible} label="Next"/>
    </>}
    {step===4&&<>
      <div className="cc-card cp-pet-confirm-head">
        <strong>{petition.title}</strong>
        <small>Version {petition.currentVersionNumber} · Hash {petition.currentVersionHash.slice(0, 10)}</small>
        <small>Receiver: {petition.authorityName ?? "Unresolved"} ({petition.authorityStatus})</small>
        <small>Requested action: {petition.requestedAction.slice(0, 140)}{petition.requestedAction.length > 140 ? "…" : ""}</small>
        <small>Digital assent recorded by Peebee ({petition.legalFormatProfile.acceptsDigitalAssent ? "digital assent confirmed" : "digital assent NOT yet formally confirmed by authority"}).</small>
      </div>
      <div className="cc-card cp-pet-rows">
        <CcToggle icon={PenLine} label="Explicit digital assent: I support this petition" checked={consentAssent} disabled={!canSign||busy} onChange={setConsentAssent}/>
        <CcToggle icon={Eye} label="Explicit disclosure consent: share my name and area with the receiver" checked={consentDisclosure} disabled={!canSign||busy} onChange={setConsentDisclosure}/>
        <button type="button" className="cc-row-btn" onClick={()=>setShared(true)}><span className="cc-ico sm grey" aria-hidden><Info size={20}/></span><span className="cc-sp"><span className="cc-t">What is shared</span></span></button>
      </div>
      <PetitionDock back={()=>setStep(3)} icon={PenLine} action={()=>void submitSignature()} disabled={!canSign||busy||!geoCheck.eligible||!consentAssent||!consentDisclosure} busy={busy} label="Sign petition"/>
      {shared&&<PetitionSheet title="What is shared" close={()=>setShared(false)}><div className="cc-card cp-pet-detail-list"><strong>Receiver</strong><p>{petition.authorityName??"Not confirmed yet"}{petition.authorityOffice?" · "+petition.authorityOffice:""}</p><strong>Shared</strong><p>{petition.requiredFields.join(", ")}</p><strong>Privacy</strong><p>{petition.dataDisclosureNotice}</p><p>{petition.legalFormatProfile.disclaimer}</p></div><PetitionDock action={()=>setShared(false)} label="Done"/></PetitionSheet>}
    </>}
    {statusMsg&&<p className="cp-pet-alert cp-pet-alert--ok" role="status">{statusMsg}</p>}
    {error&&<p className="cp-pet-alert cp-pet-alert--error" role="alert">{error}</p>}
  </section>;
}
