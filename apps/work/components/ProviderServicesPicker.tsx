"use client";

import {
  distinctServiceCategories,
  WORK_TRACK_LABELS,
  workCategoryHint,
  workCategoryKey,
  workCategoryLabel,
  type WorkServiceType,
} from "@peebee/shared";
import { Building2, Check, ChevronDown, ChevronUp, Lock, Star, TriangleAlert } from "lucide-react";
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

  const capMessage =
    capWarning ??
    (atIndividualLimit
      ? `Individual providers can focus on up to ${maxCategories} ${maxCategories === 1 ? "category" : "categories"}. Remove a category first or switch to a Company account.`
      : null);

  return (
    <div className="wk-stack" style={{ gap: 22 }}>
      <div className="wk-card">
        <div className="wk-sh" style={{ alignItems: "flex-start" }}>
          <p className="wk-sh-title">
            {kind === "individual" ? "Dedicated field & categories" : "Company service lines"}
          </p>
          <span className="wk-count" aria-live="polite">
            {kind === "individual"
              ? `${activeCategories.length} / ${maxCategories} categories`
              : `${activeCategories.length} ${activeCategories.length === 1 ? "category" : "categories"}`}
          </span>
        </div>
        <p className="wk-cap">
          {kind === "individual"
            ? `Choose your main trade and up to ${maxCategories} related ${maxCategories === 1 ? "category" : "categories"} total so customers trust your specialisation.`
            : "Companies can offer multiple trades and cleaning lines across Fix, Clean, and Laundry."}
        </p>

        {activeCategories.length > 0 && (
          <div className="wk-stack" style={{ gap: 8 }}>
            <p className="text-sm font-bold" style={{ color: "var(--wk-ink5)" }}>Tap a selected category to set it as your primary field:</p>
            <div className="wk-chips">
              {activeCategories.map((catKey) => {
                const isPrimary = (primaryField || activeCategories[0]) === catKey;
                return (
                  <button
                    key={catKey}
                    type="button"
                    onClick={() => setPrimary(catKey)}
                    aria-pressed={isPrimary}
                    className={`wk-chip sm ${isPrimary ? "fill" : ""}`}
                  >
                    {isPrimary && <Star className="h-3.5 w-3.5 fill-current" aria-hidden />}
                    {workCategoryLabel(catKey)}
                    {isPrimary ? " · Primary" : ""}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {capMessage && (
        <div className="wk-ban warn" role={capWarning ? "alert" : "status"}>
          <div className="flex gap-2.5">
            <TriangleAlert className="h-[22px] w-[22px] shrink-0" strokeWidth={2.2} aria-hidden />
            <span>{capMessage}</span>
          </div>
          {onSwitchToCompany && (
            <button
              type="button"
              onClick={() => {
                setCapWarning(null);
                onSwitchToCompany();
              }}
              className="wk-btn primary sm auto"
              style={{ minHeight: 44, fontSize: 15 }}
            >
              <Building2 className="h-[18px] w-[18px]" strokeWidth={2.4} aria-hidden />
              Switch to Company account
            </button>
          )}
        </div>
      )}

      {availableTracks.length > 1 && (
        <div className="wk-seg" role="tablist" aria-label="Service tracks">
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

      <div className="wk-stack">
        {groupedByCategory.map(({ key, rawCategory, items }) => {
          const selectedInCat = items.filter((s) => selectedSet.has(s.id)).length;
          const isLocked = atIndividualLimit && !activeCatSet.has(key);
          const isSingle = items.length === 1;
          const isExpanded = !isSingle && (expandedCat === key || selectedInCat > 0);
          const isPrimary = (primaryField || activeCategories[0]) === key && selectedInCat > 0;
          const hint = workCategoryHint(rawCategory);
          const primaryBadge = isPrimary ? (
            <span className="wk-mini">
              <Star className="h-[11px] w-[11px] fill-current" aria-hidden /> Primary
            </span>
          ) : null;

          if (isSingle) {
            const s = items[0];
            const on = selectedSet.has(s.id);
            return (
              <div key={key} className={`wk-cat ${on ? "is-on" : ""} ${isLocked ? "is-locked" : ""}`}>
                <button type="button" aria-pressed={on} onClick={() => toggleService(s)} className="wk-cat-hd">
                  <div className="min-w-0">
                    <b>
                      {workCategoryLabel(rawCategory)}
                      {primaryBadge}
                    </b>
                    <p>{s.description || hint || s.name}</p>
                  </div>
                  <span>
                    {on ? (
                      <span className="wk-check on"><Check className="h-[15px] w-[15px]" strokeWidth={3.4} aria-hidden /></span>
                    ) : isLocked ? (
                      <Lock className="h-5 w-5" aria-label="Locked" />
                    ) : (
                      <span className="wk-check" aria-hidden />
                    )}
                  </span>
                </button>
              </div>
            );
          }

          return (
            <div key={key} className={`wk-cat ${selectedInCat > 0 ? "is-on" : ""} ${isLocked ? "is-locked" : ""}`}>
              <button
                type="button"
                onClick={() => setExpandedCat(isExpanded ? null : key)}
                aria-expanded={isExpanded}
                className="wk-cat-hd"
              >
                <div className="min-w-0">
                  <b>
                    {workCategoryLabel(rawCategory)}
                    {selectedInCat > 0 && (
                      <span className="wk-mini soft">
                        {selectedInCat} of {items.length}
                      </span>
                    )}
                    {primaryBadge}
                  </b>
                  {hint && <p>{hint}</p>}
                </div>
                <span>
                  {isLocked ? (
                    <Lock className="h-5 w-5" aria-label="Locked" />
                  ) : isExpanded ? (
                    <ChevronUp className="h-[22px] w-[22px]" aria-hidden />
                  ) : (
                    <ChevronDown className="h-[22px] w-[22px]" aria-hidden />
                  )}
                </span>
              </button>

              {isExpanded && (
                <div className="wk-cat-bd">
                  <div className="wk-sh">
                    <span className="text-sm font-bold" style={{ color: "var(--wk-ink5)" }}>Select specific services</span>
                    <button
                      type="button"
                      onClick={() => selectAllInCategory(key, items)}
                      className="wk-link"
                      style={{ fontSize: 14.5, minHeight: 36 }}
                    >
                      {selectedInCat === items.length ? "Clear category" : "Select all"}
                    </button>
                  </div>
                  {items.map((s) => {
                    const on = selectedSet.has(s.id);
                    return (
                      <button key={s.id} type="button" aria-pressed={on} onClick={() => toggleService(s)} className="wk-svc">
                        <div className="min-w-0">
                          <b>{s.name}</b>
                          {s.description && <small>{s.description}</small>}
                        </div>
                        <span className="wk-check" aria-hidden>
                          {on && <Check className="h-[15px] w-[15px]" strokeWidth={3.4} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
