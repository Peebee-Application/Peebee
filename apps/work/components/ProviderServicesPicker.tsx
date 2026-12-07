"use client";

import {
  distinctServiceCategories,
  WORK_TRACK_LABELS,
  workCategoryHint,
  workCategoryKey,
  workCategoryLabel,
  type WorkServiceType,
} from "@peebee/shared";
import { Building2, Check, ChevronDown, ChevronUp, Lock, Star } from "lucide-react";
import { useMemo, useState } from "react";

export type PickerService = {
  id: string;
  type: string;
  category: string;
  name: string;
  description?: string;
  pricingMode?: string;
};

type Props = {
  kind: "individual" | "company";
  maxCategories: number;
  services: PickerService[];
  selectedIds: string[];
  primaryField: string;
  onChange: (nextIds: string[], nextPrimaryField: string) => void;
  onSwitchToCompany?: () => void;
};

const TRACK_ORDER: WorkServiceType[] = ["fix", "clean", "laundry"];

export function ProviderServicesPicker({
  kind,
  maxCategories,
  services,
  selectedIds,
  primaryField,
  onChange,
  onSwitchToCompany,
}: Props) {
  const availableTracks = useMemo(() => {
    const present = new Set(services.map((s) => s.type as WorkServiceType));
    return TRACK_ORDER.filter((t) => present.has(t));
  }, [services]);

  const [activeTrack, setActiveTrack] = useState<WorkServiceType>(() => availableTracks[0] ?? "fix");
  const [expandedCat, setExpandedCat] = useState<string | null>(null);
  const [capWarning, setCapWarning] = useState<string | null>(null);

  const effectiveTrack = availableTracks.includes(activeTrack) ? activeTrack : (availableTracks[0] ?? "fix");
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const activeCategories = useMemo(() => distinctServiceCategories(services, selectedIds), [services, selectedIds]);
  const activeCatSet = useMemo(() => new Set(activeCategories), [activeCategories]);
  const atIndividualLimit = kind === "individual" && activeCategories.length >= maxCategories;

  const groupedByCategory = useMemo(() => {
    const map = new Map<string, { key: string; rawCategory: string; items: PickerService[] }>();
    for (const s of services) {
      if (s.type !== effectiveTrack) continue;
      const key = workCategoryKey(s.type, s.category);
      const existing = map.get(key);
      if (existing) existing.items.push(s);
      else map.set(key, { key, rawCategory: s.category, items: [s] });
    }
    return [...map.values()];
  }, [services, effectiveTrack]);

  function resolvePrimary(nextIds: string[], candidatePrimary: string): string {
    const nextCats = distinctServiceCategories(services, nextIds);
    if (nextCats.length === 0) return "";
    if (candidatePrimary && nextCats.includes(candidatePrimary)) return candidatePrimary;
    return nextCats[0];
  }

  function toggleService(service: PickerService) {
    setCapWarning(null);
    const catKey = workCategoryKey(service.type, service.category);
    if (selectedSet.has(service.id)) {
      const nextIds = selectedIds.filter((id) => id !== service.id);
      onChange(nextIds, resolvePrimary(nextIds, primaryField));
      return;
    }
    if (kind === "individual" && !activeCatSet.has(catKey) && activeCategories.length >= maxCategories) {
      setCapWarning(
        `Individual providers can focus on up to ${maxCategories} ${maxCategories === 1 ? "category" : "categories"}. Remove a category first or switch to a Company account.`,
      );
      return;
    }
    const nextIds = [...selectedIds, service.id];
    onChange(nextIds, resolvePrimary(nextIds, primaryField || catKey));
  }

  function selectAllInCategory(catKey: string, items: PickerService[]) {
    setCapWarning(null);
    const allSelected = items.every((s) => selectedSet.has(s.id));
    if (allSelected) {
      const itemIds = new Set(items.map((s) => s.id));
      const nextIds = selectedIds.filter((id) => !itemIds.has(id));
      onChange(nextIds, resolvePrimary(nextIds, primaryField));
      return;
    }
    if (kind === "individual" && !activeCatSet.has(catKey) && activeCategories.length >= maxCategories) {
      setCapWarning(
        `Individual providers can focus on up to ${maxCategories} ${maxCategories === 1 ? "category" : "categories"}. Remove a category first or switch to a Company account.`,
      );
      return;
    }
    const merged = [...new Set([...selectedIds, ...items.map((s) => s.id)])];
    onChange(merged, resolvePrimary(merged, primaryField || catKey));
  }

  function setPrimary(catKey: string) {
    if (!activeCatSet.has(catKey)) return;
    onChange(selectedIds, catKey);
  }

  return (
    <div className="space-y-4">
      <div className="home-card space-y-2.5 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-black uppercase tracking-wider text-ink-500">
            {kind === "individual" ? "Dedicated field & categories" : "Company service lines"}
          </p>
          <span className="rounded-full bg-gold/15 px-2.5 py-0.5 text-xs font-black text-gold">
            {kind === "individual"
              ? `${activeCategories.length} / ${maxCategories} categories`
              : `${activeCategories.length} ${activeCategories.length === 1 ? "category" : "categories"}`}
          </span>
        </div>
        <p className="text-sm font-medium text-ink-500">
          {kind === "individual"
            ? `Choose your main trade and up to ${maxCategories} related ${maxCategories === 1 ? "category" : "categories"} total so customers trust your specialisation.`
            : "Companies can offer multiple trades and cleaning lines across Fix, Clean, and Laundry."}
        </p>

        {activeCategories.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <p className="text-xs font-bold text-ink-500">Tap a selected category to set it as your primary field:</p>
            <div className="flex flex-wrap gap-1.5">
              {activeCategories.map((catKey) => {
                const isPrimary = (primaryField || activeCategories[0]) === catKey;
                return (
                  <button
                    key={catKey}
                    type="button"
                    onClick={() => setPrimary(catKey)}
                    aria-pressed={isPrimary}
                    className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold transition ${
                      isPrimary
                        ? "border-gold bg-gold text-ink-gold"
                        : "border-[var(--border-faint)] bg-[var(--surface-2)] text-ink"
                    }`}
                  >
                    {isPrimary && <Star className="h-3 w-3 fill-current" aria-hidden />}
                    {workCategoryLabel(catKey)}
                    {isPrimary ? " · Primary" : ""}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {capWarning && (
        <div className="rounded-2xl border border-gold/40 bg-gold/10 p-3 text-sm font-bold text-ink space-y-2" role="alert">
          <p>{capWarning}</p>
          {onSwitchToCompany && (
            <button
              type="button"
              onClick={() => {
                setCapWarning(null);
                onSwitchToCompany();
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-gold px-3.5 py-1.5 text-xs font-black text-ink-gold"
            >
              <Building2 className="h-3.5 w-3.5" aria-hidden />
              Switch to Company account
            </button>
          )}
        </div>
      )}

      {availableTracks.length > 1 && (
        <div className="filter-bar" role="tablist" aria-label="Service tracks">
          {availableTracks.map((track) => {
            const countInTrack = services.filter((s) => s.type === track && selectedSet.has(s.id)).length;
            return (
              <button
                key={track}
                type="button"
                role="tab"
                aria-selected={effectiveTrack === track}
                onClick={() => setActiveTrack(track)}
              >
                {WORK_TRACK_LABELS[track].title}
                {countInTrack > 0 ? ` (${countInTrack})` : ""}
              </button>
            );
          })}
        </div>
      )}

      <div className="space-y-2.5">
        {groupedByCategory.map(({ key, rawCategory, items }) => {
          const selectedInCat = items.filter((s) => selectedSet.has(s.id)).length;
          const isLocked = atIndividualLimit && !activeCatSet.has(key);
          const isSingle = items.length === 1;
          const isExpanded = !isSingle && (expandedCat === key || selectedInCat > 0);
          const isPrimary = (primaryField || activeCategories[0]) === key && selectedInCat > 0;
          const hint = workCategoryHint(rawCategory);

          if (isSingle) {
            const s = items[0];
            const on = selectedSet.has(s.id);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() => toggleService(s)}
                className={`w-full rounded-2xl border p-3.5 text-left transition active:scale-[0.99] ${
                  on
                    ? "border-gold bg-gold/10"
                    : isLocked
                      ? "border-[var(--border-faint)] bg-[var(--surface-2)]/50 opacity-60"
                      : "border-[var(--border-faint)] bg-[var(--surface-1)]"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-base font-black text-ink">{workCategoryLabel(rawCategory)}</span>
                      {isPrimary && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-gold px-2 py-0.5 text-[11px] font-black text-ink-gold">
                          <Star className="h-2.5 w-2.5 fill-current" aria-hidden /> Primary
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-medium text-ink-500">{s.description || hint || s.name}</p>
                  </div>
                  <span
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                      on
                        ? "border-gold bg-gold text-ink-gold"
                        : "border-[var(--border-faint)] text-ink-500"
                    }`}
                  >
                    {on ? <Check className="h-3.5 w-3.5" aria-hidden /> : isLocked ? <Lock className="h-3 w-3" aria-hidden /> : null}
                  </span>
                </div>
              </button>
            );
          }

          return (
            <div
              key={key}
              className={`rounded-2xl border transition ${
                selectedInCat > 0
                  ? "border-gold/70 bg-gold/5"
                  : isLocked
                    ? "border-[var(--border-faint)] bg-[var(--surface-2)]/50 opacity-65"
                    : "border-[var(--border-faint)] bg-[var(--surface-1)]"
              }`}
            >
              <button
                type="button"
                onClick={() => setExpandedCat(isExpanded ? null : key)}
                className="flex w-full items-start justify-between gap-3 p-3.5 text-left"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-base font-black text-ink">{workCategoryLabel(rawCategory)}</span>
                    {selectedInCat > 0 && (
                      <span className="rounded-full bg-gold/20 px-2 py-0.5 text-[11px] font-black text-gold">
                        {selectedInCat} of {items.length}
                      </span>
                    )}
                    {isPrimary && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-gold px-2 py-0.5 text-[11px] font-black text-ink-gold">
                        <Star className="h-2.5 w-2.5 fill-current" aria-hidden /> Primary
                      </span>
                    )}
                  </div>
                  {hint && <p className="text-xs font-medium text-ink-500">{hint}</p>}
                </div>
                <span className="mt-1 shrink-0 text-ink-500">
                  {isLocked ? (
                    <Lock className="h-4 w-4" aria-hidden />
                  ) : isExpanded ? (
                    <ChevronUp className="h-4 w-4" aria-hidden />
                  ) : (
                    <ChevronDown className="h-4 w-4" aria-hidden />
                  )}
                </span>
              </button>

              {isExpanded && (
                <div className="space-y-2 border-t border-[var(--border-faint)] px-3.5 pb-3.5 pt-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-ink-500">Select specific services</span>
                    <button
                      type="button"
                      onClick={() => selectAllInCategory(key, items)}
                      className="text-xs font-black text-gold"
                    >
                      {selectedInCat === items.length ? "Clear category" : "Select all"}
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {items.map((s) => {
                      const on = selectedSet.has(s.id);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggleService(s)}
                          className={`flex w-full items-start justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                            on
                              ? "border-gold bg-gold/15"
                              : "border-[var(--border-faint)] bg-[var(--surface-2)]/60"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-ink">{s.name}</p>
                            {s.description && <p className="text-xs text-ink-500">{s.description}</p>}
                          </div>
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                              on ? "border-gold bg-gold text-ink-gold" : "border-[var(--border-faint)]"
                            }`}
                          >
                            {on && <Check className="h-3 w-3" aria-hidden />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
