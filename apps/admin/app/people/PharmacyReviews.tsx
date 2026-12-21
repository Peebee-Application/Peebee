"use client";

import { useEffect, useState } from "react";
import { api, errorMessage } from "../../lib/api";

type Application = Awaited<ReturnType<typeof api.pharmacyReviewQueue>>["applications"][number];

export function PharmacyReviews() {
  const [rows, setRows] = useState<Application[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    api
      .pharmacyReviewQueue()
      .then(({ applications }) => {
        if (active) setRows(applications);
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refresh]);
  return (
    <details className="rounded-2xl border border-[var(--border-faint)] p-4">
      <summary className="cursor-pointer font-bold">Pharmacy licences awaiting review{!loading && !error && ` (${rows.length})`}</summary>
      <button type="button" disabled={loading} onClick={() => {
        setLoading(true);
        setRows([]);
        setRefresh((n) => n + 1);
      }} className="my-3 underline disabled:opacity-50">
        {error ? "Try again" : "Refresh queue"}
      </button>
      {loading && <p role="status">Loading pharmacy licences…</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && !error && rows.map((row) => (
        <Review key={row.id} row={row} done={() => setRows((list) => list.filter((item) => item.id !== row.id))} />
      ))}
    </details>
  );
}

function Review({ row, done }: { row: Application; done: () => void }) {
  const [photo, setPhoto] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo);
    },
    [photo],
  );
  async function act(decision: "approved" | "returned" | "view") {
    setBusy(true);
    setError("");
    try {
      if (decision === "view") setPhoto(URL.createObjectURL(await api.pharmacyLicencePhoto(row.id)));
      else {
        await api.reviewPharmacyLicence(row.id, decision, feedback.trim());
        done();
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="space-y-3 border-t border-[var(--border-faint)] py-4">
      <h3 className="font-bold">
        {row.name} · {row.business}
      </h3>
      <p>
        {row.address} · {row.licence_number} · {row.submitted_at} UTC
      </p>
      {photo ? (
        <>
          <a href={photo} target="_blank" rel="noreferrer" className="underline">
            View full licence photo
          </a>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo} alt="Submitted pharmacy licence" className="max-h-96 object-contain" />
          <label className="block">
            Corrections for applicant
            <textarea
              className="block w-full rounded-xl p-3"
              maxLength={500}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-3">
            <button
              disabled={busy || !!feedback.trim()}
              className="rounded-full bg-gold px-4 py-3 font-bold text-ink-gold disabled:opacity-50"
              onClick={() => void act("approved")}
            >
              Approve licence
            </button>
            <button
              disabled={busy || !feedback.trim()}
              className="underline disabled:opacity-50"
              onClick={() => void act("returned")}
            >
              Return for corrections
            </button>
          </div>
        </>
      ) : (
        <button disabled={busy} className="underline" onClick={() => void act("view")}>
          Review licence
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </article>
  );
}
