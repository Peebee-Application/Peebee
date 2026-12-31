"use client";

import {
  ICON_LIBRARIES,
  UI_ICON_SLOTS,
  type IconBadgeBgMode,
  type IconBadgeShape,
  type IconColorMode,
  type IconLibraryId,
  type IconShapeStyle,
  type UiToolkitConfig,
} from "@peebee/shared";
import { UiIcon } from "@peebee/shared/ui-icons";
import { Check, RotateCcw } from "lucide-react";
import { useState } from "react";

export function IconManagerPanel({
  config,
  onChange,
}: {
  config: UiToolkitConfig;
  onChange: (next: UiToolkitConfig) => void;
}) {
  const [groupFilter, setGroupFilter] = useState<"All" | "Home" | "Bottom Nav" | "Billers" | "Actions">("All");
  const [editingSlot, setEditingSlot] = useState<string | null>(null);

  const libs = Object.values(ICON_LIBRARIES);
  const filteredSlots =
    groupFilter === "All" ? UI_ICON_SLOTS : UI_ICON_SLOTS.filter((s) => s.group === groupFilter);

  const setIcon = (patch: Partial<UiToolkitConfig["icons"]>) =>
    onChange({ ...config, icons: { ...config.icons, ...patch } });

  const setBadge = (patch: Partial<UiToolkitConfig["icons"]["badge"]>) =>
    onChange({ ...config, icons: { ...config.icons, badge: { ...config.icons.badge, ...patch } } });

  const setSize = (key: keyof UiToolkitConfig["icons"]["sizes"], value: number) =>
    onChange({ ...config, icons: { ...config.icons, sizes: { ...config.icons.sizes, [key]: value } } });

  const setOverride = (slot: string, patch: { library?: IconLibraryId; name?: string; strokeWidth?: number; color?: string; sizePx?: number } | null) => {
    const nextOverrides = { ...config.icons.overrides };
    if (patch === null) {
      delete nextOverrides[slot];
    } else {
      nextOverrides[slot] = { ...nextOverrides[slot], ...patch };
    }
    setIcon({ overrides: nextOverrides });
  };

  return (
    <div className="space-y-5">
      {/* Library Switcher */}
      <div className="admin-card space-y-3 p-5">
        <div>
          <h3 className="text-sm font-extrabold text-ink">App Icon Library</h3>
          <p className="text-xs text-ink-500">
            Switch the entire app between Lucide, Font Awesome 6, Tabler, Phosphor, Material Symbols, or Heroicons-style icons.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {libs.map((lib) => {
            const active = config.icons.library === lib.id;
            return (
              <button
                key={lib.id}
                type="button"
                onClick={() => setIcon({ library: lib.id })}
                className={`flex items-start justify-between gap-2 rounded-2xl border p-3.5 text-left transition ${
                  active
                    ? "border-gold bg-gold/10"
                    : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))] hover:bg-[rgb(var(--surface-muted))]/50"
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-bold text-ink">{lib.label}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-ink-500">{lib.description}</div>
                </div>
                {active && <Check className="h-4 w-4 shrink-0 text-gold" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Global Icon Style & Sizes */}
      <div className="admin-card space-y-4 p-5">
        <h3 className="text-sm font-extrabold text-ink">Global Icon Shape, Weight & Colour</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="space-y-1.5">
            <span className="text-xs font-bold text-ink">Shape Style</span>
            <select
              value={config.icons.shape}
              onChange={(e) => setIcon({ shape: e.target.value as IconShapeStyle })}
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm"
            >
              <option value="rounded">Rounded outline (Home)</option>
              <option value="sharp">Sharp / geometric</option>
              <option value="filled">Filled / solid accent</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-bold text-ink">Icon Colour</span>
            <select
              value={config.icons.colorMode}
              onChange={(e) => setIcon({ colorMode: e.target.value as IconColorMode })}
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm"
            >
              <option value="ink">Ink / Black (Home)</option>
              <option value="gold">Peebee Gold</option>
              <option value="muted">Muted Grey</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-ink">Stroke Weight</span>
              <span className="text-xs font-semibold tabular-nums text-ink-500">{config.icons.strokeWidth}px</span>
            </div>
            <input
              type="range"
              min={1}
              max={3}
              step={0.25}
              value={config.icons.strokeWidth}
              onChange={(e) => setIcon({ strokeWidth: Number(e.target.value) })}
              className="w-full accent-[#C9A227]"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-4 pt-2 sm:grid-cols-5">
          {(
            [
              { key: "nav", label: "Bottom Nav" },
              { key: "tile", label: "Home Tile" },
              { key: "list", label: "List Row" },
              { key: "inline", label: "Inline" },
              { key: "hero", label: "Hero" },
            ] as const
          ).map((s) => (
            <label key={s.key} className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold text-ink-500">
                <span>{s.label}</span>
                <span className="tabular-nums">{config.icons.sizes[s.key]}px</span>
              </div>
              <input
                type="range"
                min={s.key === "inline" ? 12 : 16}
                max={s.key === "hero" ? 48 : 36}
                step={1}
                value={config.icons.sizes[s.key]}
                onChange={(e) => setSize(s.key, Number(e.target.value))}
                className="w-full accent-[#C9A227]"
              />
            </label>
          ))}
        </div>
      </div>

      {/* Icon Badge / Container */}
      <div className="admin-card space-y-4 p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-ink">Icon Badge Container</h3>
            <p className="text-xs text-ink-500">
              Controls the circle/square behind icons on Home tiles, Billers, and lists.
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-ink">
            <input
              type="checkbox"
              checked={config.icons.badge.enabled}
              onChange={(e) => setBadge({ enabled: e.target.checked })}
              className="h-4 w-4 accent-[#C9A227]"
            />
            Show badge
          </label>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="space-y-1.5">
            <span className="text-xs font-bold text-ink">Badge Shape</span>
            <select
              value={config.icons.badge.shape}
              onChange={(e) => setBadge({ shape: e.target.value as IconBadgeShape })}
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm"
            >
              <option value="circle">Circle (Home)</option>
              <option value="squircle">Rounded square</option>
              <option value="square">Sharp square</option>
              <option value="none">None</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-bold text-ink">Background Fill</span>
            <select
              value={config.icons.badge.bgMode}
              onChange={(e) => setBadge({ bgMode: e.target.value as IconBadgeBgMode })}
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm"
            >
              <option value="goldTint">Gold tint (Home)</option>
              <option value="muted">Muted grey</option>
              <option value="card">Card surface</option>
              <option value="goldSolid">Solid gold</option>
              <option value="inkSolid">Solid ink</option>
              <option value="transparent">Transparent</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-ink">Container Size</span>
              <span className="text-xs font-semibold tabular-nums text-ink-500">{config.icons.badge.sizePx}px</span>
            </div>
            <input
              type="range"
              min={32}
              max={64}
              step={2}
              value={config.icons.badge.sizePx}
              onChange={(e) => setBadge({ sizePx: Number(e.target.value) })}
              className="w-full accent-[#C9A227]"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-ink">Tint Opacity</span>
              <span className="text-xs font-semibold tabular-nums text-ink-500">
                {Math.round(config.icons.badge.bgOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.04}
              max={0.45}
              step={0.02}
              value={config.icons.badge.bgOpacity}
              onChange={(e) => setBadge({ bgOpacity: Number(e.target.value) })}
              className="w-full accent-[#C9A227]"
            />
          </label>

          <label className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-ink">Badge Border Width</span>
              <span className="text-xs font-semibold tabular-nums text-ink-500">{config.icons.badge.borderWidthPx}px</span>
            </div>
            <input
              type="range"
              min={0}
              max={2}
              step={1}
              value={config.icons.badge.borderWidthPx}
              onChange={(e) => setBadge({ borderWidthPx: Number(e.target.value) })}
              className="w-full accent-[#C9A227]"
            />
          </label>
        </div>
      </div>

      {/* Individual Icon Customizer */}
      <div className="admin-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-ink">Customize Individual Icons</h3>
            <p className="text-xs text-ink-500">
              Click any icon below to override its library, glyph class/name, stroke weight, or colour.
            </p>
          </div>
          <div className="filter-bar !p-1" role="tablist">
            {(["All", "Home", "Bottom Nav", "Billers", "Actions"] as const).map((g) => (
              <button
                key={g}
                type="button"
                role="tab"
                aria-selected={groupFilter === g}
                onClick={() => setGroupFilter(g)}
                className="px-2.5 py-1 text-[11px] font-semibold"
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {filteredSlots.map((slotDef) => {
            const ov = config.icons.overrides?.[slotDef.slot];
            const isEditing = editingSlot === slotDef.slot;
            return (
              <button
                key={slotDef.slot}
                type="button"
                onClick={() => setEditingSlot(isEditing ? null : slotDef.slot)}
                className={`flex items-center gap-2.5 rounded-2xl border p-2.5 text-left transition ${
                  isEditing
                    ? "border-gold bg-gold/10"
                    : ov
                      ? "border-gold/60 bg-gold/5"
                      : "border-[var(--border-faint)] hover:bg-[rgb(var(--surface-muted))]/50"
                }`}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold/15 text-ink">
                  <UiIcon slot={slotDef.slot} size={18} overrideConfig={config} />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-ink">{slotDef.label}</div>
                  <div className="truncate text-[10px] text-ink-500">
                    {ov ? `${ov.library ?? "custom"}` : slotDef.group}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {editingSlot && (() => {
          const def = UI_ICON_SLOTS.find((s) => s.slot === editingSlot);
          const ov = config.icons.overrides?.[editingSlot] ?? {};
          return (
            <div className="space-y-3 rounded-2xl border border-gold/40 bg-gold/5 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UiIcon slot={editingSlot} size={20} overrideConfig={config} />
                  <span className="text-sm font-extrabold text-ink">Override: {def?.label ?? editingSlot}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOverride(editingSlot, null);
                    setEditingSlot(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-1 text-[11px] font-bold text-ink"
                >
                  <RotateCcw className="h-3 w-3" /> Reset icon
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="text-[11px] font-bold text-ink-500">Library</span>
                  <select
                    value={ov.library ?? ""}
                    onChange={(e) =>
                      setOverride(editingSlot, {
                        library: e.target.value ? (e.target.value as IconLibraryId) : undefined,
                      })
                    }
                    className="w-full rounded-xl border border-[var(--border-faint)] px-2.5 py-1.5 text-xs"
                  >
                    <option value="">Use global ({config.icons.library})</option>
                    {libs.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-bold text-ink-500">Custom icon class / name</span>
                  <input
                    type="text"
                    placeholder={
                      (ov.library ?? config.icons.library) === "fontawesome"
                        ? def?.fa
                        : (ov.library ?? config.icons.library) === "tabler"
                          ? def?.tabler
                          : (ov.library ?? config.icons.library) === "phosphor"
                            ? def?.phosphor
                            : (ov.library ?? config.icons.library) === "material"
                              ? def?.material
                              : def?.lucide
                    }
                    value={ov.name ?? ""}
                    onChange={(e) => setOverride(editingSlot, { name: e.target.value || undefined })}
                    className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-bold text-ink-500">Colour override</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={ov.color ?? "#0A0A0A"}
                      onChange={(e) => setOverride(editingSlot, { color: e.target.value })}
                      className="h-8 w-10 cursor-pointer rounded border border-[var(--border-faint)]"
                    />
                    <input
                      type="text"
                      placeholder="#0A0A0A"
                      value={ov.color ?? ""}
                      onChange={(e) => setOverride(editingSlot, { color: e.target.value || undefined })}
                      className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                    />
                  </div>
                </label>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}
