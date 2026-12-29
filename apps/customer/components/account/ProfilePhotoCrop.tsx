"use client";

import { Minus, Move, Plus, RotateCw } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccountSheet } from "../header-drawer/AccountSheet";

const OUTPUT = 640;
const MAX_ZOOM = 4;
const MAX_STRAIGHTEN = 45;

type Source = { image: CanvasImageSource; width: number; height: number; release: () => void };

/** Decode a picked file (JPEG, PNG, WebP, and HEIC where the browser can read it). */
export async function decodePhoto(file: File): Promise<Source> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { image: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch { /* fall through to <img> decoding */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("empty");
    return { image: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("decode_failed");
  }
}

type View = { zoom: number; quarter: number; straighten: number; ox: number; oy: number };

/**
 * Geometry. The exported square (side 2R, centred on the stage) must always be covered by the photo,
 * so the circle inside it is covered too and the JPEG has no empty corners.
 * Mapping photo -> stage: p = centre + offset + Rot(angle) * scale * (q - photoCentre).
 */
function geometry(src: Source, R: number, v: View) {
  const angle = ((v.quarter * 90 + v.straighten) * Math.PI) / 180;
  const extent = Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle));
  const base = (2 * R) / Math.min(src.width, src.height);
  const minZoom = extent;
  const zoom = Math.min(MAX_ZOOM, Math.max(minZoom, v.zoom));
  const scale = base * zoom;
  const limX = Math.max(0, src.width / 2 - (R * extent) / scale);
  const limY = Math.max(0, src.height / 2 - (R * extent) / scale);
  return { angle, scale, zoom, limX, limY };
}

function clampView(src: Source, R: number, v: View): View {
  const { angle, scale, zoom, limX, limY } = geometry(src, R, v);
  const c = Math.cos(angle), s = Math.sin(angle);
  // Offset expressed in photo axes.
  let ux = c * v.ox + s * v.oy;
  let uy = -s * v.ox + c * v.oy;
  ux = Math.min(limX * scale, Math.max(-limX * scale, ux));
  uy = Math.min(limY * scale, Math.max(-limY * scale, uy));
  return { ...v, zoom, ox: c * ux - s * uy, oy: s * ux + c * uy };
}

function draw(ctx: CanvasRenderingContext2D, src: Source, R: number, v: View, cx: number, cy: number, k: number) {
  const { angle, scale } = geometry(src, R, v);
  ctx.translate(cx + v.ox * k, cy + v.oy * k);
  ctx.rotate(angle);
  ctx.scale(scale * k, scale * k);
  ctx.drawImage(src.image, -src.width / 2, -src.height / 2);
}

export function ProfilePhotoCrop({ src, onCancel, onUse }: { src: Source; onCancel: () => void; onUse: (file: File) => Promise<void> }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0, r: 0 });
  const [view, setView] = useState<View>({ zoom: 1, quarter: 0, straighten: 0, ox: 0, oy: 0 });
  const [mode, setMode] = useState<"zoom" | "straighten">("zoom");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth, h = el.clientHeight;
      setSize({ w, h, r: Math.round(Math.min(w, h) * 0.44) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const update = useCallback((fn: (v: View) => View) => {
    setView((prev) => { const v = size.r ? clampView(src, size.r, prev) : prev; return size.r ? clampView(src, size.r, fn(v)) : fn(v); });
  }, [src, size.r]);


  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size.w || !size.r) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.imageSmoothingQuality = "high";
    ctx.save();
    draw(ctx, src, size.r, clampView(src, size.r, view), size.w / 2, size.h / 2, 1);
    ctx.restore();
  }, [src, view, size]);

  function localPoint(e: React.PointerEvent) {
    const rect = stageRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function onPointerDown(e: React.PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, localPoint(e));
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: view.zoom };
    }
  }
  function onPointerMove(e: React.PointerEvent) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const now = localPoint(e);
    pointers.current.set(e.pointerId, now);
    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const ratio = pinch.current.dist > 0 ? dist / pinch.current.dist : 1;
      const startZoom = pinch.current.zoom;
      update((v) => ({ ...v, zoom: startZoom * ratio }));
      return;
    }
    const dx = now.x - prev.x, dy = now.y - prev.y;
    update((v) => ({ ...v, ox: v.ox + dx, oy: v.oy + dy }));
  }
  function onPointerUp(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  }

  const shown = size.r ? clampView(src, size.r, view) : view;
  const sliderValue = mode === "zoom" ? (shown.zoom - 1) / (MAX_ZOOM - 1) : (shown.straighten + MAX_STRAIGHTEN) / (2 * MAX_STRAIGHTEN);
  function setSlider(p: number) {
    if (mode === "zoom") update((v) => ({ ...v, zoom: 1 + p * (MAX_ZOOM - 1) }));
    else update((v) => ({ ...v, straighten: Math.round(-MAX_STRAIGHTEN + p * 2 * MAX_STRAIGHTEN) }));
  }
  function step(dir: -1 | 1) {
    if (mode === "zoom") update((v) => ({ ...v, zoom: Math.round((v.zoom + dir * 0.25) * 100) / 100 }));
    else update((v) => ({ ...v, straighten: Math.min(MAX_STRAIGHTEN, Math.max(-MAX_STRAIGHTEN, v.straighten + dir)) }));
  }

  async function applyPhoto() {
    if (busy || !size.r) return;
    setBusy(true);
    setError("");
    try {
      const canvas = document.createElement("canvas");
      canvas.width = OUTPUT;
      canvas.height = OUTPUT;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, OUTPUT, OUTPUT);
      ctx.imageSmoothingQuality = "high";
      const k = OUTPUT / (2 * size.r);
      draw(ctx, src, size.r, clampView(src, size.r, view), OUTPUT / 2, OUTPUT / 2, k);
      let quality = 0.9;
      let blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      while (blob && blob.size > 4 * 1024 * 1024 && quality > 0.5) {
        quality -= 0.1;
        blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      }
      if (!blob) throw new Error("encode");
      await onUse(new File([blob], "profile-photo.jpg", { type: "image/jpeg", lastModified: Date.now() }));
    } catch {
      setError("Couldn't save that photo. Try again.");
      setBusy(false);
    }
  }

  const pct = Math.round(sliderValue * 1000) / 10;
  return (
    <AccountSheet title="Adjust photo" onClose={onCancel}>
      <div className="a-crop">
        <div
          ref={stageRef}
          className="a-crop-stage"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <canvas ref={canvasRef} className="a-crop-canvas" />
          {size.r > 0 && (
            <svg className="a-crop-mask" width={size.w} height={size.h} aria-hidden>
              <defs>
                <mask id="a-crop-hole">
                  <rect width={size.w} height={size.h} fill="#fff" />
                  <circle cx={size.w / 2} cy={size.h / 2} r={size.r} fill="#000" />
                </mask>
              </defs>
              <rect width={size.w} height={size.h} className="a-crop-dim" mask="url(#a-crop-hole)" />
              <circle cx={size.w / 2} cy={size.h / 2} r={size.r} fill="none" stroke="#E8C766" strokeWidth={3} />
            </svg>
          )}
          {size.r > 0 && (
            <span className="a-crop-move" style={{ left: size.w / 2 - 22, top: size.h / 2 + size.r - 22 }} aria-hidden>
              <Move size={22} strokeWidth={2} />
            </span>
          )}
          <button
            type="button"
            className="a-crop-rotate"
            aria-label="Rotate 90 degrees"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => update((v) => ({ ...v, quarter: (v.quarter + 1) % 4 }))}
          >
            <RotateCw size={22} strokeWidth={2} aria-hidden />
          </button>
        </div>

        <div className="a-seg a-crop-modes" role="tablist" aria-label="Adjust">
          <button type="button" role="tab" aria-selected={mode === "zoom"} className={mode === "zoom" ? "is-on" : ""} onClick={() => setMode("zoom")}>Zoom</button>
          <button type="button" role="tab" aria-selected={mode === "straighten"} className={mode === "straighten" ? "is-on" : ""} onClick={() => setMode("straighten")}>Straighten</button>
        </div>

        <div className="a-crop-zoom">
          <button type="button" className="a-crop-step" aria-label={mode === "zoom" ? "Zoom out" : "Straighten left"} onClick={() => step(-1)}>
            <Minus size={22} strokeWidth={2.25} aria-hidden />
          </button>
          <div className="a-crop-slider">
            <span className="a-crop-track" aria-hidden />
            <span className="a-crop-fill" style={{ width: `${pct}%` }} aria-hidden />
            {mode === "straighten" && <span className="a-crop-mid" aria-hidden />}
            <span className="a-crop-thumb" style={{ left: `calc(${pct}% - 18px)` }} aria-hidden />
            <input
              type="range"
              min={0}
              max={1000}
              value={Math.round(sliderValue * 1000)}
              aria-label={mode === "zoom" ? "Zoom" : "Straighten"}
              aria-valuetext={mode === "zoom" ? `${shown.zoom.toFixed(2)}x` : `${shown.straighten} degrees`}
              onChange={(e) => setSlider(Number(e.target.value) / 1000)}
            />
          </div>
          <button type="button" className="a-crop-step" aria-label={mode === "zoom" ? "Zoom in" : "Straighten right"} onClick={() => step(1)}>
            <Plus size={22} strokeWidth={2.25} aria-hidden />
          </button>
        </div>

        {error && <p className="a-edit-error" role="alert">{error}</p>}

        <div className="a-crop-actions">
          <button type="button" className="a-crop-cancel" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className="a-crop-use" onClick={() => void applyPhoto()} disabled={busy}>{busy ? "Saving…" : "Use photo"}</button>
        </div>
      </div>
    </AccountSheet>
  );
}
