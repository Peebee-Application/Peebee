"use client";

import { useEffect, useState } from "react";

import type {RelatedPaidCourseItem} from "../learn-studio-client.js";
export type {RelatedPaidCourseItem} from "../learn-studio-client.js";

/**
 * Shown at the end of a free Customer Explorer course to surface genuinely related,
 * published, approved paid courses from Learn Providers. Handles no-match cleanly without filler.
 */
export function GoDeeperPanel({
  courseId,
  apiBase = "/v1/learn",
  courseHrefPrefix = "/c",
  loadRecommendations,
}: {
  courseId: string;
  apiBase?: string;
  courseHrefPrefix?: string;
  loadRecommendations?: (courseId:string)=>Promise<{recommendations:RelatedPaidCourseItem[]}>;
}) {
  const [items, setItems] = useState<RelatedPaidCourseItem[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    (loadRecommendations?loadRecommendations(courseId):fetch(`${apiBase}/courses/${encodeURIComponent(courseId)}/related-paid`)
      .then((r) => (r.ok ? r.json() : { recommendations: [] })))
      .then((data: { recommendations?: RelatedPaidCourseItem[] }) => {
        if (!active) return;
        setItems(Array.isArray(data.recommendations) ? data.recommendations : []);
        setLoaded(true);
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [courseId, apiBase, loadRecommendations]);

  if (!loaded) return null;

  return (
    <section
      aria-label="Go deeper with professional courses"
      className="space-y-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 text-ink"
    >
      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-ink-500">Go deeper</p>
        <h3 className="text-lg font-black text-ink">Ready for a concrete result with expert guidance?</h3>
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-ink-500">
          No published paid Learn Provider courses closely match this topic yet. You can keep exploring freely or check back as educators publish new courses.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {items.map((item) => (
            <a
              key={item.id}
              href={`${courseHrefPrefix}/${encodeURIComponent(item.slug)}`}
              className="flex flex-col justify-between gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-4 transition hover:border-gold"
            >
              <div className="space-y-1">
                <p className="text-xs font-bold text-ink-500">{item.creatorName}</p>
                <h4 className="text-sm font-black text-ink">{item.title}</h4>
                <p className="line-clamp-2 text-xs text-ink-500">{item.intendedOutcome}</p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs font-bold">
                <span className="text-ink">
                  {item.currency} {item.priceAmount.toLocaleString("en-UG")}
                </span>
                {item.hasFreePreview && (
                  <span className="rounded-full bg-gold/20 px-2.5 py-0.5 text-[11px] font-bold text-ink">
                    Free preview available
                  </span>
                )}
              </div>
            </a>
          ))}
        </div>
      )}
    </section>
  );
}
