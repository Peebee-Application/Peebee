"use client";

import {
  ICON_LIBRARIES,
  PHOSPHOR_ICON_WEIGHTS,
  UI_ICON_SLOTS,
  type IconBadgeBgMode,
  type IconBadgeShape,
  type IconColorMode,
  type IconLibraryId,
  type IconShapeStyle,
  type PhosphorIconWeight,
  type UiCustomIcon,
  type UiToolkitConfig,
} from "@peebee/shared";
import { UiIcon } from "@peebee/shared/ui-icons";
import { Check, RotateCcw, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { getStoredToken } from "../../lib/api";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000").replace(/\/+$/, "");

export function IconManagerPanel({
  config,
  customIcons,
  onChange,
  onCustomIconsChange,
}: {
  config: UiToolkitConfig;
  customIcons: UiCustomIcon[];
  onChange: (next: UiToolkitConfig) => void;
  onCustomIconsChange: (icons: UiCustomIcon[]) => void;
}) {
  const [groupFilter, setGroupFilter] = useState<"All" | "Home" | "Bottom Nav" | "Billers" | "Actions">("All");
  const [editingSlot, setEditingSlot] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploadLabel, setUploadLabel] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);

  const libs = Object.values(ICON_LIBRARIES);
  const filteredSlots =
    groupFilter === "All" ? UI_ICON_SLOTS : UI_ICON_SLOTS.filter((s) => s.group === groupFilter);

  const setIcon = (patch: Partial<UiToolkitConfig["icons"]>) =>
    onChange({ ...config, icons: { ...config.icons, ...patch } });

  const setBadge = (patch: Partial<UiToolkitConfig["icons"]["badge"]>) =>
    onChange({ ...config, icons: { ...config.icons, badge: { ...config.icons.badge, ...patch } } });

  const setSize = (key: keyof UiToolkitConfig["icons"]["sizes"], value: number) =>
    onChange({ ...config, icons: { ...config.icons, sizes: { ...config.icons.sizes, [key]: value } } });

  const setOverride = (
    slot: string,
    patch: {
      library?: IconLibraryId;
      phosphorWeight?: PhosphorIconWeight;
      customIconId?: string;
      name?: string;
      strokeWidth?: number;
      color?: string;
      sizePx?: number;
    } | null,
  ) => {
    const nextOverrides = { ...config.icons.overrides };
    if (patch === null) {
      delete nextOverrides[slot];
    } else {
      nextOverrides[slot] = { ...nextOverrides[slot], ...patch };
    }
    setIcon({ overrides: nextOverrides });
  };

  async function handleIconUpload(file: File | undefined) {
    if (!file) return;
    setUploadErr(null);
    setUploadMsg(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      if (uploadLabel.trim()) form.append("label", uploadLabel.trim());

      const token = getStoredToken();
      const res = await fetch(`${API_BASE}/v1/admin/ui-icons`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || "Upload failed");
      onCustomIconsChange(data.customIcons ?? []);
      setUploadMsg(`Uploaded "${data.icon?.label}". Click any icon slot below to assign it.`);
      setUploadLabel("");
      if (fileRef.current) fileRef.current.value = "";
    } catch (e) {
      setUploadErr(e instanceof Error ? e.message : "Could not upload icon");
    } finally {
      setUploading(false);
    }
  }

  async function handleIconDelete(icon: UiCustomIcon) {
    setUploadErr(null);
    setUploadMsg(null);
    try {
      const token = getStoredToken();
      const res = await fetch(`${API_BASE}/v1/admin/ui-icons/${encodeURIComponent(icon.id)}`, {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Delete failed");
      onCustomIconsChange(data.customIcons ?? []);
      setUploadMsg(`Deleted "${icon.label}".`);
    } catch (e) {
      setUploadErr(e instanceof Error ? e.message : "Could not delete icon");
    }
  }

  return (
    <div className="space-y-5">
      {/* Library Switcher: Lucide vs Phosphor (both built-in, zero CDN, offline-safe) */}
      <div className="admin-card space-y-3 p-5">
        <div>
          <h3 className="text-sm font-extrabold text-ink">App Icon Library</h3>
          <p className="text-xs text-ink-500">
            Both Lucide and Phosphor are bundled natively — instant rendering, no external CDN, full offline PWA support.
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

      {/* Phosphor 6-Weight Picker */}
      <div className="admin-card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-ink">Phosphor Icon Weight</h3>
            <p className="text-xs text-ink-500">
              Applies whenever Phosphor is active (globally or on an individual icon override).
            </p>
          </div>
          {config.icons.library !== "phosphor" && (
            <button
              type="button"
              onClick={() => setIcon({ library: "phosphor" })}
              className="rounded-full bg-gold/15 px-3 py-1 text-[11px] font-bold text-ink hover:bg-gold/25"
            >
              Switch app to Phosphor
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {PHOSPHOR_ICON_WEIGHTS.map((w) => {
            const active = config.icons.phosphorWeight === w.id;
            return (
              <button
                key={w.id}
                type="button"
                onClick={() => setIcon({ library: "phosphor", phosphorWeight: w.id })}
                className={`flex flex-col items-center gap-1.5 rounded-2xl border p-3 text-center transition ${
                  active
                    ? "border-gold bg-gold/10"
                    : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))] hover:bg-[rgb(var(--surface-muted))]/50"
                }`}
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gold/15 text-ink">
                  <UiIcon
                    slot="ride"
                    size={22}
                    weight={w.id}
                    overrideConfig={{ ...config, icons: { ...config.icons, library: "phosphor", phosphorWeight: w.id, overrides: {} } }}
                  />
                </span>
                <span className="text-xs font-bold text-ink">{w.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Upload Custom Icon */}
      <div className="admin-card space-y-4 p-5">
        <div>
          <h3 className="text-sm font-extrabold text-ink">Upload Custom Icon</h3>
          <p className="text-xs text-ink-500">
            Upload your own brand icons (`.svg`, `.png`, or `.webp`, max 512 KB). Stored natively in Peebee&apos;s storage with immutable caching, then assignable to any icon slot below.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-[200px] flex-1 space-y-1">
            <span className="text-[11px] font-bold text-ink-500">Icon Label</span>
            <input
              type="text"
              placeholder="e.g. Boda Express"
              value={uploadLabel}
              onChange={(e) => setUploadLabel(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-faint)] text-sm"
            />
          </label>
          <input
            ref={fileRef}
            type="file"
            accept=".svg,.png,.webp,image/svg+xml,image/png,image/webp"
            onChange={(e) => handleIconUpload(e.target.files?.[0])}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="admin-btn-dark inline-flex h-10 items-center gap-2 px-4 text-xs font-bold"
          >
            <Upload className="h-4 w-4" />
            {uploading ? "Uploading…" : "Upload icon file"}
          </button>
        </div>

        {uploadErr && <p className="text-xs font-semibold text-red-600">{uploadErr}</p>}
        {uploadMsg && <p className="text-xs font-semibold text-green">{uploadMsg}</p>}

        {customIcons.length > 0 && (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {customIcons.map((ic) => (
              <div
                key={ic.id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--border-faint)] p-2.5"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--surface-muted))] p-1.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={ic.url} alt={ic.label} className="h-6 w-6 object-contain" />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-ink">{ic.label}</div>
                    <div className="truncate text-[10px] text-ink-500">
                      {ic.format.toUpperCase()} · {Math.max(1, Math.round(ic.sizeBytes / 1024))} KB
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleIconDelete(ic)}
                  aria-label={`Delete ${ic.label}`}
                  className="rounded-full p-1.5 text-ink-500 hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Global Icon Style & Sizes */}
      <div className="admin-card space-y-4 p-5">
        <h3 className="text-sm font-extrabold text-ink">Global Icon Shape, Stroke &amp; Colour</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="space-y-1.5">
            <span className="text-xs font-bold text-ink">Shape Style (Lucide)</span>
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
              <span className="text-xs font-bold text-ink">Stroke Weight (Lucide)</span>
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
              Click any icon below to switch its library, Phosphor weight, assign an uploaded icon, or override colour.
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
                  <UiIcon
                    slot={slotDef.slot}
                    size={18}
                    overrideConfig={config}
                    overrideCustomIcons={customIcons}
                  />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-ink">{slotDef.label}</div>
                  <div className="truncate text-[10px] text-ink-500">
                    {ov?.customIconId
                      ? "uploaded"
                      : ov
                        ? ov.phosphorWeight ?? ov.library ?? "custom"
                        : slotDef.group}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {editingSlot && (() => {
          const def = UI_ICON_SLOTS.find((s) => s.slot === editingSlot);
          const ov = config.icons.overrides?.[editingSlot] ?? {};
          const effLib = ov.library ?? config.icons.library;
          return (
            <div className="space-y-3 rounded-2xl border border-gold/40 bg-gold/5 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UiIcon
                    slot={editingSlot}
                    size={20}
                    overrideConfig={config}
                    overrideCustomIcons={customIcons}
                  />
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
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="space-y-1">
                  <span className="text-[11px] font-bold text-ink-500">Library</span>
                  <select
                    value={ov.library ?? ""}
                    onChange={(e) =>
                      setOverride(editingSlot, {
                        library: e.target.value ? (e.target.value as IconLibraryId) : undefined,
                        customIconId: undefined,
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

                {effLib === "phosphor" && (
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-ink-500">Phosphor Weight</span>
                    <select
                      value={ov.phosphorWeight ?? ""}
                      onChange={(e) =>
                        setOverride(editingSlot, {
                          phosphorWeight: e.target.value ? (e.target.value as PhosphorIconWeight) : undefined,
                          customIconId: undefined,
                        })
                      }
                      className="w-full rounded-xl border border-[var(--border-faint)] px-2.5 py-1.5 text-xs"
                    >
                      <option value="">Global ({config.icons.phosphorWeight})</option>
                      {PHOSPHOR_ICON_WEIGHTS.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="space-y-1">
                  <span className="text-[11px] font-bold text-ink-500">Uploaded Icon</span>
                  <select
                    value={ov.customIconId ?? ""}
                    onChange={(e) =>
                      setOverride(editingSlot, {
                        customIconId: e.target.value || undefined,
                      })
                    }
                    className="w-full rounded-xl border border-[var(--border-faint)] px-2.5 py-1.5 text-xs"
                  >
                    <option value="">None (use library icon)</option>
                    {customIcons.map((ic) => (
                      <option key={ic.id} value={ic.id}>
                        {ic.label} ({ic.format.toUpperCase()})
                      </option>
                    ))}
                  </select>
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
