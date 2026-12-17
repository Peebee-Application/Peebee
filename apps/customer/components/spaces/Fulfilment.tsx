"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Reservation, WorkService } from "@peebee/shared";
import { api, errorMessage } from "../../lib/api";
import { formatUgx } from "../../lib/order-display";

const button = "inline-flex items-center justify-center rounded-full border border-[var(--border-faint)] px-4 py-2 font-semibold";

export function MoveInKit({ booking }: { booking: Reservation }) {
  const kitLabel = (booking.detail.kit || "starter").replaceAll("_", " ");
  const productId = booking.detail.kit_product;

  return (
    <div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
      <p className="text-sm font-semibold">Move-in kit · {kitLabel}</p>
      {productId ? (
        <Link className={button} href={`/product/${encodeURIComponent(productId)}`}>
          Order {kitLabel} kit
        </Link>
      ) : (
        <p className="text-xs text-ink-500">
          This starter kit is not currently mapped to an active Marketplace item.
        </p>
      )}
    </div>
  );
}

export function StoragePickup({ booking }: { booking: Reservation }) {
  const serviceId = booking.detail.pickup_service;
  const [jobId, setJobId] = useState(booking.detail.pickup_job || "");
  const [jobStatus, setJobStatus] = useState(booking.detail.pickup_status || "");
  const [service, setService] = useState<WorkService | null>(null);
  const [destination, setDestination] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setJobId(booking.detail.pickup_job || "");
    setJobStatus(booking.detail.pickup_status || "");
  }, [booking.detail.pickup_job, booking.detail.pickup_status]);

  useEffect(() => {
    if (jobId || !serviceId) return;
    let active = true;
    setLoading(true);
    api
      .workCatalog()
      .then((res) => {
        if (!active) return;
        const found = res.services.find((s) => s.id === serviceId) ?? null;
        setService(found);
      })
      .catch((err) => {
        if (active) setError(errorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [jobId, serviceId]);

  if (jobId) {
    return (
      <div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
        <p className="text-sm font-semibold">
          Vetted storage pickup · {jobStatus || "booked"}
        </p>
        <Link className={button} href={`/services/work/${encodeURIComponent(jobId)}`}>
          Open pickup job
        </Link>
      </div>
    );
  }

  if (!serviceId) {
    return (
      <p className="text-xs text-ink-500">
        Vetted storage pickup is currently unavailable.
      </p>
    );
  }

  const expectedCharge = service
    ? service.pricingMode === "fixed"
      ? service.unitPriceUgx
      : service.calloutFeeUgx
    : 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!service || !serviceId || busy) return;
    const dest = destination.trim();
    if (dest.length < 3) {
      setError("Enter a delivery destination.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await api.workBook({
        serviceId,
        address: dest,
        spacePickup: {
          booking: booking.id,
          destination: dest,
          expectedCharge,
        },
      });
      setJobId(res.job.id);
      setJobStatus(res.job.status);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3 rounded-xl border border-[var(--border-faint)] p-3">
      <p className="text-sm font-semibold">Request vetted storage pickup</p>
      {loading && <p className="text-xs text-ink-500">Loading pickup service…</p>}
      {!loading && !service && !error && (
        <p className="text-xs text-ink-500">Pickup service is not currently available.</p>
      )}
      {service && (
        <>
          <p className="text-xs text-ink-500">
            {service.name} · {formatUgx(expectedCharge)}
          </p>
          <label className="block space-y-1 text-sm">
            <span>Destination</span>
            <input
              type="text"
              required
              minLength={3}
              maxLength={180}
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="Delivery area or landmark (no phone numbers)"
              className="w-full rounded-xl p-2"
            />
          </label>
          <button type="submit" disabled={busy} className={button}>
            {busy ? "Booking pickup…" : `Book pickup · ${formatUgx(expectedCharge)}`}
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="text-xs">
          {error}
        </p>
      )}
    </form>
  );
}
