"use client";

import { Select } from "../../../components/ui/Select";
import { parseWorkingZones, workCategoryLabel, type WorkAdminProvider, type WorkAdminService, type WorkProviderAction, type WorkProviderStatus } from "@peebee/shared";
import { useCallback, useEffect, useState } from "react";
import { Badge, ConfirmDialog, ErrorNote, Field, inputCls, label, useWorkPermissions, when } from "../../../components/work/ui";
import { api, errorMessage } from "../../../lib/api";

const STATUSES: WorkProviderStatus[] = ["pending", "approved", "suspended", "rejected"];

/** Which actions the API allows from each status (mirrors providerDecisions in admin.ts). */
const ACTIONS: Record<WorkProviderStatus, WorkProviderAction[]> = {
  pending: ["approve", "reject", "suspend"],
  approved: ["suspend"],
  suspended: ["approve", "reinstate"],
  rejected: ["approve", "reinstate"],
};
const NOTE_REQUIRED: WorkProviderAction[] = ["reject", "suspend"];

export default function WorkProvidersPage() {
  const { canManage } = useWorkPermissions();
  const [status, setStatus] = useState("");
  const [providers, setProviders] = useState<WorkAdminProvider[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ provider: WorkAdminProvider; action: WorkProviderAction } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [catalogue, setCatalogue] = useState<WorkAdminService[]>([]);
  const [editing, setEditing] = useState<WorkAdminProvider | null>(null);
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .workAdminProviders((status || undefined) as WorkProviderStatus | undefined)
      .then((r) => { setError(null); setProviders(r.providers); })
      .catch((err) => setError(errorMessage(err)));
  }, [status]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api.workAdminServices().then((r) => setCatalogue(r.services.filter((s) => s.active))).catch(() => {});
  }, []);

  async function move(ids: string[], environment: "live" | "sandbox") {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = ids.length === 1
        ? await api.workAdminProviderEnvironment(ids[0], environment).then(() => ({ updated: ids, skipped: [] as { message: string }[] }))
        : await api.workAdminProviderEnvironmentBulk(ids, environment);
      setPicked([]);
      setNotice(res.skipped.length ? `Moved ${res.updated.length}. ${res.skipped.length} skipped.` : `Moved ${res.updated.length} to ${environment}.`);
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveServices() {
    if (!editing) return;
    setBusy(true);
    setDialogError(null);
    try {
      await api.workAdminProviderServices(editing.id, serviceIds);
      setEditing(null);
      load();
    } catch (err) {
      setDialogError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    setDialogError(null);
    try {
      await api.workAdminProviderAction(pending.provider.id, pending.action, note.trim() || undefined);
      setPending(null);
      load();
    } catch (err) {
      setDialogError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <Select aria-label="Status" value={status} onValueChange={(next) => setStatus(next)} className={inputCls}>
        <option value="">All statuses</option>
        {STATUSES.map((s) => (
          <option key={s} value={s}>{label(s)}</option>
        ))}
      </Select>
      {canManage && providers && providers.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy || picked.length === 0} onClick={() => void move(picked, "live")} className="min-h-11 rounded-full bg-gold px-4 text-sm font-bold text-ink-gold disabled:opacity-50">Move selected to live</button>
          <button type="button" disabled={busy || picked.length === 0} onClick={() => void move(picked, "sandbox")} className="min-h-11 rounded-full border border-[var(--border-faint)] px-4 text-sm font-bold text-ink disabled:opacity-50">Move selected to sandbox</button>
        </div>
      )}
      {notice && <p className="text-sm font-medium text-ink" role="status">{notice}</p>}
      <ErrorNote message={error} />
      {providers === null && !error && <p className="text-sm text-ink-500">Loading…</p>}
      {providers && providers.length === 0 && <p className="text-sm text-ink-500">No providers.</p>}
      <ul className="space-y-2">
        {(providers ?? []).map((p) => (
          <li key={p.id} className="home-card space-y-1.5 !p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-[15px] font-bold text-ink">
                  {canManage && p.status === "approved" ? (
                    <label className="mr-2 inline-flex min-h-11 items-center gap-2">
                      <input type="checkbox" checked={picked.includes(p.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((id) => id !== p.id))} aria-label={`Select ${p.display_name}`} />
                    </label>
                  ) : null}
                  {p.company_name || p.display_name}
                </p>
                <p className="truncate text-xs text-ink-500">
                  {label(p.kind)}
                  {p.kind === "company" ? ` · ${p.team_size} on team` : ""} · {p.user_name ?? "—"} · {p.phone || p.user_phone || "no phone"}
                </p>
              </div>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <Badge>{p.status}</Badge>
                <Badge>{p.environment === "sandbox" ? "sandbox" : "live"}</Badge>
              </span>
            </div>
            <p className="text-xs text-ink-500">Services: {p.services || "none chosen"}{(p.strikes ?? 0) > 0 ? ` · ${p.strikes} strike${p.strikes === 1 ? "" : "s"}` : ""}</p>
            {(p.primary_field || p.base_area || p.service_radius_km != null || p.experience_years != null) && (
              <p className="text-xs text-ink-500">
                {[
                  p.primary_field ? `Field: ${workCategoryLabel(p.primary_field)}` : null,
                  p.base_area ? `Base: ${p.base_area}` : null,
                  p.service_radius_km != null ? `Radius: ${p.service_radius_km} km` : null,
                  p.experience_years != null ? `${p.experience_years} yrs exp` : null,
                ].filter(Boolean).join(" · ")}
              </p>
            )}
            {(() => {
              const zones = parseWorkingZones(p.working_zones);
              return zones.length > 0 ? <p className="text-xs text-ink-500">Zones: {zones.join(", ")}</p> : null;
            })()}
            {(p.id_number || p.trade_cert || (p.verification_status && p.verification_status !== "unsubmitted")) && (
              <p className="text-xs font-medium text-ink">
                Verification: <span className="capitalize">{p.verification_status || "unsubmitted"}</span>
                {p.id_type && p.id_number ? ` · ${p.id_type.replace(/_/g, " ")} ${p.id_number}` : ""}
                {p.trade_cert ? ` · Cert: ${p.trade_cert}` : ""}
              </p>
            )}
            <p className="text-xs text-ink-500">
              {p.rating_count > 0 ? `${(p.rating_sum / p.rating_count).toFixed(1)} rating (${p.rating_count})` : "No ratings"} · {p.jobs_completed} jobs completed · joined {when(p.created_at)}
            </p>
            {p.status_note && <p className="text-xs text-ink-500">Note: {p.status_note}</p>}
            {canManage && (
              <div className="flex flex-wrap gap-2 pt-1">
                {p.status === "approved" && (
                  <button type="button" disabled={busy} onClick={() => void move([p.id], p.environment === "sandbox" ? "live" : "sandbox")} className="min-h-9 rounded-full bg-gold px-3.5 text-xs font-bold text-ink-gold disabled:opacity-50">
                    Move to {p.environment === "sandbox" ? "live" : "sandbox"}
                  </button>
                )}
                <button type="button" onClick={() => { setEditing(p); setServiceIds((p.service_ids ?? "").split(",").filter(Boolean)); setDialogError(null); }} className="min-h-9 rounded-full border border-[var(--border-faint)] px-3.5 text-xs font-bold text-ink">Edit services</button>
                {ACTIONS[p.status].map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => {
                      setNote("");
                      setDialogError(null);
                      setPending({ provider: p, action: a });
                    }}
                    className={`min-h-9 rounded-full px-3.5 text-xs font-bold ${
                      a === "approve" || a === "reinstate" ? "bg-gold text-ink-gold" : "border border-[var(--border-faint)] text-ink"
                    }`}
                  >
                    {label(a)}
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>

      {editing && (
        <ConfirmDialog title="Services this pro offers" confirmLabel="Save services" busy={busy} error={dialogError} disabled={serviceIds.length === 0} onClose={() => setEditing(null)} onConfirm={() => void saveServices()}>
          <p>Choose every trade they do, including Mechanic. Saving replaces the list.</p>
          <div className="max-h-72 space-y-1 overflow-auto">
            {catalogue.map((service) => {
              const on = serviceIds.includes(service.id);
              return (
                <label key={service.id} className="flex min-h-11 items-center gap-2 text-sm text-ink">
                  <input type="checkbox" checked={on} onChange={() => setServiceIds(on ? serviceIds.filter((id) => id !== service.id) : [...serviceIds, service.id])} />
                  <span>{service.name} <span className="text-ink-500">· {service.type}</span></span>
                </label>
              );
            })}
          </div>
        </ConfirmDialog>
      )}

      {pending && (
        <ConfirmDialog
          title={`${label(pending.action)} provider`}
          confirmLabel={label(pending.action)}
          danger={pending.action === "reject" || pending.action === "suspend"}
          busy={busy}
          error={dialogError}
          disabled={NOTE_REQUIRED.includes(pending.action) && note.trim().length === 0}
          onClose={() => setPending(null)}
          onConfirm={confirm}
        >
          <p>
            {pending.provider.company_name || pending.provider.display_name} is currently <strong>{pending.provider.status}</strong>.
          </p>
          <Field label={NOTE_REQUIRED.includes(pending.action) ? "Note (required)" : "Note (optional)"} hint="Up to 300 characters; kept with the provider and the activity log.">
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={300} className={inputCls} />
          </Field>
        </ConfirmDialog>
      )}
    </div>
  );
}
