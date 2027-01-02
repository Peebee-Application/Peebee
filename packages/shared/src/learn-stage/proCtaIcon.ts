import { LockOpen, Rocket, Sparkles, Trophy, type LucideIcon } from "lucide-react";
import type { LearnProCtaIcon } from "../learn-studio-client.js";

export const PRO_CTA_ICON_MAP: Record<LearnProCtaIcon, LucideIcon> = {
  sparkles: Sparkles,
  lock_open: LockOpen,
  trophy: Trophy,
  rocket: Rocket,
};

export function resolveProCtaIcon(icon?: string | null): LucideIcon {
  if (icon && icon in PRO_CTA_ICON_MAP) {
    return PRO_CTA_ICON_MAP[icon as LearnProCtaIcon];
  }
  return Sparkles;
}

export const DEFAULT_PRO_CTA_LABEL = "Dive deeper";
export const DEFAULT_PRO_CTA_ICON: LearnProCtaIcon = "sparkles";
