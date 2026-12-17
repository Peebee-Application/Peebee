"use client";

import { Package, Truck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Reservation, WorkService } from "@peebee/shared";
import { api, errorMessage } from "../../lib/api";
import { formatUgx } from "../../lib/order-display";
import "./spaces.css";

export function MoveInKit({ booking }: { booking: Reservation }) {
  const kitLabel = (booking.detail.kit || "starter").replaceAll("_", " ");
  const productId = booking.detail.kit_product;

  return (
    <div className="sp-card sp-card--pad sp-stack-sm">
      <div className="flex items-center gap-3">
        <span className="ph-icon-chip">
          <Package size={20} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold capitalize">Move-in kit · {kitLabel}</p>
          {!productId && (
            <p className="text-xs text-ink-500">
              This starter kit is not currently mapped to an active Marketplace item.
            </p>
          )}
        </div>
        {productId && (
          <Link className="sp-btn-sm sp-btn-sm--gold" href={`/product/${encodeURIComponent(productId)}`}>
            Order {kitLabel} kit
          </Link>
        )}
      </div>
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
      <div className="sp-card sp-card--pad">
        <div className="flex flex-wrap items-center gap-3">
          <span className="ph-icon-chip">
            <Truck size={20} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold">Vetted storage pickup</p>
            <span className="sp-pill sp-pill--green mt-1 capitalize">{jobStatus || "booked"}</span>
          </div>
          <Link className="sp-btn-sm" href={`/services/work/${encodeURIComponent(jobId)}`}>
            Open pickup job
          </Link>
        </div>
      </div>
    );
  }

  if (!serviceId) {
    return <p className="text-xs text-ink-500">Vetted storage pickup is currently unavailable.</p>;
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
    <form onSubmit={(e) => void submit(e)} className="sp-card sp-card--pad sp-stack-sm">
      <div className="flex items-center gap-3">
        <span className="ph-icon-chip">
          <Truck size={20} aria-hidden />
        </span>
        <div>
          <p className="text-sm font-bold">Request vetted storage pickup</p>
          {service && (
            <p className="text-xs text-ink-500">
              {service.name} · {formatUgx(expectedCharge)}
            </p>
          )}
        </div>
      </div>
      {loading && <p className="text-xs text-ink-500">Loading pickup service…</p>}
      {!loading && !service && !error && (
        <p className="text-xs text-ink-500">Pickup service is not currently available.</p>
      )}
      {service && (
        <>
          <label className="sp-label">
            <span>Destination</span>
            <input
              type="text"
              required
              minLength={3}
              maxLength={180}
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="Delivery area or landmark (no phone numbers)"
              className="sp-field"
            />
          </label>
          <button type="submit" disabled={busy} className="sp-btn-sm sp-btn-sm--gold self-start">
            {busy ? "Booking pickup…" : `Book pickup · ${formatUgx(expectedCharge)}`}
          </button>
        </>
      )}
      {error && (
        <div role="alert" className="sp-banner sp-banner--danger">
          {error}
        </div>
      )}
    </form>
  );
}
