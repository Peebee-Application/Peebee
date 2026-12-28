"use client";

import { useEffect, useState } from "react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "";

export default function AdminCarePage() {
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const [pending, setPending] = useState<{ facilities: Array<{ id: string; name: string; license_number: string }>; practitioners: Array<{ id: string; full_name: string; registration_number: string }> }>({
    facilities: [],
    practitioners: [],
  });

  const loadData = () => {
    const token = typeof window !== "undefined" ? localStorage.getItem("peebee_token") : null;
    if (!token) return;
    fetch(`${API_BASE}/v1/care/admin/feature-flags`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((d) => setFlags(d.flags ?? {}))
      .catch(() => {});
    fetch(`${API_BASE}/v1/care/admin/verifications/pending`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((d) => setPending({ facilities: d.facilities ?? [], practitioners: d.practitioners ?? [] }))
      .catch(() => {});
  };

  useEffect(() => {
    loadData();
  }, []);

  const toggleFlag = async (key: string, val: boolean) => {
    const token = localStorage.getItem("peebee_token");
    if (!token) return;
    await fetch(`${API_BASE}/v1/care/admin/feature-flags`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ [key]: val }),
    });
    loadData();
  };

  return (
    <main className="mx-auto max-w-4xl px-4 py-6 space-y-6">
      <h1 className="text-2xl font-bold">Peebee Care — Admin Controls</h1>

      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Feature Gates (Phase 2 Clinical Default OFF)</h2>
        <div className="space-y-2">
          {Object.entries(flags).map(([k, v]) => (
            <label key={k} className="flex items-center justify-between rounded-xl border px-3 py-2 text-sm">
              <span>{k}</span>
              <input type="checkbox" checked={v} onChange={(e) => toggleFlag(k, e.target.checked)} />
            </label>
          ))}
        </div>
      </section>

      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Pending Verifications</h2>
        <p className="text-sm text-neutral-600">
          Facilities pending: {pending.facilities.length} · Practitioners pending: {pending.practitioners.length}
        </p>
      </section>
    </main>
  );
}
