"use client";

import { useEffect, useState } from "react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "";

export default function PartnerCarePage() {
  const [plans, setPlans] = useState<Array<{ code: string; name: string; monthly_fee_ugx: number; sms_allowance: number }>>([]);
  const [facilityName, setFacilityName] = useState("");
  const [facilityType, setFacilityType] = useState<"hospital" | "clinic" | "consulting_room">("clinic");
  const [licenseNumber, setLicenseNumber] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  useEffect(() => {
    const token = typeof window !== "undefined" ? localStorage.getItem("peebee_token") : null;
    if (!token) return;
    fetch(`${API_BASE}/v1/care/partner/subscriptions/plans`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((d) => setPlans(d.plans ?? []))
      .catch(() => setPlans([]));
  }, []);

  const registerFacility = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = localStorage.getItem("peebee_token");
    if (!token) {
      setStatusMsg("Please sign in to register a facility.");
      return;
    }
    const res = await fetch(`${API_BASE}/v1/care/partner/facilities`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: facilityName,
        facility_type: facilityType,
        license_number: licenseNumber,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg(data.error ?? "Registration failed.");
      return;
    }
    setStatusMsg(`Facility submitted for verification (ID: ${data.id}).`);
    setFacilityName("");
    setLicenseNumber("");
  };

  return (
    <main className="mx-auto max-w-4xl px-4 py-6 space-y-6">
      <h1 className="text-2xl font-bold">Peebee Care — Partner Desk</h1>

      {statusMsg && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {statusMsg}
        </div>
      )}

      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Register Facility / Consulting Room</h2>
        <form onSubmit={registerFacility} className="space-y-3">
          <input
            type="text"
            required
            placeholder="Facility or Consulting Room Name"
            value={facilityName}
            onChange={(e) => setFacilityName(e.target.value)}
            className="w-full rounded-xl border px-3 py-2 text-sm"
          />
          <select
            value={facilityType}
            onChange={(e) => setFacilityType(e.target.value as "hospital" | "clinic" | "consulting_room")}
            className="w-full rounded-xl border px-3 py-2 text-sm"
          >
            <option value="clinic">Clinic</option>
            <option value="hospital">Hospital</option>
            <option value="consulting_room">Independent Consulting Room</option>
          </select>
          <input
            type="text"
            required
            placeholder="UMDPC / MoH License Number"
            value={licenseNumber}
            onChange={(e) => setLicenseNumber(e.target.value)}
            className="w-full rounded-xl border px-3 py-2 text-sm"
          />
          <button type="submit" className="rounded-xl bg-neutral-900 px-4 py-2 text-sm font-medium text-white">
            Submit for Verification
          </button>
        </form>
      </section>

      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Software Subscription Packages</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {plans.map((p) => (
            <div key={p.code} className="rounded-xl border p-4">
              <h3 className="font-semibold">{p.name}</h3>
              <p className="text-sm text-neutral-600">
                UGX {Number(p.monthly_fee_ugx).toLocaleString()} / month
              </p>
              <p className="text-xs text-neutral-500">{p.sms_allowance} SMS included</p>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
