"use client";

import {
  friendlyErrorMessage,
  matchesGeographicEligibility,
  type PublicPetitionView,
  type SignerReceiptView,
  type StructuredUgandaAddress,
} from "@peebee/shared";
import { CheckCircle2, Phone, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { UgandaAddressFields } from "./UgandaAddressFields";
import { PetitionDock, PetitionSteps } from "./PetitionUi";

interface Props {
  petition: PublicPetitionView;
  isSignedIn: boolean;
  onSigned: (receipt: SignerReceiptView) => void;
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

export function PetitionSignSheet({ petition, isSignedIn, onSigned }: Props) {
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

  // Phone verification state (or Assisted Verification for shared phones)
  const [assistedVerification, setAssistedVerification] = useState(false);
  const [assistedNote, setAssistedNote] = useState("");
  const [otpChallenge, setOtpChallenge] = useState<string | null>(null);
  const [practiceCodeHint, setPracticeCodeHint] = useState<string | null>(null);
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
      setPracticeCodeHint(res.practiceCode ?? null);
      setStatusMsg(
        res.practiceCode
          ? `Practice mode simulated code: ${res.practiceCode} (no real SMS sent).`
          : "Verification code sent to your phone. Enter the 6-digit code below.",
      );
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
      setStatusMsg("Phone control confirmed (this verifies control of the phone number, not government ID or residency).");
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setOtpBusy(false);
    }
  }

  async function submitSignature(e: React.FormEvent) {
    e.preventDefault();
    if(step!==4 || !canSign)return;
    setError(null);
    setStatusMsg(null);

    if (!consentAssent || !consentDisclosure) {
      setError("You must tick both explicit assent and data-disclosure consent boxes before signing.");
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

  return <form onSubmit={submitSignature} className="cp-pet-wrap cp-pet-wizard" aria-label="Sign this petition">
    <PetitionSteps kind="Sign petition" step={step} total={4}/>
    <h3>{["Your name & phone","Enter the code","Where you live","Confirm"][step-1]}</h3>
    {!canSign&&<p className="cp-pet-alert cp-pet-alert--error">This petition is not accepting signatures.</p>}
    {step===1&&<>
      <div className="cp-pet-mode"><ShieldCheck size={17}/> No payment · Version {petition.currentVersionNumber}{loadedProfile&&" · Profile details loaded"}</div>
      <label className="cp-pet-label" htmlFor="sign-legal-name">Full legal name *<input id="sign-legal-name" value={legalName} onChange={e=>setLegalName(e.target.value)} required placeholder={petition.environment==="practice"?"Synthetic Resident":"Full legal name"}/></label>
      <label className="cp-pet-label" htmlFor="sign-phone">Phone number (Uganda) *<input id="sign-phone" type="tel" value={phone} disabled={Boolean(phoneProofToken)} onChange={e=>{setPhone(e.target.value);setPhoneProofToken(null);setOtpChallenge(null);setOtpInput("")}} required placeholder="+256 700 123456"/><small>Used to confirm phone control, never displayed publicly.</small></label>
      <button type="button" className="cp-pet-btn cp-pet-btn--muted" disabled={!canSign||otpBusy||!legalName.trim()||!phone.trim()} onClick={()=>{setAssistedVerification(true);setStep(2)}}>Shared phone / Assisted verification</button>
      <PetitionDock action={()=>{setAssistedVerification(false);if(phoneProofToken)setStep(3);else void requestCode()}} disabled={!canSign||otpBusy||!legalName.trim()||!phone.trim()} label={otpBusy?"Sending…":phoneProofToken?"Next":"Send 6-digit code"}><Phone size={19}/></PetitionDock>
    </>}
    {step===2&&<>
      <p>Verification is for phone control, not government ID or residency.</p>
      {assistedVerification?<><div className="cp-pet-card"><strong>Assisted verification</strong><p>Shared phone or inaccessible OTP requests stay pending review until independently reviewed.</p><label className="cp-pet-label">Note for reviewer (optional)<input value={assistedNote} onChange={e=>setAssistedNote(e.target.value)}/></label></div><button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={()=>{setAssistedVerification(false);setStep(1)}}>Use phone code instead</button><PetitionDock back={()=>setStep(1)} action={()=>setStep(3)} label="Next"/></>:<>
      <label className="cp-pet-label" htmlFor="sign-otp-code">6-digit verification code<input className="cp-pet-otp" id="sign-otp-code" autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={otpInput} onChange={e=>setOtpInput(e.target.value.replace(/[^0-9]/g,""))} placeholder="••••••"/></label>
      {practiceCodeHint&&<span>Practice code: <strong className="cp-pet-code">{practiceCodeHint}</strong></span>}
      <button type="button" className="cp-pet-btn cp-pet-btn--muted" disabled={otpBusy} onClick={()=>void requestCode()}>Resend 6-digit code</button>
      <PetitionDock back={()=>setStep(1)} action={()=>void verifyCode()} disabled={otpBusy||otpInput.trim().length!==6} label="Confirm code"/>
      </>}
    </>}
    {step===3&&<>
      {phoneProofToken&&<span className="cp-pet-pill cp-pet-pill--gold"><CheckCircle2 size={15}/>Phone confirmed</span>}
      <UgandaAddressFields value={address} onChange={setAddress} disabled={!canSign||busy} idPrefix="sign-addr"/>
      {!geoCheck.eligible&&<p className="cp-pet-alert cp-pet-alert--error" role="alert">{geoCheck.reason}</p>}
      {isSignedIn&&petition.environment==="live"&&<label className="cp-pet-check"><input type="checkbox" checked={saveToProfile} onChange={e=>setSaveToProfile(e.target.checked)}/> Save structured address to my Peebee profile (private, optional).</label>}
      <PetitionDock back={()=>setStep(2)} action={()=>setStep(4)} disabled={!geoCheck.eligible} label="Next"/>
    </>}
    {step===4&&<>
      <div className="cp-pet-card"><strong>{petition.title}</strong><small>Version {petition.currentVersionNumber}</small></div>
      <label className="cp-pet-check"><input type="checkbox" checked={consentAssent} disabled={!canSign||busy} onChange={e=>setConsentAssent(e.target.checked)}/><span><strong>Explicit digital assent:</strong> I have read version {petition.currentVersionNumber} and support this request. Digital assent is not a forged handwritten signature.</span></label>
      <label className="cp-pet-check"><input type="checkbox" checked={consentDisclosure} disabled={!canSign||busy} onChange={e=>setConsentDisclosure(e.target.checked)}/><span><strong>Explicit disclosure consent:</strong> I consent to attach my legal name, structured local address and assent record to the restricted register solely for this petition&apos;s stated recipient and purpose.</span></label>
      <details className="cp-pet-card"><summary>What is shared</summary><p>Restricted register: {petition.requiredFields.join(", ")} and digital assent timestamp.</p><p>Recipient: {petition.authorityName??"Unresolved"} {petition.authorityOffice??""} ({petition.authorityStatus})</p><p>{petition.dataDisclosureNotice}</p><p>{petition.legalFormatProfile.disclaimer}</p></details>
      <div className="cp-pet-dock"><button type="button" className="cp-pet-dock-back" aria-label="Back" onClick={()=>setStep(3)}>‹</button><button type="submit" className="cp-pet-dock-primary" disabled={!canSign||busy||!geoCheck.eligible||!consentAssent||!consentDisclosure}>{busy?"Recording signature…":"Record my signature & get private receipt"}</button></div>
    </>}
    {statusMsg&&<p className="cp-pet-alert cp-pet-alert--ok" role="status">{statusMsg}</p>}
    {error&&<p className="cp-pet-alert cp-pet-alert--error" role="alert">{error}</p>}
  </form>;
}
