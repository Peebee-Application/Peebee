/**
 * Shared Certificate Studio configuration schema, A4 landscape dimensions,
 * 2K/4K render quality tiers, and starter template catalog.
 *
 * All coordinates are designed for ISO 216 A4 Landscape (297mm × 210mm, ratio 1.4142857).
 * Preview renders stay lightweight for low-bandwidth Ugandan connections; downloads
 * scale cleanly from the exact same SVG source to 2K (2480×1754) or 4K (3508×2480).
 */

export type CertificateCategory =
  | "academic"
  | "modern"
  | "institutional"
  | "sprouts"
  | "masterclass"
  | "compact";

export type CertificateTemplateId =
  | "crimson-wave"
  | "navy-arc"
  | "geometric-frame"
  | "faceted-diamond"
  | "ivory-damask"
  | "curved-parchment"
  | "heritage-minimal"
  | "kids-classroom"
  | "kids-rainbow";

export type CertificateRenderQuality = "preview" | "2k" | "4k";

export type CertificateOrientation = "landscape" | "portrait";

export type CertificateWatermarkPlacement = "diagonal" | "footer_badge";

export type CertificateBorderStyle = "ornate" | "double" | "single" | "minimal" | "none";

export type CertificateFontPairing =
  | "serif-classic"
  | "sans-modern"
  | "editorial-luxury"
  | "friendly-rounded";

/** Exact ISO 216 A4 Landscape coordinate system (297mm × 210mm). */
export const A4_LANDSCAPE_VIEWBOX = {
  width: 1190,
  height: 842,
  /** True PDF point dimensions (72 pt/in: 297mm × 210mm). */
  pdfWidthPt: 841.89,
  pdfHeightPt: 595.28,
} as const;

/** Exact ISO 216 A4 Portrait coordinate system (210mm × 297mm). */
export const A4_PORTRAIT_VIEWBOX = {
  width: 842,
  height: 1190,
  /** True PDF point dimensions (72 pt/in: 210mm × 297mm). */
  pdfWidthPt: 595.28,
  pdfHeightPt: 841.89,
} as const;

export function getA4Viewbox(orientation: CertificateOrientation = "landscape") {
  return orientation === "portrait" ? A4_PORTRAIT_VIEWBOX : A4_LANDSCAPE_VIEWBOX;
}

export function getCertificateRenderDimensions(
  quality: CertificateRenderQuality,
  orientation: CertificateOrientation = "landscape",
): { width: number; height: number; dpi: number; jpegQuality: number; includeHeavyDetails: boolean; label: string } {
  const tier = CERTIFICATE_RENDER_TIERS[quality];
  if (orientation === "portrait") {
    return { ...tier, width: tier.height, height: tier.width };
  }
  return tier;
}

/** Render quality tiers: low-weight for live preview, crisp 2K/4K for PDF/PNG download. */
export const CERTIFICATE_RENDER_TIERS: Record<
  CertificateRenderQuality,
  {
    width: number;
    height: number;
    dpi: number;
    jpegQuality: number;
    includeHeavyDetails: boolean;
    label: string;
  }
> = {
  preview: {
    width: 960,
    height: 679,
    dpi: 82,
    jpegQuality: 0.72,
    includeHeavyDetails: false,
    label: "Preview (fast)",
  },
  "2k": {
    width: 2480,
    height: 1754,
    dpi: 212,
    jpegQuality: 0.9,
    includeHeavyDetails: true,
    label: "2K Print (212 DPI)",
  },
  "4k": {
    width: 3508,
    height: 2480,
    dpi: 300,
    jpegQuality: 0.94,
    includeHeavyDetails: true,
    label: "4K Press (300 DPI)",
  },
};

export interface CertificateSignatory {
  name: string;
  title: string;
  /** Optional HTTPS URL or inline data URI (transparent PNG/SVG). */
  signatureUrl?: string;
}

export interface CertificateAssets {
  logoUrl?: string;
  logoWidth?: number;
  partnerLogoUrl?: string;
  sealUrl?: string;
  /** Optional pre-rendered QR code image (SVG data URI or PNG data URI). */
  qrDataUri?: string;
}

export interface CertificateTheme {
  primaryColor: string;
  accentColor: string;
  backgroundColor: string;
  textColor: string;
  mutedTextColor: string;
  borderStyle: CertificateBorderStyle;
  fontPairing: CertificateFontPairing;
  showCornerOrnaments: boolean;
  showBackgroundPattern: boolean;
}

export interface CertificateCopy {
  header: string;
  presentationLine: string;
  bodyTemplate: string;
  issuerName: string;
  accreditationNumber?: string;
  location?: string;
  badgeLabel?: string;
  verifyBaseUrl: string;
}

export interface CertificateToggles {
  showCertificateId: boolean;
  showQrCode: boolean;
  showCompletionDate: boolean;
  showScoreOrGrade: boolean;
  showHoursCompleted: boolean;
  showPbWatermark: boolean;
  watermarkPlacement: CertificateWatermarkPlacement;
}

export interface CertificateConfig {
  templateId: CertificateTemplateId;
  category: CertificateCategory;
  /** Defaults to A4 landscape; templates like heritage-minimal also look great in A4 portrait. */
  orientation?: CertificateOrientation;
  theme: CertificateTheme;
  copy: CertificateCopy;
  assets: CertificateAssets;
  signatories: CertificateSignatory[];
  toggles: CertificateToggles;
}

export interface CertificateMergeValues {
  student_name: string;
  course_title: string;
  school_name: string;
  completion_date: string;
  grade_or_score?: string;
  hours_completed?: string;
  certificate_id: string;
  rating_label?: string;
  score_pct?: number;
}

export interface CertificateTemplatePreset {
  id: CertificateTemplateId;
  slug: CertificateTemplateId;
  name: string;
  category: CertificateCategory;
  description: string;
  isPremium: boolean;
  defaultConfig: CertificateConfig;
}

const DEFAULT_TOGGLES: CertificateToggles = {
  showCertificateId: true,
  showQrCode: true,
  showCompletionDate: true,
  showScoreOrGrade: true,
  showHoursCompleted: false,
  showPbWatermark: true,
  watermarkPlacement: "footer_badge",
};

export const DEFAULT_CERTIFICATE_VERIFY_BASE_URL = "https://learn.peebee.online/verify";
const DEFAULT_VERIFY_BASE_URL = DEFAULT_CERTIFICATE_VERIFY_BASE_URL;

/** Canonical public verification URL encoded inside both Exam Results and Certificate QR codes. */
export function buildCertificateVerifyUrl(code: string, baseUrl = DEFAULT_CERTIFICATE_VERIFY_BASE_URL): string {
  const cleanBase = (baseUrl || DEFAULT_CERTIFICATE_VERIFY_BASE_URL).trim().replace(/\/+$/, "");
  const absoluteBase = /^https?:\/\//i.test(cleanBase) ? cleanBase : `https://${cleanBase}`;
  return `${absoluteBase}/${encodeURIComponent(code.trim().toUpperCase())}`;
}

export const STARTER_CERTIFICATE_TEMPLATES: readonly CertificateTemplatePreset[] = [
  {
    id: "crimson-wave",
    slug: "crimson-wave",
    name: "Crimson Ribbon Wave",
    category: "academic",
    description: "Flowing deep crimson & metallic gold satin wave corners with a left-side serrated gold & crimson rosette seal.",
    isPremium: true,
    defaultConfig: {
      templateId: "crimson-wave",
      category: "academic",
      theme: {
        primaryColor: "#7A0D0E",
        accentColor: "#C99A2E",
        backgroundColor: "#FFFFFF",
        textColor: "#2B1212",
        mutedTextColor: "#5C4747",
        borderStyle: "none",
        fontPairing: "editorial-luxury",
        showCornerOrnaments: true,
        showBackgroundPattern: true,
      },
      copy: {
        header: "Certificate of Completion",
        presentationLine: "This certificate is proudly presented to",
        bodyTemplate: "for successfully completing all lessons and assessments in",
        issuerName: "South Academy",
        location: "Kampala, Uganda",
        badgeLabel: "COMPLETED",
        verifyBaseUrl: DEFAULT_VERIFY_BASE_URL,
      },
      assets: {},
      signatories: [
        { name: "School Principal", title: "Head of School" },
        { name: "Class Advisor", title: "Academic Mentor" },
      ],
      toggles: { ...DEFAULT_TOGGLES },
    },
  },
  {
    id: "navy-arc",
    slug: "navy-arc",
    name: "Navy Sweeping Arc",
    category: "institutional",
    description: "Sweeping navy corner arcs on a soft silver-white canvas with a blue-and-gold premium award ribbon seal.",
    isPremium: false,
    defaultConfig: {
      templateId: "navy-arc",
      category: "institutional",
      theme: {
        primaryColor: "#002A66",
        accentColor: "#D4A62A",
        backgroundColor: "#EEF0F4",
        textColor: "#111827",
        mutedTextColor: "#4B5563",
        borderStyle: "none",
        fontPairing: "sans-modern",
        showCornerOrnaments: false,
        showBackgroundPattern: true,
      },
      copy: {
        header: "Certificate of Completion",
        presentationLine: "PROUDLY PRESENTED TO",
        bodyTemplate: "in recognition of successfully completing all lessons and assessments in",
        issuerName: "Peebee Learn",
        location: "Kampala, Uganda",
        badgeLabel: "COMPLETED",
        verifyBaseUrl: DEFAULT_VERIFY_BASE_URL,
      },
      assets: {},
      signatories: [
        { name: "Authorized Signature", title: "Program Director" },
        { name: "Date Issued", title: "Verification Office" },
      ],
      toggles: { ...DEFAULT_TOGGLES },
    },
  },
  {
    id: "geometric-frame",
    slug: "geometric-frame",
    name: "Geometric L-Frame",
    category: "modern",
    description: "Bold dark slate corner blocks paired with interlocking gold L-brackets and a metallic gold medallion.",
    isPremium: false,
    defaultConfig: {
      templateId: "geometric-frame",
      category: "modern",
      theme: {
        primaryColor: "#1F3643",
        accentColor: "#B8842F",
        backgroundColor: "#FFFFFF",
        textColor: "#0F172A",
        mutedTextColor: "#475569",
        borderStyle: "minimal",
        fontPairing: "sans-modern",
        showCornerOrnaments: true,
        showBackgroundPattern: false,
      },
      copy: {
        header: "Certificate of Completion",
        presentationLine: "This certificate is presented to",
        bodyTemplate: "for successfully completing all coursework and assessments in",
        issuerName: "Peebee Learn",
        location: "Kampala, Uganda",
        badgeLabel: "AWARDED",
        verifyBaseUrl: DEFAULT_VERIFY_BASE_URL,
      },
      assets: {},
      signatories: [
        { name: "Representative", title: "Academic Board" },
      ],
      toggles: { ...DEFAULT_TOGGLES },
    },
  },
  {
    id: "faceted-diamond",
    slug: "faceted-diamond",
    name: "Faceted Blue Diamond",
    category: "modern",
    description: "Folded cobalt & sky-blue diamond wings edged with metallic gold lines and a top black-and-gold crown seal.",
    isPremium: true,
    defaultConfig: {
      templateId: "faceted-diamond",
      category: "modern",
      theme: {
        primaryColor: "#0F4C97",
        accentColor: "#D4AF37",
        backgroundColor: "#F5F7FA",
        textColor: "#111827",
        mutedTextColor: "#64748B",
        borderStyle: "none",
        fontPairing: "sans-modern",
        showCornerOrnaments: false,
        showBackgroundPattern: true,
      },
      copy: {
        header: "Certificate of Completion",
        presentationLine: "THIS CERTIFICATE IS PROUDLY PRESENTED TO",
        bodyTemplate: "for successfully completing the course and demonstrating mastery in",
        issuerName: "Peebee Learn Institute",
        location: "Kampala, Uganda",
        badgeLabel: "COMPLETED",
        verifyBaseUrl: DEFAULT_VERIFY_BASE_URL,
      },
      assets: {},
      signatories: [
        { name: "Program Chair", title: "Date & Verification" },
        { name: "Authorized Signatory", title: "Director of Learning" },
      ],
      toggles: { ...DEFAULT_TOGGLES },
    },
  },
  {
    id: "ivory-damask",
    slug: "ivory-damask",
    name: "Ivory Damask & Gold",
    category: "masterclass",
    description: "Warm ivory canvas with obsidian-and-gold diagonal corners, delicate botanical flourishes, and a subtle crest watermark.",
    isPremium: true,
    defaultConfig: {
      templateId: "ivory-damask",
      category: "masterclass",
      theme: {
        primaryColor: "#171717",
        accentColor: "#B88C28",
        backgroundColor: "#FCF9F2",
        textColor: "#1A1814",
        mutedTextColor: "#575045",
        borderStyle: "minimal",
        fontPairing: "editorial-luxury",
        showCornerOrnaments: true,
        showBackgroundPattern: true,
      },
      copy: {
        header: "Certificate of Completion",
        presentationLine: "This certificate is proudly presented to",
        bodyTemplate: "for successfully completing all modules and demonstrating excellence in",
        issuerName: "Peebee Executive Studio",
        location: "Kampala, Uganda",
        badgeLabel: "COMPLETED",
        verifyBaseUrl: DEFAULT_VERIFY_BASE_URL,
      },
      assets: {},
      signatories: [
        { name: "Director", title: "Executive Programs" },
        { name: "Committee Chair", title: "Review Board" },
      ],
      toggles: { ...DEFAULT_TOGGLES },
    },
  },
  {
    id: "curved-parchment",
    slug: "curved-parchment",
    name: "Curved Gold Parchment",
    category: "academic",
    description: "Classic textured parchment frame with scrolled gold corners, an arched gold CERTIFICATE title, and ribbon medal.",
    isPremium: false,
    defaultConfig: {
      templateId: "curved-parchment",
      category: "academic",
      theme: {
        primaryColor: "#A67C2E",
        accentColor: "#D4AF37",
        backgroundColor: "#FBF9F5",
        textColor: "#2C2418",
        mutedTextColor: "#6B5E4A",
        borderStyle: "ornate",
        fontPairing: "serif-classic",
        showCornerOrnaments: true,
        showBackgroundPattern: true,
      },
      copy: {
        header: "CERTIFICATE",
        presentationLine: "OF COMPLETION  •  AWARDED TO",
        bodyTemplate: "in honour of dedicated study and successful completion of",
        issuerName: "Peebee Learn Academy",
        location: "Kampala, Uganda",
        badgeLabel: "COMPLETED",
        verifyBaseUrl: DEFAULT_VERIFY_BASE_URL,
      },
      assets: {},
      signatories: [
        { name: "Head of Event", title: "Lead Organizer" },
        { name: "Mentor", title: "Faculty Advisor" },
      ],
      toggles: { ...DEFAULT_TOGGLES },
    },
  },
  {
    id: "heritage-minimal",
    slug: "heritage-minimal",
    name: "Heritage Checkered Frame",
    category: "institutional",
    description: "Refined double-line cream frame with geometric checkered corner knots, diamond side accents, and green verified seal.",
    isPremium: false,
    defaultConfig: {
      templateId: "heritage-minimal",
      category: "institutional",
      theme: {
        primaryColor: "#141414",
        accentColor: "#D4A037",
        backgroundColor: "#FFFCF5",
        textColor: "#111111",
        mutedTextColor: "#4B4B4B",
        borderStyle: "double",
        fontPairing: "serif-classic",
        showCornerOrnaments: true,
        showBackgroundPattern: false,
      },
      copy: {
        header: "Certificate of Completion",
        presentationLine: "This Certificate is Graciously Presented to",
        bodyTemplate: "in honor of dedicated study and successful completion of",
        issuerName: "Sterling Academy of Excellence",
        location: "Kampala, Uganda",
        badgeLabel: "CERTIFIED",
        verifyBaseUrl: DEFAULT_VERIFY_BASE_URL,
      },
      assets: {},
      signatories: [
        { name: "Director of Programs", title: "Academic Office" },
        { name: "Executive Administrator", title: "Records & Seal" },
      ],
      toggles: { ...DEFAULT_TOGGLES },
    },
  },
  {
    id: "kids-classroom",
    slug: "kids-classroom",
    name: "Kids Classroom Cloud",
    category: "sprouts",
    description: "Sunny yellow scalloped frame with vector notebook, crayons, pencils, and stacked books for camps & early years.",
    isPremium: false,
    defaultConfig: {
      templateId: "kids-classroom",
      category: "sprouts",
      theme: {
        primaryColor: "#0D47A1",
        accentColor: "#F9D649",
        backgroundColor: "#FFFFFF",
        textColor: "#1E293B",
        mutedTextColor: "#475569",
        borderStyle: "none",
        fontPairing: "friendly-rounded",
        showCornerOrnaments: true,
        showBackgroundPattern: true,
      },
      copy: {
        header: "Certificate of Completion",
        presentationLine: "This certifies that",
        bodyTemplate: "has successfully completed all lessons with enthusiasm and curiosity in",
        issuerName: "Fantastic Kids Academy",
        location: "Kampala, Uganda",
        badgeLabel: "STAR",
        verifyBaseUrl: DEFAULT_VERIFY_BASE_URL,
      },
      assets: {},
      signatories: [
        { name: "Camp Director", title: "Fantastic Kids Academy" },
      ],
      toggles: { ...DEFAULT_TOGGLES },
    },
  },
  {
    id: "kids-rainbow",
    slug: "kids-rainbow",
    name: "Kids Rainbow & Sun",
    category: "sprouts",
    description: "Pastel pink graph-paper border with smiling rainbow, sun, moon, star, and raincloud stickers plus a gold ribbon medal.",
    isPremium: false,
    defaultConfig: {
      templateId: "kids-rainbow",
      category: "sprouts",
      theme: {
        primaryColor: "#7AA4D6",
        accentColor: "#F5A623",
        backgroundColor: "#FAD1DC",
        textColor: "#1F2937",
        mutedTextColor: "#4B5563",
        borderStyle: "none",
        fontPairing: "friendly-rounded",
        showCornerOrnaments: true,
        showBackgroundPattern: true,
      },
      copy: {
        header: "Certificate of Completion",
        presentationLine: "Proudly presented to",
        bodyTemplate: "Great effort! You should be so proud of yourself for completing",
        issuerName: "Peebee Sprouts",
        location: "Kampala, Uganda",
        badgeLabel: "AWESOME",
        verifyBaseUrl: DEFAULT_VERIFY_BASE_URL,
      },
      assets: {},
      signatories: [
        { name: "Class Mentor", title: "Date & Signature" },
      ],
      toggles: { ...DEFAULT_TOGGLES },
    },
  },
];

export function getStarterCertificateTemplate(id: CertificateTemplateId): CertificateTemplatePreset {
  return (
    STARTER_CERTIFICATE_TEMPLATES.find((t) => t.id === id) ??
    STARTER_CERTIFICATE_TEMPLATES[0]
  );
}

/** Replace {{token}} placeholders in certificate copy safely. */
export function interpolateCertificateCopy(
  template: string,
  values: Partial<CertificateMergeValues>,
): string {
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_, rawKey: string) => {
    const key = rawKey.toLowerCase() as keyof CertificateMergeValues;
    const val = values[key];
    return val !== undefined && val !== null ? String(val) : "";
  });
}

/** Font stack helper (works cleanly offline/in Canvas SVG rasterization without external CDN failures). */
export function certificateFontStack(pairing: CertificateFontPairing): {
  display: string;
  body: string;
  mono: string;
} {
  switch (pairing) {
    case "serif-classic":
      return {
        display: "Georgia, 'Times New Roman', Times, serif",
        body: "'Segoe UI', system-ui, -apple-system, sans-serif",
        mono: "'Courier New', ui-monospace, SFMono-Regular, monospace",
      };
    case "editorial-luxury":
      return {
        display: "'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif",
        body: "'Segoe UI', system-ui, -apple-system, sans-serif",
        mono: "'Courier New', ui-monospace, SFMono-Regular, monospace",
      };
    case "friendly-rounded":
      return {
        display: "'Trebuchet MS', 'Segoe UI', system-ui, sans-serif",
        body: "'Segoe UI', system-ui, -apple-system, sans-serif",
        mono: "'Courier New', ui-monospace, SFMono-Regular, monospace",
      };
    case "sans-modern":
    default:
      return {
        display: "'Segoe UI', system-ui, -apple-system, Roboto, sans-serif",
        body: "'Segoe UI', system-ui, -apple-system, Roboto, sans-serif",
        mono: "'Courier New', ui-monospace, SFMono-Regular, monospace",
      };
  }
}
