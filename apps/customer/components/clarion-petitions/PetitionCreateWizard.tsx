"use client";

import {
  friendlyErrorMessage,
  PETITION_CATEGORIES,
  UGANDA_ELIGIBILITY_AREAS,
  type AuthorityDirectoryEntry,
  type EligibilityMode,
  type PetitionEnvironment,
  type PublicPetitionView,
} from "@peebee/shared";
import { Eye } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import type { DemoListing } from "../clarion/clarion-practice-data";
import { PetitionDock, PetitionSteps } from "./PetitionUi";
import { Lightbulb, GraduationCap, Droplets, Trees, Bus, Stethoscope, Store, Minus, Plus } from "lucide-react";

interface Props {
  environment: PetitionEnvironment;
  onCreated: (petition: PublicPetitionView) => void;
  onCancel?: () => void;
  localPractice?: { template: DemoListing; onPublish: (listing: DemoListing) => void };
}

export function PetitionCreateWizard({ environment, onCreated, onCancel, localPractice }: Props) {
  const [step, setStep] = useState(0);
  const [authorities, setAuthorities] = useState<AuthorityDirectoryEntry[]>([]);
  const [liveAllowed, setLiveAllowed] = useState(false);
  const [publishAllowed, setPublishAllowed] = useState(environment === "practice");
  const draftOnly = environment === "live" && !publishAllowed;

  const [category, setCategory] = useState<string>(localPractice?.template.tag ?? PETITION_CATEGORIES[0]);
  const [title, setTitle] = useState(localPractice?.template.title ?? "");
  const [summary, setSummary] = useState(localPractice?.template.summary ?? "");
  const [requestedAction, setRequestedAction] = useState(localPractice?.template.requestedAction ?? (localPractice ? localPractice.template.summary : ""));

  const [authorityId, setAuthorityId] = useState("");
  const [authorityName, setAuthorityName] = useState("");
  const [authorityOffice, setAuthorityOffice] = useState("");
  const [affectedAreaCode, setAffectedAreaCode] = useState("UG-WKS-ENT");
  const [affectedAreaLabel, setAffectedAreaLabel] = useState("Entebbe Municipality, Wakiso");

  const [eligibilityMode, setEligibilityMode] = useState<EligibilityMode>("area_restricted");
  const [eligibilityAreaCode, setEligibilityAreaCode] = useState("UG-WKS-ENT");
  const [eligibilityAreaLabel, setEligibilityAreaLabel] = useState("Entebbe Municipality, Wakiso");
  const [targetSignatures, setTargetSignatures] = useState(String(localPractice?.template.target ?? 50));
  const [deadlineAt, setDeadlineAt] = useState("");
  const [plannedSubmissionAt, setPlannedSubmissionAt] = useState("");

  const [backupOrganizerName, setBackupOrganizerName] = useState(localPractice ? "Fictional backup organizer" : "");
  const [backupOrganizerUserId, setBackupOrganizerUserId] = useState("");

  const [draftId, setDraftId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (localPractice) return;
    void api
      .clarionPetitionsPublicConfig()
      .then((cfg) => {
        setAuthorities(cfg.authoritiesDirectory.filter((a) => a.environment === environment));
        setLiveAllowed(cfg.liveEnabled && cfg.liveCreationEnabled);
        setPublishAllowed(environment === "practice" || cfg.livePublicationEnabled);
      })
      .catch(() => {});
  }, [environment, localPractice]);

  const selectedDirAuth = authorities.find((a) => a.id === authorityId) ?? null;

  async function saveDraft(publishAfter: boolean) {
    if (localPractice) {
      if (!publishAfter) { setNotice("Fictional draft saved within this Practice screen. Nothing was published or sent."); return; }
      localPractice.onPublish({...localPractice.template, tag: category, title: title.trim(), summary: summary.trim(), requestedAction: requestedAction.trim(), authority: authorityName.trim() || "Unresolved fictional authority", area: affectedAreaLabel, eligibility: eligibilityMode === "area_restricted" ? "Fictional residents of "+eligibilityAreaLabel : "Fictional Uganda residents", target: Number(targetSignatures) || undefined});
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const payload = {
        environment,
        category,
        title: title.trim(),
        summary: summary.trim(),
        requestedAction: requestedAction.trim(),
        authorityId: selectedDirAuth?.id ?? null,
        authorityName: selectedDirAuth ? selectedDirAuth.name : authorityName.trim() || null,
        authorityOffice: selectedDirAuth ? selectedDirAuth.office : authorityOffice.trim() || null,
        affectedAreaCode: affectedAreaCode || null,
        affectedAreaLabel: affectedAreaLabel.trim(),
        eligibilityMode,
        eligibilityAreaCode: eligibilityMode === "area_restricted" ? eligibilityAreaCode || null : null,
        eligibilityAreaLabel: eligibilityMode === "area_restricted" ? eligibilityAreaLabel.trim() || null : null,
        targetSignatures: targetSignatures.trim() ? Number(targetSignatures) : null,
        deadlineAt: deadlineAt.trim() || null,
        plannedSubmissionAt: plannedSubmissionAt.trim() || null,
        backupOrganizerName: draftOnly ? null : backupOrganizerName.trim() || null,
        backupOrganizerUserId: draftOnly ? null : backupOrganizerUserId.trim() || null,
      };

      const res = draftId
        ? await api.clarionPetitionUpdateDraft(draftId, payload)
        : await api.clarionPetitionCreate(payload);
      setDraftId(res.petition.id);

      if (publishAfter && !draftOnly) {
        const pub = await api.clarionPetitionPublish(res.petition.id);
        onCreated(pub.petition);
      } else {
        if (draftOnly) onCreated(res.petition);
        else setNotice("Draft saved. You can continue editing or publish when ready.");
      }
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (environment === "live" && !liveAllowed) {
    return (
      <section className="cp-pet-card">
        <span className="cp-pet-pill">Live collection disabled</span>
        <h3 className="text-lg font-extrabold text-ink">Live petitions are not enabled yet</h3>
        <p className="text-sm text-ink-500">
          Live petition creation and real signature collection stay off until receiving authority requirements
          (office, eligibility, accepted signature format, and acknowledgment procedure) and Uganda privacy review are
          completed in Admin. Use Practice mode to test the complete lifecycle with synthetic data.
        </p>
        {onCancel && (
          <button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={onCancel}>
            Back to petitions
          </button>
        )}
      </section>
    );
  }

  return (
    <section className="cp-pet-wrap" aria-label="Create a Clarion Petition">
      <div className="cp-pet-banner cp-pet-banner--warn">
        <span>
          <strong>{environment === "practice" ? "Practice Pilot Mode" : "Live Mode"}:</strong>{" "}
          {environment === "practice"
            ? "Use fictional details only. Practice petitions never contact real authorities or collect real resident data."
            : draftOnly ? "Private draft preparation only. Do not include personal signer data. Publication, signatures and invitations are unavailable until review." : "Material wording locks once published. Any future change requires renewed signer consent."}
        </span>
        {onCancel && (
          <button type="button" className="cp-pet-btn cp-pet-btn--muted" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>

      <PetitionSteps kind="New petition" step={step+1} total={5}/>
      <h2>{["What is it about?","What should change?","Who decides?","Signature goal","Preview"][step]}</h2>

      {notice && (
        <div className="cp-pet-alert cp-pet-alert--ok" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="cp-pet-alert cp-pet-alert--error" role="alert">
          {error}
        </div>
      )}

      {step === 0 && (
        <div className="cp-pet-card">

          <div className="cp-pet-choice-grid">{PETITION_CATEGORIES.map((c,i)=>{const Icon=[Lightbulb,GraduationCap,Droplets,Trees,Bus,Stethoscope,Store][i%7];return <button key={c} type="button" className="cp-pet-choice" data-active={category===c} onClick={()=>setCategory(c)}><span><Icon size={21}/></span>{c}</button>})}</div>
          <label className="cp-pet-label" htmlFor="cw-title">
            Petition title *
            <input
              id="cw-title"
              maxLength={160}
              placeholder="e.g. Repair streetlights along Nakiwogo Road"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
        </div>
      )}

      {step === 1 && (
        <div className="cp-pet-card">
          <label className="cp-pet-label" htmlFor="cw-summary">
            Background &amp; local impact *
            <textarea
              id="cw-summary"
              rows={3}
              maxLength={2000}
              placeholder="Explain why this matters to residents and what happens today."
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </label>
          <label className="cp-pet-label" htmlFor="cw-action">
            Concrete requested action / remedy *
            <textarea
              id="cw-action"
              rows={3}
              maxLength={2000}
              placeholder="State the exact decision, repair, or installation you are asking the authority to take."
              value={requestedAction}
              onChange={(e) => setRequestedAction(e.target.value)}
            />
            <small>This exact wording will be frozen on the version signers approve and printed on signature sheets.</small>
          </label>
        </div>
      )}

      {step === 2 && (
        <div className="cp-pet-card">
          <h3>Receiver &amp; area</h3>
          <p className="text-xs text-ink-500">
            Select from the directory or leave unresolved until the responsible office is confirmed. Clarion never claims
            an authority is verified until confirmed.
          </p>
          <label className="cp-pet-label" htmlFor="cw-auth-dir">
            Receiving authority (directory)
            <select
              id="cw-auth-dir"
              value={authorityId}
              onChange={(e) => {
                setAuthorityId(e.target.value);
                const found = authorities.find((a) => a.id === e.target.value);
                if (found) {
                  setAuthorityName(found.name);
                  setAuthorityOffice(found.office);
                }
              }}
            >
              <option value="">Unresolved / enter custom intended authority below</option>
              {authorities.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} — {a.office} ({a.confirmationStatus})
                </option>
              ))}
            </select>
          </label>

          {!authorityId && (
            <div className="cp-pet-field-grid cp-pet-field-grid--2">
              <label className="cp-pet-label" htmlFor="cw-auth-name">
                Intended authority (optional — stays marked unconfirmed)
                <input
                  id="cw-auth-name"
                  placeholder="Leave blank if responsible office not yet confirmed"
                  value={authorityName}
                  onChange={(e) => setAuthorityName(e.target.value)}
                />
              </label>
              <label className="cp-pet-label" htmlFor="cw-auth-office">
                Specific office / committee (optional)
                <input
                  id="cw-auth-office"
                  placeholder="e.g. Works & Infrastructure Committee"
                  value={authorityOffice}
                  onChange={(e) => setAuthorityOffice(e.target.value)}
                />
              </label>
            </div>
          )}

          <label className="cp-pet-label" htmlFor="cw-area">
            Affected locality *
            <select
              id="cw-area"
              value={affectedAreaCode}
              onChange={(e) => {
                const found = UGANDA_ELIGIBILITY_AREAS.find((a) => a.code === e.target.value);
                setAffectedAreaCode(e.target.value);
                if (found) setAffectedAreaLabel(found.label);
              }}
            >
              {UGANDA_ELIGIBILITY_AREAS.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {step === 2 && (
        <div className="cp-pet-card">
          <h3>Who can sign?</h3>
          <div className="cp-pet-field-grid cp-pet-field-grid--2">
            <label className="cp-pet-label" htmlFor="cw-elig-mode">
              Who is eligible to sign?
              <select
                id="cw-elig-mode"
                value={eligibilityMode}
                onChange={(e) => setEligibilityMode(e.target.value as EligibilityMode)}
              >
                <option value="area_restricted">Restricted to residents of a defined Ugandan area</option>
                <option value="open">Open to eligible Uganda residents</option>
              </select>
            </label>

            {eligibilityMode === "area_restricted" && (
              <label className="cp-pet-label" htmlFor="cw-elig-area">
                Eligible administrative area *
                <select
                  id="cw-elig-area"
                  value={eligibilityAreaCode}
                  onChange={(e) => {
                    const found = UGANDA_ELIGIBILITY_AREAS.find((a) => a.code === e.target.value);
                    setEligibilityAreaCode(e.target.value);
                    if (found) setEligibilityAreaLabel(found.label);
                  }}
                >
                  {UGANDA_ELIGIBILITY_AREAS.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.label}
                    </option>
                  ))}
                </select>
                <small>Residence is checked by structured local address — never GPS or IP.</small>
              </label>
            )}
          </div>

        </div>
      )}

      {step === 3 && (
        <div className="cp-pet-card">
          <div className="cp-pet-field-grid cp-pet-field-grid--2">
            <label className="cp-pet-label" htmlFor="cw-target">
              Optional signature goal
              <div className="cp-pet-stepper"><button type="button" aria-label="Decrease signature goal" onClick={()=>setTargetSignatures(String(Math.max(1,(Number(targetSignatures)||50)-10)))}><Minus size={22}/></button><input id="cw-target" type="number" min={1} max={1000000} value={targetSignatures} onChange={e=>setTargetSignatures(e.target.value)}/><button type="button" aria-label="Increase signature goal" onClick={()=>setTargetSignatures(String(Math.min(1000000,(Number(targetSignatures)||50)+10)))}><Plus size={22}/></button></div>
              <input type="range" aria-label="Signature goal slider" min={1} max={Math.max(1000,Number(targetSignatures)||0)} value={Math.max(1,Number(targetSignatures)||1)} onChange={e=>setTargetSignatures(e.target.value)}/>
              <small>Clarion does not invent official minimum thresholds.</small>
            </label>
            <label className="cp-pet-label" htmlFor="cw-handover">
              Planned handover date (optional)
              <input
                id="cw-handover"
                type="date"
                value={plannedSubmissionAt}
                onChange={(e) => setPlannedSubmissionAt(e.target.value)}
              />
              <small>If missed, reminders go to you and your backup organizer; no automatic submission.</small>
            </label>
          </div>
        </div>
      )}

      {step === 3 && draftOnly && <div className="cp-pet-card"><strong>Backup organizer invitations are paused</strong><p>Prepare your draft without nominating or contacting anyone.</p></div>}
      {step === 3 && !draftOnly && (
        <div className="cp-pet-card">
          <h3 className="text-base font-extrabold text-ink">4. Designate a backup organizer</h3>
          <p className="text-xs text-ink-500">
            Required before collecting signatures so a petition is never silently abandoned. A backup organizer does NOT
            automatically inherit the private signer register — access and consent are reviewed before handover.
          </p>
          <div className="cp-pet-field-grid cp-pet-field-grid--2">
            <label className="cp-pet-label" htmlFor="cw-backup-name">
              Backup organizer full name *
              <input
                id="cw-backup-name"
                placeholder="e.g. Moses Okello"
                value={backupOrganizerName}
                onChange={(e) => setBackupOrganizerName(e.target.value)}
              />
            </label>
            <label className="cp-pet-label" htmlFor="cw-backup-uid">
              Backup organizer Peebee user ID (optional)
              <input
                id="cw-backup-uid"
                placeholder="Optional account ID for role acceptance"
                value={backupOrganizerUserId}
                onChange={(e) => setBackupOrganizerUserId(e.target.value)}
              />
            </label>
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="cp-pet-card">
          <div className="cp-pet-pills">
            <span className="cp-pet-pill cp-pet-pill--gold">
              <Eye size={14} aria-hidden /> Private draft preview
            </span>
            <span className="cp-pet-pill">{category}</span>
            <span className="cp-pet-pill">{environment.toUpperCase()}</span>
          </div>
          <h3 className="text-xl font-extrabold text-ink">{title || "Untitled petition"}</h3>
          <p className="text-sm text-ink">{summary || "No summary entered yet."}</p>
          <div className="cp-pet-banner">
            <div>
              <strong>Requested action:</strong> {requestedAction || "No requested action entered yet."}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
            <div>
              <strong>Intended authority:</strong>{" "}
              {selectedDirAuth?.name || authorityName || "Unresolved (not yet confirmed)"}
            </div>
            <div>
              <strong>Affected area:</strong> {affectedAreaLabel}
            </div>
            <div>
              <strong>Eligibility:</strong>{" "}
              {eligibilityMode === "area_restricted"
                ? `Residents of ${eligibilityAreaLabel}`
                : "Open to Uganda residents"}
            </div>
            <div>
              <strong>Backup organizer:</strong> {backupOrganizerName || "Not named yet (required to publish)"}
            </div>
          </div>
          <p className="text-xs text-ink-500">
            Privacy guarantee: Private signer addresses and phone numbers are never shown on public pages or previews.
          </p>
        </div>
      )}

      {step===4&&<div className="cp-pet-card"><strong>{draftOnly?"Save a private draft":"Review before publication"}</strong><p>Nothing is published or sent until you explicitly choose the permitted action.</p><button type="button" className="cp-pet-btn cp-pet-btn--muted" disabled={busy||title.trim().length<4||summary.trim().length<10||requestedAction.trim().length<10} onClick={()=>void saveDraft(false)}>Save draft</button></div>}
      <PetitionDock back={step===0?onCancel:()=>setStep(s=>s-1)} action={step<4?()=>setStep(s=>s+1):()=>void saveDraft(!draftOnly)} disabled={busy||(step===0&&title.trim().length<4)||(step===1&&(summary.trim().length<10||requestedAction.trim().length<10))||(step===4&&(title.trim().length<4||summary.trim().length<10||requestedAction.trim().length<10||(!draftOnly&&!backupOrganizerName.trim())))} label={step<4?"Next":draftOnly?"Save private draft":"Publish petition"}/>
    </section>
  );
}
