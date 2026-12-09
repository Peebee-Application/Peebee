"use client";

import { useLayoutEffect, type RefObject } from "react";
import { fitPaper } from "../../lib/dish-paper";

/**
 * Sizes the dish receipt so it looks short: the Quantity row is the last thing above the bottom nav bar
 * (a small gap, then a thin sliver of the details peeking as a hint to pull up), and the dish photo takes
 * the freed height. Writes --dish-rest-fit, --menu-square-fit and --dish-stage-nudge on the screen root.
 */
export function useDishPaperFit(rootRef: RefObject<HTMLDivElement | null>, key: string) {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let frame = 0;
    const fit = () => {
      frame = 0;
      const paper = root.querySelector<HTMLElement>(".menu-item-detail-card");
      const qty = root.querySelector<HTMLElement>(".menu-item-deck__qty");
      const stage = root.querySelector<HTMLElement>(".menu-item-deck__stage");
      const nav = root.querySelector<HTMLElement>(".menu-item-deck__footer .customer-nav-shell");
      if (!paper || !qty || !stage || !nav) return;
      const rootRect = root.getBoundingClientRect();
      const paperRect = paper.getBoundingClientRect();
      const result = fitPaper({
        navTop: nav.getBoundingClientRect().top - rootRect.top,
        stageTop: Number.parseFloat(getComputedStyle(root).paddingTop) || 0,
        // Both rects move together with any lift or transition, so their difference is the paper's own height to Quantity.
        quantityBottom: qty.getBoundingClientRect().bottom - paperRect.top,
        stageWidth: stage.offsetWidth,
      });
      root.style.setProperty("--dish-rest-fit", `${Math.round(result.rest)}px`);
      root.style.setProperty("--menu-square-fit", `${result.square}px`);
      root.style.setProperty("--dish-stage-nudge", `${result.nudge}px`);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(fit); };
    fit();
    const observer = new ResizeObserver(schedule);
    const content = root.querySelector(".menu-item-detail-card__content");
    if (content) observer.observe(content);
    observer.observe(root);
    window.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      if (frame) cancelAnimationFrame(frame);
      root.style.removeProperty("--dish-rest-fit");
      root.style.removeProperty("--menu-square-fit");
      root.style.removeProperty("--dish-stage-nudge");
    };
  }, [rootRef, key]);
}
