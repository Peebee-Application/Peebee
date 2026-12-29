"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../../lib/api";

type VaultDocType = "lab_result" | "imaging" | "vaccination_card" | "allergy_card" | "discharge_summary" | "other";

export function HealthVaultPanel() {
  const [sandboxMode, setSandboxMode] = useState(false);
  const [docs, setDocs] = useState<Array<{ id: string; document_type: string; title: string; issuer_name: string; issued_date: string | null; created_at: string }>>([]);
  const [logs, setLogs] = useState<Array<{ id: string; actor_name: string; action: string; created_at: string }>>([]);
  const [docType, setDocType] = useState<VaultDocType>("lab_result");
  const [title, setTitle] = useState("");
  const [issuer, setIssuer] = useState("");
  const [practitionerId, setPractitionerId] = useState("");
  const [activeGrant, setActiveGrant] = useState<{ id: string; pass_code: string; expires_at: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [docRes, logRes] = await Promise.all([
        api.careVaultDocuments(sandboxMode).catch((e) => {
          setError(errorMessage(e));
          return { documents: [] };
        }),
        api.careVaultAccessLogs().catch(() => ({ logs: [] })),
      ]);
      setDocs(docRes.documents ?? []);
      setLogs(logRes.logs ?? []);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [sandboxMode]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await api.careUploadVaultDocument({
        document_type: docType,
        title: title.trim(),
        issuer_name: issuer.trim(),
        storage_key: `vault/${Date.now()}_${title.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_")}.pdf`,
        is_synthetic_sandbox: sandboxMode,
      });
      setTitle("");
      setIssuer("");
      setNotice("Document saved to your encrypted Health Vault.");
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleCreatePass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!practitionerId.trim()) return;
    setError(null);
    setNotice(null);
    try {
      const grant = await api.careCreateShareGrant({
        practitioner_id: practitionerId.trim(),
        scopes: ["lab_result", "allergy_card", "imaging"],
        duration_minutes: 120,
        is_synthetic_sandbox: sandboxMode,
      });
      setActiveGrant(grant);
      setNotice(`2-hour Share Pass created: ${grant.pass_code}. Revocable anytime.`);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 space-y-2">
        <p className="font-semibold">Phase 2 Clinical Feature — Server-Gated OFF in Production</p>
        <p>
          The Longitudinal Patient Health Vault & Time-Limited Consent Sharing are disabled in live production pending Uganda PDPO & UMDPC approvals.
          Authorized reviewers can test with synthetic data only when Admin enables <code>care_sandbox_mode_enabled</code>.
        </p>
        <label className="inline-flex items-center gap-2 font-medium">
          <input type="checkbox" checked={sandboxMode} onChange={(e) => setSandboxMode(e.target.checked)} />
          <span>Use Synthetic Sandbox Request Mode</span>
        </label>
      </div>

      {notice && <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</div>}
      {error && <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</div>}

      <form onSubmit={handleUpload} className="rounded-2xl bg-[var(--surface-1,#fff)] p-4 shadow-sm space-y-3">
        <h2 className="text-base font-semibold">Add Record to Health Vault</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <select value={docType} onChange={(e) => setDocType(e.target.value as VaultDocType)} className="rounded-xl px-3 py-2 text-sm">
            <option value="lab_result">Lab Result</option>
            <option value="imaging">Imaging / X-Ray</option>
            <option value="vaccination_card">Vaccination Card</option>
            <option value="allergy_card">Allergy Card</option>
            <option value="discharge_summary">Discharge Summary</option>
          </select>
          <div className="field-box rounded-xl px-3 py-2">
            <input type="text" required placeholder="Document title (e.g. CBC Lab)" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full text-sm outline-none" />
          </div>
          <div className="field-box rounded-xl px-3 py-2">
            <input type="text" placeholder="Issuing facility" value={issuer} onChange={(e) => setIssuer(e.target.value)} className="w-full text-sm outline-none" />
          </div>
        </div>
        <button type="submit" className="rounded-xl bg-[var(--ink,#18181b)] px-4 py-2 text-xs font-medium text-white">
          Save to Vault
        </button>
      </form>

      <div className="rounded-2xl bg-[var(--surface-1,#fff)] p-4 shadow-sm space-y-3">
        <h2 className="text-base font-semibold">Time-Limited Clinician Share Pass (2 Hours)</h2>
        <form onSubmit={handleCreatePass} className="flex flex-wrap gap-2">
          <div className="field-box flex-1 rounded-xl px-3 py-2">
            <input type="text" required placeholder="Verified Practitioner ID (e.g. prac_care_doc_sarah)" value={practitionerId} onChange={(e) => setPractitionerId(e.target.value)} className="w-full text-sm outline-none" />
          </div>
          <button type="submit" className="rounded-xl bg-[var(--ink,#18181b)] px-4 py-2 text-xs font-medium text-white">
            Generate 2h Pass
          </button>
        </form>
        {activeGrant && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs">
            <div>
              <p className="font-semibold">Pass Code: {activeGrant.pass_code}</p>
              <p>Expires: {activeGrant.expires_at}</p>
            </div>
            <button
              type="button"
              onClick={async () => {
                await api.careRevokeShareGrant(activeGrant.id);
                setActiveGrant(null);
                setNotice("Share pass revoked immediately.");
                await load();
              }}
              className="rounded-lg border border-red-300 bg-white px-3 py-1 font-medium text-red-700"
            >
              Revoke Now
            </button>
          </div>
        )}
      </div>

      <div className="rounded-2xl bg-[var(--surface-1,#fff)] p-4 shadow-sm space-y-2">
        <h2 className="text-base font-semibold">Stored Documents ({docs.length})</h2>
        {docs.length === 0 ? (
          <p className="text-xs text-[var(--ink-muted,#666)]">No documents visible.</p>
        ) : (
          docs.map((d) => (
            <div key={d.id} className="rounded-xl border p-3 text-xs">
              <p className="font-semibold">{d.title} ({d.document_type.replace("_", " ")})</p>
              <p className="text-[var(--ink-muted,#666)]">{d.issuer_name || "Self-uploaded"} · {d.created_at}</p>
            </div>
          ))
        )}
      </div>

      <div className="rounded-2xl bg-[var(--surface-1,#fff)] p-4 shadow-sm space-y-2">
        <h2 className="text-base font-semibold">Immutable Vault Access Log ({logs.length})</h2>
        {logs.length === 0 ? (
          <p className="text-xs text-[var(--ink-muted,#666)]">No access events recorded yet.</p>
        ) : (
          logs.slice(0, 10).map((l) => (
            <div key={l.id} className="text-xs text-[var(--ink-muted,#555)]">
              <strong>{l.actor_name}</strong> · {l.action} · {l.created_at}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
