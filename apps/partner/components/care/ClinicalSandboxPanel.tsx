"use client";

import { useState } from "react";
import type { CarePartnerFacility, CarePartnerPractitioner } from "@peebee/shared";
import { api, errorMessage } from "../../lib/api";

/**
 * Phase 2 Clinical Sandbox Desk for verified practitioners & regulator demos.
 * All endpoints are strictly server-gated OFF in production (`403`) unless Admin
 * enables `care_sandbox_mode_enabled` and requests carry `is_synthetic_sandbox: true`.
 */
export function ClinicalSandboxPanel({
  practitioner,
  facilities,
}: {
  practitioner: CarePartnerPractitioner | null;
  facilities: CarePartnerFacility[];
}) {
  const [passCode, setPassCode] = useState("");
  const [sharedDocs, setSharedDocs] = useState<Array<{ id: string; document_type: string; title: string; issuer_name: string; created_at: string }>>([]);
  const [patientUserId, setPatientUserId] = useState("");
  const [chiefComplaint, setChiefComplaint] = useState("");
  const [clinicalNotes, setClinicalNotes] = useState("");
  const [encounterId, setEncounterId] = useState("");
  const [medName, setMedName] = useState("Paracetamol 500mg");
  const [medQty, setMedQty] = useState("10");
  const [rxResult, setRxResult] = useState<{ rx_ref: string; discreet_sms_code: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const facilityId = facilities[0]?.id ?? "";

  return (
    <section className="space-y-5">
      <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 space-y-1">
        <p className="font-semibold">Phase 2 Clinical Sandbox Desk — Server-Gated OFF in Production</p>
        <p>
          For UMDPC / MoH / NDA / PDPO regulator demonstrations using strictly synthetic records. Live production requests are rejected server-side with HTTP 403 until formal approvals are recorded.
        </p>
      </div>

      {notice && <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</div>}
      {error && <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</div>}

      <div className="rounded-2xl bg-white p-5 shadow-sm space-y-3">
        <h2 className="text-base font-semibold">Open Patient Time-Limited Vault Share Pass</h2>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            setNotice(null);
            try {
              const res = await api.careVaultOpenSharedPass(passCode.trim(), true);
              setSharedDocs(res.documents ?? []);
              setNotice(`Opened share pass (expires ${res.expires_at}). Access logged immutably for the patient.`);
            } catch (err) {
              setError(errorMessage(err));
              setSharedDocs([]);
            }
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            type="text"
            required
            placeholder="Share Pass Code (e.g. PASS-XXXXXX)"
            value={passCode}
            onChange={(e) => setPassCode(e.target.value)}
            className="flex-1 rounded-xl border px-3 py-2 text-sm"
          />
          <button type="submit" className="rounded-xl bg-neutral-900 px-4 py-2 text-xs font-medium text-white">
            Open Shared Vault
          </button>
        </form>
        {sharedDocs.length > 0 && (
          <div className="space-y-1.5">
            {sharedDocs.map((d) => (
              <div key={d.id} className="rounded-xl border p-3 text-xs">
                <p className="font-semibold">{d.title} ({d.document_type})</p>
                <p className="text-neutral-500">{d.issuer_name || "Patient uploaded"} · {d.created_at}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!practitioner || !facilityId) {
              setError("Verified practitioner profile and facility required.");
              return;
            }
            setError(null);
            setNotice(null);
            try {
              const enc = await api.careClinicalCreateEncounter({
                patient_user_id: patientUserId.trim(),
                practitioner_id: practitioner.id,
                facility_id: facilityId,
                encounter_type: "in_person",
                chief_complaint: chiefComplaint.trim(),
                is_synthetic_sandbox: true,
              });
              setEncounterId(enc.id);
              if (clinicalNotes.trim()) {
                await api.careClinicalSignNotes(enc.id, {
                  clinical_notes_encrypted: clinicalNotes.trim(),
                  status: "completed",
                  is_synthetic_sandbox: true,
                });
              }
              setNotice(`Synthetic encounter ${enc.id} created & signed.`);
            } catch (err) {
              setError(errorMessage(err));
            }
          }}
          className="rounded-2xl bg-white p-5 shadow-sm space-y-3"
        >
          <h2 className="text-base font-semibold">Synthetic Encounter & Clinician Notes</h2>
          <input type="text" required placeholder="Synthetic Patient User ID (e.g. prac_cust_amina)" value={patientUserId} onChange={(e) => setPatientUserId(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
          <input type="text" placeholder="Chief complaint (synthetic)" value={chiefComplaint} onChange={(e) => setChiefComplaint(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
          <textarea rows={3} placeholder="Clinician assessment notes (synthetic)" value={clinicalNotes} onChange={(e) => setClinicalNotes(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
          <button type="submit" className="rounded-xl bg-neutral-900 px-4 py-2 text-xs font-medium text-white">
            Create & Sign Synthetic Encounter
          </button>
        </form>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!practitioner || !facilityId || !encounterId) {
              setError("Create or enter a synthetic encounter ID first.");
              return;
            }
            setError(null);
            setNotice(null);
            try {
              const rx = await api.careClinicalCreatePrescription({
                encounter_id: encounterId.trim(),
                patient_user_id: patientUserId.trim(),
                practitioner_id: practitioner.id,
                prescriber_reg_number: practitioner.registration_number,
                facility_id: facilityId,
                medications: [{ name: medName.trim(), qty: Number(medQty) || 1 }],
                valid_until: new Date(Date.now() + 14 * 86400 * 1000).toISOString().slice(0, 10),
                is_synthetic_sandbox: true,
              });
              setRxResult(rx);
              setNotice(`Synthetic prescription ${rx.rx_ref} issued. Discreet SMS contains ref only.`);
            } catch (err) {
              setError(errorMessage(err));
            }
          }}
          className="rounded-2xl bg-white p-5 shadow-sm space-y-3"
        >
          <h2 className="text-base font-semibold">Synthetic Digital Prescription</h2>
          <input type="text" required placeholder="Encounter ID" value={encounterId} onChange={(e) => setEncounterId(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
          <div className="grid grid-cols-3 gap-2">
            <input type="text" required placeholder="Medication" value={medName} onChange={(e) => setMedName(e.target.value)} className="col-span-2 rounded-xl border px-3 py-2 text-sm" />
            <input type="number" required placeholder="Qty" value={medQty} onChange={(e) => setMedQty(e.target.value)} className="rounded-xl border px-3 py-2 text-sm" />
          </div>
          <button type="submit" className="rounded-xl bg-neutral-900 px-4 py-2 text-xs font-medium text-white">
            Issue Synthetic Rx
          </button>
          {rxResult && (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs">
              <p className="font-semibold">Rx Ref: {rxResult.rx_ref}</p>
              <p>Discreet Pharmacy Code: <code>{rxResult.discreet_sms_code}</code></p>
            </div>
          )}
        </form>
      </div>
    </section>
  );
}
