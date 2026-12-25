"use client";

import {
  DEFAULT_CLARION_PETITIONS_CONFIG,
  friendlyErrorMessage,
  PETITION_CATEGORIES,
  UGANDA_ELIGIBILITY_AREAS,
  type AuthorityDirectoryEntry,
  type EligibilityMode,
  type LegalFormatProfile,
  type PetitionEnvironment,
  type PublicPetitionView,
} from "@peebee/shared";
import {
  AlertTriangle,
  Bus,
  CalendarDays,
  ChevronRight,
  Droplets,
  Eye,
  Globe2,
  GraduationCap,
  Landmark,
  Lightbulb,
  Lock,
  MapPin,
  Plus,
  Save,
  Search,
  Send,
  ShieldCheck,
  Stethoscope,
  Store,
  Trees,
  UserRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useClarionSingleView } from "../clarion/clarion-single-view";
import { CcCalendar, CcChoices, CcSelect, CcSlider, CcStepper, CcTextField } from "../clarion/circles/controls";
import { api } from "../../lib/api";
import type { DemoListing } from "../clarion/clarion-practice-data";
import { PetitionBack, PetitionDock, PetitionSheet, PetitionStatus, PetitionSteps } from "./PetitionUi";

interface Props {
  environment: PetitionEnvironment;
  onCreated: (petition: PublicPetitionView) => void;
  onCancel?: () => void;
  localPractice?: { template: DemoListing; onPublish: (listing: DemoListing) => void };
}

type AuthorityLevelFilter = "all" | AuthorityDirectoryEntry["level"];

export function PetitionCreateWizard({ environment, onCreated, onCancel, localPractice }: Props) {
  useClarionSingleView(true);
  const storageKey = `clarion.petition.wizard.${environment}.${localPractice ? "local" : "server"}`;

  const [step, setStep] = useState(0);
  const [authorities, setAuthorities] = useState<AuthorityDirectoryEntry[]>(() =>
    localPractice
      ? DEFAULT_CLARION_PETITIONS_CONFIG.authoritiesDirectory.filter((a) => a.environment === "practice")
      : [],
  );
  const [formatProfiles, setFormatProfiles] = useState<LegalFormatProfile[]>(
    DEFAULT_CLARION_PETITIONS_CONFIG.legalFormatProfiles,
  );
  const [liveAllowed, setLiveAllowed] = useState(false);
  const [publishAllowed, setPublishAllowed] = useState(environment === "practice");
  const [emergencyStopActive, setEmergencyStopActive] = useState(false);
  const [emergencyStopReason, setEmergencyStopReason] = useState<string | null>(null);
  const draftOnly = environment === "live" && !publishAllowed;

  const [category, setCategory] = useState<string>(localPractice?.template.tag ?? PETITION_CATEGORIES[0]);
  const [title, setTitle] = useState(localPractice?.template.title ?? "");
  const [summary, setSummary] = useState(localPractice?.template.summary ?? "");
  const [requestedAction, setRequestedAction] = useState(
    localPractice?.template.requestedAction ?? (localPractice ? localPractice.template.summary : ""),
  );

  const [authorityId, setAuthorityId] = useState("");
  const [authorityName, setAuthorityName] = useState("");
  const [authorityOffice, setAuthorityOffice] = useState("");
  const [authSearch, setAuthSearch] = useState("");
  const [authLevel, setAuthLevel] = useState<AuthorityLevelFilter>("all");
  const [requestAuthOpen, setRequestAuthOpen] = useState(false);
  const [reqAuthName, setReqAuthName] = useState("");
  const [reqAuthOffice, setReqAuthOffice] = useState("");
  const [reqAuthLevel, setReqAuthLevel] = useState<AuthorityDirectoryEntry["level"]>("municipal");
  const [reqAuthNotes, setReqAuthNotes] = useState("");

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
  const [calendar, setCalendar] = useState(false);

  // Restore saved wizard state on return
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const raw = sessionStorage.getItem(storageKey);
        if (!raw) return;
        const saved = JSON.parse(raw) as Record<string, unknown>;
        if (typeof saved.title === "string" && saved.title) setTitle(saved.title);
        if (typeof saved.summary === "string" && saved.summary) setSummary(saved.summary);
        if (typeof saved.requestedAction === "string" && saved.requestedAction) setRequestedAction(saved.requestedAction);
        if (typeof saved.category === "string" && saved.category) setCategory(saved.category);
        if (typeof saved.authorityId === "string") setAuthorityId(saved.authorityId);
        if (typeof saved.authorityName === "string") setAuthorityName(saved.authorityName);
        if (typeof saved.authorityOffice === "string") setAuthorityOffice(saved.authorityOffice);
        if (typeof saved.affectedAreaCode === "string") setAffectedAreaCode(saved.affectedAreaCode);
        if (typeof saved.affectedAreaLabel === "string") setAffectedAreaLabel(saved.affectedAreaLabel);
        if (saved.eligibilityMode === "open" || saved.eligibilityMode === "area_restricted") {
          setEligibilityMode(saved.eligibilityMode);
        }
        if (typeof saved.eligibilityAreaCode === "string") setEligibilityAreaCode(saved.eligibilityAreaCode);
        if (typeof saved.eligibilityAreaLabel === "string") setEligibilityAreaLabel(saved.eligibilityAreaLabel);
        if (typeof saved.targetSignatures === "string") setTargetSignatures(saved.targetSignatures);
        if (typeof saved.plannedSubmissionAt === "string") setPlannedSubmissionAt(saved.plannedSubmissionAt);
        if (typeof saved.backupOrganizerName === "string") setBackupOrganizerName(saved.backupOrganizerName);
        if (typeof saved.draftId === "string" && saved.draftId) setDraftId(saved.draftId);
      } catch {
        /* ignore corrupt storage */
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [storageKey]);

  // Persist wizard state so returning/reloading preserves draft without duplicating
  useEffect(() => {
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          category,
          title,
          summary,
          requestedAction,
          authorityId,
          authorityName,
          authorityOffice,
          affectedAreaCode,
          affectedAreaLabel,
          eligibilityMode,
          eligibilityAreaCode,
          eligibilityAreaLabel,
          targetSignatures,
          plannedSubmissionAt,
          backupOrganizerName,
          draftId,
        }),
      );
    } catch {
      /* ignore */
    }
  }, [
    storageKey,
    category,
    title,
    summary,
    requestedAction,
    authorityId,
    authorityName,
    authorityOffice,
    affectedAreaCode,
    affectedAreaLabel,
    eligibilityMode,
    eligibilityAreaCode,
    eligibilityAreaLabel,
    targetSignatures,
    plannedSubmissionAt,
    backupOrganizerName,
    draftId,
  ]);

  useEffect(() => {
    if (localPractice) return;
    void api
      .clarionPetitionsPublicConfig()
      .then((cfg) => {
        setAuthorities(cfg.authoritiesDirectory.filter((a) => a.environment === environment));
        setFormatProfiles(cfg.legalFormatProfiles);
        setLiveAllowed(cfg.liveEnabled && cfg.liveCreationEnabled);
        setPublishAllowed(environment === "practice" || cfg.livePublicationEnabled);
        setEmergencyStopActive(Boolean(cfg.emergencyStopActive));
        setEmergencyStopReason(cfg.emergencyStopReason ?? null);
      })
      .catch(() => {});
  }, [environment, localPractice]);

  const filteredAuthorities = useMemo(() => {
    const q = authSearch.trim().toLowerCase();
    return authorities.filter((a) => {
      if (authLevel !== "all" && a.level !== authLevel) return false;
      if (!q) return true;
      return [a.name, a.office, a.areaLabel, ...(a.categoryTags ?? [])].some((v) =>
        v.toLowerCase().includes(q),
      );
    });
  }, [authorities, authSearch, authLevel]);

  const selectedDirAuth = authorities.find((a) => a.id === authorityId) ?? null;
  const selectedFormat =
    formatProfiles.find((f) => f.id === selectedDirAuth?.acceptedFormatProfileId) ??
    formatProfiles[0];
  const unresolvedForLivePublish =
    environment === "live" && (!selectedDirAuth || selectedDirAuth.confirmationStatus !== "verified");

  async function submitAuthorityRequest() {
    if (!reqAuthName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      if (localPractice) {
        const synthetic: AuthorityDirectoryEntry = {
          id: `auth-practice-req-${Date.now().toString(36)}`,
          name: `${reqAuthName.trim()} (Pending Practice Review)`,
          office: reqAuthOffice.trim() || "Office pending verification",
          areaCode: affectedAreaCode,
          areaLabel: affectedAreaLabel,
          level: reqAuthLevel,
          confirmationStatus: "unconfirmed",
          acceptedFormatProfileId: "ug-local-council-unconfirmed",
          notes: reqAuthNotes.trim() || "Requested in Practice simulation.",
          environment: "practice",
        };
        setAuthorities((prev) => [synthetic, ...prev]);
        setAuthorityId(synthetic.id);
        setAuthorityName(synthetic.name);
        setAuthorityOffice(synthetic.office);
        setRequestAuthOpen(false);
        setReqAuthName("");
        setReqAuthOffice("");
        setReqAuthNotes("");
        setNotice("Authority review request recorded (Practice simulation).");
      } else {
        await api.clarionPetitionRequestAuthority({
          petitionId: draftId,
          environment,
          authorityName: reqAuthName.trim(),
          office: reqAuthOffice.trim() || null,
          areaCode: affectedAreaCode || null,
          areaLabel: affectedAreaLabel,
          level: reqAuthLevel,
          notes: reqAuthNotes.trim() || null,
        });
        setAuthorityName(reqAuthName.trim());
        setAuthorityOffice(reqAuthOffice.trim());
        setRequestAuthOpen(false);
        setReqAuthName("");
        setReqAuthOffice("");
        setReqAuthNotes("");
        setNotice("Authority request sent for staff verification. You can save your draft while it is reviewed.");
      }
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveDraft(publishAfter: boolean) {
    if (localPractice) {
      if (!publishAfter) {
        setNotice("Draft saved locally in Practice.");
        return;
      }
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        /* ignore */
      }
      localPractice.onPublish({
        ...localPractice.template,
        tag: category,
        title: title.trim(),
        summary: summary.trim(),
        requestedAction: requestedAction.trim(),
        authority: selectedDirAuth
          ? `${selectedDirAuth.name} — ${selectedDirAuth.office}`
          : authorityName.trim() || "Unresolved fictional authority",
        area: affectedAreaLabel,
        eligibility:
          eligibilityMode === "area_restricted"
            ? `People connected to ${eligibilityAreaLabel} (residents, commuters, or local operators)`
            : "Eligible supporters across Uganda",
        target: Number(targetSignatures) || undefined,
      });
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
        try {
          sessionStorage.removeItem(storageKey);
        } catch {
          /* ignore */
        }
        onCreated(pub.petition);
      } else {
        if (draftOnly) onCreated(res.petition);
        else setNotice("Draft saved. Your progress is preserved.");
      }
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (environment === "live" && !liveAllowed) {
    return (
      <section className="cp-pet-wrap cc" aria-label="Create a Clarion Petition">
        <div className="cp-pet-empty">
          <span>
            <Lock size={30} />
          </span>
          <strong>Starting petitions opens soon</strong>
        </div>
        <PetitionBack onBack={onCancel} />
      </section>
    );
  }

  const topicIcons = [Lightbulb, GraduationCap, Droplets, Trees, Bus, Stethoscope, Store];
  const areaOptions = UGANDA_ELIGIBILITY_AREAS.map((a) => ({ value: a.code, label: a.label, icon: MapPin }));
  const goal = Math.max(1, Number(targetSignatures) || 50);
  const setGoal = (n: number) => setTargetSignatures(String(Math.max(1, Math.min(1000000, Math.round(n)))));
  const dateLabel = (iso: string) =>
    iso
      ? new Date(iso + "T12:00:00").toLocaleDateString("en-UG", {
          weekday: "short",
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : "Choose a date";
  const toIso = (d: Date) =>
    d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const textOk = title.trim().length >= 4 && summary.trim().length >= 10 && requestedAction.trim().length >= 10;
  const row = (Icon: LucideIcon, label: string, value: string, to: number) => (
    <button type="button" className="cc-row-btn" onClick={() => setStep(to)}>
      <span className="cc-ico sm grey" aria-hidden>
        <Icon size={20} />
      </span>
      <span className="cc-sp">
        <span className="cc-s">{label}</span>
        <span className="cc-t">{value}</span>
      </span>
      <ChevronRight size={20} aria-hidden className="cp-pet-chev" />
    </button>
  );
  const stepDisabled =
    busy ||
    (step === 0 && title.trim().length < 4) ||
    (step === 1 && (summary.trim().length < 10 || requestedAction.trim().length < 10));

  return (
    <section className="cp-pet-wrap cp-pet-wizard cc" aria-label="Create a Clarion Petition">
      <PetitionSteps kind="New petition" step={step + 1} total={5} />
      <h2 className="cp-pet-step-title">
        {["What is it about?", "What should change?", "Who decides?", "Signature goal & backup", "Preview"][step]}
      </h2>
      {emergencyStopActive && (
        <PetitionStatus tone="error">
          <AlertTriangle size={16} className="inline" /> Publishing is temporarily paused ({emergencyStopReason ?? "Admin emergency stop"}). You can still save a draft.
        </PetitionStatus>
      )}
      {notice && <PetitionStatus tone="ok">{notice}</PetitionStatus>}
      {error && <PetitionStatus tone="error">{error}</PetitionStatus>}

      {step === 0 && (
        <>
          <CcChoices
            label="Topic"
            value={category}
            columns={2}
            onChange={setCategory}
            options={PETITION_CATEGORIES.map((c, i) => ({
              value: c as string,
              label: c,
              icon: topicIcons[i % 7],
            }))}
          />
          <label className="cc-fieldwrap" htmlFor="cw-title">
            <span className="cc-label">Title</span>
            <input
              className="cc-field"
              id="cw-title"
              maxLength={160}
              placeholder="Fix the potholes on Kitoro Road"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
        </>
      )}

      {step === 1 && (
        <>
          <label className="cc-fieldwrap" htmlFor="cw-action">
            <span className="cc-label">What should change? (Requested action)</span>
            <textarea
              className="cc-field cc-textarea"
              id="cw-action"
              maxLength={2000}
              placeholder="Patch and reseal Kitoro Road before the rains."
              value={requestedAction}
              onChange={(e) => setRequestedAction(e.target.value)}
            />
          </label>
          <label className="cc-fieldwrap" htmlFor="cw-summary">
            <span className="cc-label">Why it matters (Background & reasons)</span>
            <textarea
              className="cc-field cc-textarea"
              id="cw-summary"
              maxLength={2000}
              placeholder="Explain what happens today without private household details or children's names."
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </label>
        </>
      )}

      {step === 2 && (
        <>
          <label className="cc-fieldwrap" htmlFor="cw-auth-search">
            <span className="cc-label">Search authority directory</span>
            <span className="cc-field">
              <Search size={18} aria-hidden />
              <input
                id="cw-auth-search"
                className="cc-input-bare"
                placeholder="Search municipal council, district, ministry..."
                value={authSearch}
                onChange={(e) => setAuthSearch(e.target.value)}
              />
            </span>
          </label>
          <div className="filter-bar" role="tablist" aria-label="Authority level">
            {(
              [
                ["all", "All levels"],
                ["municipal", "Municipal"],
                ["district", "District"],
                ["ministry", "Ministry"],
                ["parliament", "Parliament"],
              ] as const
            ).map(([lvl, lbl]) => (
              <button
                key={lvl}
                type="button"
                role="tab"
                aria-selected={authLevel === lvl}
                onClick={() => setAuthLevel(lvl)}
              >
                {lbl}
              </button>
            ))}
          </div>
          <CcSelect
            label="Receiver"
            sheetTitle="Select receiving authority"
            icon={Landmark}
            value={authorityId}
            placeholder="Not sure yet (draft only)"
            options={[
              { value: "", label: "Not sure yet (save private draft)", icon: Landmark },
              ...filteredAuthorities.map((a) => ({
                value: a.id,
                label: a.name,
                sub: `${a.office} · ${a.confirmationStatus.toUpperCase()}`,
                icon: Landmark,
              })),
            ]}
            onChange={(id) => {
              setAuthorityId(id);
              const found = authorities.find((a) => a.id === id);
              if (found) {
                setAuthorityName(found.name);
                setAuthorityOffice(found.office);
              }
            }}
          />
          {selectedDirAuth ? (
            <div className="cc-card cp-pet-detail-list">
              <div className="cp-pet-pills">
                <span
                  className={
                    "cp-pet-pill " +
                    (selectedDirAuth.confirmationStatus === "verified" ? "cp-pet-pill--ok" : "cp-pet-pill--gold")
                  }
                >
                  <ShieldCheck size={14} aria-hidden /> Authority: {selectedDirAuth.confirmationStatus}
                </span>
                <span className="cp-pet-pill">{selectedDirAuth.level}</span>
              </div>
              <small>{selectedDirAuth.office}</small>
              {selectedDirAuth.approvedContactChannel && (
                <small>Channel: {selectedDirAuth.approvedContactChannel}</small>
              )}
              {selectedFormat && <small>{selectedFormat.disclaimer}</small>}
            </div>
          ) : (
            <>
              <CcTextField
                label="Intended receiver name (optional for draft)"
                value={authorityName}
                onChange={setAuthorityName}
                placeholder="Town Clerk or District Officer"
              />
              <button
                type="button"
                className="cp-pet-btn cp-pet-btn--muted"
                onClick={() => {
                  setReqAuthName(authorityName);
                  setRequestAuthOpen(true);
                }}
              >
                <Plus size={16} aria-hidden /> Request staff-reviewed authority entry
              </button>
            </>
          )}
          <CcSelect
            label="Affected area"
            sheetTitle="Affected area"
            icon={MapPin}
            value={affectedAreaCode}
            options={areaOptions}
            onChange={(code) => {
              setAffectedAreaCode(code);
              const found = UGANDA_ELIGIBILITY_AREAS.find((a) => a.code === code);
              if (found) setAffectedAreaLabel(found.label);
            }}
          />
          <CcChoices
            label="Who can sign"
            value={eligibilityMode}
            columns={2}
            onChange={(v) => setEligibilityMode(v as EligibilityMode)}
            options={[
              { value: "area_restricted", label: "People in this area", icon: UsersRound },
              { value: "open", label: "Anyone in Uganda", icon: Globe2 },
            ]}
          />
          {eligibilityMode === "area_restricted" && (
            <CcSelect
              label="Eligible area (residents, commuters & local operators declare their connection)"
              sheetTitle="Eligible area"
              icon={MapPin}
              value={eligibilityAreaCode}
              options={areaOptions}
              onChange={(code) => {
                setEligibilityAreaCode(code);
                const found = UGANDA_ELIGIBILITY_AREAS.find((a) => a.code === code);
                if (found) setEligibilityAreaLabel(found.label);
              }}
            />
          )}
        </>
      )}

      {step === 3 && (
        <>
          <CcStepper label="Signature goal (campaign milestone, not a legal guarantee)" value={goal} min={1} max={1000000} step={10} onChange={setGoal} />
          <CcSlider
            label="Signature goal"
            value={Math.min(goal, Math.max(1000, goal))}
            min={10}
            max={Math.max(1000, goal)}
            step={10}
            onChange={setGoal}
          />
          <div className="cc-fieldwrap">
            <span className="cc-label">Planned delivery date (optional)</span>
            <button type="button" className="cc-field" onClick={() => setCalendar(true)}>
              <CalendarDays size={20} aria-hidden />
              <span className={"cc-field-text" + (plannedSubmissionAt ? "" : " ph")}>
                {dateLabel(plannedSubmissionAt)}
              </span>
            </button>
          </div>
          {!draftOnly && (
            <>
              <CcTextField
                label="Backup organizer name (invited; limited access until accepted & approved)"
                value={backupOrganizerName}
                onChange={setBackupOrganizerName}
                placeholder="Full name"
              />
              <CcTextField
                label="Backup's Peebee ID (optional)"
                value={backupOrganizerUserId}
                onChange={setBackupOrganizerUserId}
              />
            </>
          )}
        </>
      )}

      {step === 4 && (
        <>
          <div className="cc-card cp-pet-preview">
            <div className="cp-pet-pills">
              <span className="cp-pet-pill cp-pet-pill--gold">
                <Eye size={14} aria-hidden /> Preview · v1
              </span>
              <span className="cp-pet-pill">{category}</span>
              <span className="cp-pet-pill">
                {selectedDirAuth ? `Authority: ${selectedDirAuth.confirmationStatus}` : "Authority: unresolved"}
              </span>
            </div>
            <h3>{title || "Untitled petition"}</h3>
            <small>
              <MapPin size={14} className="inline" /> {affectedAreaLabel}
            </small>
            <p>{requestedAction}</p>
            {selectedFormat && <small>{selectedFormat.disclaimer}</small>}
          </div>
          <div className="cc-card cp-pet-rows">
            {row(Landmark, "Receiver", selectedDirAuth?.name || authorityName || "Not sure yet (draft only)", 2)}
            {row(
              UsersRound,
              "Who can sign",
              eligibilityMode === "area_restricted"
                ? `${eligibilityAreaLabel} (honest self-declared relationship)`
                : "Anyone in Uganda",
              2,
            )}
            {row(
              CalendarDays,
              "Plan & goal",
              (plannedSubmissionAt ? dateLabel(plannedSubmissionAt) : "No date") +
                " · Goal " +
                goal.toLocaleString("en-UG") +
                " (milestone)",
              3,
            )}
            {!draftOnly && row(UserRound, "Backup organizer", backupOrganizerName || "Add a backup organizer", 3)}
          </div>
          {unresolvedForLivePublish && (
            <PetitionStatus tone="error">
              A verified receiving authority is required before live publication. Save as a private draft or request staff verification.
            </PetitionStatus>
          )}
          {!draftOnly && (
            <button
              type="button"
              className="cp-pet-btn cp-pet-btn--muted"
              disabled={busy || !textOk}
              onClick={() => void saveDraft(false)}
            >
              <Save size={18} aria-hidden /> Save draft
            </button>
          )}
        </>
      )}

      {step < 4 ? (
        <PetitionDock
          back={step === 0 ? onCancel : () => setStep((s) => s - 1)}
          action={() => setStep((s) => s + 1)}
          disabled={stepDisabled}
          label="Next"
        />
      ) : draftOnly || unresolvedForLivePublish || emergencyStopActive ? (
        <PetitionDock
          back={() => setStep(3)}
          icon={Save}
          action={() => void saveDraft(false)}
          disabled={busy || !textOk}
          busy={busy}
          label="Save private draft"
        />
      ) : (
        <PetitionDock
          back={() => setStep(3)}
          icon={Send}
          confirm
          action={() => void saveDraft(true)}
          disabled={busy || !textOk || !backupOrganizerName.trim()}
          busy={busy}
          label="Publish petition"
        />
      )}

      {calendar && (
        <PetitionSheet title="Deliver on" close={() => setCalendar(false)}>
          <CcCalendar
            value={plannedSubmissionAt ? new Date(plannedSubmissionAt + "T12:00:00") : null}
            min={new Date()}
            onChange={(d) => setPlannedSubmissionAt(toIso(d))}
          />
          <PetitionDock
            icon={CalendarDays}
            action={() => setCalendar(false)}
            label={plannedSubmissionAt ? dateLabel(plannedSubmissionAt) : "Done"}
          />
        </PetitionSheet>
      )}

      {requestAuthOpen && (
        <PetitionSheet title="Request authority review" close={() => setRequestAuthOpen(false)}>
          <CcTextField label="Authority name" value={reqAuthName} onChange={setReqAuthName} placeholder="e.g. Mukono Municipal Council" />
          <CcTextField label="Office / committee" value={reqAuthOffice} onChange={setReqAuthOffice} placeholder="Office of the Town Clerk" />
          <CcChoices
            label="Government level"
            value={reqAuthLevel}
            columns={2}
            onChange={(v) => setReqAuthLevel(v as AuthorityDirectoryEntry["level"])}
            options={[
              { value: "municipal", label: "Municipal", icon: Landmark },
              { value: "district", label: "District", icon: Landmark },
              { value: "ministry", label: "Ministry", icon: Landmark },
              { value: "parliament", label: "Parliament", icon: Landmark },
            ]}
          />
          <CcTextField label="Notes / known public office details" value={reqAuthNotes} onChange={setReqAuthNotes} multiline />
          <PetitionDock
            icon={Send}
            action={() => void submitAuthorityRequest()}
            disabled={busy || reqAuthName.trim().length < 3}
            busy={busy}
            label="Submit for staff review"
          />
        </PetitionSheet>
      )}
    </section>
  );
}
