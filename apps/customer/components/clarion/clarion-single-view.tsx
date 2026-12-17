"use client";

import { createContext, useContext, useEffect } from "react";

/**
 * A single Clarion item (a campaign, project, group, petition or circle opened
 * from its list, or a create form) tells the layout so the search and filter
 * bar, which belongs to Clarion home and the list screens, is left out.
 */
export const ClarionSingleViewContext = createContext<(single: boolean) => void>(() => {});

export function useClarionSingleView(single: boolean) {
  const report = useContext(ClarionSingleViewContext);
  useEffect(() => {
    report(single);
    return () => report(false);
  }, [report, single]);
}
