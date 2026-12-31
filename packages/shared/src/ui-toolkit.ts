/**
 * Shared UI Toolkit Control Center schema, Home-derived defaults, safe resolver,
 * and runtime CSS generator.
 *
 * All default values are taken directly from Peebee's main Home screen
 * (`apps/customer/app/personalized-home.css` & `globals.css`).
 */

export type IconLibraryId =
  | "lucide"
  | "fontawesome"
  | "tabler"
  | "phosphor"
  | "heroicons"
  | "material";

export type IconShapeStyle = "rounded" | "sharp" | "filled";
export type IconColorMode = "ink" | "gold" | "muted";
export type IconBadgeShape = "circle" | "squircle" | "square" | "none";
export type IconBadgeBgMode =
  | "goldTint"
  | "muted"
  | "card"
  | "goldSolid"
  | "inkSolid"
  | "transparent";
export type ShadowPreset = "none" | "subtle" | "home" | "elevated";
export type ButtonShadowMode = "none" | "soft" | "medium" | "glow";
export type TextTransformMode = "none" | "uppercase" | "capitalize";

export type TypeToken = {
  sizePx: number;
  weight: number;
  lineHeight: number;
  letterSpacingEm: number;
  textTransform?: TextTransformMode;
};

export type LabelQuickToken = {
  sizePx: number;
  weight: number;
  letterSpacingEm: number;
};

export type UiCustomFont = {
  id: string;
  family: string;
  fileName: string;
  format: "woff2" | "woff" | "ttf" | "otf";
  weight: string;
  style: "normal" | "italic";
  url: string;
  sizeBytes: number;
  uploadedAt: string;
};

export type IconOverride = {
  library?: IconLibraryId;
  name?: string;
  strokeWidth?: number;
  color?: string;
  sizePx?: number;
};

export type ThemePalette = {
  pageBg: string;
  cardBg: string;
  mutedBg: string;
  inputBg: string;
  ink: string;
  inkMuted: string;
  gold: string;
  green: string;
  danger: string;
};

export type UiToolkitConfig = {
  enabled: boolean;
  version: number;
  fonts: {
    primaryFamily: string;
    headingFamily: string; // "inherit" means use primaryFamily
    monoFamily: string;
    globalScale: number;
  };
  typography: {
    h1: TypeToken;
    h2: TypeToken;
    h3: TypeToken;
    h4: TypeToken;
    h5: TypeToken;
    p: TypeToken;
    labels: {
      button: LabelQuickToken;
      tab: LabelQuickToken;
      tileLabel: LabelQuickToken;
      listTitle: LabelQuickToken;
      listMeta: LabelQuickToken;
      chip: LabelQuickToken;
      inputLabel: LabelQuickToken;
    };
  };
  icons: {
    library: IconLibraryId;
    strokeWidth: number;
    shape: IconShapeStyle;
    colorMode: IconColorMode;
    sizes: {
      nav: number;
      tile: number;
      list: number;
      inline: number;
      hero: number;
    };
    badge: {
      enabled: boolean;
      shape: IconBadgeShape;
      sizePx: number;
      bgMode: IconBadgeBgMode;
      bgOpacity: number;
      borderWidthPx: number;
    };
    overrides: Record<string, IconOverride>;
  };
  buttons: {
    radiusPx: number;
    minHeightPx: number;
    paddingX: number;
    borderWidthPx: number;
    shadowMode: ButtonShadowMode;
    primaryBg: string;
    primaryText: string;
    secondaryBg: string;
    secondaryText: string;
  };
  tabs: {
    radiusPx: number;
    paddingPx: number;
    itemRadiusPx: number;
    activeShadow: boolean;
    trackBg: string;
    activeBg: string;
    activeText: string;
    inactiveText: string;
  };
  lists: {
    radiusPx: number;
    rowMinHeightPx: number;
    rowPaddingX: number;
    rowPaddingY: number;
    dividerEnabled: boolean;
    dividerOpacity: number;
    gapPx: number;
    showChevrons: boolean;
  };
  surfaces: {
    cardRadiusPx: number;
    drawerRadiusPx: number;
    capsuleRadiusPx: number;
    cardPaddingPx: number;
    borderWidthPx: number;
    borderOpacity: number;
    shadowPreset: ShadowPreset;
    light: ThemePalette;
    dark: ThemePalette;
  };
};

export const ICON_LIBRARIES: Record<
  IconLibraryId,
  { id: IconLibraryId; label: string; description: string; stylesheetUrl?: string }
> = {
  lucide: {
    id: "lucide",
    label: "Lucide (Default)",
    description: "Built-in native vector icons used across Peebee Home. Zero extra network weight.",
  },
  fontawesome: {
    id: "fontawesome",
    label: "Font Awesome 6",
    description: "Classic crisp solid & outline web icon font widely recognized by users.",
    stylesheetUrl: "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.2/css/all.min.css",
  },
  tabler: {
    id: "tabler",
    label: "Tabler Icons",
    description: "Consistent geometric outline icons with generous stroke clarity.",
    stylesheetUrl: "https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@3.31.0/dist/tabler-icons.min.css",
  },
  phosphor: {
    id: "phosphor",
    label: "Phosphor Icons",
    description: "Flexible friendly family with rounded geometry and bold/fill weight variants.",
    stylesheetUrl: "https://unpkg.com/@phosphor-icons/web@2.1.1/src/regular/style.css",
  },
  material: {
    id: "material",
    label: "Material Symbols",
    description: "Google's modern rounded symbol font designed to pair with Roboto.",
    stylesheetUrl: "https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@24,400..700,0..1,0&display=swap",
  },
  heroicons: {
    id: "heroicons",
    label: "Heroicons Style",
    description: "Clean Tailwind-style geometry mapped onto Peebee's icon engine (stroke tuned).",
  },
};

export const BUILTIN_FONT_PRESETS: Array<{ id: string; label: string; family: string; note: string }> = [
  { id: "roboto", label: "Roboto (Home Default)", family: "var(--font-page-title), 'Roboto'", note: "Bundled native variable font (100–900)" },
  { id: "system", label: "System UI", family: "system-ui, -apple-system, 'Segoe UI', Roboto", note: "Instant zero-download OS font" },
  { id: "inter", label: "Inter / Sans", family: "'Inter', var(--font-page-title), system-ui", note: "Clean geometric UI sans" },
  { id: "rounded", label: "Friendly Rounded", family: "ui-rounded, 'SF Pro Rounded', var(--font-page-title)", note: "Soft rounded headings & buttons" },
  { id: "serif", label: "Editorial Serif", family: "Georgia, Cambria, 'Times New Roman'", note: "High-contrast serif display" },
  { id: "mono", label: "Technical Mono", family: "ui-monospace, SFMono-Regular, Menlo, monospace", note: "Fixed-width utility aesthetic" },
];

export type UiIconSlotDef = {
  slot: string;
  label: string;
  group: "Home" | "Bottom Nav" | "Billers" | "Actions";
  lucide: string;
  fa: string;
  tabler: string;
  phosphor: string;
  material: string;
};

export const UI_ICON_SLOTS: UiIconSlotDef[] = [
  // Home
  { slot: "ride", label: "Ride", group: "Home", lucide: "Route", fa: "fa-solid fa-route", tabler: "ti ti-route", phosphor: "ph ph-path", material: "route" },
  { slot: "buy", label: "Buy", group: "Home", lucide: "ShoppingBag", fa: "fa-solid fa-bag-shopping", tabler: "ti ti-shopping-bag", phosphor: "ph ph-shopping-bag", material: "shopping_bag" },
  { slot: "eat", label: "Eat", group: "Home", lucide: "UtensilsCrossed", fa: "fa-solid fa-utensils", tabler: "ti ti-tools-kitchen-2", phosphor: "ph ph-fork-knife", material: "restaurant" },
  { slot: "learn", label: "Learn", group: "Home", lucide: "BookOpen", fa: "fa-solid fa-book-open", tabler: "ti ti-book", phosphor: "ph ph-book-open", material: "menu_book" },
  { slot: "work", label: "Work", group: "Home", lucide: "Briefcase", fa: "fa-solid fa-briefcase", tabler: "ti ti-briefcase", phosphor: "ph ph-briefcase", material: "work" },
  { slot: "spaces", label: "Spaces", group: "Home", lucide: "Building2", fa: "fa-solid fa-building", tabler: "ti ti-building", phosphor: "ph ph-buildings", material: "apartment" },
  // Bottom Nav
  { slot: "stream", label: "Stream", group: "Bottom Nav", lucide: "Flame", fa: "fa-solid fa-fire", tabler: "ti ti-flame", phosphor: "ph ph-flame", material: "local_fire_department" },
  { slot: "clarion", label: "Clarion", group: "Bottom Nav", lucide: "Megaphone", fa: "fa-solid fa-bullhorn", tabler: "ti ti-speakerphone", phosphor: "ph ph-megaphone", material: "campaign" },
  { slot: "bills", label: "Bills", group: "Bottom Nav", lucide: "Receipt", fa: "fa-solid fa-receipt", tabler: "ti ti-receipt", phosphor: "ph ph-receipt", material: "receipt_long" },
  { slot: "give", label: "Give", group: "Bottom Nav", lucide: "HandHeart", fa: "fa-solid fa-hand-holding-heart", tabler: "ti ti-heart-handshake", phosphor: "ph ph-hand-heart", material: "volunteer_activism" },
  { slot: "accounts", label: "Accounts", group: "Bottom Nav", lucide: "Wallet", fa: "fa-solid fa-wallet", tabler: "ti ti-wallet", phosphor: "ph ph-wallet", material: "account_balance_wallet" },
  { slot: "transactions", label: "Transactions", group: "Bottom Nav", lucide: "FileText", fa: "fa-solid fa-file-invoice-dollar", tabler: "ti ti-file-dollar", phosphor: "ph ph-file-text", material: "receipt" },
  // Billers
  { slot: "power", label: "Electricity", group: "Billers", lucide: "Zap", fa: "fa-solid fa-bolt", tabler: "ti ti-bolt", phosphor: "ph ph-lightning", material: "bolt" },
  { slot: "water", label: "Water", group: "Billers", lucide: "Droplets", fa: "fa-solid fa-droplet", tabler: "ti ti-droplet", phosphor: "ph ph-drop", material: "water_drop" },
  { slot: "phone", label: "Airtime & Data", group: "Billers", lucide: "Smartphone", fa: "fa-solid fa-mobile-screen", tabler: "ti ti-device-mobile", phosphor: "ph ph-device-mobile", material: "smartphone" },
  { slot: "tv", label: "Pay TV", group: "Billers", lucide: "Tv", fa: "fa-solid fa-tv", tabler: "ti ti-device-tv", phosphor: "ph ph-television", material: "tv" },
  // Actions
  { slot: "home", label: "Home", group: "Actions", lucide: "Home", fa: "fa-solid fa-house", tabler: "ti ti-home", phosphor: "ph ph-house", material: "home" },
  { slot: "search", label: "Search", group: "Actions", lucide: "Search", fa: "fa-solid fa-magnifying-glass", tabler: "ti ti-search", phosphor: "ph ph-magnifying-glass", material: "search" },
  { slot: "chat", label: "Chat", group: "Actions", lucide: "MessageSquare", fa: "fa-solid fa-comments", tabler: "ti ti-message", phosphor: "ph ph-chat-circle", material: "chat" },
  { slot: "bell", label: "Notifications", group: "Actions", lucide: "Bell", fa: "fa-solid fa-bell", tabler: "ti ti-bell", phosphor: "ph ph-bell", material: "notifications" },
  { slot: "menu", label: "Menu", group: "Actions", lucide: "Menu", fa: "fa-solid fa-bars", tabler: "ti ti-menu-2", phosphor: "ph ph-list", material: "menu" },
  { slot: "chevronRight", label: "Chevron", group: "Actions", lucide: "ChevronRight", fa: "fa-solid fa-chevron-right", tabler: "ti ti-chevron-right", phosphor: "ph ph-caret-right", material: "chevron_right" },
  { slot: "location", label: "Location", group: "Actions", lucide: "MapPin", fa: "fa-solid fa-location-dot", tabler: "ti ti-map-pin", phosphor: "ph ph-map-pin", material: "location_on" },
  { slot: "settings", label: "Settings", group: "Actions", lucide: "Settings", fa: "fa-solid fa-gear", tabler: "ti ti-settings", phosphor: "ph ph-gear", material: "settings" },
  { slot: "user", label: "Profile", group: "Actions", lucide: "User", fa: "fa-solid fa-user", tabler: "ti ti-user", phosphor: "ph ph-user", material: "person" },
  { slot: "star", label: "Favorite", group: "Actions", lucide: "Star", fa: "fa-solid fa-star", tabler: "ti ti-star", phosphor: "ph ph-star", material: "star" },
  { slot: "check", label: "Verified / Check", group: "Actions", lucide: "Check", fa: "fa-solid fa-check", tabler: "ti ti-check", phosphor: "ph ph-check", material: "check" },
  { slot: "plus", label: "Add", group: "Actions", lucide: "Plus", fa: "fa-solid fa-plus", tabler: "ti ti-plus", phosphor: "ph ph-plus", material: "add" },
];

/** Exact default values extracted from Peebee's main Home screen. */
export const DEFAULT_UI_TOOLKIT: UiToolkitConfig = {
  enabled: true,
  version: 1,
  fonts: {
    primaryFamily: "var(--font-page-title), 'Roboto'",
    headingFamily: "inherit",
    monoFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    globalScale: 1,
  },
  typography: {
    h1: { sizePx: 30, weight: 750, lineHeight: 1.15, letterSpacingEm: -0.025, textTransform: "none" },
    h2: { sizePx: 22, weight: 650, lineHeight: 1.2, letterSpacingEm: -0.01, textTransform: "none" },
    h3: { sizePx: 18, weight: 750, lineHeight: 1.25, letterSpacingEm: -0.015, textTransform: "none" },
    h4: { sizePx: 17, weight: 650, lineHeight: 1.3, letterSpacingEm: 0, textTransform: "none" },
    h5: { sizePx: 15, weight: 700, lineHeight: 1.3, letterSpacingEm: 0, textTransform: "none" },
    p: { sizePx: 15, weight: 400, lineHeight: 1.45, letterSpacingEm: 0, textTransform: "none" },
    labels: {
      button: { sizePx: 18, weight: 700, letterSpacingEm: 0 },
      tab: { sizePx: 14, weight: 650, letterSpacingEm: 0 },
      tileLabel: { sizePx: 18, weight: 700, letterSpacingEm: -0.01 },
      listTitle: { sizePx: 17, weight: 650, letterSpacingEm: 0 },
      listMeta: { sizePx: 15, weight: 400, letterSpacingEm: 0 },
      chip: { sizePx: 12, weight: 700, letterSpacingEm: 0.02 },
      inputLabel: { sizePx: 13, weight: 650, letterSpacingEm: 0 },
    },
  },
  icons: {
    library: "lucide",
    strokeWidth: 2,
    shape: "rounded",
    colorMode: "ink",
    sizes: {
      nav: 24,
      tile: 24,
      list: 24,
      inline: 18,
      hero: 28,
    },
    badge: {
      enabled: true,
      shape: "circle",
      sizePx: 44,
      bgMode: "goldTint",
      bgOpacity: 0.14,
      borderWidthPx: 0,
    },
    overrides: {},
  },
  buttons: {
    radiusPx: 999,
    minHeightPx: 56,
    paddingX: 18,
    borderWidthPx: 1,
    shadowMode: "none",
    primaryBg: "#C9A227",
    primaryText: "#0A0A0A",
    secondaryBg: "#FFFFFF",
    secondaryText: "#0A0A0A",
  },
  tabs: {
    radiusPx: 999,
    paddingPx: 4,
    itemRadiusPx: 999,
    activeShadow: true,
    trackBg: "#F2F2F2",
    activeBg: "#FFFFFF",
    activeText: "#0A0A0A",
    inactiveText: "#5C6670",
  },
  lists: {
    radiusPx: 24,
    rowMinHeightPx: 80,
    rowPaddingX: 14,
    rowPaddingY: 12,
    dividerEnabled: true,
    dividerOpacity: 0.08,
    gapPx: 12,
    showChevrons: true,
  },
  surfaces: {
    cardRadiusPx: 24,
    drawerRadiusPx: 28,
    capsuleRadiusPx: 9999,
    cardPaddingPx: 20,
    borderWidthPx: 1,
    borderOpacity: 0.08,
    shadowPreset: "home",
    light: {
      pageBg: "#FAF8EF",
      cardBg: "#FFFFFF",
      mutedBg: "#F2F2F2",
      inputBg: "#FFFFFF",
      ink: "#0A0A0A",
      inkMuted: "#5C6670",
      gold: "#C9A227",
      green: "#1B7A4E",
      danger: "#D92D20",
    },
    dark: {
      pageBg: "#0E0E0E",
      cardBg: "#1E1E1E",
      mutedBg: "#272727",
      inputBg: "#242424",
      ink: "#F5F5F5",
      inkMuted: "#AAAAAA",
      gold: "#C9A227",
      green: "#2FA86A",
      danger: "#FF8A80",
    },
  },
};

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const num = typeof n === "number" ? n : Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function safeHex(val: unknown, fallback: string): string {
  if (typeof val !== "string") return fallback;
  const t = val.trim();
  return /^#[0-9a-fA-F]{6}$/.test(t) ? t.toUpperCase() : fallback;
}

function safeFontFamily(val: unknown, fallback: string): string {
  if (typeof val !== "string") return fallback;
  const t = val.trim().slice(0, 140);
  if (!t || /[;{}<>\\]/.test(t)) return fallback;
  return t;
}

function resolveTypeToken(raw: any, def: TypeToken): TypeToken {
  const transforms: TextTransformMode[] = ["none", "uppercase", "capitalize"];
  return {
    sizePx: clamp(raw?.sizePx, 10, 56, def.sizePx),
    weight: clamp(raw?.weight, 100, 900, def.weight),
    lineHeight: clamp(raw?.lineHeight, 0.9, 2.2, def.lineHeight),
    letterSpacingEm: clamp(raw?.letterSpacingEm, -0.08, 0.2, def.letterSpacingEm),
    textTransform: transforms.includes(raw?.textTransform) ? raw.textTransform : def.textTransform ?? "none",
  };
}

function resolveLabelToken(raw: any, def: LabelQuickToken): LabelQuickToken {
  return {
    sizePx: clamp(raw?.sizePx, 10, 28, def.sizePx),
    weight: clamp(raw?.weight, 300, 900, def.weight),
    letterSpacingEm: clamp(raw?.letterSpacingEm, -0.06, 0.2, def.letterSpacingEm),
  };
}

function resolvePalette(raw: any, def: ThemePalette): ThemePalette {
  return {
    pageBg: safeHex(raw?.pageBg, def.pageBg),
    cardBg: safeHex(raw?.cardBg, def.cardBg),
    mutedBg: safeHex(raw?.mutedBg, def.mutedBg),
    inputBg: safeHex(raw?.inputBg, def.inputBg),
    ink: safeHex(raw?.ink, def.ink),
    inkMuted: safeHex(raw?.inkMuted, def.inkMuted),
    gold: safeHex(raw?.gold, def.gold),
    green: safeHex(raw?.green, def.green),
    danger: safeHex(raw?.danger, def.danger),
  };
}

/** Merges any partial or legacy stored config with DEFAULT_UI_TOOLKIT safely. */
export function resolveUiToolkit(raw: unknown): UiToolkitConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const d = DEFAULT_UI_TOOLKIT;
  const libs = Object.keys(ICON_LIBRARIES) as IconLibraryId[];
  const shapes: IconShapeStyle[] = ["rounded", "sharp", "filled"];
  const colorModes: IconColorMode[] = ["ink", "gold", "muted"];
  const badgeShapes: IconBadgeShape[] = ["circle", "squircle", "square", "none"];
  const badgeBgs: IconBadgeBgMode[] = ["goldTint", "muted", "card", "goldSolid", "inkSolid", "transparent"];
  const shadows: ShadowPreset[] = ["none", "subtle", "home", "elevated"];
  const btnShadows: ButtonShadowMode[] = ["none", "soft", "medium", "glow"];

  const overrides: Record<string, IconOverride> = {};
  if (r.icons?.overrides && typeof r.icons.overrides === "object") {
    for (const [k, v] of Object.entries(r.icons.overrides)) {
      if (!/^[a-zA-Z0-9_-]{1,40}$/.test(k) || !v || typeof v !== "object") continue;
      const ov = v as Record<string, any>;
      const entry: IconOverride = {};
      if (libs.includes(ov.library)) entry.library = ov.library;
      if (typeof ov.name === "string" && /^[a-zA-Z0-9 _-]{1,64}$/.test(ov.name.trim())) entry.name = ov.name.trim();
      if (ov.strokeWidth !== undefined) entry.strokeWidth = clamp(ov.strokeWidth, 1, 3.5, d.icons.strokeWidth);
      if (typeof ov.color === "string" && /^#[0-9a-fA-F]{6}$/.test(ov.color.trim())) entry.color = ov.color.trim().toUpperCase();
      if (ov.sizePx !== undefined) entry.sizePx = clamp(ov.sizePx, 12, 48, 24);
      if (Object.keys(entry).length > 0) overrides[k] = entry;
    }
  }

  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : d.enabled,
    version: clamp(r.version, 1, 999999, d.version),
    fonts: {
      primaryFamily: safeFontFamily(r.fonts?.primaryFamily, d.fonts.primaryFamily),
      headingFamily: safeFontFamily(r.fonts?.headingFamily, d.fonts.headingFamily),
      monoFamily: safeFontFamily(r.fonts?.monoFamily, d.fonts.monoFamily),
      globalScale: clamp(r.fonts?.globalScale, 0.85, 1.25, d.fonts.globalScale),
    },
    typography: {
      h1: resolveTypeToken(r.typography?.h1, d.typography.h1),
      h2: resolveTypeToken(r.typography?.h2, d.typography.h2),
      h3: resolveTypeToken(r.typography?.h3, d.typography.h3),
      h4: resolveTypeToken(r.typography?.h4, d.typography.h4),
      h5: resolveTypeToken(r.typography?.h5, d.typography.h5),
      p: resolveTypeToken(r.typography?.p, d.typography.p),
      labels: {
        button: resolveLabelToken(r.typography?.labels?.button, d.typography.labels.button),
        tab: resolveLabelToken(r.typography?.labels?.tab, d.typography.labels.tab),
        tileLabel: resolveLabelToken(r.typography?.labels?.tileLabel, d.typography.labels.tileLabel),
        listTitle: resolveLabelToken(r.typography?.labels?.listTitle, d.typography.labels.listTitle),
        listMeta: resolveLabelToken(r.typography?.labels?.listMeta, d.typography.labels.listMeta),
        chip: resolveLabelToken(r.typography?.labels?.chip, d.typography.labels.chip),
        inputLabel: resolveLabelToken(r.typography?.labels?.inputLabel, d.typography.labels.inputLabel),
      },
    },
    icons: {
      library: libs.includes(r.icons?.library) ? r.icons.library : d.icons.library,
      strokeWidth: clamp(r.icons?.strokeWidth, 1, 3.25, d.icons.strokeWidth),
      shape: shapes.includes(r.icons?.shape) ? r.icons.shape : d.icons.shape,
      colorMode: colorModes.includes(r.icons?.colorMode) ? r.icons.colorMode : d.icons.colorMode,
      sizes: {
        nav: clamp(r.icons?.sizes?.nav, 16, 36, d.icons.sizes.nav),
        tile: clamp(r.icons?.sizes?.tile, 16, 40, d.icons.sizes.tile),
        list: clamp(r.icons?.sizes?.list, 14, 36, d.icons.sizes.list),
        inline: clamp(r.icons?.sizes?.inline, 12, 28, d.icons.sizes.inline),
        hero: clamp(r.icons?.sizes?.hero, 20, 56, d.icons.sizes.hero),
      },
      badge: {
        enabled: typeof r.icons?.badge?.enabled === "boolean" ? r.icons.badge.enabled : d.icons.badge.enabled,
        shape: badgeShapes.includes(r.icons?.badge?.shape) ? r.icons.badge.shape : d.icons.badge.shape,
        sizePx: clamp(r.icons?.badge?.sizePx, 28, 64, d.icons.badge.sizePx),
        bgMode: badgeBgs.includes(r.icons?.badge?.bgMode) ? r.icons.badge.bgMode : d.icons.badge.bgMode,
        bgOpacity: clamp(r.icons?.badge?.bgOpacity, 0, 1, d.icons.badge.bgOpacity),
        borderWidthPx: clamp(r.icons?.badge?.borderWidthPx, 0, 3, d.icons.badge.borderWidthPx),
      },
      overrides,
    },
    buttons: {
      radiusPx: clamp(r.buttons?.radiusPx, 0, 999, d.buttons.radiusPx),
      minHeightPx: clamp(r.buttons?.minHeightPx, 36, 72, d.buttons.minHeightPx),
      paddingX: clamp(r.buttons?.paddingX, 8, 40, d.buttons.paddingX),
      borderWidthPx: clamp(r.buttons?.borderWidthPx, 0, 3, d.buttons.borderWidthPx),
      shadowMode: btnShadows.includes(r.buttons?.shadowMode) ? r.buttons.shadowMode : d.buttons.shadowMode,
      primaryBg: safeHex(r.buttons?.primaryBg, d.buttons.primaryBg),
      primaryText: safeHex(r.buttons?.primaryText, d.buttons.primaryText),
      secondaryBg: safeHex(r.buttons?.secondaryBg, d.buttons.secondaryBg),
      secondaryText: safeHex(r.buttons?.secondaryText, d.buttons.secondaryText),
    },
    tabs: {
      radiusPx: clamp(r.tabs?.radiusPx, 0, 999, d.tabs.radiusPx),
      paddingPx: clamp(r.tabs?.paddingPx, 0, 12, d.tabs.paddingPx),
      itemRadiusPx: clamp(r.tabs?.itemRadiusPx, 0, 999, d.tabs.itemRadiusPx),
      activeShadow: typeof r.tabs?.activeShadow === "boolean" ? r.tabs.activeShadow : d.tabs.activeShadow,
      trackBg: safeHex(r.tabs?.trackBg, d.tabs.trackBg),
      activeBg: safeHex(r.tabs?.activeBg, d.tabs.activeBg),
      activeText: safeHex(r.tabs?.activeText, d.tabs.activeText),
      inactiveText: safeHex(r.tabs?.inactiveText, d.tabs.inactiveText),
    },
    lists: {
      radiusPx: clamp(r.lists?.radiusPx, 0, 40, d.lists.radiusPx),
      rowMinHeightPx: clamp(r.lists?.rowMinHeightPx, 44, 112, d.lists.rowMinHeightPx),
      rowPaddingX: clamp(r.lists?.rowPaddingX, 6, 28, d.lists.rowPaddingX),
      rowPaddingY: clamp(r.lists?.rowPaddingY, 4, 24, d.lists.rowPaddingY),
      dividerEnabled: typeof r.lists?.dividerEnabled === "boolean" ? r.lists.dividerEnabled : d.lists.dividerEnabled,
      dividerOpacity: clamp(r.lists?.dividerOpacity, 0, 0.4, d.lists.dividerOpacity),
      gapPx: clamp(r.lists?.gapPx, 4, 24, d.lists.gapPx),
      showChevrons: typeof r.lists?.showChevrons === "boolean" ? r.lists.showChevrons : d.lists.showChevrons,
    },
    surfaces: {
      cardRadiusPx: clamp(r.surfaces?.cardRadiusPx, 0, 40, d.surfaces.cardRadiusPx),
      drawerRadiusPx: clamp(r.surfaces?.drawerRadiusPx, 0, 48, d.surfaces.drawerRadiusPx),
      capsuleRadiusPx: clamp(r.surfaces?.capsuleRadiusPx, 0, 9999, d.surfaces.capsuleRadiusPx),
      cardPaddingPx: clamp(r.surfaces?.cardPaddingPx, 8, 40, d.surfaces.cardPaddingPx),
      borderWidthPx: clamp(r.surfaces?.borderWidthPx, 0, 3, d.surfaces.borderWidthPx),
      borderOpacity: clamp(r.surfaces?.borderOpacity, 0, 0.4, d.surfaces.borderOpacity),
      shadowPreset: shadows.includes(r.surfaces?.shadowPreset) ? r.surfaces.shadowPreset : d.surfaces.shadowPreset,
      light: resolvePalette(r.surfaces?.light, d.surfaces.light),
      dark: resolvePalette(r.surfaces?.dark, d.surfaces.dark),
    },
  };
}

/** Converts "#RRGGBB" to "R G B" triple matching Peebee's Tailwind variable format. */
export function hexToRgbTriple(hex: string): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return "10 10 10";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return "10 10 10";
  return `${r} ${g} ${b}`;
}

export function shadowCssForPreset(preset: ShadowPreset): string {
  switch (preset) {
    case "none":
      return "none";
    case "subtle":
      return "0 1px 3px rgba(10, 10, 10, 0.05)";
    case "elevated":
      return "0 12px 30px rgba(10, 10, 10, 0.12), 0 4px 10px rgba(10, 10, 10, 0.06)";
    case "home":
    default:
      return "0 4px 16px rgba(10, 10, 10, 0.06), 0 1px 2px rgba(10, 10, 10, 0.04)";
  }
}

export function buttonShadowCss(mode: ButtonShadowMode): string {
  switch (mode) {
    case "soft":
      return "0 2px 8px rgba(10, 10, 10, 0.08)";
    case "medium":
      return "0 6px 18px rgba(10, 10, 10, 0.14)";
    case "glow":
      return "0 6px 20px -2px rgb(var(--color-gold) / 0.42)";
    case "none":
    default:
      return "none";
  }
}

export function badgeRadiusCss(shape: IconBadgeShape): string {
  switch (shape) {
    case "squircle":
      return "14px";
    case "square":
      return "8px";
    case "none":
      return "0px";
    case "circle":
    default:
      return "9999px";
  }
}

export function badgeBgCss(bgMode: IconBadgeBgMode, opacity: number): string {
  const op = Math.max(0, Math.min(1, opacity));
  switch (bgMode) {
    case "muted":
      return `rgb(var(--surface-muted))`;
    case "card":
      return `rgb(var(--surface-card))`;
    case "goldSolid":
      return `rgb(var(--color-gold))`;
    case "inkSolid":
      return `rgb(var(--color-ink))`;
    case "transparent":
      return "transparent";
    case "goldTint":
    default:
      return `rgb(var(--color-gold) / ${op})`;
  }
}

export function iconColorCss(colorMode: IconColorMode, badgeBg: IconBadgeBgMode): string {
  if (badgeBg === "goldSolid") return "rgb(var(--color-ink-gold))";
  if (badgeBg === "inkSolid") return "rgb(var(--surface-card))";
  switch (colorMode) {
    case "gold":
      return "rgb(var(--color-gold))";
    case "muted":
      return "rgb(var(--color-ink-500))";
    case "ink":
    default:
      return "rgb(var(--color-ink))";
  }
}

/** Generates `@font-face` CSS for admin-uploaded custom fonts. */
export function buildCustomFontFacesCss(customFonts: UiCustomFont[]): string {
  return customFonts
    .filter((f) => f && f.family && f.url)
    .map((f) => {
      const fmt =
        f.format === "woff2"
          ? "woff2"
          : f.format === "woff"
            ? "woff"
            : f.format === "otf"
              ? "opentype"
              : "truetype";
      const safeFam = f.family.replace(/['"\\]/g, "");
      return `@font-face { font-family: '${safeFam}'; src: url('${f.url}') format('${fmt}'); font-weight: ${f.weight || "100 900"}; font-style: ${f.style || "normal"}; font-display: swap; }`;
    })
    .join("\n");
}

/**
 * Generates the CSS custom properties + global overrides for the entire app.
 * Uses Peebee's Home design as the canonical baseline.
 */
export function buildUiToolkitCss(
  config: UiToolkitConfig,
  customFonts: UiCustomFont[] = [],
): string {
  const fontFaces = buildCustomFontFacesCss(customFonts);
  if (!config.enabled) return fontFaces;

  const s = config.fonts.globalScale || 1;
  const px = (v: number) => `${Math.round(v * s * 10) / 10}px`;

  const primaryFont = `${config.fonts.primaryFamily}, system-ui, -apple-system, sans-serif`;
  const headingFont =
    config.fonts.headingFamily && config.fonts.headingFamily !== "inherit"
      ? `${config.fonts.headingFamily}, ${primaryFont}`
      : primaryFont;

  const L = config.surfaces.light;
  const D = config.surfaces.dark;
  const lineCap = config.icons.shape === "sharp" ? "square" : "round";
  const lineJoin = config.icons.shape === "sharp" ? "miter" : "round";
  const badgeBg = badgeBgCss(config.icons.badge.bgMode, config.icons.badge.bgOpacity);
  const badgeColor = iconColorCss(config.icons.colorMode, config.icons.badge.bgMode);
  const badgeRadius = badgeRadiusCss(config.icons.badge.shape);

  return `
${fontFaces}
:root {
  --ui-font-primary: ${primaryFont};
  --ui-font-heading: ${headingFont};
  --ui-font-mono: ${config.fonts.monoFamily};
  --ui-font-scale: ${s};

  /* Typography tokens */
  --ui-h1-size: ${px(config.typography.h1.sizePx)};
  --ui-h1-weight: ${config.typography.h1.weight};
  --ui-h1-lh: ${config.typography.h1.lineHeight};
  --ui-h1-ls: ${config.typography.h1.letterSpacingEm}em;
  --ui-h1-tt: ${config.typography.h1.textTransform ?? "none"};

  --ui-h2-size: ${px(config.typography.h2.sizePx)};
  --ui-h2-weight: ${config.typography.h2.weight};
  --ui-h2-lh: ${config.typography.h2.lineHeight};
  --ui-h2-ls: ${config.typography.h2.letterSpacingEm}em;
  --ui-h2-tt: ${config.typography.h2.textTransform ?? "none"};

  --ui-h3-size: ${px(config.typography.h3.sizePx)};
  --ui-h3-weight: ${config.typography.h3.weight};
  --ui-h3-lh: ${config.typography.h3.lineHeight};
  --ui-h3-ls: ${config.typography.h3.letterSpacingEm}em;
  --ui-h3-tt: ${config.typography.h3.textTransform ?? "none"};

  --ui-h4-size: ${px(config.typography.h4.sizePx)};
  --ui-h4-weight: ${config.typography.h4.weight};
  --ui-h4-lh: ${config.typography.h4.lineHeight};
  --ui-h4-ls: ${config.typography.h4.letterSpacingEm}em;

  --ui-h5-size: ${px(config.typography.h5.sizePx)};
  --ui-h5-weight: ${config.typography.h5.weight};
  --ui-h5-lh: ${config.typography.h5.lineHeight};
  --ui-h5-ls: ${config.typography.h5.letterSpacingEm}em;

  --ui-p-size: ${px(config.typography.p.sizePx)};
  --ui-p-weight: ${config.typography.p.weight};
  --ui-p-lh: ${config.typography.p.lineHeight};
  --ui-p-ls: ${config.typography.p.letterSpacingEm}em;

  /* Quick label tokens */
  --ui-label-btn-size: ${px(config.typography.labels.button.sizePx)};
  --ui-label-btn-weight: ${config.typography.labels.button.weight};
  --ui-label-tab-size: ${px(config.typography.labels.tab.sizePx)};
  --ui-label-tab-weight: ${config.typography.labels.tab.weight};
  --ui-label-tile-size: ${px(config.typography.labels.tileLabel.sizePx)};
  --ui-label-tile-weight: ${config.typography.labels.tileLabel.weight};
  --ui-label-list-title-size: ${px(config.typography.labels.listTitle.sizePx)};
  --ui-label-list-title-weight: ${config.typography.labels.listTitle.weight};
  --ui-label-list-meta-size: ${px(config.typography.labels.listMeta.sizePx)};
  --ui-label-list-meta-weight: ${config.typography.labels.listMeta.weight};
  --ui-label-chip-size: ${px(config.typography.labels.chip.sizePx)};
  --ui-label-chip-weight: ${config.typography.labels.chip.weight};
  --ui-label-input-size: ${px(config.typography.labels.inputLabel.sizePx)};
  --ui-label-input-weight: ${config.typography.labels.inputLabel.weight};

  /* Icon tokens */
  --ui-icon-stroke: ${config.icons.strokeWidth};
  --ui-icon-linecap: ${lineCap};
  --ui-icon-linejoin: ${lineJoin};
  --ui-icon-color: ${badgeColor};
  --ui-icon-nav-size: ${config.icons.sizes.nav}px;
  --ui-icon-tile-size: ${config.icons.sizes.tile}px;
  --ui-icon-list-size: ${config.icons.sizes.list}px;
  --ui-icon-inline-size: ${config.icons.sizes.inline}px;
  --ui-icon-hero-size: ${config.icons.sizes.hero}px;
  --ui-icon-badge-size: ${config.icons.badge.sizePx}px;
  --ui-icon-badge-radius: ${badgeRadius};
  --ui-icon-badge-bg: ${config.icons.badge.enabled ? badgeBg : "transparent"};
  --ui-icon-badge-border: ${config.icons.badge.borderWidthPx}px solid var(--border-faint);

  /* Buttons */
  --ui-btn-radius: ${config.buttons.radiusPx}px;
  --ui-btn-min-h: ${config.buttons.minHeightPx}px;
  --ui-btn-px: ${config.buttons.paddingX}px;
  --ui-btn-border-w: ${config.buttons.borderWidthPx}px;
  --ui-btn-shadow: ${buttonShadowCss(config.buttons.shadowMode)};
  --ui-btn-primary-bg: ${config.buttons.primaryBg};
  --ui-btn-primary-text: ${config.buttons.primaryText};
  --ui-btn-secondary-bg: ${config.buttons.secondaryBg};
  --ui-btn-secondary-text: ${config.buttons.secondaryText};

  /* Tabs / Filter bars */
  --ui-tab-radius: ${config.tabs.radiusPx}px;
  --ui-tab-pad: ${config.tabs.paddingPx}px;
  --ui-tab-item-radius: ${config.tabs.itemRadiusPx}px;
  --ui-tab-track-bg: ${config.tabs.trackBg};
  --ui-tab-active-bg: ${config.tabs.activeBg};
  --ui-tab-active-text: ${config.tabs.activeText};
  --ui-tab-inactive-text: ${config.tabs.inactiveText};
  --ui-tab-active-shadow: ${config.tabs.activeShadow ? "0 1px 4px rgba(10, 10, 10, 0.1)" : "none"};

  /* Lists */
  --ui-list-radius: ${config.lists.radiusPx}px;
  --ui-list-row-min-h: ${config.lists.rowMinHeightPx}px;
  --ui-list-row-px: ${config.lists.rowPaddingX}px;
  --ui-list-row-py: ${config.lists.rowPaddingY}px;
  --ui-list-divider: ${config.lists.dividerEnabled ? `1px solid rgba(10, 10, 10, ${config.lists.dividerOpacity})` : "none"};
  --ui-list-gap: ${config.lists.gapPx}px;

  /* Core Surface & Colour Overrides (Light) */
  --color-cream: ${hexToRgbTriple(L.pageBg)};
  --surface-card: ${hexToRgbTriple(L.cardBg)};
  --surface-muted: ${hexToRgbTriple(L.mutedBg)};
  --surface-input: ${hexToRgbTriple(L.inputBg)};
  --color-ink: ${hexToRgbTriple(L.ink)};
  --color-ink-500: ${hexToRgbTriple(L.inkMuted)};
  --color-gold: ${hexToRgbTriple(L.gold)};
  --color-green: ${hexToRgbTriple(L.green)};
  --color-danger: ${hexToRgbTriple(L.danger)};
  --radius-card: ${config.surfaces.cardRadiusPx}px;
  --radius-drawer: ${config.surfaces.drawerRadiusPx}px;
  --radius-capsule: ${config.surfaces.capsuleRadiusPx}px;
  --pad-card: ${config.surfaces.cardPaddingPx}px;
  --border-faint: rgba(10, 10, 10, ${config.surfaces.borderOpacity});
  --ui-border-w: ${config.surfaces.borderWidthPx}px;
  --shadow-card: ${shadowCssForPreset(config.surfaces.shadowPreset)};
}

:root[data-theme="dark"] {
  --color-cream: ${hexToRgbTriple(D.pageBg)};
  --surface-card: ${hexToRgbTriple(D.cardBg)};
  --surface-muted: ${hexToRgbTriple(D.mutedBg)};
  --surface-input: ${hexToRgbTriple(D.inputBg)};
  --color-ink: ${hexToRgbTriple(D.ink)};
  --color-ink-500: ${hexToRgbTriple(D.inkMuted)};
  --color-gold: ${hexToRgbTriple(D.gold)};
  --color-green: ${hexToRgbTriple(D.green)};
  --color-danger: ${hexToRgbTriple(D.danger)};
  --border-faint: rgba(247, 243, 238, ${Math.min(0.35, config.surfaces.borderOpacity * 1.25)});
  --ui-list-divider: ${config.lists.dividerEnabled ? `1px solid rgba(247, 243, 238, ${Math.min(0.35, config.lists.dividerOpacity * 1.25)})` : "none"};
  --ui-tab-track-bg: rgb(var(--surface-muted));
  --ui-tab-active-bg: rgb(var(--surface-card));
  --ui-tab-active-text: rgb(var(--color-ink));
  --ui-tab-inactive-text: rgb(var(--color-ink-500));
  --ui-btn-secondary-bg: rgb(var(--surface-card));
  --ui-btn-secondary-text: rgb(var(--color-ink));
}
`.trim();
}

/* -------------------------------------------------------------------------- */
/* Multi-App Scopes: Customer App + Provider App + Individual Provider Apps   */
/* -------------------------------------------------------------------------- */

export const PROVIDER_APP_KEYS = [
  "merchant",
  "food",
  "rider",
  "car",
  "work",
  "learn",
  "gas",
  "pharmacy",
  "care",
  "studio",
] as const;

export type ProviderAppKey = (typeof PROVIDER_APP_KEYS)[number];

export const PROVIDER_APP_LABELS: Record<ProviderAppKey, string> = {
  merchant: "Merchant",
  food: "Food / Restaurant",
  rider: "Boda Rider",
  car: "Car Provider",
  work: "Work Provider",
  learn: "Learning Provider",
  gas: "Fuel Station",
  pharmacy: "Pharmacy",
  care: "Peebee Care",
  studio: "Creator Studio",
};

export type UiToolkitScope = "customer" | "provider" | `provider:${ProviderAppKey}`;

export type ProviderAppUiOverride = {
  customEnabled: boolean;
  config: UiToolkitConfig;
};

export type UiToolkitBundle = {
  /** When true, the Provider App inherits the exact Customer App look. */
  unifyProviderWithCustomer: boolean;
  /** Base Customer App design (defaults to Peebee Home). */
  customer: UiToolkitConfig;
  /** Provider App base design (used when unifyProviderWithCustomer is false). */
  provider: UiToolkitConfig;
  /** Per-individual-provider-app overrides (only active when customEnabled is true). */
  providerApps: Partial<Record<ProviderAppKey, ProviderAppUiOverride>>;
};

export const DEFAULT_UI_TOOLKIT_BUNDLE: UiToolkitBundle = {
  unifyProviderWithCustomer: true,
  customer: DEFAULT_UI_TOOLKIT,
  provider: DEFAULT_UI_TOOLKIT,
  providerApps: {},
};

/** Validates and normalizes a raw bundle (also seamlessly upgrades legacy single-config values). */
export function resolveUiToolkitBundle(raw: unknown): UiToolkitBundle {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  // Legacy single-config migration: if it has `typography`/`icons` directly without `customer`.
  if (!r.customer && (r.typography || r.icons || r.surfaces)) {
    const migrated = resolveUiToolkit(r);
    return {
      unifyProviderWithCustomer: true,
      customer: migrated,
      provider: structuredClone(migrated),
      providerApps: {},
    };
  }

  const customer = resolveUiToolkit(r.customer);
  const provider = resolveUiToolkit(r.provider ?? r.customer);
  const unifyProviderWithCustomer =
    typeof r.unifyProviderWithCustomer === "boolean"
      ? r.unifyProviderWithCustomer
      : true;

  const providerApps: Partial<Record<ProviderAppKey, ProviderAppUiOverride>> = {};
  if (r.providerApps && typeof r.providerApps === "object") {
    for (const key of PROVIDER_APP_KEYS) {
      const entry = (r.providerApps as Record<string, any>)[key];
      if (!entry || typeof entry !== "object") continue;
      providerApps[key] = {
        customEnabled: Boolean(entry.customEnabled),
        config: resolveUiToolkit(entry.config ?? provider),
      };
    }
  }

  return {
    unifyProviderWithCustomer,
    customer,
    provider,
    providerApps,
  };
}

export function isValidUiToolkitScope(scope: unknown): scope is UiToolkitScope {
  if (scope === "customer" || scope === "provider") return true;
  if (typeof scope === "string" && scope.startsWith("provider:")) {
    const key = scope.slice("provider:".length);
    return (PROVIDER_APP_KEYS as readonly string[]).includes(key);
  }
  return false;
}

/**
 * Resolves the effective UiToolkitConfig for a given app scope:
 * - "customer" -> bundle.customer
 * - "provider" -> unified ? bundle.customer : bundle.provider
 * - "provider:<key>" -> if customEnabled, that app's config; else effective "provider"
 */
export function resolveEffectiveUiToolkit(
  bundle: UiToolkitBundle,
  scope: UiToolkitScope = "customer",
): UiToolkitConfig {
  if (scope === "customer") return bundle.customer;
  const baseProvider = bundle.unifyProviderWithCustomer ? bundle.customer : bundle.provider;
  if (scope === "provider") return baseProvider;
  const key = scope.slice("provider:".length) as ProviderAppKey;
  const override = bundle.providerApps?.[key];
  if (override?.customEnabled) return override.config;
  return baseProvider;
}
