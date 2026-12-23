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
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, Save, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";

interface Props {
  environment: PetitionEnvironment;
  onCreated: (petition: PublicPetitionView) => void;
  onCancel?: () => void;
}

const STEPS = [
  "Issue & Action",
  "Authority & Area",
  "Eligibility & Plan",
  "Backup Organizer",
  "Public Preview",
] as const;

export function PetitionCreateWizard({ environment, onCreated, onCancel }: Props) {
  const [step, setStep] = useState(0);
  const [authorities, setAuthorities] = useState<AuthorityDirectoryEntry[]>([]);
  const [liveAllowed, setLiveAllowed] = useState(false);
  const [publishAllowed, setPublishAllowed] = useState(environment === "practice");
  const draftOnly = environment === "live" && !publishAllowed;

  const [category, setCategory] = useState<string>(PETITION_CATEGORIES[0]);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [requestedAction, setRequestedAction] = useState("");

  const [authorityId, setAuthorityId] = useState("");
  const [authorityName, setAuthorityName] = useState("");
  const [authorityOffice, setAuthorityOffice] = useState("");
  const [affectedAreaCode, setAffectedAreaCode] = useState("UG-WKS-ENT");
  const [affectedAreaLabel, setAffectedAreaLabel] = useState("Entebbe Municipality, Wakiso");

  const [eligibilityMode, setEligibilityMode] = useState<EligibilityMode>("area_restricted");
  const [eligibilityAreaCode, setEligibilityAreaCode] = useState("UG-WKS-ENT");
  const [eligibilityAreaLabel, setEligibilityAreaLabel] = useState("Entebbe Municipality, Wakiso");
  const [targetSignatures, setTargetSignatures] = useState("50");
  const [deadlineAt, setDeadlineAt] = useState("");
  const [plannedSubmissionAt, setPlannedSubmissionAt] = useState("");

  const [backupOrganizerName, setBackupOrganizerName] = useState("");
  const [backupOrganizerUserId, setBackupOrganizerUserId] = useState("");

  const [draftId, setDraftId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void api
      .clarionPetitionsPublicConfig()
      .then((cfg) => {
        setAuthorities(cfg.authoritiesDirectory.filter((a) => a.environment === environment));
        setLiveAllowed(cfg.liveEnabled && cfg.liveCreationEnabled);
        setPublishAllowed(environment === "practice" || cfg.livePublicationEnabled);
      })
      .catch(() => {});
  }, [environment]);

  const selectedDirAuth = authorities.find((a) => a.id === authorityId) ?? null;

  async function saveDraft(publishAfter: boolean) {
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

      <div className="filter-bar" role="tablist" aria-label="Petition creation steps">
        {STEPS.map((label, idx) => (
          <button
            key={label}
            type="button"
            role="tab"
            aria-selected={step === idx}
            onClick={() => setStep(idx)}
          >
            {idx + 1}. {label}
          </button>
        ))}
      </div>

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
          <h3 className="text-base font-extrabold text-ink">1. Define the local concern &amp; requested action</h3>
          <label className="cp-pet-label" htmlFor="cw-cat">
            Category *
            <select id="cw-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
              {PETITION_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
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

      {step === 1 && (
        <div className="cp-pet-card">
          <h3 className="text-base font-extrabold text-ink">2. Intended receiving authority &amp; affected area</h3>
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
          <h3 className="text-base font-extrabold text-ink">3. Signing eligibility &amp; submission plan</h3>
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

          <div className="cp-pet-field-grid cp-pet-field-grid--2">
            <label className="cp-pet-label" htmlFor="cw-target">
              Optional signature goal
              <input
                id="cw-target"
                type="number"
                min={1}
                max={1000000}
                value={targetSignatures}
                onChange={(e) => setTargetSignatures(e.target.value)}
              />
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
              <Eye size={14} aria-hidden /> Exact signed-out public preview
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

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className="cp-pet-btn cp-pet-btn--muted"
          disabled={step === 0 || busy}
          onClick={() => setStep((s) => Math.max(0, s - 1))}
        >
          <ArrowLeft size={16} aria-hidden /> Back
        </button>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="cp-pet-btn cp-pet-btn--muted"
            disabled={busy || title.trim().length < 4 || summary.trim().length < 10 || requestedAction.trim().length < 10}
            onClick={() => void saveDraft(false)}
          >
            <Save size={16} aria-hidden /> Save draft
          </button>

          {step < STEPS.length - 1 ? (
            <button
              type="button"
              className="cp-pet-btn cp-pet-btn--ink"
              onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
            >
              Next <ArrowRight size={16} aria-hidden />
            </button>
          ) : !draftOnly ? (
            <button
              type="button"
              className="cp-pet-btn cp-pet-btn--gold"
              disabled={
                busy ||
                title.trim().length < 4 ||
                summary.trim().length < 10 ||
                requestedAction.trim().length < 10 ||
                !backupOrganizerName.trim()
              }
              onClick={() => void saveDraft(true)}
            >
              <Send size={16} aria-hidden /> Publish petition
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
