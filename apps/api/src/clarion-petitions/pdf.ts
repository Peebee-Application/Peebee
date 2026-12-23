/**
 * Pure TypeScript, zero-dependency, Cloudflare Workers-compatible PDF 1.4
 * generator for Clarion Petitions:
 *   (a) Public Petition Summary PDF (zero signer PII)
 *   (b) Restricted Signer Register & Submission Package PDF (paginated sheets,
 *       requested action repeated on signature sheets, integrity digest,
 *       withdrawal/correction manifest, Practice watermark, and Rule 31
 *       unconfirmed-format disclaimer; NEVER affixes a fake handwritten signature).
 */

import type {
  LegalFormatProfile,
  PetitionCounts,
  PetitionTimelineEventView,
  RestrictedSignerRow,
} from "@peebee/shared";

function escapePdfText(input: string): string {
  // Normalize non-ASCII punctuation to WinAnsi-safe ASCII so standard Helvetica renders cleanly.
  const normalized = input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2022/g, "*")
    .replace(/\u00A0/g, " ")
    .replace(/[^\x20-\x7E]/g, "?");
  return normalized.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrapText(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= maxChars) {
        current += ` ${word}`;
      } else {
        lines.push(current);
        current = word.length > maxChars ? word.slice(0, maxChars) : word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

interface PdfLine {
  text: string;
  size: number;
  bold?: boolean;
  indent?: number;
  spaceBefore?: number;
}

function buildPdfDocument(opts: {
  pages: string[];
  headerLines?: string[];
  footerLeft: string;
  watermark?: string;
}): Uint8Array {
  // Build standard PDF 1.4 with Type1 Helvetica (F1) and Helvetica-Bold (F2).
  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const fontRegularId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const fontBoldId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
  const pagesObjId = addObj(""); // placeholder
  const pageIds: number[] = [];

  const totalPages = opts.pages.length;

  for (let i = 0; i < totalPages; i++) {
    const contentChunks: string[] = [];

    // Optional practice watermark bar at top of every page
    if (opts.watermark) {
      contentChunks.push("q");
      contentChunks.push("0.96 0.85 0.55 rg");
      contentChunks.push("36 804 523 22 re f");
      contentChunks.push("0.1 0.1 0.1 rg");
      contentChunks.push("BT /F2 9 Tf 44 811 Td");
      contentChunks.push(`(${escapePdfText(opts.watermark)}) Tj ET`);
      contentChunks.push("Q");
    }

    // Repeating sheet header (if any)
    if (opts.headerLines && opts.headerLines.length > 0) {
      let hy = opts.watermark ? 790 : 810;
      contentChunks.push("BT /F2 8 Tf");
      for (const hline of opts.headerLines) {
        contentChunks.push(`1 0 0 1 40 ${hy} Tm (${escapePdfText(hline)}) Tj`);
        hy -= 11;
      }
      contentChunks.push("ET");
      contentChunks.push(`0.8 0.8 0.8 RG 0.5 w 40 ${hy + 5} m 555 ${hy + 5} l S`);
    }

    // Main body stream for this page
    contentChunks.push(opts.pages[i]!);

    // Footer with package/integrity info and page numbers
    contentChunks.push("0.8 0.8 0.8 RG 0.5 w 40 42 m 555 42 l S");
    contentChunks.push("BT /F1 8 Tf 0.35 0.35 0.35 rg");
    contentChunks.push(`1 0 0 1 40 28 Tm (${escapePdfText(opts.footerLeft)}) Tj`);
    contentChunks.push(`1 0 0 1 495 28 Tm (Page ${i + 1} of ${totalPages}) Tj`);
    contentChunks.push("ET");

    const stream = contentChunks.join("\n");
    const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesObjId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  objects[pagesObjId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesObjId} 0 R >>`);

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  return new TextEncoder().encode(pdf);
}

function paginateLines(lines: PdfLine[], startY: number, minY: number): string[] {
  const pages: string[] = [];
  let current: string[] = [];
  let y = startY;

  const flush = () => {
    if (current.length > 0) {
      pages.push(current.join("\n"));
      current = [];
    }
    y = startY;
  };

  for (const line of lines) {
    const lead = line.size + 4;
    const extra = line.spaceBefore ?? 0;
    if (y - extra - lead < minY && current.length > 0) {
      flush();
    }
    y -= extra;
    const font = line.bold ? "/F2" : "/F1";
    const x = 40 + (line.indent ?? 0);
    current.push(`BT ${font} ${line.size} Tf 0.08 0.08 0.08 rg 1 0 0 1 ${x} ${y} Tm (${escapePdfText(line.text)}) Tj ET`);
    y -= lead;
  }
  if (current.length > 0 || pages.length === 0) {
    pages.push(current.join("\n"));
  }
  return pages;
}

export interface PublicPetitionPdfInput {
  packageCode: string;
  isPracticeSample: boolean;
  generatedAt: string;
  integritySha256: string;
  title: string;
  category: string;
  statusLabel: string;
  summary: string;
  requestedAction: string;
  authorityName: string | null;
  authorityOffice: string | null;
  authorityStatus: string;
  affectedAreaLabel: string;
  eligibilityDescription: string;
  versionNumber: number;
  versionHash: string;
  targetSignatures: number | null;
  counts: PetitionCounts;
  legalFormatProfile: LegalFormatProfile;
  timeline: PetitionTimelineEventView[];
}

export function generatePublicPetitionPdf(input: PublicPetitionPdfInput): Uint8Array {
  const lines: PdfLine[] = [];
  const pushHeading = (text: string) => lines.push({ text, size: 12, bold: true, spaceBefore: 10 });
  const pushPara = (text: string, indent = 0, bold = false, size = 9.5) => {
    const maxChars = Math.floor((515 - indent) / (size * 0.54));
    for (const wrapped of wrapText(text, Math.max(40, maxChars))) {
      lines.push({ text: wrapped, size, bold, indent });
    }
  };

  lines.push({ text: "CLARION PETITIONS — PUBLIC SUMMARY DOCUMENT", size: 14, bold: true });
  pushPara(`Petition: ${input.title}`, 0, true, 11);
  pushPara(`Category: ${input.category} | Status: ${input.statusLabel} | Affected Area: ${input.affectedAreaLabel}`);
  pushPara(
    `Intended Authority: ${input.authorityName ?? "Unresolved / not yet confirmed"}${input.authorityOffice ? ` — ${input.authorityOffice}` : ""} (Authority status: ${input.authorityStatus.toUpperCase()})`,
  );
  pushPara(`Version: v${input.versionNumber} (Hash: ${input.versionHash.slice(0, 16)}...) | Package: ${input.packageCode}`);
  pushPara(`Generated: ${input.generatedAt} | Integrity SHA-256: ${input.integritySha256.slice(0, 24)}...`);

  pushHeading("1. Requested Action / Remedy");
  pushPara(input.requestedAction);

  pushHeading("2. Background Summary");
  pushPara(input.summary);

  pushHeading("3. Eligibility & Aggregate Counts (No Private Signer Data)");
  pushPara(`Eligibility Rule: ${input.eligibilityDescription}`);
  pushPara(
    `Eligible Signatures: ${input.counts.eligible}${input.targetSignatures ? ` of ${input.targetSignatures} target` : ""}`,
    0,
    true,
  );
  pushPara(
    `Separate Counts: Pending Review: ${input.counts.pendingReview} | Ineligible: ${input.counts.ineligible} | Withdrawn: ${input.counts.withdrawn} | Awaiting Re-consent: ${input.counts.reconsentRequired}`,
  );
  pushPara(
    `Verification Breakdown (distinct tiers, not a blanket verified badge): Phone Confirmed: ${input.counts.phoneConfirmed} | Assisted Review: ${input.counts.assistedReview} | Residency Self-Declared: ${input.counts.residencySelfDeclared} | Residency Independently Verified: ${input.counts.residencyIndependentlyVerified} | Legal Identity Independently Verified: ${input.counts.identityIndependentlyVerified}`,
  );

  pushHeading("4. Legal Format & Acceptance Notice");
  pushPara(`Profile: ${input.legalFormatProfile.name} (${input.legalFormatProfile.confirmationStatus.toUpperCase()})`);
  pushPara(input.legalFormatProfile.disclaimer);
  pushPara("Note: This Public Summary PDF contains NO personal addresses, phone numbers, or signer register records. A generated PDF is NOT proof of submission or authority acknowledgment.");

  if (input.timeline.length > 0) {
    pushHeading("5. Redacted Public Timeline");
    for (const ev of input.timeline.slice(0, 20)) {
      pushPara(`[${ev.createdAt}] ${ev.title} — ${ev.body}`, 8, false, 8.5);
    }
  }

  const watermark = input.isPracticeSample
    ? "PRACTICE SAMPLE — NOT SUBMITTED — SYNTHETIC DATA ONLY — NO REAL SIGNATURES"
    : undefined;

  const pages = paginateLines(lines, watermark ? 784 : 802, 58);
  return buildPdfDocument({
    pages,
    footerLeft: `Clarion Public Summary | ${input.packageCode} | SHA-256 ${input.integritySha256.slice(0, 12)}`,
    watermark,
  });
}

export interface RestrictedRegisterPdfInput {
  packageCode: string;
  isPracticeSample: boolean;
  generatedAt: string;
  integritySha256: string;
  title: string;
  requestedAction: string;
  authorityName: string | null;
  authorityOffice: string | null;
  authorityStatus: string;
  affectedAreaLabel: string;
  versionNumber: number;
  versionHash: string;
  legalFormatProfile: LegalFormatProfile;
  signers: RestrictedSignerRow[];
  amendmentManifest: {
    signerRef: string;
    kind: string;
    postSubmission: boolean;
    reason: string | null;
    createdAt: string;
  }[];
}

export function generateRestrictedRegisterPdf(input: RestrictedRegisterPdfInput): Uint8Array {
  const lines: PdfLine[] = [];
  const pushHeading = (text: string) => lines.push({ text, size: 11, bold: true, spaceBefore: 10 });
  const pushPara = (text: string, indent = 0, bold = false, size = 8.5) => {
    const maxChars = Math.floor((515 - indent) / (size * 0.54));
    for (const wrapped of wrapText(text, Math.max(45, maxChars))) {
      lines.push({ text: wrapped, size, bold, indent });
    }
  };

  lines.push({ text: "CLARION PETITIONS — RESTRICTED SIGNER REGISTER & SUBMISSION PACKAGE", size: 12.5, bold: true });
  pushPara("CONFIDENTIAL — PURPOSE-LIMITED FOR AUTHORIZED PETITION SUBMISSION ONLY", 0, true, 8.5);
  pushPara(`Petition: ${input.title}`, 0, true, 10);
  pushPara(
    `Intended Recipient: ${input.authorityName ?? "Unresolved"}${input.authorityOffice ? ` (${input.authorityOffice})` : ""} [Authority status: ${input.authorityStatus.toUpperCase()}]`,
  );
  pushPara(`Affected Area: ${input.affectedAreaLabel} | Version: v${input.versionNumber} (${input.versionHash.slice(0, 16)}...)`);
  pushPara(`Package ID: ${input.packageCode} | Generated: ${input.generatedAt}`);
  pushPara(`Integrity SHA-256: ${input.integritySha256}`);
  pushPara(`Format Profile: ${input.legalFormatProfile.name} [${input.legalFormatProfile.confirmationStatus.toUpperCase()}]`);
  pushPara(input.legalFormatProfile.disclaimer);
  pushPara("Assent Record Notice: Clarion records explicit digital assent and consent timestamps. Clarion NEVER affixes synthetic or forged handwritten signatures.");

  pushHeading(`1. Eligible Signer Register (${input.signers.length} records)`);
  if (input.signers.length === 0) {
    pushPara("No eligible signers are included in this package.");
  } else {
    input.signers.forEach((s, idx) => {
      pushPara(
        `${idx + 1}. ${s.legalName} [${s.signerRef}] — Assent: Digital Consent Recorded (${s.signedAt})`,
        0,
        true,
        8.5,
      );
      pushPara(`Address: ${s.formattedAddress}`, 12, false, 8);
      pushPara(
        `Verification Tiers: Phone=${s.phoneStatus} | Residency=${s.residencyStatus} | Identity=${s.identityStatus} | Version=v${s.versionNumber}`,
        12,
        false,
        7.8,
      );
    });
  }

  pushHeading(`2. Withdrawal & Correction Manifest (${input.amendmentManifest.length} entries)`);
  if (input.amendmentManifest.length === 0) {
    pushPara("No post-signing corrections or withdrawals recorded at package generation time.");
  } else {
    for (const m of input.amendmentManifest) {
      pushPara(
        `[${m.createdAt}] ${m.signerRef} — ${m.kind.toUpperCase()} (${m.postSubmission ? "Post-submission addendum" : "Pre-submission"})${m.reason ? `: ${m.reason}` : ""}`,
        8,
        false,
        8,
      );
    }
  }

  const watermark = input.isPracticeSample
    ? "PRACTICE SAMPLE REGISTER — NOT SUBMITTED — SYNTHETIC DATA ONLY — DO NOT SEND TO ANY AUTHORITY"
    : undefined;

  const requestedSnippet = input.requestedAction.replace(/\s+/g, " ").slice(0, 110);
  const headerLines = input.legalFormatProfile.requiresRequestedActionOnSheets
    ? [
        `Petition: ${input.title.slice(0, 72)} (v${input.versionNumber}) | Package: ${input.packageCode}`,
        `Requested Action: ${requestedSnippet}${input.requestedAction.length > 110 ? "..." : ""}`,
      ]
    : [`Petition: ${input.title.slice(0, 72)} (v${input.versionNumber}) | Package: ${input.packageCode}`];

  const startY = watermark ? 756 : 776;
  const pages = paginateLines(lines, startY, 58);

  return buildPdfDocument({
    pages,
    headerLines,
    footerLeft: `RESTRICTED REGISTER | ${input.packageCode} | SHA-256 ${input.integritySha256.slice(0, 12)}`,
    watermark,
  });
}

/** Results contain totals only. Never render a register, evidence or submission history here. */
export function generateResultsPdf(rows: string[], watermark?: string): Uint8Array {
  const lines: PdfLine[] = [{ text: "Clarion petition results", size: 19, bold: true }];
  for (const row of rows) {
    for (const line of wrapText(row, 72)) {
      for (const part of line.match(/.{1,72}/gu) ?? []) {
        lines.push({ text: part, size: 11, spaceBefore: 6 });
      }
    }
  }
  return buildPdfDocument({ pages: paginateLines(lines, 775, 58), watermark,
    footerLeft: "Peebee Clarion | Aggregate results | " + new Date().toISOString().slice(0, 10) });
}
