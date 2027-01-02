"use client";

import React, { useRef, useState } from "react";
import type { CertificateSignatory } from "./certificate-studio.js";

export const MAX_CERTIFICATE_SIGNATORIES = 2;
const MAX_SIGNATURE_UPLOAD_BYTES = 2 * 1024 * 1024;
const ALLOWED_SIGNATURE_MIMES = new Set([
  "image/png",
  "image/svg+xml",
  "image/webp",
  "image/jpeg",
]);

export interface CertificateSignatureEditorProps {
  value: CertificateSignatory[];
  onChange: (next: CertificateSignatory[]) => void;
  /** Optional custom uploader (e.g. to R2 RIDER_DOCS). Defaults to inline base64 data URI. */
  onUploadFile?: (file: File) => Promise<string>;
  disabled?: boolean;
}

interface DrawPadProps {
  inkColor?: string;
  onSave: (dataUri: string) => void;
  onCancel: () => void;
}

function SignatureDrawPad({ inkColor = "#141A24", onSave, onCancel }: DrawPadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [hasStroke, setHasStroke] = useState(false);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = getPoint(e);
    drawingRef.current = true;
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const { x, y } = getPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
    if (!hasStroke) setHasStroke(true);
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  };

  const handleSave = () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasStroke) return;
    onSave(canvas.toDataURL("image/png"));
  };

  return (
    <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
      <canvas
        ref={canvasRef}
        width={480}
        height={140}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        aria-label="Draw signature"
        style={{
          width: "100%",
          height: 112,
          borderRadius: 10,
          border: "1px dashed rgba(15, 23, 42, 0.3)",
          background: "#FFFFFF",
          touchAction: "none",
          cursor: "crosshair",
        }}
      />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={handleSave}
          disabled={!hasStroke}
          style={{
            padding: "6px 12px",
            borderRadius: 8,
            border: "none",
            background: hasStroke ? "#0A0A0A" : "#94A3B8",
            color: "#FFFFFF",
            fontSize: 12.5,
            fontWeight: 700,
            cursor: hasStroke ? "pointer" : "not-allowed",
          }}
        >
          Use Signature
        </button>
        <button
          type="button"
          onClick={handleClear}
          style={{
            padding: "6px 12px",
            borderRadius: 8,
            border: "1px solid rgba(15, 23, 42, 0.18)",
            background: "#FFFFFF",
            fontSize: 12.5,
            cursor: "pointer",
          }}
        >
          Clear
        </button>
        <button
          type="button"
          onClick={onCancel}
          style={{
            padding: "6px 12px",
            borderRadius: 8,
            border: "none",
            background: "transparent",
            color: "#64748B",
            fontSize: 12.5,
            cursor: "pointer",
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

/**
 * Reusable Certificate Signature Manager (max 2 signatories).
 * Lets admins, schools, and individual creators edit signatory names/titles
 * and attach signatures by drawing directly or uploading a transparent image.
 */
export function CertificateSignatureEditor({
  value,
  onChange,
  onUploadFile,
  disabled = false,
}: CertificateSignatureEditorProps) {
  const signatories = value.slice(0, MAX_CERTIFICATE_SIGNATORIES);
  const [drawingIndex, setDrawingIndex] = useState<number | null>(null);
  const [uploadingIndex, setUploadingIndex] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const updateSlot = (index: number, patch: Partial<CertificateSignatory>) => {
    const next = signatories.map((sig, i) => (i === index ? { ...sig, ...patch } : sig));
    onChange(next);
  };

  const addSignatory = () => {
    if (signatories.length >= MAX_CERTIFICATE_SIGNATORIES) return;
    onChange([...signatories, { name: "", title: "" }]);
    setError(null);
  };

  const removeSignatory = (index: number) => {
    onChange(signatories.filter((_, i) => i !== index));
    if (drawingIndex === index) setDrawingIndex(null);
    setError(null);
  };

  const handleFileChange = async (index: number, file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!ALLOWED_SIGNATURE_MIMES.has(file.type)) {
      setError("Please upload a PNG, SVG, WEBP, or JPEG signature image.");
      return;
    }
    if (file.size > MAX_SIGNATURE_UPLOAD_BYTES) {
      setError("Signature image must be 2 MB or smaller.");
      return;
    }
    setUploadingIndex(index);
    try {
      let url: string;
      if (onUploadFile) {
        url = await onUploadFile(file);
      } else {
        url = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("Could not read signature file."));
          reader.readAsDataURL(file);
        });
      }
      updateSlot(index, { signatureUrl: url });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Signature upload failed.");
    } finally {
      setUploadingIndex(null);
    }
  };

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 700 }}>
          Signatures ({signatories.length}/{MAX_CERTIFICATE_SIGNATORIES})
        </span>
        {signatories.length < MAX_CERTIFICATE_SIGNATORIES && (
          <button
            type="button"
            disabled={disabled}
            onClick={addSignatory}
            style={{
              padding: "5px 11px",
              borderRadius: 8,
              border: "1px solid rgba(15, 23, 42, 0.2)",
              background: "#FFFFFF",
              fontSize: 12,
              fontWeight: 700,
              cursor: disabled ? "not-allowed" : "pointer",
            }}
          >
            + Add Signature
          </button>
        )}
      </div>

      {error && (
        <div role="alert" style={{ color: "#B91C1C", fontSize: 12, fontWeight: 600 }}>
          {error}
        </div>
      )}

      {signatories.map((sig, index) => (
        <div
          key={index}
          style={{
            display: "grid",
            gap: 8,
            padding: 12,
            borderRadius: 12,
            border: "1px solid rgba(15, 23, 42, 0.14)",
            background: "rgba(255, 255, 255, 0.72)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>
              Signature {index + 1}
            </span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => removeSignatory(index)}
              style={{
                border: "none",
                background: "transparent",
                color: "#B91C1C",
                fontSize: 12,
                fontWeight: 600,
                cursor: disabled ? "not-allowed" : "pointer",
              }}
            >
              Remove
            </button>
          </div>

          <input
            type="text"
            placeholder="Full name (e.g., Dr. Jane Okello)"
            value={sig.name}
            disabled={disabled}
            onChange={(e) => updateSlot(index, { name: e.target.value })}
            style={{
              width: "100%",
              padding: "8px 10px",
              borderRadius: 8,
              border: "1px solid rgba(15, 23, 42, 0.18)",
              background: "#FFFFFF",
              fontSize: 13,
            }}
          />
          <input
            type="text"
            placeholder="Title / role (e.g., Head Teacher, Lead Instructor)"
            value={sig.title}
            disabled={disabled}
            onChange={(e) => updateSlot(index, { title: e.target.value })}
            style={{
              width: "100%",
              padding: "8px 10px",
              borderRadius: 8,
              border: "1px solid rgba(15, 23, 42, 0.18)",
              background: "#FFFFFF",
              fontSize: 13,
            }}
          />

          {sig.signatureUrl ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <img
                src={sig.signatureUrl}
                alt={`Signature ${index + 1} preview`}
                style={{
                  height: 44,
                  maxWidth: 180,
                  objectFit: "contain",
                  background: "#FFFFFF",
                  borderRadius: 6,
                  border: "1px solid rgba(15, 23, 42, 0.12)",
                  padding: "2px 6px",
                }}
              />
              <button
                type="button"
                disabled={disabled}
                onClick={() => updateSlot(index, { signatureUrl: undefined })}
                style={{
                  padding: "4px 10px",
                  borderRadius: 6,
                  border: "1px solid rgba(15, 23, 42, 0.18)",
                  background: "#FFFFFF",
                  fontSize: 12,
                  cursor: disabled ? "not-allowed" : "pointer",
                }}
              >
                Clear
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setDrawingIndex(drawingIndex === index ? null : index)}
                style={{
                  padding: "6px 12px",
                  borderRadius: 8,
                  border: "1px solid rgba(15, 23, 42, 0.2)",
                  background: "#FFFFFF",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: disabled ? "not-allowed" : "pointer",
                }}
              >
                Draw signature
              </button>
              <label
                style={{
                  padding: "6px 12px",
                  borderRadius: 8,
                  border: "1px solid rgba(15, 23, 42, 0.2)",
                  background: "#FFFFFF",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: disabled ? "not-allowed" : "pointer",
                }}
              >
                {uploadingIndex === index ? "Uploading..." : "Upload PNG/SVG"}
                <input
                  type="file"
                  accept="image/png,image/svg+xml,image/webp,image/jpeg"
                  disabled={disabled || uploadingIndex === index}
                  style={{ display: "none" }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    void handleFileChange(index, file);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          )}

          {drawingIndex === index && (
            <SignatureDrawPad
              onSave={(dataUri) => {
                updateSlot(index, { signatureUrl: dataUri });
                setDrawingIndex(null);
              }}
              onCancel={() => setDrawingIndex(null)}
            />
          )}
        </div>
      ))}

      {signatories.length === 0 && (
        <p style={{ margin: 0, fontSize: 12.5, color: "#64748B" }}>
          No signatures added yet. Add up to 2 signatories to appear on the certificate.
        </p>
      )}
    </div>
  );
}
