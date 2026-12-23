"use client";

/* eslint-disable @next/next/no-img-element */
import {
  CLARION_PRACTICE_MODULE_LABELS,
  filterEnabledPracticeDiscovery,
  type ClarionPracticeModule,
  type PublicClarionPracticeExample,
} from "@peebee/shared";
import { ArrowRight, FlaskConical, LockKeyhole, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import { useChannelsConfig } from "../../lib/channels";
import { openCustomerPractice } from "../../lib/practice/mode";

const MODULE_TABS: readonly { id: "featured" | ClarionPracticeModule; label: string }[] = [
  { id: "featured", label: "Featured" },
  { id: "celebrations", label: "Celebrations" },
  { id: "campaigns", label: "Campaigns" },
  { id: "projects", label: "Projects" },
  { id: "petitions", label: "Petitions" },
  { id: "groups", label: "Groups" },
  { id: "circles", label: "Circles" },
];

function usePracticeDiscovery(module?: ClarionPracticeModule) {
  const { config } = useChannelsConfig();
  const [serverData, setServerData] = useState<{
    enabled: boolean;
    examples: PublicClarionPracticeExample[];
  } | null>(null);

  useEffect(() => {
    let active = true;
    void api
      .clarionPracticeDiscovery(module)
      .then((res) => {
        if (active) setServerData({ enabled: res.enabled, examples: res.examples });
      })
      .catch(() => {
        // Fall back to shared catalogue filtered by public channels config.
      });
    return () => {
      active = false;
    };
  }, [module]);

  return useMemo(() => {
    if (serverData) return serverData;
    const enabled = config?.practiceDiscovery?.enabled ?? true;
    const disabledIds = config?.practiceDiscovery?.disabledExamples ?? [];
    return {
      enabled,
      examples: filterEnabledPracticeDiscovery({ enabled, disabledIds }, module),
    };
  }, [serverData, config, module]);
}

export function ClarionLivePracticeDiscovery({
  module,
  compact = false,
}: {
  module?: ClarionPracticeModule;
  compact?: boolean;
}) {
  const { enabled, examples } = usePracticeDiscovery(module);
  const [tab, setTab] = useState<"featured" | ClarionPracticeModule>("featured");

  const visible = useMemo(() => {
    if (module) return examples;
    if (tab === "featured") {
      const featured = examples.filter((item) => item.featuredOnHome);
      return featured.length > 0 ? featured : examples.slice(0, 8);
    }
    return examples.filter((item) => item.module === tab);
  }, [examples, module, tab]);

  if (!enabled || examples.length === 0) return null;

  const heading = module
    ? `Try ${CLARION_PRACTICE_MODULE_LABELS[module]} in Practice`
    : "Explore Clarion in Practice";

  const subcopy = module
    ? `Interactive fictional ${CLARION_PRACTICE_MODULE_LABELS[module].toLowerCase()} examples. No real payments, invitations, signatures, or live records are affected.`
    : "Try complete interactive examples across every Clarion module in safe Practice Mode. Practice examples are separate from live listings and totals.";

  return (
    <section
      aria-label={heading}
      data-practice-discovery={module ?? "home"}
      className={compact ? "mt-6 space-y-3" : "space-y-3"}
    >
      <div className="clr-sec">
        <h2 className="flex items-center gap-2">
          <FlaskConical size={18} aria-hidden />
          {heading}
        </h2>
        <span className="clr-mini-chip">
          <Sparkles size={12} aria-hidden /> Practice Mode
        </span>
      </div>
      <p className="text-sm text-ink-500">{subcopy}</p>

      {!module && (
        <div className="filter-bar" role="tablist" aria-label="Practice example categories">
          {MODULE_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      <div className={module ? "grid grid-cols-1 gap-3 sm:grid-cols-2" : "clr-rail clr-rail--wide"}>
        {visible.map((item) => (
          <article
            key={item.id}
            data-practice-example-id={item.id}
            data-practice-classification={item.classification}
            className="clr-card flex flex-col overflow-hidden text-left"
          >
            <div className="clr-cover">
              <img src={item.image} alt={item.alt} loading="lazy" />
              <span className="clr-glass-chip">
                <FlaskConical size={13} aria-hidden />
                {item.badge}
              </span>
              {item.visibility !== "public" && (
                <span className="clr-glass-chip clr-glass-chip--right">
                  <LockKeyhole size={12} aria-hidden />
                  {item.visibilityBadge}
                </span>
              )}
            </div>
            <div className="clr-body flex flex-1 flex-col justify-between gap-2">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="clr-mini-chip">{item.subtypeLabel}</span>
                  <span className="clr-meta">{item.metricLabel}</span>
                </div>
                <h3 className="clr-title">{item.title}</h3>
                <p className="text-xs leading-relaxed text-ink-500">{item.summary}</p>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  className="clr-btn clr-btn--gold w-full justify-center"
                  onClick={() => openCustomerPractice(item.practiceHref)}
                >
                  Explore in Practice <ArrowRight size={15} aria-hidden />
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
