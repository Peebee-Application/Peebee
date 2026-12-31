"use client";

import {
  Bell,
  BookOpen,
  Briefcase,
  Building2,
  Check,
  ChevronRight,
  Droplets,
  FileText,
  Flame,
  HandHeart,
  Home,
  MapPin,
  Megaphone,
  Menu,
  MessageSquare,
  Plus,
  Receipt,
  Route,
  Search,
  Settings,
  ShoppingBag,
  Smartphone,
  Star,
  Tv,
  User,
  UtensilsCrossed,
  Wallet,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { createContext, useContext } from "react";
import {
  DEFAULT_UI_TOOLKIT,
  UI_ICON_SLOTS,
  type IconLibraryId,
  type UiCustomFont,
  type UiToolkitConfig,
} from "./ui-toolkit.js";

export type UiToolkitContextValue = {
  config: UiToolkitConfig;
  customFonts: UiCustomFont[];
  loading: boolean;
};

export const UiToolkitContext = createContext<UiToolkitContextValue>({
  config: DEFAULT_UI_TOOLKIT,
  customFonts: [],
  loading: false,
});

export function useUiToolkit(): UiToolkitContextValue {
  return useContext(UiToolkitContext);
}

const LUCIDE_MAP: Record<string, LucideIcon> = {
  Route,
  ShoppingBag,
  UtensilsCrossed,
  BookOpen,
  Briefcase,
  Building2,
  Flame,
  Megaphone,
  Receipt,
  HandHeart,
  Wallet,
  FileText,
  Zap,
  Droplets,
  Smartphone,
  Tv,
  Home,
  Search,
  MessageSquare,
  Bell,
  Menu,
  ChevronRight,
  MapPin,
  Settings,
  User,
  Star,
  Check,
  Plus,
};

export function UiIcon({
  slot,
  size,
  className = "",
  color,
  strokeWidth,
  overrideConfig,
}: {
  slot: string;
  size?: number;
  className?: string;
  color?: string;
  strokeWidth?: number;
  /** Optional local config (used by the Admin live preview pane). */
  overrideConfig?: UiToolkitConfig;
}) {
  const ctx = useUiToolkit();
  const cfg = overrideConfig ?? ctx.config;
  const def = UI_ICON_SLOTS.find((s) => s.slot === slot);
  const perIcon = cfg.icons.overrides?.[slot];

  const lib: IconLibraryId = perIcon?.library ?? cfg.icons.library ?? "lucide";
  const resolvedSize = perIcon?.sizePx ?? size ?? cfg.icons.sizes.tile;
  const resolvedStroke = perIcon?.strokeWidth ?? strokeWidth ?? cfg.icons.strokeWidth;
  const resolvedColor = perIcon?.color ?? color;
  const filled = cfg.icons.shape === "filled";
  const customName = perIcon?.name?.trim();

  if (lib === "fontawesome" && (customName || def?.fa)) {
    const cls = customName || def!.fa;
    return (
      <i
        aria-hidden
        className={`ui-icon-glyph ${cls} ${className}`}
        style={{ fontSize: Math.round(resolvedSize * 0.88), color: resolvedColor, width: resolvedSize, height: resolvedSize }}
      />
    );
  }

  if (lib === "tabler" && (customName || def?.tabler)) {
    const cls = customName || def!.tabler;
    return (
      <i
        aria-hidden
        className={`ui-icon-glyph ${cls} ${className}`}
        style={{ fontSize: resolvedSize, color: resolvedColor, width: resolvedSize, height: resolvedSize }}
      />
    );
  }

  if (lib === "phosphor" && (customName || def?.phosphor)) {
    const cls = customName || def!.phosphor;
    return (
      <i
        aria-hidden
        className={`ui-icon-glyph ${cls} ${className}`}
        style={{ fontSize: resolvedSize, color: resolvedColor, width: resolvedSize, height: resolvedSize }}
      />
    );
  }

  if (lib === "material" && (customName || def?.material)) {
    const glyph = customName || def!.material;
    return (
      <span
        aria-hidden
        className={`material-symbols-rounded ui-icon-glyph ${filled ? "ui-icon-glyph--filled" : ""} ${className}`}
        style={{ fontSize: resolvedSize, color: resolvedColor, width: resolvedSize, height: resolvedSize }}
      >
        {glyph}
      </span>
    );
  }

  // Lucide (default) and Heroicons-style (mapped cleanly to Lucide stroke geometry)
  const lucideKey = customName && LUCIDE_MAP[customName] ? customName : def?.lucide ?? "Star";
  const Comp = LUCIDE_MAP[lucideKey] ?? Star;
  const heroStroke = lib === "heroicons" ? Math.max(1.5, Math.min(2.2, resolvedStroke)) : resolvedStroke;
  return (
    <Comp
      size={resolvedSize}
      strokeWidth={heroStroke}
      color={resolvedColor}
      fill={filled ? "currentColor" : "none"}
      fillOpacity={filled ? 0.16 : 0}
      className={className}
      aria-hidden
    />
  );
}
