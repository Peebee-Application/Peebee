"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { FilterTabOption } from "../FilterSearchBar";

export interface ClarionHeaderConfig {
  /** Filter tabs for the current Clarion call's list. */
  tabs?: FilterTabOption[];
  activeTab?: string;
  onSelectTab?: (id: string) => void;
  /** Opens the pull-up filter sheet for the current list. */
  onOpenFilter?: () => void;
  filterCount?: number;
  filterAriaLabel?: string;
  /** Top-right "+" create action (e.g. Start a campaign, Create group, Start a petition, Start a Circle). */
  createAction?: { label: string; onClick: () => void } | null;
  /** Top-right notifications bell; shown only once the user has received at least one update for this call. */
  notifications?: { count: number; onClick: () => void; label?: string } | null;
}

const ClarionHeaderContext = createContext<(config: ClarionHeaderConfig | null) => void>(() => {});

export function ClarionHeaderProvider({
  onConfig,
  children,
}: {
  onConfig: (config: ClarionHeaderConfig | null) => void;
  children: ReactNode;
}) {
  return <ClarionHeaderContext.Provider value={onConfig}>{children}</ClarionHeaderContext.Provider>;
}

export function useRegisterClarionHeader(config: ClarionHeaderConfig | null) {
  const setConfig = useContext(ClarionHeaderContext);
  const configRef = useRef(config);
  configRef.current = config;

  const tabsKey = config?.tabs?.map((t) => `${t.id}:${t.label}`).join("|") ?? "";
  const activeTab = config?.activeTab ?? "";
  const hasFilter = Boolean(config?.onOpenFilter);
  const filterCount = config?.filterCount ?? 0;
  const filterAriaLabel = config?.filterAriaLabel ?? "";
  const createLabel = config?.createAction?.label ?? "";
  const notifCount = config?.notifications ? config.notifications.count : -1;
  const notifLabel = config?.notifications?.label ?? "";
  const isActive = config !== null;

  useEffect(() => {
    setConfig(configRef.current);
  }, [setConfig, isActive, tabsKey, activeTab, hasFilter, filterCount, filterAriaLabel, createLabel, notifCount, notifLabel]);

  useEffect(() => {
    return () => setConfig(null);
  }, [setConfig]);
}

/**
 * Tracks whether a Clarion call has ever had at least one notification update.
 * Once true, it remains true so the notification bell stays visible.
 */
export function useHasSeenClarionNotification(sectionKey: string, currentCount: number): boolean {
  const storageKey = `pb_clarion_notif_seen_${sectionKey}`;
  const [seen, setSeen] = useState<boolean>(() => {
    if (typeof window === "undefined") return currentCount > 0;
    try {
      return window.localStorage.getItem(storageKey) === "1" || currentCount > 0;
    } catch {
      return currentCount > 0;
    }
  });

  useEffect(() => {
    if (currentCount > 0 && !seen) {
      setSeen(true);
      try {
        window.localStorage.setItem(storageKey, "1");
      } catch {
        // ignore storage errors
      }
    }
  }, [currentCount, seen, storageKey]);

  return seen || currentCount > 0;
}
