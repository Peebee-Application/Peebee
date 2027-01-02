import {
  getA4Viewbox,
  type CertificateConfig,
  type CertificateMergeValues,
  type CertificateTemplateId,
} from "@peebee/shared";

export interface ExtendedRenderContext {
  config: CertificateConfig;
  values: CertificateMergeValues;
  W: number;
  H: number;
  primary: string;
  accent: string;
  bg: string;
  ink: string;
  muted: string;
  fonts: { display: string; body: string; mono: string };
  studentName: string;
  studentFontSize: number;
  courseLines: string[];
  bodyLines: string[];
  issuerName: string;
  completionDate: string;
  certCode: string;
  scoreLabel: string;
  verifyUrl: string;
  logoHref: string | null;
  partnerLogoHref: string | null;
  includeHeavy: boolean;
  escapeXml: (v: string) => string;
  safeHref: (u?: string) => string | null;
  renderMultilineText: (lines: string[], x: number, y: number, lh: number, attrs: string) => string;
  renderSignatories: (
    sigs: CertificateConfig["signatories"],
    startX: number,
    endX: number,
    baselineY: number,
    lineColor: string,
    nameColor: string,
    titleColor: string,
    fontBody: string,
  ) => string;
  renderQrPlaceholder: (x: number, y: number, size: number, code: string, ink: string, bg: string, qrDataUri?: string) => string;
}

export const EXTENDED_TEMPLATE_IDS = new Set<CertificateTemplateId>([
  "crimson-wave",
  "navy-arc",
  "geometric-frame",
  "faceted-diamond",
  "ivory-damask",
  "curved-parchment",
  "heritage-minimal",
  "kids-classroom",
  "kids-rainbow",
]);

function metallicGoldDefs(id: string, accent: string): string {
  return `<linearGradient id="${id}" x1="0%" y1="0%" x2="100%" y2="100%">
    <stop offset="0%" stop-color="#F5DF8E"/>
    <stop offset="35%" stop-color="${accent}"/>
    <stop offset="68%" stop-color="#FFF0AE"/>
    <stop offset="100%" stop-color="#8C6414"/>
  </linearGradient>`;
}

function serratedBadge(
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  teeth: number,
  fillOuter: string,
  fillInner: string,
  strokeColor: string,
  label: string,
  sublabel: string,
  textColor: string,
  escapeXml: (v: string) => string,
  ribbonColor?: string,
  ribbonBorder?: string,
): string {
  const pts: string[] = [];
  for (let i = 0; i < teeth; i += 1) {
    const a1 = (i / teeth) * Math.PI * 2;
    const a2 = ((i + 0.5) / teeth) * Math.PI * 2;
    pts.push(`${i === 0 ? "M" : "L"}${(Math.cos(a1) * rOuter).toFixed(1)},${(Math.sin(a1) * rOuter).toFixed(1)}`);
    pts.push(`L${(Math.cos(a2) * rInner).toFixed(1)},${(Math.sin(a2) * rInner).toFixed(1)}`);
  }
  const ribbons = ribbonColor
    ? `<g>
        <path d="M-26 ${rInner - 10} L-36 ${rOuter + 56} L-14 ${rOuter + 42} L-2 ${rOuter + 56} L-4 ${rInner - 10} Z" fill="${ribbonColor}" stroke="${ribbonBorder || strokeColor}" stroke-width="2.5"/>
        <path d="M26 ${rInner - 10} L36 ${rOuter + 56} L14 ${rOuter + 42} L2 ${rOuter + 56} L4 ${rInner - 10} Z" fill="${ribbonColor}" stroke="${ribbonBorder || strokeColor}" stroke-width="2.5"/>
      </g>`
    : "";
  const textEl =
    label || sublabel
      ? `<text x="0" y="${sublabel ? "-5" : "4"}" text-anchor="middle" fill="${textColor}" font-family="system-ui, sans-serif" font-size="${rOuter < 48 ? "7.5" : "10.5"}" font-weight="800" letter-spacing="${rOuter < 48 ? "0.4" : "0.9"}">${escapeXml(label.slice(0, 12).toUpperCase())}</text>` +
        (sublabel
          ? `<text x="0" y="11" text-anchor="middle" fill="${textColor}" opacity="0.9" font-family="system-ui, sans-serif" font-size="${rOuter < 48 ? "8" : "9.5"}" font-weight="700" letter-spacing="0.6">${escapeXml(sublabel.slice(0, 14).toUpperCase())}</text>`
          : "")
      : "";
  return `<g transform="translate(${cx}, ${cy})">
    ${ribbons}
    <path d="${pts.join(" ")} Z" fill="${fillOuter}"/>
    <circle cx="0" cy="0" r="${(rInner - 7).toFixed(1)}" fill="${fillInner}" stroke="${strokeColor}" stroke-width="2.5"/>
    <circle cx="0" cy="0" r="${(rInner - 14).toFixed(1)}" fill="none" stroke="${strokeColor}" stroke-width="1" stroke-dasharray="2.5 2.5" opacity="0.75"/>
    ${textEl}
  </g>`;
}

function qrAndIdBlock(
  ctx: ExtendedRenderContext,
  x: number,
  y: number,
  align: "left" | "right" | "stacked" = "stacked",
  size = 68,
): string {
  const { config, certCode, verifyUrl, muted, fonts, escapeXml, renderQrPlaceholder } = ctx;
  if (!config.toggles.showQrCode && !config.toggles.showCertificateId) return "";
  const qr = config.toggles.showQrCode
    ? renderQrPlaceholder(x, y, size, certCode, "#141A24", "#FFFFFF", config.assets.qrDataUri)
    : "";
  if (align === "stacked") {
    const cx = x + size / 2;
    const idY = config.toggles.showQrCode ? y + size + 16 : y + 14;
    const idText = config.toggles.showCertificateId
      ? `<text x="${cx}" y="${idY}" text-anchor="middle" fill="${muted}" font-family="${fonts.mono}" font-size="9.5" font-weight="700">${escapeXml(certCode)}</text>
         <text x="${cx}" y="${idY + 13}" text-anchor="middle" fill="${muted}" font-family="${fonts.body}" font-size="8.2">${escapeXml(verifyUrl)}</text>`
      : "";
    return `${qr}${idText}`;
  }
  const textX = align === "right" ? x - 14 : x + size + 14;
  const anchor = align === "right" ? "end" : "start";
  const idText = config.toggles.showCertificateId
    ? `<text x="${textX}" y="${y + 28}" text-anchor="${anchor}" fill="${muted}" font-family="${fonts.mono}" font-size="10.5" font-weight="700">${escapeXml(certCode)}</text>
       <text x="${textX}" y="${y + 44}" text-anchor="${anchor}" fill="${muted}" font-family="${fonts.body}" font-size="9">${escapeXml(verifyUrl)}</text>`
    : "";
  return `${qr}${idText}`;
}

export function renderExtendedCertificate(
  ctx: ExtendedRenderContext,
): { frameLayer: string; contentLayer: string } | null {
  const {
    config,
    values,
    W,
    H,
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
    scoreLabel,
    logoHref,
    escapeXml,
    renderMultilineText,
    renderSignatories,
    renderQrPlaceholder,
  } = ctx;

  const id = config.templateId;
  const headerText = config.copy.header;

  // 1. CRIMSON WAVE — Flowing crimson & metallic gold waves + left ribbon rosette seal
  if (id === "crimson-wave") {
    const titleWords = headerText.toUpperCase().split(/\s+/);
    const titleTop = titleWords[0] || "CERTIFICATE";
    const titleBottom = titleWords.slice(1).join(" ") || "OF RECOGNITION";
    return {
      frameLayer: `
        <defs>
          ${metallicGoldDefs("cw-gold", accent)}
          <linearGradient id="cw-red" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#9E1412"/>
            <stop offset="55%" stop-color="${primary}"/>
            <stop offset="100%" stop-color="#450506"/>
          </linearGradient>
        </defs>
        <rect width="${W}" height="${H}" fill="${bg}"/>
        <!-- Top-left sweeping gold & crimson satin waves -->
        <path d="M0 0 L470 0 C430 140 270 120 185 260 C115 375 85 450 0 510 Z" fill="url(#cw-red)"/>
        <path d="M0 190 C120 155 215 110 315 0" fill="none" stroke="url(#cw-gold)" stroke-width="2" opacity="0.55"/>
        <path d="M0 225 C140 185 245 125 355 0" fill="none" stroke="url(#cw-gold)" stroke-width="1.6" opacity="0.55"/>
        <path d="M0 265 C150 225 275 140 395 0" fill="none" stroke="url(#cw-gold)" stroke-width="1.6" opacity="0.5"/>
        <path d="M0 310 C165 255 295 160 430 0" fill="none" stroke="url(#cw-gold)" stroke-width="1.8" opacity="0.45"/>
        <!-- Bottom-left flowing gold & crimson curves -->
        <path d="M0 440 C120 560 195 720 405 ${H} L0 ${H} Z" fill="#EFE0C2"/>
        <path d="M0 485 C105 605 170 740 340 ${H} L0 ${H} Z" fill="url(#cw-gold)"/>
        <path d="M0 545 C85 660 145 770 285 ${H} L0 ${H} Z" fill="url(#cw-red)"/>
        <!-- Top-right subtle cream & crimson corner arcs -->
        <path d="M${W - 310} 0 C${W - 180} 120 ${W - 100} 180 ${W} 285 L${W} 0 Z" fill="#EFE0C2"/>
        <path d="M${W - 230} 0 C${W - 135} 85 ${W - 75} 145 ${W} 225 L${W} 0 Z" fill="url(#cw-gold)"/>
        <path d="M${W - 150} 0 C${W - 85} 55 ${W - 45} 100 ${W} 160 L${W} 0 Z" fill="url(#cw-red)"/>
        <!-- Bottom-right soft gold flourish -->
        <path d="M${W - 220} ${H} C${W - 120} ${H - 65} ${W - 60} ${H - 125} ${W} ${H - 220} L${W} ${H} Z" fill="#EFE0C2"/>
        <path d="M${W - 140} ${H} C${W - 75} ${H - 45} ${W - 35} ${H - 90} ${W} ${H - 155} L${W} ${H} Z" fill="url(#cw-gold)" opacity="0.8"/>
        <!-- Left ribbon rosette seal -->
        ${serratedBadge(195, 290, 96, 80, 28, "url(#cw-gold)", "url(#cw-red)", "#F5DF8E", config.copy.badgeLabel || "HONORS", values.rating_label && values.rating_label.toUpperCase() !== (config.copy.badgeLabel || "HONORS").toUpperCase() ? values.rating_label : "AWARD", "#FFF6DC", escapeXml, "url(#cw-red)", "#F5DF8E")}
      `,
      contentLayer: `
        <g transform="translate(690, 0)">
          ${logoHref ? `<image href="${logoHref}" x="-70" y="64" width="140" height="54" preserveAspectRatio="xMidYMid meet"/>` : ""}
          <text x="0" y="${logoHref ? "172" : "162"}" text-anchor="middle" fill="${primary}" font-family="${fonts.display}" font-size="68" font-weight="700" letter-spacing="2">${escapeXml(titleTop)}</text>
          <text x="0" y="${logoHref ? "226" : "216"}" text-anchor="middle" fill="${primary}" font-family="${fonts.display}" font-size="36" font-weight="400" letter-spacing="4">${escapeXml(titleBottom)}</text>

          <text x="0" y="290" text-anchor="middle" fill="${muted}" font-family="${fonts.body}" font-size="22">${escapeXml(config.copy.presentationLine)}</text>
          <text x="0" y="382" text-anchor="middle" fill="${primary}" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="${studentFontSize + 10}" font-weight="700">${escapeXml(studentName)}</text>
          <line x1="-255" y1="408" x2="255" y2="408" stroke="url(#cw-gold)" stroke-width="2"/>
          <circle cx="0" cy="408" r="4" fill="${accent}"/>

          ${renderMultilineText(bodyLines, 0, 456, 28, `text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-style="italic" font-size="18.5"`)}
          ${renderMultilineText(courseLines, 0, 520, 38, `text-anchor="middle" fill="${primary}" font-family="${fonts.display}" font-size="28" font-weight="700"`)}
          ${config.toggles.showScoreOrGrade && scoreLabel
            ? `<text x="0" y="576" text-anchor="middle" fill="${accent}" font-family="${fonts.body}" font-size="14" font-weight="800" letter-spacing="1.8">${escapeXml(`${scoreLabel}${config.toggles.showCompletionDate ? `  •  ${completionDate}` : ""}`.toUpperCase())}</text>`
            : ""}
        </g>

        ${renderSignatories(config.signatories.slice(0, 2), 340, 910, 686, accent, primary, muted, fonts.body)}
        ${qrAndIdBlock(ctx, 1020, 626, "stacked", 68)}
      `,
    };
  }

  // 2. NAVY ARC — Sweeping deep navy corner arcs + silver-white radial backdrop + blue-gold award ribbon
  if (id === "navy-arc") {
    const titleWords = headerText.toUpperCase().split(/\s+/);
    const titleTop = titleWords[0] || "CERTIFICATE";
    const titleBottom = titleWords.slice(1).join(" ") || "OF APPRECIATION";
    return {
      frameLayer: `
        <defs>
          ${metallicGoldDefs("na-gold", accent)}
          <radialGradient id="na-bg" cx="50%" cy="46%" r="62%">
            <stop offset="0%" stop-color="#FFFFFF"/>
            <stop offset="100%" stop-color="${bg}"/>
          </radialGradient>
        </defs>
        <rect width="${W}" height="${H}" fill="url(#na-bg)"/>
        <!-- Top-left sweeping navy arc -->
        <path d="M0 0 L380 0 C220 95 110 210 0 365 Z" fill="${primary}"/>
        <!-- Bottom-right sweeping navy arc -->
        <path d="M${W} ${H} L${W - 390} ${H} C${W - 220} ${H - 110} ${W - 105} ${H - 225} ${W} ${H - 375} Z" fill="${primary}"/>
      `,
      contentLayer: `
        ${logoHref
          ? `<image href="${logoHref}" x="${W / 2 - 58}" y="42" width="116" height="44" preserveAspectRatio="xMidYMid meet"/>`
          : `<text x="${W / 2}" y="82" text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-size="15" font-weight="800" letter-spacing="2.5">${escapeXml(issuerName.toUpperCase())}</text>`}

        <text x="${W / 2}" y="206" text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-size="74" font-weight="600" letter-spacing="4">${escapeXml(titleTop)}</text>
        <text x="${W / 2}" y="264" text-anchor="middle" fill="${muted}" font-family="${fonts.body}" font-size="34" font-weight="400" letter-spacing="5">${escapeXml(titleBottom)}</text>

        <text x="${W / 2}" y="318" text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-size="16" font-weight="800" letter-spacing="2.4">${escapeXml(config.copy.presentationLine.toUpperCase())}</text>
        <text x="${W / 2}" y="418" text-anchor="middle" fill="${primary}" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="${studentFontSize + 14}" font-weight="400">${escapeXml(studentName)}</text>
        <line x1="315" y1="444" x2="${W - 315}" y2="444" stroke="${muted}" stroke-width="1.5"/>

        ${renderMultilineText(bodyLines, W / 2, 488, 25, `text-anchor="middle" fill="${muted}" font-family="${fonts.body}" font-size="16.5"`)}
        ${renderMultilineText(courseLines, W / 2, 542, 34, `text-anchor="middle" fill="${primary}" font-family="${fonts.display}" font-size="27" font-weight="700"`)}

        ${renderSignatories(config.signatories.slice(0, 1), 150, 440, 646, muted, ink, muted, fonts.body)}
        ${serratedBadge(W / 2, 668, 74, 62, 32, "#3B6CE3", "url(#na-gold)", "#003594", config.copy.badgeLabel || "PREMIUM", values.rating_label || "AWARD", "#141A24", escapeXml, "#0B46B5", "#E8C360")}
        <g transform="translate(890, 646)">
          ${config.signatories[1]
            ? renderSignatories([config.signatories[1]], -140, 140, 0, muted, ink, muted, fonts.body)
            : `<line x1="-110" y1="0" x2="110" y2="0" stroke="${muted}" stroke-width="1.4"/>
               <text x="0" y="24" text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-size="14" font-weight="800" letter-spacing="1.2">${escapeXml(completionDate)}</text>
               <text x="0" y="42" text-anchor="middle" fill="${muted}" font-family="${fonts.body}" font-size="11.5">DATE</text>`}
        </g>
        ${qrAndIdBlock(ctx, 42, 722, "left", 62)}
      `,
    };
  }

  // 3. GEOMETRIC FRAME — Bold slate L-blocks + interlocking gold L-brackets + metallic coin seal
  if (id === "geometric-frame") {
    const titleWords = headerText.split(/\s+/);
    const titleTop = (titleWords[0] || "CERTIFICATE").toUpperCase();
    const titleBottom = titleWords.slice(1).join(" ") || "Of Appreciation";
    return {
      frameLayer: `
        <defs>${metallicGoldDefs("gf-gold", accent)}</defs>
        <rect width="${W}" height="${H}" fill="${bg}"/>
        <!-- Outer thin gold hairline border -->
        <rect x="44" y="44" width="${W - 88}" height="${H - 88}" fill="none" stroke="${accent}" stroke-width="2.5"/>
        <!-- Thick dark slate top-right L-block -->
        <path d="M${W / 2} 14 L${W - 14} 14 L${W - 14} 570 L${W - 76} 570 L${W - 76} 76 L${W / 2} 76 Z" fill="${primary}"/>
        <!-- Thick dark slate bottom-left L-block -->
        <path d="M14 270 L76 270 L76 ${H - 76} L${W / 2} ${H - 76} L${W / 2} ${H - 14} L14 ${H - 14} Z" fill="${primary}"/>
        <!-- Interlocking inner gold L-brackets -->
        <path d="M${W - 350} 104 L${W - 104} 104 L${W - 104} 330" fill="none" stroke="url(#gf-gold)" stroke-width="18" stroke-linecap="square"/>
        <path d="M104 510 L104 ${H - 104} L430 ${H - 104}" fill="none" stroke="url(#gf-gold)" stroke-width="18" stroke-linecap="square"/>
      `,
      contentLayer: `
        ${logoHref ? `<image href="${logoHref}" x="${W / 2 - 58}" y="106" width="116" height="44" preserveAspectRatio="xMidYMid meet"/>` : ""}
        <text x="${W / 2}" y="220" text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-size="68" font-weight="500" letter-spacing="4">${escapeXml(titleTop)}</text>
        <text x="${W / 2}" y="274" text-anchor="middle" fill="${ink}" font-family="${fonts.display}" font-size="36" font-weight="400">${escapeXml(titleBottom)}</text>

        <text x="${W / 2}" y="336" text-anchor="middle" fill="${muted}" font-family="${fonts.body}" font-size="20">${escapeXml(config.copy.presentationLine)}</text>
        <text x="${W / 2}" y="420" text-anchor="middle" fill="${ink}" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="${studentFontSize + 8}" font-weight="700">${escapeXml(studentName)}</text>

        ${renderMultilineText(bodyLines, W / 2, 474, 26, `text-anchor="middle" fill="${muted}" font-family="${fonts.display}" font-size="17.5"`)}
        ${renderMultilineText(courseLines, W / 2, 532, 36, `text-anchor="middle" fill="${primary}" font-family="${fonts.display}" font-size="27" font-weight="700"`)}

        <g transform="translate(260, 650)">
          <text x="0" y="0" text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-size="18" font-weight="800">${escapeXml(completionDate)}</text>
          <text x="0" y="26" text-anchor="middle" fill="${muted}" font-family="${fonts.body}" font-size="14" letter-spacing="2">DATE</text>
          ${config.toggles.showScoreOrGrade && scoreLabel
            ? `<text x="0" y="50" text-anchor="middle" fill="${accent}" font-family="${fonts.body}" font-size="12" font-weight="800">${escapeXml(scoreLabel.toUpperCase())}</text>`
            : ""}
        </g>

        ${serratedBadge(W / 2, 656, 58, 49, 32, "url(#gf-gold)", "url(#gf-gold)", "#8C6414", "", "", "#1F3643", escapeXml)}
        ${renderSignatories(config.signatories.slice(0, 1), 710, 960, 646, primary, ink, muted, fonts.body)}
        ${qrAndIdBlock(ctx, W - 210, 622, "stacked", 66)}
      `,
    };
  }

  // 4. FACETED DIAMOND — Cobalt & sky blue folded paper corners + gold edge beams + black-gold crown seal
  if (id === "faceted-diamond") {
    const titleWords = headerText.toUpperCase().split(/\s+/);
    const titleTop = titleWords[0] || "CERTIFICATE";
    const titleBottom = titleWords.slice(1).join(" ") || "OF ACHIEVEMENT";
    return {
      frameLayer: `
        <defs>${metallicGoldDefs("fd-gold", accent)}</defs>
        <rect width="${W}" height="${H}" fill="${bg}"/>
        <!-- Center soft white faceted diamond -->
        <polygon points="${W / 2},0 ${W - 190},0 ${W / 2},410 190,0" fill="#FFFFFF" opacity="0.92"/>
        <!-- Left folded blue facets -->
        <polygon points="0,0 245,0 0,255" fill="#134C96"/>
        <polygon points="0,0 130,115 0,245" fill="#1884D4"/>
        <polygon points="0,245 130,115 245,235 0,480" fill="#21A0E8" opacity="0.88"/>
        <line x1="0" y1="485" x2="465" y2="0" stroke="url(#fd-gold)" stroke-width="9"/>
        <!-- Right folded blue facets -->
        <polygon points="${W},0 ${W - 245},0 ${W},255" fill="#134C96"/>
        <polygon points="${W},0 ${W - 130},115 ${W},245" fill="#1884D4"/>
        <polygon points="${W},245 ${W - 130},115 ${W - 245},235 ${W},480" fill="#21A0E8" opacity="0.88"/>
        <line x1="${W}" y1="485" x2="${W - 465}" y2="0" stroke="url(#fd-gold)" stroke-width="9"/>
        <!-- Bottom cobalt bar with center diamond notch -->
        <rect x="0" y="${H - 42}" width="${W}" height="42" fill="#134C96"/>
        <polygon points="${W / 2},${H - 42} ${W / 2 - 44},${H - 42} ${W / 2},${H - 76} ${W / 2 + 44},${H - 42}" fill="#1884D4"/>
        <polygon points="${W / 2},${H - 42} ${W / 2 - 28},${H - 42} ${W / 2},${H - 64} ${W / 2 + 28},${H - 42}" fill="#49B9F5"/>
      `,
      contentLayer: `
        ${serratedBadge(W / 2, 138, 86, 72, 24, "url(#fd-gold)", "#1C1E22", "#E8C864", config.copy.badgeLabel || "BRAND AWARD", values.rating_label || "EXCELLENCE", "#F5DF8E", escapeXml)}
        <text x="${W / 2}" y="294" text-anchor="middle" fill="${ink}" font-family="${fonts.display}" font-size="60" font-weight="500" letter-spacing="3">${escapeXml(titleTop)}</text>
        <text x="${W / 2}" y="338" text-anchor="middle" fill="${muted}" font-family="${fonts.body}" font-size="22" font-weight="500" letter-spacing="4">${escapeXml(titleBottom)}</text>

        <text x="${W / 2}" y="382" text-anchor="middle" fill="${muted}" font-family="${fonts.body}" font-size="13.5" font-weight="700" letter-spacing="2.2">${escapeXml(config.copy.presentationLine.toUpperCase())}</text>
        <text x="${W / 2}" y="460" text-anchor="middle" fill="${primary}" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="${studentFontSize + 6}" font-weight="700">${escapeXml(studentName)}</text>
        <line x1="300" y1="482" x2="${W - 300}" y2="482" stroke="#CBD5E1" stroke-width="1.5"/>

        <text x="${W / 2}" y="520" text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-size="16" font-weight="700" letter-spacing="2">${escapeXml(issuerName.toUpperCase())}</text>
        ${renderMultilineText(bodyLines, W / 2, 558, 24, `text-anchor="middle" fill="${muted}" font-family="${fonts.body}" font-size="15.5"`)}
        ${renderMultilineText(courseLines, W / 2, 608, 32, `text-anchor="middle" fill="${primary}" font-family="${fonts.display}" font-size="24" font-weight="700"`)}

        ${renderSignatories(config.signatories.slice(0, 2), 110, 930, 704, "#94A3B8", ink, muted, fonts.body)}
        ${config.toggles.showCertificateId
          ? `<text x="${W / 2}" y="${H - 16}" text-anchor="middle" fill="#FFFFFF" font-family="${fonts.mono}" font-size="11.5" font-weight="700" letter-spacing="1.4">${escapeXml(`${ctx.certCode}  •  ${ctx.verifyUrl}`)}</text>`
          : ""}
        ${config.toggles.showQrCode ? renderQrPlaceholder(W - 134, 656, 74, ctx.certCode, primary, "#FFFFFF", config.assets.qrDataUri) : ""}
      `,
    };
  }

  // 5. IVORY DAMASK — Charcoal & gold diagonal corner shards + delicate damask centerpiece + ribbon seal
  if (id === "ivory-damask") {
    const titleWords = headerText.toUpperCase().split(/\s+/);
    const titleTop = titleWords[0] || "CERTIFICATE";
    const titleBottom = titleWords.slice(1).join(" ") || "OF APPRECIATION";
    return {
      frameLayer: `
        <defs>${metallicGoldDefs("id-gold", accent)}</defs>
        <rect width="${W}" height="${H}" fill="${bg}"/>
        <!-- Top-left dark & gold diagonal shards -->
        <polygon points="0,0 440,0 0,245" fill="${primary}"/>
        <polygon points="0,0 320,0 0,185" fill="#2A2620"/>
        <polygon points="0,155 290,0 340,0 0,210" fill="url(#id-gold)"/>
        <!-- Bottom-right dark & gold diagonal shards -->
        <polygon points="${W},${H} ${W - 440},${H} ${W},${H - 245}" fill="${primary}"/>
        <polygon points="${W},${H} ${W - 320},${H} ${W},${H - 185}" fill="#2A2620"/>
        <polygon points="${W},${H - 155} ${W - 290},${H} ${W - 340},${H} ${W},${H - 210}" fill="url(#id-gold)"/>
        <!-- Hairline corner frame lines -->
        <path d="M295 48 L${W - 56} 48 L${W - 56} 430" fill="none" stroke="${primary}" stroke-width="2"/>
        <path d="M56 390 L56 ${H - 48} L${W - 295} ${H - 48}" fill="none" stroke="${primary}" stroke-width="2"/>
        <path d="M480 34 L${W - 42} 34 L${W - 42} 300" fill="none" stroke="url(#id-gold)" stroke-width="1.3"/>
        <path d="M42 520 L42 ${H - 34} L${W - 480} ${H - 34}" fill="none" stroke="url(#id-gold)" stroke-width="1.3"/>
        <!-- Subtle damask radial ornament behind recipient name -->
        <g transform="translate(${W / 2}, 418)" opacity="0.14" fill="none" stroke="${accent}" stroke-width="1.6">
          <circle cx="0" cy="0" r="142"/>
          <circle cx="0" cy="0" r="110" stroke-dasharray="6 6"/>
          <path d="M-190 0 Q-120 -95 0 -142 Q120 -95 190 0 Q120 95 0 142 Q-120 95 -190 0 Z"/>
          <path d="M-130 -60 Q0 -165 130 -60 Q0 45 -130 -60 Z"/>
          <path d="M-130 60 Q0 165 130 60 Q0 -45 -130 60 Z"/>
        </g>
      `,
      contentLayer: `
        ${logoHref ? `<image href="${logoHref}" x="${W / 2 - 58}" y="68" width="116" height="44" preserveAspectRatio="xMidYMid meet"/>` : ""}
        <text x="${W / 2}" y="206" text-anchor="middle" fill="${primary}" font-family="${fonts.display}" font-size="68" font-weight="800" letter-spacing="5">${escapeXml(titleTop)}</text>
        <text x="${W / 2}" y="262" text-anchor="middle" fill="${accent}" font-family="${fonts.display}" font-size="32" font-weight="600" letter-spacing="4">${escapeXml(titleBottom)}</text>

        <text x="${W / 2}" y="326" text-anchor="middle" fill="${ink}" font-family="${fonts.display}" font-size="21" font-weight="600">${escapeXml(config.copy.presentationLine)}</text>
        <text x="${W / 2}" y="424" text-anchor="middle" fill="${accent}" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="${studentFontSize + 12}" font-weight="700">${escapeXml(studentName)}</text>
        <line x1="270" y1="450" x2="${W - 270}" y2="450" stroke="url(#id-gold)" stroke-width="1.8"/>

        ${renderMultilineText(bodyLines, W / 2, 494, 27, `text-anchor="middle" fill="${ink}" font-family="${fonts.display}" font-size="18.5"`)}
        ${renderMultilineText(courseLines, W / 2, 550, 36, `text-anchor="middle" fill="${primary}" font-family="${fonts.display}" font-size="27" font-weight="700"`)}

        ${serratedBadge(W / 2, 658, 60, 50, 22, primary, "url(#id-gold)", "#2A2620", "", "", primary, escapeXml, primary, accent)}
        ${renderSignatories(config.signatories.slice(0, 1), 130, 440, 686, primary, ink, muted, fonts.display)}
        ${config.signatories[1] ? renderSignatories([config.signatories[1]], 690, 940, 686, primary, ink, muted, fonts.display) : ""}
        ${qrAndIdBlock(ctx, 1004, 528, "stacked", 64)}
      `,
    };
  }

  // 6. CURVED PARCHMENT — Arched gold CERTIFICATE textPath + scrolled gold corners + parchment frame
  if (id === "curved-parchment") {
    return {
      frameLayer: `
        <defs>
          ${metallicGoldDefs("cp-gold", accent)}
          <path id="cp-arc" d="M 190 255 Q ${W / 2} 95 ${W - 190} 255"/>
        </defs>
        <rect width="${W}" height="${H}" fill="${bg}"/>
        <rect x="44" y="44" width="${W - 88}" height="${H - 88}" fill="none" stroke="url(#cp-gold)" stroke-width="3.5"/>
        <rect x="58" y="58" width="${W - 116}" height="${H - 116}" fill="none" stroke="${primary}" stroke-width="1.2" opacity="0.7"/>
        <!-- Ornate scrolled gold corner medallions -->
        ${[
          [58, 58, 1, 1],
          [W - 58, 58, -1, 1],
          [58, H - 58, 1, -1],
          [W - 58, H - 58, -1, -1],
        ]
          .map(
            ([x, y, sx, sy]) => `<g transform="translate(${x}, ${y}) scale(${sx}, ${sy})" fill="none" stroke="url(#cp-gold)" stroke-width="3" stroke-linecap="round">
              <circle cx="0" cy="0" r="22" stroke-width="2.5"/>
              <path d="M22 0 C56 0 64 26 42 42 C24 54 12 34 26 24"/>
              <path d="M0 22 C0 56 26 64 42 42"/>
              <path d="M48 0 Q96 0 118 22" stroke-width="2"/>
              <path d="M0 48 Q0 96 22 118" stroke-width="2"/>
            </g>`,
          )
          .join("")}
      `,
      contentLayer: `
        <text fill="url(#cp-gold)" font-family="${fonts.display}" font-size="88" font-weight="700" letter-spacing="10">
          <textPath href="#cp-arc" startOffset="50%" text-anchor="middle">${escapeXml(headerText.toUpperCase().slice(0, 14))}</textPath>
        </text>
        <text x="${W / 2}" y="274" text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-size="18.5" font-weight="600" letter-spacing="2.8">${escapeXml(config.copy.presentationLine.toUpperCase())}</text>
        <text x="${W / 2}" y="394" text-anchor="middle" fill="${primary}" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="${studentFontSize + 14}" font-weight="400">${escapeXml(studentName)}</text>
        <line x1="250" y1="422" x2="${W - 250}" y2="422" stroke="${primary}" stroke-width="1.8" stroke-dasharray="3 5"/>

        ${renderMultilineText(bodyLines, W / 2, 468, 28, `text-anchor="middle" fill="${ink}" font-family="${fonts.display}" font-size="19"`)}
        ${renderMultilineText(courseLines, W / 2, 526, 36, `text-anchor="middle" fill="${primary}" font-family="${fonts.display}" font-size="27" font-weight="700"`)}

        ${serratedBadge(W / 2, 650, 56, 46, 26, "url(#cp-gold)", "url(#cp-gold)", "#8C6414", "", "", "#FFFFFF", escapeXml, "url(#cp-gold)", "#8C6414")}
        ${renderSignatories(config.signatories.slice(0, 1), 130, 440, 672, primary, ink, muted, fonts.display)}
        ${config.signatories[1] ? renderSignatories([config.signatories[1]], 690, 940, 672, primary, ink, muted, fonts.display) : ""}
        ${qrAndIdBlock(ctx, 1004, 610, "stacked", 64)}
      `,
    };
  }

  // 7. HERITAGE MINIMAL — Checkered corner knots + side diamonds + double cream-gold frame (works in BOTH portrait & landscape!)
  if (id === "heritage-minimal") {
    const isPortrait = config.orientation === "portrait" || H > W;
    const knot = (x: number, y: number) =>
      `<g transform="translate(${x}, ${y})">
        <rect x="-12" y="-12" width="10" height="10" fill="${primary}"/>
        <rect x="2" y="-12" width="10" height="10" fill="none" stroke="${primary}" stroke-width="2"/>
        <rect x="-12" y="2" width="10" height="10" fill="none" stroke="${primary}" stroke-width="2"/>
        <rect x="2" y="2" width="10" height="10" fill="${primary}"/>
      </g>`;
    return {
      frameLayer: `
        <rect width="${W}" height="${H}" fill="${bg}"/>
        <rect x="28" y="28" width="${W - 56}" height="${H - 56}" fill="none" stroke="${primary}" stroke-width="1.8"/>
        <rect x="44" y="44" width="${W - 88}" height="${H - 88}" fill="none" stroke="${accent}" stroke-width="2"/>
        ${knot(34, 34)}${knot(W - 34, 34)}${knot(34, H - 34)}${knot(W - 34, H - 34)}
        <!-- Side diamond accents -->
        <g transform="translate(28, ${H / 2})">
          <polygon points="0,-16 14,0 0,16 -14,0" fill="${bg}" stroke="${primary}" stroke-width="2"/>
          <polygon points="0,-6 6,0 0,6 -6,0" fill="${primary}"/>
        </g>
        <g transform="translate(${W - 28}, ${H / 2})">
          <polygon points="0,-16 14,0 0,16 -14,0" fill="${bg}" stroke="${primary}" stroke-width="2"/>
          <polygon points="0,-6 6,0 0,6 -6,0" fill="${primary}"/>
        </g>
      `,
      contentLayer: `
        ${serratedBadge(W / 2, isPortrait ? 124 : 114, 52, 44, 26, primary, "#FDF2C6", primary, "", "", primary, escapeXml, primary, primary)}
        <text x="${W / 2}" y="${isPortrait ? "268" : "254"}" text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-size="${isPortrait ? "22" : "18"}" font-weight="500" letter-spacing="1.2">${escapeXml(issuerName)}</text>
        <text x="${W / 2}" y="${isPortrait ? "348" : "308"}" text-anchor="middle" fill="${ink}" font-family="${fonts.display}" font-size="${isPortrait ? "48" : "44"}" font-weight="500">${escapeXml(headerText)}</text>

        <text x="${W / 2}" y="${isPortrait ? "456" : "366"}" text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-size="19">${escapeXml(config.copy.presentationLine)}</text>
        <text x="${W / 2}" y="${isPortrait ? "560" : "444"}" text-anchor="middle" fill="${ink}" font-family="${fonts.display}" font-size="${isPortrait ? "58" : studentFontSize + 6}" font-weight="500">${escapeXml(studentName)}</text>
        <line x1="${isPortrait ? "140" : "260"}" y1="${isPortrait ? "592" : "472"}" x2="${W - (isPortrait ? 140 : 260)}" y2="${isPortrait ? "592" : "472"}" stroke="${primary}" stroke-width="1.8"/>

        ${renderMultilineText(bodyLines, W / 2, isPortrait ? 656 : 518, 28, `text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-size="18"`)}
        ${renderMultilineText(courseLines, W / 2, isPortrait ? 738 : 572, 36, `text-anchor="middle" fill="${primary}" font-family="${fonts.display}" font-size="27" font-weight="700"`)}

        ${renderSignatories(isPortrait ? config.signatories.slice(0, 1) : config.signatories.slice(0, 2), isPortrait ? 56 : 120, isPortrait ? 286 : W - 120, isPortrait ? H - 150 : 684, muted, ink, muted, fonts.display)}
        ${isPortrait ? renderSignatories(config.signatories.slice(1, 2), 556, W - 56, H - 150, muted, ink, muted, fonts.display) : ""}
        ${config.toggles.showQrCode ? renderQrPlaceholder(W / 2 - (isPortrait ? 86 : 96), isPortrait ? H - 196 : 636, 74, ctx.certCode, primary, "#FFFFFF", config.assets.qrDataUri) : ""}
        ${serratedBadge(W / 2 + (config.toggles.showQrCode ? 48 : 0), isPortrait ? H - 159 : 673, 40, 32, 20, "#3D8B40", "#FFFFFF", "#3D8B40", "CERTIFIED", "✓", "#3D8B40", escapeXml)}
        ${config.toggles.showCertificateId
          ? `<text x="${W / 2}" y="${H - 64}" text-anchor="middle" fill="${muted}" font-family="${fonts.mono}" font-size="10.5">${escapeXml(`${ctx.certCode}  •  ${ctx.verifyUrl}`)}</text>`
          : ""}
      `,
    };
  }

  // 8. KIDS CLASSROOM — Sunny yellow scalloped cloud border + crayons, notebook, pencils, stacked books
  if (id === "kids-classroom") {
    const scallops: string[] = [];
    for (let x = 90; x <= W - 90; x += 95) {
      scallops.push(`<circle cx="${x}" cy="88" r="64" fill="#FFFFFF"/>`);
      scallops.push(`<circle cx="${x}" cy="${H - 88}" r="64" fill="#FFFFFF"/>`);
    }
    for (let y = 130; y <= H - 130; y += 95) {
      scallops.push(`<circle cx="88" cy="${y}" r="64" fill="#FFFFFF"/>`);
      scallops.push(`<circle cx="${W - 88}" cy="${y}" r="64" fill="#FFFFFF"/>`);
    }
    return {
      frameLayer: `
        <rect width="${W}" height="${H}" fill="${accent}"/>
        <!-- Subtle white dots along yellow border -->
        <g fill="#FFFFFF" opacity="0.65">
          <circle cx="340" cy="40" r="10"/><circle cx="520" cy="40" r="10"/><circle cx="700" cy="40" r="10"/><circle cx="880" cy="40" r="10"/>
          <circle cx="340" cy="${H - 40}" r="10"/><circle cx="520" cy="${H - 40}" r="10"/><circle cx="700" cy="${H - 40}" r="10"/><circle cx="880" cy="${H - 40}" r="10"/>
        </g>
        <!-- Scalloped cloud white center card -->
        <rect x="88" y="88" width="${W - 176}" height="${H - 176}" rx="42" fill="#FFFFFF"/>
        ${scallops.join("")}
        <!-- Top-left spiral notebook -->
        <g transform="translate(18, -10) rotate(22)">
          <rect x="0" y="0" width="140" height="190" rx="12" fill="#F296A4"/>
          <rect x="22" y="26" width="84" height="32" rx="4" fill="#FCEEC1"/>
          ${[26, 52, 78, 104, 130, 156].map((ry) => `<rect x="128" y="${ry}" width="24" height="7" rx="3" fill="#8C1D25"/>`).join("")}
        </g>
        <!-- Top-right crayons -->
        <g transform="translate(${W - 150}, -10)">
          <g transform="rotate(24 40 60)"><rect x="20" y="0" width="24" height="105" rx="3" fill="#2563EB"/><polygon points="20,105 44,105 32,128" fill="#1E40AF"/></g>
          <g transform="rotate(42 90 70)"><rect x="70" y="0" width="24" height="105" rx="3" fill="#F97316"/><polygon points="70,105 94,105 82,128" fill="#C2410C"/></g>
          <g transform="rotate(64 125 90)"><rect x="106" y="0" width="24" height="105" rx="3" fill="#E11D48"/><polygon points="106,105 130,105 118,128" fill="#9F1239"/></g>
        </g>
        <!-- Bottom-left pencils -->
        <g transform="translate(36, ${H - 180})">
          <g transform="rotate(-14)"><rect x="0" y="34" width="20" height="135" fill="#F59E0B"/><polygon points="0,34 20,34 10,0" fill="#FDE68A"/><polygon points="7,10 13,10 10,0" fill="#1E293B"/></g>
          <g transform="translate(46, 20) rotate(-6)"><rect x="0" y="34" width="20" height="135" fill="#FBBF24"/><polygon points="0,34 20,34 10,0" fill="#FEF3C7"/><polygon points="7,10 13,10 10,0" fill="#1E293B"/></g>
        </g>
        <!-- Bottom-right stacked books -->
        <g transform="translate(${W - 220}, ${H - 175})">
          <rect x="0" y="92" width="190" height="44" rx="8" fill="#F87171"/>
          <rect x="14" y="100" width="170" height="28" rx="4" fill="#FEE2E2"/>
          <rect x="16" y="52" width="180" height="42" rx="8" fill="#A78BFA"/>
          <rect x="30" y="60" width="160" height="26" rx="4" fill="#EDE9FE"/>
          <rect x="28" y="14" width="168" height="40" rx="8" fill="#FBBF24"/>
          <rect x="42" y="22" width="148" height="24" rx="4" fill="#FEF3C7"/>
        </g>
      `,
      contentLayer: `
        ${logoHref
          ? `<image href="${logoHref}" x="${W / 2 - 58}" y="138" width="116" height="46" preserveAspectRatio="xMidYMid meet"/>`
          : `<text x="${W / 2}" y="182" text-anchor="middle" fill="${primary}" font-family="${fonts.display}" font-size="22" font-weight="800">${escapeXml(issuerName)}</text>`}

        <text x="${W / 2}" y="256" text-anchor="middle" fill="${muted}" font-family="${fonts.body}" font-size="20" font-weight="600">${escapeXml(config.copy.presentationLine)}</text>
        <text x="${W / 2}" y="362" text-anchor="middle" fill="${primary}" font-family="${fonts.display}" font-size="${studentFontSize + 14}" font-weight="800">${escapeXml(studentName)}</text>
        ${renderMultilineText(bodyLines, W / 2, 434, 28, `text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-size="18.5"`)}
        ${renderMultilineText(courseLines, W / 2, 496, 36, `text-anchor="middle" fill="${primary}" font-family="${fonts.display}" font-size="28" font-weight="800"`)}
        ${config.toggles.showScoreOrGrade && scoreLabel
          ? `<text x="${W / 2}" y="556" text-anchor="middle" fill="#D97706" font-family="${fonts.body}" font-size="15.5" font-weight="800">${escapeXml(`${scoreLabel}  •  ${completionDate}`)}</text>`
          : ""}
        ${renderSignatories(config.signatories.slice(0, 2), 310, 880, 650, accent, ink, muted, fonts.body)}
        ${qrAndIdBlock(ctx, 182, 616, "stacked", 64)}
      `,
    };
  }

  // 9. KIDS RAINBOW — Pastel pink graph paper + rounded card + rainbow, smiling sun, star, moon, raincloud + red-ribbon gold medal
  if (id === "kids-rainbow") {
    const titleWords = headerText.toUpperCase().split(/\s+/);
    const titleTop = titleWords[0] || "CERTIFICATE";
    const titleBottom = titleWords.slice(1).join(" ") || "OF ACHIEVEMENT";
    return {
      frameLayer: `
        <defs>
          <pattern id="kr-grid" width="32" height="32" patternUnits="userSpaceOnUse">
            <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#FFFFFF" stroke-width="2" opacity="0.6"/>
          </pattern>
        </defs>
        <rect width="${W}" height="${H}" fill="${bg}"/>
        <rect width="${W}" height="${H}" fill="url(#kr-grid)"/>
        <!-- Centered rounded white certificate card -->
        <rect x="86" y="70" width="${W - 172}" height="${H - 140}" rx="46" fill="#FFFFFF"/>
        <!-- Top-left Rainbow sticker -->
        <g transform="translate(118, 92) rotate(-14)">
          <path d="M0 95 A 75 75 0 0 1 150 95" fill="none" stroke="#7AA4D6" stroke-width="18" stroke-linecap="round"/>
          <path d="M22 95 A 53 53 0 0 1 128 95" fill="none" stroke="#F49CB8" stroke-width="15" stroke-linecap="round"/>
          <path d="M42 95 A 33 33 0 0 1 108 95" fill="none" stroke="#FCD34D" stroke-width="14" stroke-linecap="round"/>
          <circle cx="75" cy="14" r="6" fill="#FBBF24"/>
        </g>
        <!-- Top-right Smiling Sun sticker -->
        <g transform="translate(${W - 145}, 122)">
          ${Array.from({ length: 12 })
            .map((_, i) => `<line x1="0" y1="-58" x2="0" y2="-76" stroke="#FBBF24" stroke-width="9" stroke-linecap="round" transform="rotate(${i * 30})"/>`)
            .join("")}
          <circle cx="0" cy="0" r="46" fill="#FCD34D"/>
          <circle cx="-14" cy="-6" r="4" fill="#92400E"/><circle cx="14" cy="-6" r="4" fill="#92400E"/>
          <path d="M-12 8 Q0 20 12 8" fill="none" stroke="#92400E" stroke-width="3.5" stroke-linecap="round"/>
        </g>
        <!-- Mid-left Smiling Star sticker -->
        <g transform="translate(92, 410)">
          <polygon points="0,-54 15,-18 54,-14 24,12 33,50 0,30 -33,50 -24,12 -54,-14 -15,-18" fill="#FCD34D" stroke="#FFFFFF" stroke-width="6"/>
          <circle cx="-10" cy="-2" r="3.5" fill="#92400E"/><circle cx="10" cy="-2" r="3.5" fill="#92400E"/>
          <path d="M-8 10 Q0 18 8 10" fill="none" stroke="#92400E" stroke-width="3" stroke-linecap="round"/>
        </g>
        <!-- Bottom-left Crescent Moon sticker -->
        <g transform="translate(106, ${H - 130}) rotate(-18)">
          <path d="M12 -46 A 46 46 0 1 0 42 36 A 36 36 0 1 1 12 -46 Z" fill="#FDE047" stroke="#FFFFFF" stroke-width="5"/>
        </g>
        <!-- Mid-right Raincloud sticker -->
        <g transform="translate(${W - 110}, 470)">
          <path d="M-40 16 A 24 24 0 0 1 -22 -24 A 30 30 0 0 1 30 -18 A 22 22 0 0 1 44 16 Z" fill="#93C5FD" stroke="#FFFFFF" stroke-width="6"/>
          <circle cx="-10" cy="-2" r="3.5" fill="#1E3A8A"/><circle cx="14" cy="-2" r="3.5" fill="#1E3A8A"/>
          <circle cx="-22" cy="34" r="4" fill="#60A5FA"/><circle cx="0" cy="40" r="4" fill="#F472B6"/><circle cx="22" cy="34" r="4" fill="#60A5FA"/>
        </g>
        <!-- Bottom-right Shooting Star -->
        <g transform="translate(${W - 165}, ${H - 102})">
          <path d="M22 0 Q60 -26 110 -34" fill="none" stroke="#93C5FD" stroke-width="10" stroke-linecap="round"/>
          <path d="M22 10 Q60 -16 110 -24" fill="none" stroke="#F49CB8" stroke-width="8" stroke-linecap="round"/>
          <polygon points="0,-42 12,-14 42,-10 18,10 26,40 0,24 -26,40 -18,10 -42,-10 -12,-14" fill="#FCD34D" stroke="#FFFFFF" stroke-width="5"/>
        </g>
      `,
      contentLayer: `
        <text x="${W / 2}" y="196" text-anchor="middle" fill="${accent}" font-family="${fonts.display}" font-size="68" font-weight="800" letter-spacing="2">${escapeXml(titleTop)}</text>
        <text x="${W / 2}" y="264" text-anchor="middle" fill="${primary}" font-family="${fonts.display}" font-size="44" font-weight="700" letter-spacing="2">${escapeXml(titleBottom)}</text>

        <text x="${W / 2}" y="328" text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-size="22" font-weight="700">${escapeXml(config.copy.presentationLine)}</text>
        <text x="${W / 2}" y="418" text-anchor="middle" fill="${ink}" font-family="${fonts.display}" font-size="${studentFontSize + 10}" font-weight="800">${escapeXml(studentName)}</text>
        <line x1="205" y1="440" x2="${W - 205}" y2="440" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>
        <line x1="205" y1="484" x2="${W - 205}" y2="484" stroke="${ink}" stroke-width="2" opacity="0.2"/>

        ${renderMultilineText(bodyLines, W / 2, 520, 26, `text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-size="20" font-weight="700"`)}
        ${renderMultilineText(courseLines, W / 2, 566, 32, `text-anchor="middle" fill="${primary}" font-family="${fonts.display}" font-size="26" font-weight="800"`)}

        <g transform="translate(310, 646)">
          <text x="0" y="-12" text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-size="16" font-weight="700">Date:</text>
          <text x="0" y="18" text-anchor="middle" fill="${muted}" font-family="${fonts.body}" font-size="16" font-weight="700">${escapeXml(completionDate)}</text>
          <line x1="-110" y1="30" x2="110" y2="30" stroke="${ink}" stroke-width="2.5"/>
        </g>

        ${serratedBadge(W / 2, 650, 62, 58, 12, "#FBBF24", "#F59E0B", "#FFFFFF", config.copy.badgeLabel || "AWESOME", values.rating_label || "STAR", "#FFFFFF", escapeXml, "#E05A5A", "#FFFFFF")}

        <g transform="translate(880, 646)">
          <text x="0" y="-12" text-anchor="middle" fill="${ink}" font-family="${fonts.body}" font-size="16" font-weight="700">Signature:</text>
          <line x1="-110" y1="30" x2="110" y2="30" stroke="${ink}" stroke-width="2.5"/>
          <text x="0" y="52" text-anchor="middle" fill="${muted}" font-family="${fonts.body}" font-size="13">${escapeXml(config.signatories[0]?.name || issuerName)}</text>
        </g>
      `,
    };
  }

  // Keep helper unused-safe when checking A4 dims externally
  void getA4Viewbox;
  return null;
}
