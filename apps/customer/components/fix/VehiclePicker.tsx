"use client";

import {
  WORK_VEHICLE_KINDS,
  WORK_VEHICLE_YEARS,
  formatVehicleSpec,
  ugandaVehicleCatalogFor,
  type SavedWorkVehicle,
  type WorkVehicleKind,
  type WorkVehicleSpec,
} from "@peebee/shared";
import { BookmarkPlus, Car, Check, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Select } from "@peebee/shared/select";

const SAVED_VEHICLES_KEY = "peebee.work.savedVehicles.v1";

function loadSavedVehicles(): SavedWorkVehicle[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(SAVED_VEHICLES_KEY) ?? "[]");
    return Array.isArray(raw) ? (raw as SavedWorkVehicle[]).slice(0, 8) : [];
  } catch {
    return [];
  }
}

function persistSavedVehicles(list: SavedWorkVehicle[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SAVED_VEHICLES_KEY, JSON.stringify(list.slice(0, 8)));
  } catch {
    /* ignore storage quota */
  }
}

export function VehiclePicker({
  value,
  onChange,
  isRoadside,
}: {
  value: WorkVehicleSpec | null;
  onChange: (next: WorkVehicleSpec | null) => void;
  isRoadside?: boolean;
}) {
  const [saved, setSaved] = useState<SavedWorkVehicle[]>([]);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSaved(loadSavedVehicles());
  }, []);

  const kind: WorkVehicleKind = value?.kind ?? "saloon";
  const catalog = useMemo(() => ugandaVehicleCatalogFor(kind), [kind]);
  const selectedMake = value?.make && catalog.some((c) => c.make === value.make) ? value.make : (catalog[0]?.make ?? "Toyota");
  const models = useMemo(() => catalog.find((c) => c.make === selectedMake)?.models ?? [], [catalog, selectedMake]);

  function update(patch: Partial<WorkVehicleSpec>) {
    setJustSaved(false);
    const nextKind = patch.kind ?? value?.kind ?? "saloon";
    const nextCatalog = ugandaVehicleCatalogFor(nextKind);
    const nextMake =
      patch.make ??
      (value?.make && nextCatalog.some((c) => c.make === value.make) ? value.make : (nextCatalog[0]?.make ?? "Toyota"));
    const nextModels = nextCatalog.find((c) => c.make === nextMake)?.models ?? ["Other"];
    const nextModel =
      patch.model ??
      (value?.model && nextModels.includes(value.model) ? value.model : (nextModels[0] ?? "Other"));

    onChange({
      kind: nextKind,
      make: nextMake,
      model: nextModel,
      year: patch.year ?? value?.year ?? "2014–2017",
      fuel: patch.fuel ?? value?.fuel ?? (nextKind === "boda" ? "petrol" : "petrol"),
      transmission: patch.transmission ?? value?.transmission ?? (nextKind === "boda" ? "manual" : "automatic"),
      drivable: patch.drivable ?? value?.drivable ?? (isRoadside ? "no" : "yes"),
    });
  }

  function saveCurrentVehicle() {
    if (!value?.make || !value?.model) return;
    const id = `${value.kind}-${value.make}-${value.model}-${value.year}`.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
    const next: SavedWorkVehicle[] = [
      { ...value, id },
      ...saved.filter((v) => v.id !== id),
    ].slice(0, 6);
    setSaved(next);
    persistSavedVehicles(next);
    setJustSaved(true);
  }

  function removeSaved(id: string) {
    const next = saved.filter((v) => v.id !== id);
    setSaved(next);
    persistSavedVehicles(next);
  }

  const pill = (on: boolean) =>
    `min-h-10 rounded-full px-3.5 text-xs font-semibold transition-colors ${
      on ? "bg-gold text-ink-gold" : "border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink"
    }`;

  return (
    <section className="space-y-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4" aria-label="Vehicle details">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-gold/15 text-gold">
            <Car className="h-4 w-4" aria-hidden />
          </span>
          <div>
            <p className="text-sm font-bold">Which vehicle or motorcycle?</p>
            <p className="text-xs text-ink-500">Helps mechanics carry the right scanner, oil & spares</p>
          </div>
        </div>
        {value ? (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="text-xs font-semibold text-ink-500 underline"
          >
            Clear
          </button>
        ) : null}
      </div>

      {saved.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-ink-500">My saved vehicles</p>
          <div className="flex flex-wrap gap-2">
            {saved.map((sv) => {
              const active =
                value?.make === sv.make && value?.model === sv.model && value?.year === sv.year && value?.fuel === sv.fuel;
              return (
                <span key={sv.id} className="inline-flex items-center gap-1 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] pl-3 pr-1.5 py-1">
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      const { id: _id, nickname: _n, ...spec } = sv;
                      onChange(spec);
                    }}
                    className={`text-xs font-semibold ${active ? "text-gold" : "text-ink"}`}
                  >
                    {formatVehicleSpec(sv)}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${sv.make} ${sv.model}`}
                    onClick={() => removeSaved(sv.id)}
                    className="grid h-6 w-6 place-items-center rounded-full text-ink-500"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden />
                  </button>
                </span>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="filter-bar flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Vehicle category">
        {WORK_VEHICLE_KINDS.map((vk) => (
          <button
            key={vk.id}
            type="button"
            aria-pressed={value?.kind === vk.id}
            onClick={() => update({ kind: vk.id })}
            className="min-h-10 shrink-0 rounded-full px-3.5 text-xs font-semibold"
          >
            {vk.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <label className="block space-y-1 text-xs">
          <span className="font-semibold text-ink-500">Make</span>
          <Select sizing="stretch"
            value={value ? selectedMake : ""}
            onValueChange={(v) => update({ make: v })}
            className="min-h-11 w-full rounded-2xl border border-[var(--border-faint)] px-3 text-sm text-ink"
          >
            {!value ? <option value="">Choose make…</option> : null}
            {catalog.map((c) => (
              <option key={c.make} value={c.make}>
                {c.make}
              </option>
            ))}
          </Select>
        </label>

        <label className="block space-y-1 text-xs">
          <span className="font-semibold text-ink-500">Model</span>
          <Select sizing="stretch"
            value={value?.model ?? ""}
            onValueChange={(v) => update({ make: selectedMake, model: v })}
            className="min-h-11 w-full rounded-2xl border border-[var(--border-faint)] px-3 text-sm text-ink"
          >
            {!value ? <option value="">Choose model…</option> : null}
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>
        </label>
      </div>

      {value ? (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-ink-500">Year range</span>
              <Select sizing="stretch"
                value={value.year}
                onValueChange={(v) => update({ year: v })}
                className="min-h-11 w-full rounded-2xl border border-[var(--border-faint)] px-3 text-sm text-ink"
              >
                {WORK_VEHICLE_YEARS.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </Select>
            </label>

            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-ink-500">Fuel</span>
              <Select sizing="stretch"
                value={value.fuel}
                onValueChange={(v) => update({ fuel: v as WorkVehicleSpec["fuel"] })}
                className="min-h-11 w-full rounded-2xl border border-[var(--border-faint)] px-3 text-sm text-ink"
              >
                <option value="petrol">Petrol</option>
                <option value="diesel">Diesel</option>
                <option value="hybrid">Hybrid</option>
                <option value="electric">Electric (EV)</option>
                <option value="not_sure">Not sure</option>
              </Select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["automatic", "Automatic"],
                ["manual", "Manual"],
                ["not_sure", "Gearbox not sure"],
              ] as const
            ).map(([tx, label]) => (
              <button
                key={tx}
                type="button"
                aria-pressed={value.transmission === tx}
                onClick={() => update({ transmission: tx })}
                className={pill(value.transmission === tx)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-ink-500">Can the vehicle still move safely?</p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["yes", "Drivable"],
                  ["limp", "Starts / moves slowly"],
                  ["no", "Won't move / stranded"],
                ] as const
              ).map(([drv, label]) => (
                <button
                  key={drv}
                  type="button"
                  aria-pressed={value.drivable === drv}
                  onClick={() => update({ drivable: drv })}
                  className={pill(value.drivable === drv)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-[var(--border-faint)] pt-2.5 text-xs">
            <span className="font-semibold text-ink">{formatVehicleSpec(value)}</span>
            <button
              type="button"
              onClick={saveCurrentVehicle}
              className="inline-flex min-h-9 items-center gap-1 font-bold text-gold"
            >
              {justSaved ? <Check className="h-3.5 w-3.5" aria-hidden /> : <BookmarkPlus className="h-3.5 w-3.5" aria-hidden />}
              {justSaved ? "Saved for next time" : "Save vehicle"}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
