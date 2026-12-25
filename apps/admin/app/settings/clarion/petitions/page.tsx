"use client";

import {
  hasPermission,
  sanitizeClarionPetitionsConfig,
  type AuthorityAdditionRequestView,
  type AuthorityDirectoryEntry,
  type ClarionPetitionsConfig,
  type PetitionAuditLogEntry,
  type PetitionEvidenceView,
  type PetitionExportRequestView,
  type PetitionReportView,
  type PetitionRequiredField,
  type PetitionReviewItemView,
  type PostSubmissionRequestStatus,
  type PostSubmissionRequestView,
} from "@peebee/shared";
import { AlertCircle, AlertTriangle, CheckCircle2, ClipboardCheck, FileText, Lock, ShieldCheck, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { CARD, Field, Pill, SectionHead, SwitchRow } from "../../../../components/channels/ui";
import { SettingsPageShell, SettingsSaveBar } from "../../../../components/SettingsPageShell";
import { api, errorMessage } from "../../../../lib/api";
import { useAuth } from "../../../../lib/auth-context";

type TabId = "policy" | "authorities" | "exports" | "reviews" | "moderation" | "audit" | "retention";

const ALL_FIELDS: { value: PetitionRequiredField; label: string }[] = [
  { value: "legal_name", label: "Legal name" },
  { value: "district", label: "District" },
  { value: "municipality", label: "Municipality / Division" },
  { value: "ward", label: "Ward / Parish" },
  { value: "village", label: "Village / Cell" },
  { value: "landmark", label: "Recognizable landmark" },
  { value: "phone", label: "Phone (control verified)" },
];

export default function ClarionPetitionsAdminPage() {
  const { user } = useAuth();
  const canManage = hasPermission(user?.adminRole ?? null, "settings.manage");
  const [tab, setTab] = useState<TabId>("policy");
  const [config, setConfig] = useState<ClarionPetitionsConfig | null>(null);
  const [schemaReady, setSchemaReady] = useState(true);
  const [liveOperationsApproved, setLiveOperationsApproved] = useState(false);
  const [stats, setStats] = useState<{
    practicePetitions: number;
    livePetitions: number;
    pendingReviews: number;
    pendingEvidence: number;
    totalEligibleSignatures: number;
  } | null>(null);
  const [reviews, setReviews] = useState<PetitionReviewItemView[]>([]);
  const [retention,setRetention]=useState<Awaited<ReturnType<typeof api.adminClarionPetitionRetention>>["cases"]>([]);
  const [retentionNotes,setRetentionNotes]=useState<Record<string,string>>({});
  const [auditEntries, setAuditEntries] = useState<PetitionAuditLogEntry[]>([]);
  const [exportRequests, setExportRequests] = useState<PetitionExportRequestView[]>([]);
  const [authorityRequests, setAuthorityRequests] = useState<AuthorityAdditionRequestView[]>([]);
  const [evidenceQueue, setEvidenceQueue] = useState<(PetitionEvidenceView & { petitionTitle: string })[]>([]);
  const [reports, setReports] = useState<PetitionReportView[]>([]);
  const [postSubRequests, setPostSubRequests] = useState<PostSubmissionRequestView[]>([]);
  const [emergencyReason, setEmergencyReason] = useState("");
  const [reactivatePhrase, setReactivatePhrase] = useState("");
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [newAuth, setNewAuth] = useState({
    name: "",
    office: "",
    areaCode: "UG-WKS-ENT",
    areaLabel: "Entebbe Municipality, Wakiso",
    level: "municipal" as AuthorityDirectoryEntry["level"],
    confirmationStatus: "unconfirmed" as AuthorityDirectoryEntry["confirmationStatus"],
    environment: "practice" as AuthorityDirectoryEntry["environment"],
    notes: "",
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedAtMs, setLoadedAtMs] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.adminClarionPetitionsConfig();
      setConfig(sanitizeClarionPetitionsConfig(res.config));
      setSchemaReady(res.schemaReady);
      setLiveOperationsApproved(res.liveOperationsApproved);
      setStats(res.stats);
      setLoadedAtMs(Date.now());
      if (res.schemaReady) {
        const [revRes, audRes, retRes, expRes, authReqRes, evRes, repRes, psRes] = await Promise.all([
          api.adminClarionPetitionsReviews(),
          api.adminClarionPetitionsAuditLog(),
          api.adminClarionPetitionRetention(),
          api.adminClarionPetitionsExportRequests().catch(() => ({ exportRequests: [] })),
          api.adminClarionPetitionsAuthorityRequests().catch(() => ({ authorityRequests: [] })),
          api.adminClarionPetitionsEvidence().catch(() => ({ evidence: [] })),
          api.adminClarionPetitionsReports().catch(() => ({ reports: [] })),
          api.adminClarionPetitionsPostSubmissionRequests().catch(() => ({ requests: [] })),
        ]);
        setReviews(revRes.reviews);
        setAuditEntries(audRes.entries);
        setRetention(retRes.cases);
        setExportRequests(expRes.exportRequests);
        setAuthorityRequests(authReqRes.authorityRequests);
        setEvidenceQueue(evRes.evidence);
        setReports(repRes.reports);
        setPostSubRequests(psRes.requests);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function saveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!config || !canManage) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await api.adminSaveClarionPetitionsConfig(config);
      setConfig(sanitizeClarionPetitionsConfig(res.config));
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDecide(reviewId: string, decision: "approved" | "rejected" | "more_info_needed") {
    const note = (decisionNotes[reviewId] || "").trim() || `Marked ${decision} by admin.`;
    setError(null);
    try {
      await api.adminClarionPetitionsDecideReview(reviewId, { decision, note });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function addAuthority() {
    if (!config || !newAuth.name.trim()) return;
    const entry: AuthorityDirectoryEntry = {
      id: `auth-${Date.now().toString(36)}`,
      name: newAuth.name.trim(),
      office: newAuth.office.trim(),
      areaCode: newAuth.areaCode.trim(),
      areaLabel: newAuth.areaLabel.trim(),
      level: newAuth.level,
      confirmationStatus: newAuth.confirmationStatus,
      acceptedFormatProfileId:
        newAuth.level === "parliament" ? "ug-parliament-rule31-unconfirmed" : "ug-local-council-unconfirmed",
      notes: newAuth.notes.trim(),
      environment: newAuth.environment,
    };
    setConfig({ ...config, authoritiesDirectory: [entry, ...config.authoritiesDirectory] });
    setNewAuth({ ...newAuth, name: "", office: "", notes: "" });
  }

  return (
    <SettingsPageShell
      title="Clarion Petitions"
      description="Uganda-first petition governance: Practice vs Live feature gates, verified authorities directory, Rule 31 format profiles, review queues, and audited register access."
      loading={loading}
    >
      {!schemaReady && (
        <div className="mb-4 flex items-center gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <p>
            Database migration <code>0246_clarion_petitions.sql</code> has not been applied to this database yet.
            Settings can be saved, and petition tables will activate automatically once the migration is applied.
          </p>
        </div>
      )}

      {stats && (
        <section className={`${CARD} mb-6`}>
          <SectionHead
            icon={<ClipboardCheck className="h-5 w-5" />}
            title="Petitions at a glance"
            hint="Practice and Live environments stay strictly isolated"
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              ["Practice petitions", stats.practicePetitions],
              ["Live petitions", stats.livePetitions],
              ["Eligible signatures", stats.totalEligibleSignatures],
              ["Pending reviews", stats.pendingReviews],
              ["Pending evidence", stats.pendingEvidence],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3">
                <p className="text-lg font-extrabold text-ink">{value}</p>
                <p className="text-xs text-ink-500">{label}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="filter-bar mb-6" role="tablist" aria-label="Clarion Petitions admin sections">
        {(
          [
            ["policy", "Policy & Stop"],
            ["authorities", `Authorities (${authorityRequests.filter((r) => r.status === "pending").length})`],
            ["exports", `Export Approvals (${exportRequests.filter((r) => r.status === "pending_approval").length})`],
            ["reviews", `Review Queue (${reviews.filter((r) => r.status === "pending").length})`],
            ["moderation", `Evidence & Reports (${evidenceQueue.filter((e) => e.moderationStatus === "pending").length + reports.filter((r) => r.status === "pending").length})`],
            ["retention", `Retention & Post-Sub (${postSubRequests.filter((r) => r.status === "pending_review").length})`],
            ["audit", "Audit Log"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-4 flex items-center gap-3 rounded-2xl bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <p>{error}</p>
        </div>
      )}
      {saved && (
        <div className="mb-4 flex items-center gap-3 rounded-2xl bg-green/10 p-4 text-sm font-semibold text-green">
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <p>Clarion Petitions policy saved and recorded in the activity log.</p>
        </div>
      )}

      {config && tab === "policy" && (
        <form onSubmit={saveConfig} className="space-y-6 pb-12">
          <section className={CARD}>
            <SectionHead
              icon={<ShieldCheck className="h-5 w-5" />}
              title="Environment & Launch Boundary"
              hint="Keep Live disabled until receiving authority acceptance (office, eligibility, signature format, acknowledgment) and privacy review are complete."
            />
            <div className="flex flex-wrap gap-2 text-xs">
              <Pill tone={config.practiceEnabled ? "green" : "grey"}>
                Practice pilot {config.practiceEnabled ? "ON" : "OFF"}
              </Pill>
              <Pill tone={config.liveEnabled ? "green" : "grey"}>
                Live petitions {config.liveEnabled ? "ON" : "OFF (Safe default)"}
              </Pill>
            </div>
            <SwitchRow
              title="Practice pilot enabled"
              hint="Allows isolated synthetic Practice petitions (e.g. Streetlights for Nakiwogo) with sample PDFs and simulated acknowledgment."
              on={config.practiceEnabled}
              disabled={!canManage}
              onChange={(v) => setConfig({ ...config, practiceEnabled: v })}
            />
            <SwitchRow
              title="Live petitions master switch"
              hint="Enables the live environment. Draft preparation is separately controlled; publication and signature collection remain release-gated."
              on={config.liveEnabled}
              disabled={!canManage}
              onChange={(v) => setConfig({ ...config, liveEnabled: v })}
            />
            <SwitchRow
              title="Private live draft preparation"
              hint="Allows private organizer drafts when the master switch is ON. Does not allow publication, signatures, invitations or submission."
              on={config.liveCreationEnabled}
              disabled={!canManage || !config.liveEnabled}
              onChange={(v) => setConfig({ ...config, liveCreationEnabled: v })}
            />
            <SwitchRow
              title="Live signature collection"
              hint={liveOperationsApproved ? "Allows real resident signatures only after all authority and privacy checks." : "Locked: authority acceptance and privacy release review are still required. No live publication or signatures."}
              on={liveOperationsApproved && config.liveSigningEnabled}
              disabled={!canManage || !config.liveEnabled || !liveOperationsApproved}
              onChange={(v) => setConfig({ ...config, liveSigningEnabled: v })}
            />
            <SwitchRow
              title="Allow guest (no-install) signing"
              hint="Lets residents open shared WhatsApp links and sign without installing Peebee."
              on={config.guestSigningEnabled}
              disabled={!canManage}
              onChange={(v) => setConfig({ ...config, guestSigningEnabled: v })}
            />
            <SwitchRow
              title="Offer assisted verification for shared phones"
              hint="Routes residents sharing a phone or without OTP access into fair assisted review rather than rejecting them."
              on={config.assistedVerificationEnabled}
              disabled={!canManage}
              onChange={(v) => setConfig({ ...config, assistedVerificationEnabled: v })}
            />
          </section>

          <section className={CARD}>
            <SectionHead
              icon={<FileText className="h-5 w-5" />}
              title="Limits, Privacy Retention & Allowed Fields"
              hint="Organizers can only choose fields permitted here — never national ID or GPS by default."
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field id="f-rate-sign" label="Sign rate limit / hour">
                <input
                  id="f-rate-sign"
                  type="number"
                  min={3}
                  max={200}
                  disabled={!canManage}
                  value={config.rateLimitSignPerHour}
                  onChange={(e) => setConfig({ ...config, rateLimitSignPerHour: Number(e.target.value) })}
                  className="w-full text-sm text-ink outline-none"
                />
              </Field>
              <Field id="f-rate-otp" label="OTP requests / hour">
                <input
                  id="f-rate-otp"
                  type="number"
                  min={2}
                  max={100}
                  disabled={!canManage}
                  value={config.rateLimitOtpPerHour}
                  onChange={(e) => setConfig({ ...config, rateLimitOtpPerHour: Number(e.target.value) })}
                  className="w-full text-sm text-ink outline-none"
                />
              </Field>
              <Field id="f-export-ttl" label="Register export link TTL (min)">
                <input
                  id="f-export-ttl"
                  type="number"
                  min={2}
                  max={60}
                  disabled={!canManage}
                  value={config.registerExportTtlMinutes}
                  onChange={(e) => setConfig({ ...config, registerExportTtlMinutes: Number(e.target.value) })}
                  className="w-full text-sm text-ink outline-none"
                />
              </Field>
              <Field id="f-grace" label="Backup handover reminder grace (hrs)">
                <input
                  id="f-grace"
                  type="number"
                  min={1}
                  max={168}
                  disabled={!canManage}
                  value={config.backupReminderGraceHours}
                  onChange={(e) => setConfig({ ...config, backupReminderGraceHours: Number(e.target.value) })}
                  className="w-full text-sm text-ink outline-none"
                />
              </Field>
              <Field id="f-retention" label="Register retention (days)">
                <input
                  id="f-retention"
                  type="number"
                  min={30}
                  max={1825}
                  disabled={!canManage}
                  value={config.retentionDays}
                  onChange={(e) => setConfig({ ...config, retentionDays: Number(e.target.value) })}
                  className="w-full text-sm text-ink outline-none"
                />
              </Field>
              <Field id="f-evidence" label="Max evidence files / petition">
                <input
                  id="f-evidence"
                  type="number"
                  min={1}
                  max={15}
                  disabled={!canManage}
                  value={config.maxEvidenceFiles}
                  onChange={(e) => setConfig({ ...config, maxEvidenceFiles: Number(e.target.value) })}
                  className="w-full text-sm text-ink outline-none"
                />
              </Field>
            </div>
            <div>
              <p className="mb-2 text-xs font-bold text-ink-500">Allowed organizer-selectable signer fields</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {ALL_FIELDS.map((f) => {
                  const on = config.allowedRequiredFields.includes(f.value);
                  return (
                    <button
                      key={f.value}
                      type="button"
                      disabled={!canManage}
                      aria-pressed={on}
                      onClick={() =>
                        setConfig({
                          ...config,
                          allowedRequiredFields: on
                            ? config.allowedRequiredFields.filter((v) => v !== f.value)
                            : [...config.allowedRequiredFields, f.value],
                        })
                      }
                      className="select-card text-left"
                    >
                      <span className="select-card__title text-sm text-ink">{f.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {canManage && <SettingsSaveBar busy={saving} error={null} saved={saved} />}

          <section className={CARD}>
            <SectionHead
              icon={<AlertTriangle className="h-5 w-5 text-red-600" />}
              title="Emergency Stop & Incident Suspension"
              hint="Immediately suspends new publications, signing, restricted register exports/downloads and submission handovers, and revokes all active restricted download tokens without destroying evidence. Reactivation requires an independent approver."
            />
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Pill tone={config.emergencyStopActive ? "grey" : "green"}>
                {config.emergencyStopActive ? "EMERGENCY STOP ACTIVE" : "Operations normal"}
              </Pill>
              <Pill tone="grey">Token epoch: {config.restrictedTokenEpoch}</Pill>
              {config.emergencyStopActivatedAt && <span className="text-ink-500">Activated: {config.emergencyStopActivatedAt}</span>}
            </div>
            {config.emergencyStopReason && (
              <p className="mt-2 rounded-xl bg-red-50 p-3 text-xs text-red-700">
                Active incident reason: {config.emergencyStopReason}
              </p>
            )}
            {canManage && (
              <div className="mt-4 space-y-3">
                <input
                  placeholder="Incident reason / investigation summary"
                  value={emergencyReason}
                  onChange={(e) => setEmergencyReason(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-sm text-ink"
                />
                {config.emergencyStopActive && (
                  <input
                    placeholder='Type "AUTHORIZE PETITION REACTIVATION" to reopen (independent approver required)'
                    value={reactivatePhrase}
                    onChange={(e) => setReactivatePhrase(e.target.value)}
                    className="w-full rounded-xl px-3 py-2 text-sm text-ink"
                  />
                )}
                <button
                  type="button"
                  onClick={async () => {
                    setError(null);
                    try {
                      await api.adminClarionPetitionsEmergencyStop({
                        active: !config.emergencyStopActive,
                        reason: emergencyReason.trim(),
                        ownerConfirmation: config.emergencyStopActive ? reactivatePhrase.trim() : undefined,
                      });
                      setEmergencyReason("");
                      setReactivatePhrase("");
                      await load();
                    } catch (err) {
                      setError(errorMessage(err));
                    }
                  }}
                  className={`rounded-full px-4 py-2 text-xs font-bold ${
                    config.emergencyStopActive ? "bg-green text-white" : "bg-red-600 text-white"
                  }`}
                >
                  {config.emergencyStopActive ? "Authorize Reactivation" : "Activate Emergency Stop & Revoke Tokens"}
                </button>
              </div>
            )}
          </section>
        </form>
      )}

      {tab === "exports" && (
        <section className={CARD}>
          <SectionHead
            icon={<Lock className="h-5 w-5" />}
            title="Restricted Register Export Approvals (Two-Person Control)"
            hint="Requester can NEVER approve their own export. Approval binds to package hash, recipient, field scope, consent snapshot, and short-lived expiry."
          />
          {exportRequests.length === 0 ? (
            <p className="text-sm text-ink-500">No restricted export requests yet.</p>
          ) : (
            <div className="space-y-3">
              {exportRequests.map((req) => (
                <div key={req.id} className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-ink">
                      {req.petitionTitle ?? req.petitionId} · {req.packageCode ?? req.packageId}
                    </p>
                    <Pill tone={req.status === "approved" ? "green" : "grey"}>{req.status.replace(/_/g, " ")}</Pill>
                  </div>
                  <p className="mt-1 text-xs text-ink-500">
                    Recipient: {req.recipientAuthorityName} {req.recipientOffice ? `(${req.recipientOffice})` : ""} · Requester: {req.requestedByUserId} · Scope: {req.fieldScope.join(", ")}
                  </p>
                  <p className="mt-1 text-xs text-ink">Purpose: {req.purpose}</p>
                  <p className="mt-1 text-[11px] text-ink-500">Package hash: {req.packageHash.slice(0, 20)}…</p>
                  {req.status === "pending_approval" && canManage && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <input
                        placeholder="Independent review audit note"
                        value={decisionNotes[req.id] ?? ""}
                        onChange={(e) => setDecisionNotes({ ...decisionNotes, [req.id]: e.target.value })}
                        className="min-w-[220px] flex-1 rounded-xl px-3 py-1.5 text-xs text-ink"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          setError(null);
                          try {
                            await api.adminClarionPetitionsDecideExportRequest(req.id, {
                              decision: "approved",
                              note: (decisionNotes[req.id] || "").trim() || "Independently verified and approved.",
                            });
                            await load();
                          } catch (err) {
                            setError(errorMessage(err));
                          }
                        }}
                        className="rounded-full bg-gold px-3 py-1.5 text-xs font-bold text-ink"
                      >
                        Approve disclosure
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setError(null);
                          try {
                            await api.adminClarionPetitionsDecideExportRequest(req.id, {
                              decision: "rejected",
                              note: (decisionNotes[req.id] || "").trim() || "Rejected during review.",
                            });
                            await load();
                          } catch (err) {
                            setError(errorMessage(err));
                          }
                        }}
                        className="rounded-full bg-red-600 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                  {req.status === "approved" && canManage && (
                    <div className="mt-3">
                      <button
                        type="button"
                        onClick={async () => {
                          setError(null);
                          try {
                            await api.adminClarionPetitionsRevokeExportRequest(req.id, "Revoked by admin");
                            await load();
                          } catch (err) {
                            setError(errorMessage(err));
                          }
                        }}
                        className="rounded-full bg-red-600 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        Revoke access now
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === "moderation" && (
        <div className="space-y-6">
          <section className={CARD}>
            <SectionHead
              icon={<FileText className="h-5 w-5" />}
              title="Evidence Privacy Moderation Queue"
              hint="Uploaded evidence stays hidden from the public until privacy-reviewed and approved."
            />
            {evidenceQueue.length === 0 ? (
              <p className="text-sm text-ink-500">No evidence items queued.</p>
            ) : (
              <div className="space-y-3">
                {evidenceQueue.map((ev) => (
                  <div key={ev.id} className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold text-ink">
                        {ev.petitionTitle} · {ev.title} ({ev.kind})
                      </p>
                      <Pill tone={ev.moderationStatus === "approved" ? "green" : "grey"}>{ev.moderationStatus}</Pill>
                    </div>
                    {ev.description && <p className="mt-1 text-xs text-ink-500">{ev.description}</p>}
                    {ev.moderationStatus === "pending" && canManage && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {(["approved", "redacted", "rejected"] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={async () => {
                              setError(null);
                              try {
                                await api.adminClarionPetitionsApproveEvidence(ev.id, {
                                  moderationStatus: st,
                                  note: `Marked ${st} by admin`,
                                });
                                await load();
                              } catch (err) {
                                setError(errorMessage(err));
                              }
                            }}
                            className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                              st === "approved" ? "bg-gold text-ink" : "bg-ink/10 text-ink"
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className={CARD}>
            <SectionHead
              icon={<AlertTriangle className="h-5 w-5" />}
              title="Lawful Moderation & Abuse Reports"
              hint="Review reported privacy leaks, impersonation, or misleading claims without suppressing legitimate viewpoints."
            />
            {reports.length === 0 ? (
              <p className="text-sm text-ink-500">No reports filed.</p>
            ) : (
              <div className="space-y-3">
                {reports.map((rep) => (
                  <div key={rep.id} className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold text-ink">
                        {rep.petitionTitle ?? rep.petitionId} · {rep.category.replace(/_/g, " ")}
                      </p>
                      <Pill tone={rep.status === "pending" ? "grey" : "green"}>{rep.status}</Pill>
                    </div>
                    <p className="mt-1 text-xs text-ink">{rep.reason}</p>
                    {rep.status === "pending" && canManage && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {(["reviewed", "action_taken", "dismissed"] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={async () => {
                              setError(null);
                              try {
                                await api.adminClarionPetitionsDecideReport(rep.id, {
                                  status: st,
                                  note: `Resolved as ${st}`,
                                });
                                await load();
                              } catch (err) {
                                setError(errorMessage(err));
                              }
                            }}
                            className="rounded-full bg-gold px-3 py-1.5 text-xs font-bold text-ink"
                          >
                            {st.replace(/_/g, " ")}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {config && tab === "authorities" && (
        <form onSubmit={saveConfig} className="space-y-6 pb-12">
          <section className={CARD}>
            <SectionHead
              icon={<Users className="h-5 w-5" />}
              title="Receiving Authorities Directory"
              hint="Never mark an authority as verified until the office confirms responsibility and accepted submission format."
            />
            <div className="space-y-3">
              {config.authoritiesDirectory.map((auth, idx) => (
                <div key={auth.id} className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-ink">{auth.name}</p>
                      <p className="text-xs text-ink-500">
                        {auth.office} · {auth.areaLabel} · {auth.environment.toUpperCase()}
                      </p>
                    </div>
                    <select
                      disabled={!canManage}
                      value={auth.confirmationStatus}
                      onChange={(e) => {
                        const next = [...config.authoritiesDirectory];
                        next[idx] = {
                          ...auth,
                          confirmationStatus: e.target.value as AuthorityDirectoryEntry["confirmationStatus"],
                        };
                        setConfig({ ...config, authoritiesDirectory: next });
                      }}
                      className="rounded-xl px-3 py-1.5 text-xs font-semibold text-ink"
                    >
                      <option value="unconfirmed">Unconfirmed</option>
                      <option value="verified">Verified</option>
                      <option value="unresolved">Unresolved</option>
                    </select>
                  </div>
                  {auth.notes && <p className="mt-2 text-xs text-ink-500">{auth.notes}</p>}
                </div>
              ))}
            </div>

            {canManage && (
              <div className="mt-4 space-y-3 rounded-2xl border border-ink/10 p-4">
                <p className="text-xs font-bold text-ink">Add authority to directory</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    placeholder="Authority name"
                    value={newAuth.name}
                    onChange={(e) => setNewAuth({ ...newAuth, name: e.target.value })}
                    className="rounded-xl px-3 py-2 text-sm text-ink"
                  />
                  <input
                    placeholder="Responsible office / committee"
                    value={newAuth.office}
                    onChange={(e) => setNewAuth({ ...newAuth, office: e.target.value })}
                    className="rounded-xl px-3 py-2 text-sm text-ink"
                  />
                  <input
                    placeholder="Area label (e.g. Entebbe Municipality)"
                    value={newAuth.areaLabel}
                    onChange={(e) => setNewAuth({ ...newAuth, areaLabel: e.target.value })}
                    className="rounded-xl px-3 py-2 text-sm text-ink"
                  />
                  <select
                    value={newAuth.environment}
                    onChange={(e) =>
                      setNewAuth({ ...newAuth, environment: e.target.value as "practice" | "live" })
                    }
                    className="rounded-xl px-3 py-2 text-sm text-ink"
                  >
                    <option value="practice">Practice directory</option>
                    <option value="live">Live directory</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={addAuthority}
                  className="rounded-full bg-gold px-4 py-2 text-xs font-bold text-ink"
                >
                  Add authority (save below to persist)
                </button>
              </div>
            )}
          </section>

          <section className={CARD}>
            <SectionHead
              icon={<FileText className="h-5 w-5" />}
              title="Legal Format Profiles (Rule 31 & Appendix F)"
              hint="Electronic assent must stay marked unconfirmed until the receiving authority formally confirms acceptance."
            />
            <div className="space-y-3">
              {config.legalFormatProfiles.map((p) => (
                <div key={p.id} className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-ink">{p.name}</p>
                    <Pill tone={p.confirmationStatus === "confirmed" ? "green" : "grey"}>
                      {p.confirmationStatus.toUpperCase()}
                    </Pill>
                  </div>
                  <p className="mt-1 text-xs text-ink-500">{p.disclaimer}</p>
                </div>
              ))}
            </div>
          </section>

          {authorityRequests.length > 0 && (
            <section className={CARD}>
              <SectionHead
                icon={<Users className="h-5 w-5" />}
                title="Pending Organizer Authority Requests"
                hint="Verify jurisdiction, office, and contact channel before adding to the directory."
              />
              <div className="space-y-3">
                {authorityRequests.map((req) => (
                  <div key={req.id} className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold text-ink">{req.authorityName} ({req.level})</p>
                      <Pill tone={req.status === "approved" ? "green" : "grey"}>{req.status}</Pill>
                    </div>
                    <p className="mt-1 text-xs text-ink-500">{req.office || "Office unspecified"} · {req.areaLabel} · {req.environment.toUpperCase()}</p>
                    {req.notes && <p className="mt-1 text-xs text-ink">{req.notes}</p>}
                    {req.status === "pending" && canManage && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" onClick={async () => { setError(null); try { await api.adminClarionPetitionsDecideAuthorityRequest(req.id, { decision: "approved", note: "Added as unconfirmed pending office reply", confirmationStatus: "unconfirmed" }); await load(); } catch (err) { setError(errorMessage(err)); } }} className="rounded-full bg-gold px-3 py-1.5 text-xs font-bold text-ink">Approve (unconfirmed)</button>
                        <button type="button" onClick={async () => { setError(null); try { await api.adminClarionPetitionsDecideAuthorityRequest(req.id, { decision: "rejected", note: "Insufficient authority details" }); await load(); } catch (err) { setError(errorMessage(err)); } }} className="rounded-full bg-red-600 px-3 py-1.5 text-xs font-bold text-white">Reject</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {canManage && <SettingsSaveBar busy={saving} error={null} saved={saved} />}
        </form>
      )}

      {tab === "reviews" && (
        <section className={CARD}>
          <SectionHead
            icon={<ShieldCheck className="h-5 w-5" />}
            title="Shared-Phone, Duplicate, Assisted Verification & Appeal Queue"
            hint="Pending items never inflate eligible counts until explicitly approved with an audit note."
          />
          {reviews.length === 0 ? (
            <p className="text-sm text-ink-500">No review items right now.</p>
          ) : (
            <div className="space-y-3">
              {reviews.map((r) => (
                <div key={r.id} className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-ink">
                      {r.petitionTitle} · <span className="uppercase">{r.kind.replace(/_/g, " ")}</span>
                    </p>
                    <Pill tone={r.status === "approved" ? "green" : "grey"}>{r.status}</Pill>
                  </div>
                  {r.signerRef && (
                    <p className="mt-1 text-xs text-ink-500">
                      Signer: {r.signerName} ({r.signerRef})
                    </p>
                  )}
                  <p className="mt-1 text-xs text-ink">{r.reason}</p>
                  {r.decisionNote && <p className="mt-1 text-xs text-ink-500">Decision note: {r.decisionNote}</p>}
                  {r.status === "pending" && canManage && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <input
                        placeholder="Audit reason / decision note"
                        value={decisionNotes[r.id] ?? ""}
                        onChange={(e) => setDecisionNotes({ ...decisionNotes, [r.id]: e.target.value })}
                        className="min-w-[220px] flex-1 rounded-xl px-3 py-1.5 text-xs text-ink"
                      />
                      <button
                        type="button"
                        onClick={() => void handleDecide(r.id, "approved")}
                        className="rounded-full bg-gold px-3 py-1.5 text-xs font-bold text-ink"
                      >
                        Approve eligible
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDecide(r.id, "rejected")}
                        className="rounded-full bg-red-600 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab==="retention"&&<div className="space-y-6">
        <section className={CARD}>
          <SectionHead icon={<FileText className="h-5 w-5"/>} title="Post-Submission Authority Correction & Withdrawal Requests" hint="Track documented correction/withdrawal notices to confirmed authorities after handover. Peebee never contacts authorities automatically."/>
          {postSubRequests.length === 0 ? (
            <p className="text-sm text-ink-500">No post-submission authority requests.</p>
          ) : (
            <div className="space-y-3">
              {postSubRequests.map((r) => (
                <div key={r.id} className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-ink">{r.petitionTitle ?? r.petitionId} · {r.kind.toUpperCase()} ({r.signerRef})</p>
                    <Pill tone={r.status === "acknowledged_by_authority" ? "green" : "grey"}>{r.status.replace(/_/g, " ")}</Pill>
                  </div>
                  <p className="mt-1 text-xs text-ink-500">Recipient: {r.recipientAuthorityName} · {r.verifiedProcedure}</p>
                  <p className="mt-1 text-xs text-ink">{r.minimumDisclosureSummary}</p>
                  {canManage && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {(["approved_for_dispatch", "dispatched_manually", "declined_by_authority", "unresolved"] as PostSubmissionRequestStatus[]).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={async () => {
                            setError(null);
                            try {
                              await api.adminClarionPetitionsUpdatePostSubmissionRequest(r.id, {
                                status: st,
                                dispositionNote: `Status updated to ${st}`,
                              });
                              await load();
                            } catch (err) {
                              setError(errorMessage(err));
                            }
                          }}
                          className="rounded-full bg-gold px-3 py-1.5 text-xs font-bold text-ink"
                        >
                          {st.replace(/_/g, " ")}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className={CARD}><SectionHead icon={<ShieldCheck className="h-5 w-5"/>} title="Retention & legal holds" hint="Closure-anchored deadlines. Only due synthetic registers can be disposed here; no live disposal is enabled."/>
      {retention.length===0&&<p className="text-sm text-ink-500">No terminal petition retention cases.</p>}
      {retention.map(r=><div key={r.petitionId} className="mt-3 rounded-2xl bg-[rgb(var(--surface-muted))] p-3"><strong>{r.title}</strong><p className="text-sm">{r.environment} · Due {r.dueAt} · {r.purgedAt?"Disposed":r.holdReason?"On hold":"Retained"}</p>{!r.purgedAt&&canManage&&<div className="flex flex-wrap gap-2"><input aria-label="Hold reason" placeholder="Legal hold reason" value={retentionNotes[r.petitionId]??""} onChange={e=>setRetentionNotes({...retentionNotes,[r.petitionId]:e.target.value})}/><button type="button" onClick={async()=>{try{await api.adminClarionPetitionRetentionHold(r.petitionId,retentionNotes[r.petitionId]??"");await load();}catch(e){setError(errorMessage(e));}}}>Apply hold</button>{r.holdReason&&<button type="button" onClick={async()=>{try{await api.adminClarionPetitionRetentionHold(r.petitionId,null);await load();}catch(e){setError(errorMessage(e));}}}>Release hold</button>}{r.environment==="practice"&&!r.holdReason&&loadedAtMs>0&&Date.parse(r.dueAt.replace(" ","T")+"Z")<=loadedAtMs&&<button type="button" className="text-red-700" onClick={async()=>{if(!window.confirm("Dispose this due synthetic register permanently? Historical counts are retained."))return;try{await api.adminClarionPetitionDisposePracticeRegister(r.petitionId);await load();}catch(e){setError(errorMessage(e));}}}>Dispose due synthetic register</button>}</div>}</div>)}
      </section>
      </div>}
      {tab === "audit" && (
        <section className={CARD}>
          <SectionHead
            icon={<ClipboardCheck className="h-5 w-5" />}
            title="Restricted Register & Export Audit Log"
            hint="Every register view, PDF generation, download, and moderation decision is logged."
          />
          {auditEntries.length === 0 ? (
            <p className="text-sm text-ink-500">No audit entries yet.</p>
          ) : (
            <div className="space-y-2">
              {auditEntries.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[rgb(var(--surface-muted))] px-3 py-2 text-xs">
                  <div>
                    <span className="font-bold text-ink">{a.action}</span> ·{" "}
                    <span className="text-ink-500">
                      {a.actorRole} ({a.actorUserId ?? "public"})
                    </span>
                    {a.purpose && <p className="text-ink-500">Purpose: {a.purpose}</p>}
                  </div>
                  <span className="text-ink-500">{a.createdAt}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </SettingsPageShell>
  );
}
