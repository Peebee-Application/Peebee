"use client";

import {
  BUILTIN_FONT_PRESETS,
  type UiCustomFont,
  type UiToolkitConfig,
} from "@peebee/shared";
import { Check, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { getStoredToken } from "../../lib/api";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000").replace(/\/+$/, "");

export function FontManagerPanel({
  config,
  customFonts,
  onChange,
  onFontsChange,
}: {
  config: UiToolkitConfig;
  customFonts: UiCustomFont[];
  onChange: (next: UiToolkitConfig) => void;
  onFontsChange: (fonts: UiCustomFont[]) => void;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [family, setFamily] = useState("");
  const [weight, setWeight] = useState("100 900");
  const [style, setStyle] = useState<"normal" | "italic">("normal");
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function handleUpload(file: File | undefined) {
    if (!file) return;
    setErr(null);
    setMsg(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      if (family.trim()) form.append("family", family.trim());
      form.append("weight", weight.trim() || "100 900");
      form.append("style", style);

      const token = getStoredToken();
      const res = await fetch(`${API_BASE}/v1/admin/ui-fonts`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || data.error || "Upload failed");
      }
      onFontsChange(data.customFonts ?? []);
      setMsg(`Uploaded "${data.font?.family}". Click "Use as Primary" to apply it.`);
      setFamily("");
      if (fileRef.current) fileRef.current.value = "";
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not upload font");
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(font: UiCustomFont) {
    setErr(null);
    setMsg(null);
    try {
      const token = getStoredToken();
      const res = await fetch(`${API_BASE}/v1/admin/ui-fonts/${encodeURIComponent(font.id)}`, {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Delete failed");
      onFontsChange(data.customFonts ?? []);
      setMsg(`Removed "${font.family}".`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not delete font");
    }
  }

  const allFontOptions = [
    ...customFonts.map((f) => ({ id: f.id, label: `${f.family} (Uploaded)`, family: `'${f.family}'`, note: `${f.format.toUpperCase()} · ${Math.round(f.sizeBytes / 1024)} KB` })),
    ...BUILTIN_FONT_PRESETS,
  ];

  return (
    <div className="space-y-5">
      {/* Primary Font Selection */}
      <div className="admin-card space-y-3 p-5">
        <div>
          <h3 className="text-sm font-extrabold text-ink">Primary App Font</h3>
          <p className="text-xs text-ink-500">
            Default is Roboto (bundled natively from Peebee Home). Select a preset or an uploaded native font below.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {allFontOptions.map((opt) => {
            const selected = config.fonts.primaryFamily === opt.family;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() =>
                  onChange({ ...config, fonts: { ...config.fonts, primaryFamily: opt.family } })
                }
                className={`flex items-start justify-between gap-2 rounded-2xl border p-3.5 text-left transition ${
                  selected
                    ? "border-gold bg-gold/10"
                    : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))] hover:bg-[rgb(var(--surface-muted))]/50"
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-ink" style={{ fontFamily: opt.family }}>
                    {opt.label}
                  </div>
                  <div className="mt-0.5 text-[11px] text-ink-500">{opt.note}</div>
                </div>
                {selected && <Check className="h-4 w-4 shrink-0 text-gold" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Heading Font & Global Scale */}
      <div className="admin-card grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
        <label className="space-y-1.5">
          <span className="text-xs font-bold text-ink">Heading Font (H1–H5)</span>
          <select
            className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm text-ink"
            value={config.fonts.headingFamily}
            onChange={(e) =>
              onChange({ ...config, fonts: { ...config.fonts, headingFamily: e.target.value } })
            }
          >
            <option value="inherit">Same as primary font</option>
            {allFontOptions.map((opt) => (
              <option key={opt.id} value={opt.family}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-ink">Global Text Scale</span>
            <span className="text-xs font-semibold tabular-nums text-ink-500">
              {Math.round(config.fonts.globalScale * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.85}
            max={1.2}
            step={0.01}
            value={config.fonts.globalScale}
            onChange={(e) =>
              onChange({
                ...config,
                fonts: { ...config.fonts, globalScale: Number(e.target.value) },
              })
            }
            className="w-full accent-[#C9A227]"
          />
        </label>
      </div>

      {/* Upload Native Fonts */}
      <div className="admin-card space-y-4 p-5">
        <div>
          <h3 className="text-sm font-extrabold text-ink">Upload Native App Font</h3>
          <p className="text-xs text-ink-500">
            Uploaded fonts are served directly from Peebee&apos;s storage with immutable caching so they load fast and natively across the app (`.woff2`, `.woff`, `.ttf`, `.otf`, max 3 MB).
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="space-y-1">
            <span className="text-[11px] font-bold text-ink-500">Font Family Name</span>
            <input
              type="text"
              placeholder="e.g. Peebee Sans"
              value={family}
              onChange={(e) => setFamily(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-faint)] text-sm"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-bold text-ink-500">Weight Range</span>
            <input
              type="text"
              placeholder="100 900 or 400"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-faint)] text-sm"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-bold text-ink-500">Style</span>
            <select
              value={style}
              onChange={(e) => setStyle(e.target.value as "normal" | "italic")}
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm"
            >
              <option value="normal">Normal</option>
              <option value="italic">Italic</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={fileRef}
            type="file"
            accept=".woff2,.woff,.ttf,.otf"
            onChange={(e) => handleUpload(e.target.files?.[0])}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="admin-btn-dark inline-flex items-center gap-2 px-4 py-2 text-xs font-bold"
          >
            <Upload className="h-4 w-4" />
            {uploading ? "Uploading…" : "Choose font file & upload"}
          </button>
          {err && <span className="text-xs font-semibold text-red-600">{err}</span>}
          {msg && <span className="text-xs font-semibold text-green">{msg}</span>}
        </div>

        {customFonts.length > 0 && (
          <ul className="divide-y divide-[var(--border-faint)] rounded-2xl border border-[var(--border-faint)]">
            {customFonts.map((f) => {
              const famVal = `'${f.family}'`;
              const isPrimary = config.fonts.primaryFamily === famVal;
              return (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-ink" style={{ fontFamily: famVal }}>
                      {f.family}
                    </div>
                    <div className="text-[11px] text-ink-500">
                      {f.fileName} · {f.format.toUpperCase()} · weight {f.weight} · {Math.round(f.sizeBytes / 1024)} KB
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onChange({ ...config, fonts: { ...config.fonts, primaryFamily: famVal } })}
                      className={`rounded-full px-3 py-1 text-xs font-bold ${
                        isPrimary ? "bg-gold text-black" : "bg-[rgb(var(--surface-muted))] text-ink"
                      }`}
                    >
                      {isPrimary ? "Active" : "Use as Primary"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(f)}
                      aria-label={`Delete ${f.family}`}
                      className="rounded-full p-2 text-ink-500 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
