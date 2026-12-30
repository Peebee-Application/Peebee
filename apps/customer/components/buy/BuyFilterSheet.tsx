"use client";

import { BottomDrawer } from "../BottomDrawer";
import { useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import "../../app/buy-redesign.css";
import { activeFilterCount, radiusKmFromFilter } from "../../lib/buy-redesign";
export { activeFilterCount, radiusKmFromFilter };

export type BuyFilterGroup = { id: string; label: string; options: string[]; multi?: boolean };
export type BuyFilterValue = Record<string, string[]>;

/** Distance lives in the filter sheet (no second filter row on the page). "Any" means no radius. */
export const BUY_RADIUS_OPTIONS = ["2 km", "5 km", "10 km", "25 km", "50 km", "Any"] as const;



export const BUY_DEFAULT_FILTER_GROUPS: BuyFilterGroup[] = [
  { id: "sort", label: "Sort by", options: ["Nearest", "Best rated", "Lowest price", "Newest"] },
  { id: "distance", label: "Distance", options: [...BUY_RADIUS_OPTIONS] },
  { id: "price", label: "Price, UGX", options: ["Under 10k", "10k – 50k", "50k – 200k", "200k +"] },
  { id: "fulfilment", label: "Get it by", options: ["Delivery", "Pickup", "Escrow"], multi: true },
];

/** Full-width bottom sheet of Buy filters. Show results sits in the nav's right slot; Clear is its companion. */
export function BuyFilterSheet({
  open, onClose, groups = BUY_DEFAULT_FILTER_GROUPS, value, onChange, defaults = {}, resultCount,
}: {
  open: boolean;
  onClose: () => void;
  groups?: BuyFilterGroup[];
  value: BuyFilterValue;
  onChange: (next: BuyFilterValue) => void;
  defaults?: BuyFilterValue;
  resultCount?: number;
}) {
  useRegisterNavPrimaryAction(open ? {
    label: resultCount != null ? `Show ${resultCount} result${resultCount === 1 ? "" : "s"}` : "Show results",
    tone: "gold",
    companion: { label: "Clear", onClick: () => onChange({ ...defaults }) },
    onClick: onClose,
  } : null, 5);

  function toggle(group: BuyFilterGroup, option: string) {
    const current = value[group.id] ?? [];
    const on = current.includes(option);
    const next = group.multi ? (on ? current.filter((o) => o !== option) : [...current, option]) : (on ? [] : [option]);
    onChange({ ...value, [group.id]: next });
  }

  return (
    <BottomDrawer isOpen={open} onClose={onClose} title="Filters" className="buyx-fsheet">
      {groups.map((group) => (
        <fieldset key={group.id} className="buyx-fsheet__group">
          <legend className="buyx-fsheet__label">{group.label}</legend>
          <div className="buyx-fsheet__chips">
            {group.options.map((option) => {
              const on = (value[group.id] ?? []).includes(option);
              return (
                <button key={option} type="button" aria-pressed={on} className={`buyx-chip${on ? " is-on" : ""}`} onClick={() => toggle(group, option)}>
                  {option}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
    </BottomDrawer>
  );
}
