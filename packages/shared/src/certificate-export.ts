/**
 * Zero-dependency browser-side A4 Landscape 2K/4K PNG & PDF exporter for
 * Peebee Learn SVG certificates.
 *
 * Keeps Cloudflare Worker CPU near zero by rendering high-DPI pixels and wrapping
 * them into a spec-compliant single-page A4 Landscape PDF (297mm × 210mm) directly
 * on the user's device.
 */

import {
  CERTIFICATE_RENDER_TIERS,
  getA4Viewbox,
  getCertificateRenderDimensions,
  type CertificateOrientation,
  type CertificateRenderQuality,
} from "./certificate-studio.js";

export type CertificateDownloadQuality = Exclude<CertificateRenderQuality, "preview">;

export interface RasterizeCertificateOptions {
  quality?: CertificateDownloadQuality;
  orientation?: CertificateOrientation;
  format?: "png" | "jpeg";
  /** Optional explicit background color behind transparent SVGs. */
  backgroundColor?: string;
}

function loadSvgImage(svgMarkup: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not rasterize certificate SVG."));
    };
    img.src = url;
  });
}

async function renderSvgToCanvas(
  svgMarkup: string,
  quality: CertificateDownloadQuality,
  orientation: CertificateOrientation = "landscape",
  backgroundColor?: string,
): Promise<HTMLCanvasElement> {
  const tier = getCertificateRenderDimensions(quality, orientation);
  const img = await loadSvgImage(svgMarkup);
  const canvas = document.createElement("canvas");
  canvas.width = tier.width;
  canvas.height = tier.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context is unavailable.");
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (backgroundColor) {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, tier.width, tier.height);
  }
  ctx.drawImage(img, 0, 0, tier.width, tier.height);
  return canvas;
}

/** Rasterize an A4 certificate (landscape or portrait) to a crisp 2K or 4K Blob. */
export async function rasterizeCertificateToBlob(
  svgMarkup: string,
  options: RasterizeCertificateOptions = {},
): Promise<Blob> {
  const quality = options.quality ?? "2k";
  const orientation = options.orientation ?? "landscape";
  const format = options.format ?? "png";
  const tier = CERTIFICATE_RENDER_TIERS[quality];
  const canvas = await renderSvgToCanvas(
    svgMarkup,
    quality,
    orientation,
    format === "jpeg" ? (options.backgroundColor ?? "#FFFFFF") : options.backgroundColor,
  );
  const mime = format === "jpeg" ? "image/jpeg" : "image/png";
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Failed to encode certificate image."))),
      mime,
      format === "jpeg" ? tier.jpegQuality : undefined,
    );
  });
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * Wrap a JPEG byte stream into a valid single-page PDF 1.4 sized exactly to
 * ISO 216 A4 Landscape (841.89 × 595.28 pt) or Portrait (595.28 × 841.89 pt).
 */
export function buildA4LandscapePdfFromJpeg(
  jpegBytes: Uint8Array,
  pixelWidth: number,
  pixelHeight: number,
  orientation: CertificateOrientation = "landscape",
): Uint8Array {
  const enc = new TextEncoder();
  const vb = getA4Viewbox(orientation);
  const pageW = vb.pdfWidthPt;
  const pageH = vb.pdfHeightPt;
  const contentStream = `q\n${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm\n/Im0 Do\nQ\n`;
  const contentBytes = enc.encode(contentStream);

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let cursor = 0;

  const push = (data: string | Uint8Array) => {
    const bytes = typeof data === "string" ? enc.encode(data) : data;
    chunks.push(bytes);
    cursor += bytes.length;
  };

  push("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n");

  const startObj = (n: number) => {
    offsets[n] = cursor;
    push(`${n} 0 obj\n`);
  };

  // 1: Catalog
  startObj(1);
  push("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // 2: Pages
  startObj(2);
  push("<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  // 3: Page (A4 Landscape)
  startObj(3);
  push(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] ` +
      `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
  );

  // 4: Image XObject (DCTDecode = raw JPEG bytes)
  startObj(4);
  push(
    `<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
  );
  push(jpegBytes);
  push("\nendstream\nendobj\n");

  // 5: Content stream
  startObj(5);
  push(`<< /Length ${contentBytes.length} >>\nstream\n`);
  push(contentBytes);
  push("endstream\nendobj\n");

  const xrefOffset = cursor;
  push("xref\n0 6\n");
  push("0000000000 65535 f \n");
  for (let i = 1; i <= 5; i += 1) {
    push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  push(
    `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  return concatUint8Arrays(chunks);
}

/** Generate an A4 Landscape PDF Blob at 2K (212 DPI) or 4K (300 DPI). */
export async function renderCertificatePdfBlob(
  svgMarkup: string,
  options: { quality?: CertificateDownloadQuality; backgroundColor?: string } = {},
): Promise<Blob> {
  const quality = options.quality ?? "4k";
  const tier = CERTIFICATE_RENDER_TIERS[quality];
  const jpegBlob = await rasterizeCertificateToBlob(svgMarkup, {
    quality,
    format: "jpeg",
    backgroundColor: options.backgroundColor ?? "#FFFFFF",
  });
  const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
  const pdfBytes = buildA4LandscapePdfFromJpeg(jpegBytes, tier.width, tier.height);
  return new Blob([pdfBytes as unknown as BlobPart], { type: "application/pdf" });
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Trigger a browser download of the certificate as a 2K/4K A4 Landscape PDF. */
export async function downloadCertificatePdf(
  svgMarkup: string,
  filename = "peebee-certificate.pdf",
  quality: CertificateDownloadQuality = "4k",
): Promise<void> {
  const safeName = filename.toLowerCase().endsWith(".pdf") ? filename : `${filename}.pdf`;
  const pdfBlob = await renderCertificatePdfBlob(svgMarkup, { quality });
  triggerDownload(pdfBlob, safeName);
}

/** Trigger a browser download of the certificate as a 2K/4K PNG. */
export async function downloadCertificatePng(
  svgMarkup: string,
  filename = "peebee-certificate.png",
  quality: CertificateDownloadQuality = "2k",
): Promise<void> {
  const safeName = filename.toLowerCase().endsWith(".png") ? filename : `${filename}.png`;
  const pngBlob = await rasterizeCertificateToBlob(svgMarkup, { quality, format: "png" });
  triggerDownload(pngBlob, safeName);
}

/** Open a clean print window configured for exact vector A4 Landscape printing. */
export function printCertificateA4(svgMarkup: string, title = "Peebee Certificate"): void {
  const win = window.open("", "_blank", "noopener,noreferrer");
  if (!win) {
    throw new Error("Pop-up blocked. Please allow pop-ups to print this certificate.");
  }
  win.document.open();
  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${title.replace(/</g, "&lt;")}</title>
  <style>
    @page { size: A4 landscape; margin: 0; }
    html, body { margin: 0; padding: 0; width: 297mm; height: 210mm; background: #fff; }
    svg { width: 297mm; height: 210mm; display: block; }
  </style>
</head>
<body>${svgMarkup}</body>
</html>`);
  win.document.close();
  win.focus();
  setTimeout(() => {
    win.print();
  }, 150);
}
