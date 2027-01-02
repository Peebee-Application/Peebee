import {
  buildCertificateVerifyUrl,
  certificateFontStack,
  getA4Viewbox,
  getCertificateRenderDimensions,
  getStarterCertificateTemplate,
  interpolateCertificateCopy,
  type AssessmentRating,
  type CertificateConfig,
  type CertificateMergeValues,
  type CertificateRenderQuality,
  type CertificateTemplateId,
} from "@peebee/shared";
import { qrSvg } from "@peebee/shared/qr";
import { renderExtendedCertificate } from "./certificate-templates-extended.js";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function safeHref(url?: string): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (/^https:\/\//i.test(trimmed)) return escapeXml(trimmed);
  if (/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,/i.test(trimmed)) return escapeXml(trimmed);
  return null;
}

function sanitizeColor(color: string, fallback: string): string {
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  return fallback;
}

function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  const usedWords = lines.join(" ").split(/\s+/).filter(Boolean).length;
  const remaining = words.slice(usedWords).join(" ");
  if (remaining) {
    lines.push(remaining.length > maxChars + 4 ? `${remaining.slice(0, maxChars + 1)}…` : remaining);
  }
  return lines.slice(0, maxLines);
}

function renderMultilineText(
  lines: string[],
  x: number,
  y: number,
  lineHeight: number,
  attrs: string,
): string {
  if (lines.length === 0) return "";
  return `<text x="${x}" y="${y}" ${attrs}>${lines
    .map((line, i) => `<tspan x="${x}" dy="${i === 0 ? 0 : lineHeight}">${escapeXml(line)}</tspan>`)
    .join("")}</text>`;
}

function renderWatermark(config: CertificateConfig, viewW: number, viewH: number, ink: string): string {
  if (!config.toggles.showPbWatermark) return "";
  if (config.toggles.watermarkPlacement === "diagonal") {
    return `<g opacity="0.04" transform="rotate(-24 ${viewW / 2} ${viewH / 2})" pointer-events="none">
      <text x="${viewW / 2}" y="${viewH / 2 - 110}" text-anchor="middle" fill="${ink}" font-family="system-ui, sans-serif" font-size="68" font-weight="900" letter-spacing="14">PEEBEE LEARN</text>
      <text x="${viewW / 2}" y="${viewH / 2 + 120}" text-anchor="middle" fill="${ink}" font-family="system-ui, sans-serif" font-size="68" font-weight="900" letter-spacing="14">PEEBEE LEARN</text>
    </g>`;
  }
  return `<g transform="translate(${viewW / 2}, ${viewH - 18})">
    <text x="0" y="0" text-anchor="middle" fill="${ink}" opacity="0.42" font-family="system-ui, sans-serif" font-size="9.5" font-weight="700" letter-spacing="1.8">POWERED BY PEEBEE LEARN</text>
  </g>`;
}

function renderQrPlaceholder(
  x: number,
  y: number,
  size: number,
  payload: string,
  ink: string,
  bg: string,
  qrDataUri?: string,
): string {
  const safeQr = safeHref(qrDataUri);
  if (safeQr) {
    return `<g transform="translate(${x}, ${y})">
      <rect width="${size}" height="${size}" rx="6" fill="#FFFFFF" stroke="${ink}" stroke-opacity="0.18" stroke-width="1.2"/>
      <image href="${safeQr}" x="5" y="5" width="${size - 10}" height="${size - 10}" preserveAspectRatio="xMidYMid meet"/>
    </g>`;
  }
  // Standards-compliant QR using the exact same @peebee/shared/qr generator as LearnCourseExam.tsx.
  const qr = qrSvg(payload);
  const scale = (size - 4) / qr.size;
  return `<g transform="translate(${x}, ${y})">
    <rect width="${size}" height="${size}" rx="6" fill="${bg}" stroke="${ink}" stroke-opacity="0.2" stroke-width="1.2"/>
    <g transform="translate(2, 2) scale(${scale.toFixed(4)})">
      <rect width="${qr.size}" height="${qr.size}" fill="#FFFFFF"/>
      <path d="${qr.path}" fill="${ink}" shape-rendering="crispEdges"/>
    </g>
  </g>`;
}

function renderSignatories(
  signatories: CertificateConfig["signatories"],
  startX: number,
  endX: number,
  baselineY: number,
  lineColor: string,
  nameColor: string,
  titleColor: string,
  fontBody: string,
): string {
  const list = signatories.slice(0, 2);
  if (list.length === 0) return "";
  const span = endX - startX;
  const colW = span / list.length;
  const lineHalf = Math.min(108, colW * 0.36);

  return list
    .map((sig, idx) => {
      const cx = startX + colW * idx + colW / 2;
      const sigImg = safeHref(sig.signatureUrl);
      const sigEl = sigImg
        ? `<image href="${sigImg}" x="${cx - 72}" y="${baselineY - 54}" width="144" height="48" preserveAspectRatio="xMidYMax meet"/>`
        : "";
      return `<g>
        ${sigEl}
        <line x1="${cx - lineHalf}" y1="${baselineY}" x2="${cx + lineHalf}" y2="${baselineY}" stroke="${lineColor}" stroke-width="1.4" opacity="0.72"/>
        <text x="${cx}" y="${baselineY + 22}" text-anchor="middle" fill="${nameColor}" font-family="${fontBody}" font-size="14.5" font-weight="700">${escapeXml(sig.name)}</text>
        <text x="${cx}" y="${baselineY + 40}" text-anchor="middle" fill="${titleColor}" font-family="${fontBody}" font-size="11.5" letter-spacing="0.4">${escapeXml(sig.title)}</text>
      </g>`;
    })
    .join("");
}

export interface RenderCertificateOptions {
  config: CertificateConfig;
  values: CertificateMergeValues;
  /** Preview uses lightweight 960×679 SVG; 2k = 2480×1754; 4k = 3508×2480 (exact A4 ratio). */
  quality?: CertificateRenderQuality;
}

/**
 * Full A4 SVG Certificate Renderer supporting all 9 signature layouts in both
 * Landscape (297×210mm) and Portrait (210×297mm) orientations with lightweight
 * preview vs. 2K/4K download tiers.
 */
export function renderCertificateStudioSvg(options: RenderCertificateOptions): string {
  const { config, values } = options;
  const quality = options.quality ?? "preview";
  const orientation = config.orientation ?? "landscape";
  const vb = getA4Viewbox(orientation);
  const viewW = vb.width;
  const viewH = vb.height;
  const tier = getCertificateRenderDimensions(quality, orientation);

  const primary = sanitizeColor(config.theme.primaryColor, "#7A0D0E");
  const accent = sanitizeColor(config.theme.accentColor, "#C99A2E");
  const bg = sanitizeColor(config.theme.backgroundColor, "#FFFFFF");
  const ink = sanitizeColor(config.theme.textColor, "#1A1814");
  const muted = sanitizeColor(config.theme.mutedTextColor, "#5C4747");
  const fonts = certificateFontStack(config.theme.fontPairing);

  const studentName = values.student_name.trim() || "Student Name";
  const courseTitle = values.course_title.trim() || "Course Title";
  const issuerName = (values.school_name || config.copy.issuerName || "Peebee Learn").trim();
  const completionDate = (values.completion_date || new Date().toISOString()).slice(0, 10);
  const certCode = (values.certificate_id || "PB-CERT-2027-000001").trim();
  const scoreLabel =
    values.grade_or_score ||
    (values.score_pct !== undefined
      ? `${values.rating_label ? `${values.rating_label.toUpperCase()} · ` : ""}${values.score_pct}%`
      : values.rating_label?.toUpperCase() || "");
  const bodyCopy = interpolateCertificateCopy(config.copy.bodyTemplate, {
    ...values,
    school_name: issuerName,
    completion_date: completionDate,
    grade_or_score: scoreLabel,
    certificate_id: certCode,
  });

  const courseLines = wrapText(courseTitle, 52, 2);
  const bodyLines = wrapText(bodyCopy, 74, 2);
  const logoHref = safeHref(config.assets.logoUrl);
  const partnerLogoHref = safeHref(config.assets.partnerLogoUrl);
  const verifyUrl = buildCertificateVerifyUrl(certCode, config.copy.verifyBaseUrl);
  const verifyDisplayUrl = verifyUrl.replace(/^https?:\/\//i, "");
  const studentFontSize = studentName.length > 28 ? 42 : studentName.length > 20 ? 50 : 58;

  const fallbackConfig =
    getStarterCertificateTemplate(config.templateId).defaultConfig.templateId === config.templateId
      ? config
      : { ...config, templateId: "crimson-wave" as CertificateTemplateId };

  const rendered = renderExtendedCertificate({
    config: fallbackConfig,
    values,
    W: viewW,
    H: viewH,
    primary,
    accent,
    bg,
    ink,
    muted,
    fonts,
    studentName,
    studentFontSize,
    courseLines,
    bodyLines,
    issuerName,
    completionDate,
    certCode,
    scoreLabel,
    verifyUrl: verifyDisplayUrl,
    logoHref,
    partnerLogoHref,
    includeHeavy: tier.includeHeavyDetails,
    escapeXml,
    safeHref,
    renderMultilineText,
    renderSignatories,
    renderQrPlaceholder: (x, y, size, _code, qrInk, qrBg, qrDataUri) =>
      renderQrPlaceholder(x, y, size, verifyUrl, qrInk, qrBg, qrDataUri),
  })!;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewW} ${viewH}" width="${tier.width}" height="${tier.height}" role="img" aria-label="${escapeXml(config.copy.header)} for ${escapeXml(studentName)}">
  ${rendered.frameLayer}
  ${renderWatermark(config, viewW, viewH, ink)}
  ${rendered.contentLayer}
</svg>`;
}

/**
 * Backwards-compatible wrapper used by existing `/v1/learn-studio/certificates/:code/svg`
 * routes. Uses the `crimson-wave` A4 landscape template by default.
 */
export function buildCertificateSvg(input: {
  learnerName: string;
  courseTitle: string;
  creatorName: string;
  scorePct: number;
  rating: Exclude<AssessmentRating, "Fail">;
  issuedAt: string;
  verificationCode: string;
  templateId?: CertificateTemplateId;
  quality?: CertificateRenderQuality;
}): string {
  const preset = getStarterCertificateTemplate(input.templateId ?? "crimson-wave");
  return renderCertificateStudioSvg({
    config: {
      ...preset.defaultConfig,
      copy: {
        ...preset.defaultConfig.copy,
        issuerName: input.creatorName || preset.defaultConfig.copy.issuerName,
      },
    },
    values: {
      student_name: input.learnerName,
      course_title: input.courseTitle,
      school_name: input.creatorName,
      completion_date: input.issuedAt,
      score_pct: input.scorePct,
      rating_label: input.rating,
      certificate_id: input.verificationCode,
    },
    quality: input.quality ?? "preview",
  });
}
