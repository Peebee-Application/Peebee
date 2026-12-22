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
      setStatusMsg("Phone control confirmed (this verifies control of the phone number, not government ID or residency).");
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setOtpBusy(false);
    }
  }

  async function submitSignature(e: React.FormEvent) {
    e.preventDefault();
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

  return (
    <form onSubmit={submitSignature} className="cp-pet-card" aria-label="Sign this petition">
      <div className="cp-pet-pills">
        <span className="cp-pet-pill cp-pet-pill--gold">
          <ShieldCheck size={14} aria-hidden /> No payment · No app install required
        </span>
        <span className="cp-pet-pill">Version v{petition.currentVersionNumber}</span>
        {loadedProfile && <span className="cp-pet-pill">Filled from your Peebee profile</span>}
      </div>

      <h3 className="text-lg font-extrabold text-ink">Sign with your legal name &amp; local address</h3>

      {!canSign && (
        <div className="cp-pet-alert cp-pet-alert--error">
          This petition is currently <strong>{petition.statusLabel}</strong> and is not accepting new signatures.
        </div>
      )}

      <div className="cp-pet-field-grid cp-pet-field-grid--2">
        <label className="cp-pet-label" htmlFor="sign-legal-name">
          Full legal name *
          <input
            id="sign-legal-name"
            required
            disabled={!canSign || busy}
            placeholder={petition.environment==="practice"?"Synthetic Resident":"e.g. Sarah Namukasa"}
            value={legalName}
            onChange={(e) => setLegalName(e.target.value)}
          />
        </label>

        <label className="cp-pet-label" htmlFor="sign-phone">
          Phone number (Uganda) *
          <input
            id="sign-phone"
            required
            type="tel"
            disabled={!canSign || busy || Boolean(phoneProofToken)}
            placeholder={petition.environment==="practice"?"+256700910098":"+256700123456"}
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setPhoneProofToken(null);
            }}
          />
          <small>Used to confirm phone control — never displayed publicly.</small>
        </label>
      </div>

      <UgandaAddressFields value={address} onChange={setAddress} disabled={!canSign || busy} idPrefix="sign-addr" />

      {!geoCheck.eligible && (
        <div className="cp-pet-alert cp-pet-alert--error" role="alert">
          <strong>Outside eligible area:</strong> {geoCheck.reason}
        </div>
      )}

      {isSignedIn && petition.environment==="live" && (
        <label className="cp-pet-check">
          <input
            type="checkbox"
            checked={saveToProfile}
            onChange={(e) => setSaveToProfile(e.target.checked)}
          />
          <span>Save this structured address to my Peebee profile for future petitions (optional; kept private).</span>
        </label>
      )}

      {/* Phone control verification or Assisted Verification */}
      <div className="cp-pet-banner">
        <div className="space-y-2 w-full">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="flex items-center gap-1.5 text-sm">
              <Phone size={15} aria-hidden /> Step 1: Verify phone control
            </strong>
            {phoneProofToken && (
              <span className="cp-pet-pill cp-pet-pill--gold">
                <CheckCircle2 size={14} aria-hidden /> Phone confirmed
              </span>
            )}
          </div>

          {!phoneProofToken && !assistedVerification && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="cp-pet-btn cp-pet-btn--ink"
                disabled={!canSign || otpBusy || !phone.trim()}
                onClick={() => void requestCode()}
              >
                {otpBusy ? "Sending…" : otpChallenge ? "Resend 6-digit code" : "Send 6-digit code"}
              </button>
              <button
                type="button"
                className="cp-pet-btn cp-pet-btn--muted"
                disabled={!canSign || otpBusy}
                onClick={() => setAssistedVerification(true)}
              >
                Shared phone / Assisted verification
              </button>
            </div>
          )}

          {otpChallenge && !phoneProofToken && !assistedVerification && (
            <div className="flex flex-wrap items-end gap-2 pt-1">
              <label className="cp-pet-label" htmlFor="sign-otp-code">
                6-digit verification code
                <input
                  id="sign-otp-code"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="123456"
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="cp-pet-btn cp-pet-btn--gold"
                disabled={otpBusy || otpInput.trim().length !== 6}
                onClick={() => void verifyCode()}
              >
                Confirm code
              </button>
              {practiceCodeHint && (
                <span className="text-xs text-ink-500">
                  Practice code: <strong className="cp-pet-code">{practiceCodeHint}</strong>
                </span>
              )}
            </div>
          )}

          {assistedVerification && !phoneProofToken && (
            <div className="space-y-2 pt-1">
              <p className="text-xs text-ink-500">
                Shared phones or inaccessible OTPs are routed to <strong>Assisted Review</strong> rather than rejected.
                Pending signatures do not inflate the eligible count until reviewed.
              </p>
              <label className="cp-pet-label" htmlFor="sign-assisted-note">
                Note for reviewer (optional)
                <input
                  id="sign-assisted-note"
                  placeholder="e.g. Sharing family phone with spouse in Nakiwogo"
                  value={assistedNote}
                  onChange={(e) => setAssistedNote(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="cp-pet-btn cp-pet-btn--muted"
                onClick={() => setAssistedVerification(false)}
              >
                Use 6-digit phone code instead
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Explicit Disclosure & Consent */}
      <div className="cp-pet-banner cp-pet-banner--warn">
        <div className="space-y-1 text-xs">
          <p>
            <strong>What will be attached to the restricted register:</strong> {petition.requiredFields.join(", ")} +
            recorded digital assent timestamp (v{petition.currentVersionNumber}).
          </p>
          <p>
            <strong>Intended recipient:</strong>{" "}
            {petition.authorityName
              ? `${petition.authorityName}${petition.authorityOffice ? ` — ${petition.authorityOffice}` : ""}`
              : "Unresolved (no data transferred until confirmed)"}{" "}
            <em>({petition.authorityStatus})</em>
          </p>
          <p>{petition.dataDisclosureNotice}</p>
          <p>{petition.legalFormatProfile.disclaimer}</p>
        </div>
      </div>

      <label className="cp-pet-check">
        <input
          type="checkbox"
          checked={consentAssent}
          disabled={!canSign || busy}
          onChange={(e) => setConsentAssent(e.target.checked)}
        />
        <span>
          <strong>Explicit digital assent:</strong> I have read version v{petition.currentVersionNumber} of &ldquo;
          {petition.title}&rdquo; and confirm my support for the requested action. I understand this records digital
          assent and is not a forged handwritten signature.
        </span>
      </label>

      <label className="cp-pet-check">
        <input
          type="checkbox"
          checked={consentDisclosure}
          disabled={!canSign || busy}
          onChange={(e) => setConsentDisclosure(e.target.checked)}
        />
        <span>
          <strong>Explicit disclosure consent:</strong> I consent to attach my legal name, structured local address, and
          assent record to the restricted signer register solely for this petition&apos;s stated recipient and purpose.
        </span>
      </label>

      {statusMsg && (
        <div className="cp-pet-alert cp-pet-alert--ok" role="status">
          {statusMsg}
        </div>
      )}
      {error && (
        <div className="cp-pet-alert cp-pet-alert--error" role="alert">
          {error}
        </div>
      )}

      <button
        type="submit"
        className="cp-pet-btn cp-pet-btn--gold w-full"
        disabled={!canSign || busy || !geoCheck.eligible || !consentAssent || !consentDisclosure}
      >
        {busy ? "Recording signature…" : "Record my signature & get private receipt"}
      </button>
    </form>
  );
}
