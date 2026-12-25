"use client";

import { useCallback, useEffect, useState } from "react";
import {
  SCHOOL_LIVE_CAPABILITY_LABELS,
  SCHOOL_LIVE_CAPABILITY_SCOPES,
  type SchoolLiveAuthorizationsAdminView,
  type SchoolLiveCapabilityScope,
} from "@peebee/shared";
import { adminRequest, requestErrorMessage } from "../../../lib/admin-request";

export function SchoolLiveAuthorizations({ canManage, isSuperAdmin }: { canManage: boolean; isSuperAdmin: boolean }) {
  const [view, setView] = useState<SchoolLiveAuthorizationsAdminView | null>(null);
  const [schoolId, setSchoolId] = useState("");
  const [scope, setScope] = useState<SchoolLiveCapabilityScope>("foundations");
  const [validDays, setValidDays] = useState(180);
  const [institutionVerificationRef, setInstitutionVerificationRef] = useState("");
  const [safeguardingReadinessRef, setSafeguardingReadinessRef] = useState("");
  const [staffVerificationRef, setStaffVerificationRef] = useState("");
  const [dataProtectionRef, setDataProtectionRef] = useState("");
  const [incidentRecoveryRef, setIncidentRecoveryRef] = useState("");
  const [reason, setReason] = useState("");
  const [confirmId, setConfirmId] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const next = await adminRequest<SchoolLiveAuthorizationsAdminView>("/admin/schools/live-authorizations");
      setView(next);
    } catch (e) {
      setError(requestErrorMessage(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function propose() {
    if (!canManage || !schoolId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await adminRequest("/admin/schools/live-authorizations", {
        method: "POST",
        body: {
          schoolId,
          scope,
          validDays,
          institutionVerificationRef,
          safeguardingReadinessRef,
          staffVerificationRef,
          evidence: {
            institutionRegistrationRef: institutionVerificationRef,
            leadershipVerificationRef: staffVerificationRef,
            safeguardingPolicyRef: safeguardingReadinessRef,
            staffVettingRef: staffVerificationRef,
            dataProtectionRef: dataProtectionRef || "PDPO-VERIFIED",
            incidentRecoveryRef: incidentRecoveryRef || "IRP-VERIFIED",
          },
        },
      });
      setNotice("Live capability authorization proposed. A separate Super Admin must independently approve it.");
      await load();
    } catch (e) {
      setError(requestErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function decide(id: string, revision: number, decision: "approve" | "suspend" | "resume" | "revoke") {
    if (!isSuperAdmin || confirmId !== id || !reason.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await adminRequest(`/admin/schools/live-authorizations/${encodeURIComponent(id)}/${decision}`, {
        method: "POST",
        body: { revision, reason: reason.trim(), confirmed: true },
      });
      setConfirmId("");
      setReason("");
      setNotice(`Live authorization updated (${decision}).`);
      await load();
    } catch (e) {
      setError(requestErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!view?.ready) return null;

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-surface p-4 space-y-4">
      <div>
        <h2 className="font-bold text-lg">Live-school capability authorizations</h2>
        <p className="text-sm text-ink-500">
          Server-enforced per-institution, per-scope live access. All real school operations stay off by default until
          verified evidence and independent two-person Super Admin approval are active and unexpired.
        </p>
      </div>
      {error && <p role="alert" className="rounded-xl border border-red-300 p-3 text-sm text-red-600">{error}</p>}
      {notice && <p role="status" className="rounded-xl border p-3 text-sm">{notice}</p>}

      {canManage && (
        <div className="grid gap-3 md:grid-cols-2 border-t pt-3">
          <label className="text-sm font-semibold">
            Institution
            <select
              value={schoolId}
              onChange={(e) => setSchoolId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2"
            >
              <option value="">Select verified school</option>
              {view.schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.stages.join(", ")})
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold">
            Capability scope
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as SchoolLiveCapabilityScope)}
              className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2"
            >
              {SCHOOL_LIVE_CAPABILITY_SCOPES.map((sc) => (
                <option key={sc} value={sc}>
                  {SCHOOL_LIVE_CAPABILITY_LABELS[sc]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold">
            Institution verification ref
            <input
              value={institutionVerificationRef}
              onChange={(e) => setInstitutionVerificationRef(e.target.value)}
              placeholder="e.g. MOES-UG-2026-4410"
              className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2"
            />
          </label>
          <label className="text-sm font-semibold">
            Safeguarding readiness ref
            <input
              value={safeguardingReadinessRef}
              onChange={(e) => setSafeguardingReadinessRef(e.target.value)}
              placeholder="e.g. SG-POL-2026-01"
              className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2"
            />
          </label>
          <label className="text-sm font-semibold">
            Leadership & staff vetting ref
            <input
              value={staffVerificationRef}
              onChange={(e) => setStaffVerificationRef(e.target.value)}
              placeholder="e.g. VET-STAFF-2026-88"
              className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2"
            />
          </label>
          <label className="text-sm font-semibold">
            Validity (days)
            <input
              type="number"
              min={1}
              max={365}
              value={validDays}
              onChange={(e) => setValidDays(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2"
            />
          </label>
          <label className="text-sm font-semibold">
            Data protection ref
            <input
              value={dataProtectionRef}
              onChange={(e) => setDataProtectionRef(e.target.value)}
              placeholder="e.g. PDPO-UG-2026-12"
              className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2"
            />
          </label>
          <label className="text-sm font-semibold">
            Incident recovery ref
            <input
              value={incidentRecoveryRef}
              onChange={(e) => setIncidentRecoveryRef(e.target.value)}
              placeholder="e.g. IRP-SCHOOL-2026-04"
              className="mt-1 w-full rounded-xl border border-[var(--border)] px-3 py-2"
            />
          </label>
          <div className="md:col-span-2">
            <button
              type="button"
              disabled={busy || !schoolId || !institutionVerificationRef || !safeguardingReadinessRef || !staffVerificationRef}
              onClick={() => void propose()}
              className="rounded-xl bg-gold px-4 py-2.5 text-sm font-semibold text-black disabled:opacity-50"
            >
              Propose live authorization
            </button>
          </div>
        </div>
      )}

      <div className="space-y-3 border-t pt-3">
        {!view.authorizations.length && <p className="text-sm text-ink-500">No live school capability authorizations recorded.</p>}
        {view.authorizations.map((a) => (
          <article key={a.id} className="rounded-xl border border-[var(--border)] p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-sm">
                {a.schoolName ?? a.schoolId} · {SCHOOL_LIVE_CAPABILITY_LABELS[a.scope]}
              </p>
              <span className="rounded-full border px-2.5 py-0.5 text-xs font-semibold">
                {a.status} {a.effective ? "· active" : a.expired ? "· expired" : ""}
              </span>
            </div>
            <p className="text-xs text-ink-500">
              Reg: {a.institutionVerificationRef} · Safeguarding: {a.safeguardingReadinessRef} · Staff: {a.staffVerificationRef} · Expires {a.expiresAt} UTC
            </p>
            {isSuperAdmin && a.status !== "revoked" && (
              <div className="space-y-2 pt-1">
                <input
                  value={confirmId === a.id ? reason : ""}
                  onChange={(e) => {
                    setConfirmId(a.id);
                    setReason(e.target.value);
                  }}
                  placeholder="Independent review / suspension / revocation reason"
                  className="w-full rounded-xl border border-[var(--border)] px-3 py-1.5 text-sm"
                />
                <div className="flex flex-wrap gap-2">
                  {a.status === "proposed" && (
                    <button
                      type="button"
                      disabled={busy || confirmId !== a.id || reason.trim().length < 3}
                      onClick={() => void decide(a.id, a.revision, "approve")}
                      className="rounded-xl bg-gold px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50"
                    >
                      Approve independently
                    </button>
                  )}
                  {a.status === "approved" && (
                    <button
                      type="button"
                      disabled={busy || confirmId !== a.id || reason.trim().length < 3}
                      onClick={() => void decide(a.id, a.revision, "suspend")}
                      className="rounded-xl border px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                    >
                      Suspend
                    </button>
                  )}
                  {a.status === "suspended" && (
                    <button
                      type="button"
                      disabled={busy || confirmId !== a.id || reason.trim().length < 3}
                      onClick={() => void decide(a.id, a.revision, "resume")}
                      className="rounded-xl bg-gold px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50"
                    >
                      Resume
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy || confirmId !== a.id || reason.trim().length < 3}
                    onClick={() => void decide(a.id, a.revision, "revoke")}
                    className="rounded-xl border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-600 disabled:opacity-50"
                  >
                    Revoke permanently
                  </button>
                </div>
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
