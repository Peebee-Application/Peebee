"use client";

import React, { useState } from "react";
import {
  Award,
  Check,
  CheckCircle2,
  ChevronRight,
  Printer,
  RotateCcw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import type {
  AssessmentRecord,
  ConditionMode,
  CourseSlideV2,
  SelectedElementTarget,
  SlideItem,
} from "../ai/providers.js";
import type { AttributionEntry, GradeSummary } from "./grading.js";
import { SlideChartRenderer } from "./SlideChartRenderer.js";
import { SlideMediaFrame } from "./SlideMediaFrame.js";
import { UnifiedIcon } from "./UnifiedIcon.js";
import {
  AdaptiveTemplateRenderer,
  BranchingScenario,
  DynamicQuizPlayer,
  ExplorerMap,
  PlayableNarratedLesson,
  TEMPLATE_REGISTRY,
  VariableExplorer,
  type AdaptiveTemplateId,
  type TemplateEvidenceEvent,
} from "../learn-templates/index.js";

const CANONICAL_ADAPTIVE_IDS = new Set<string>(TEMPLATE_REGISTRY.map((t) => t.templateId));

interface SlideRendererProps {
  slide: CourseSlideV2;
  stageNumber: number;
  conditionMode: ConditionMode;
  isStudioMode: boolean;
  isPlaying: boolean;
  bindingCueId: string | null;
  activeHighlightIndex: number | null;
  activeHotspotIndex: number | null;
  onSelectHotspot: (index: number | null) => void;
  onSelectElement: (target: SelectedElementTarget) => void;
  onBindCard?: (index: number) => void;
  onJumpToCueByHighlight?: (index: number) => void;
  pollSelection: string | null;
  onVotePoll: (optionId: string, followUpCaption: string) => void;
  decisionSelection: string | null;
  onSelectDecision: (choiceId: string) => void;
  checkedItems: Record<string, boolean>;
  onToggleCheck: (id: string) => void;
  assessmentRecord?: AssessmentRecord;
  onAnswerQuiz: (stageNumber: number, questionId: string, optionId: string) => void;
  onSubmitQuiz: (stageNumber: number, totalQuestions: number) => void;
  onResetQuiz: (stageNumber: number) => void;
  onJumpToStage: (stageNumber: number) => void;
  gradeSummary: GradeSummary;
  attributions: AttributionEntry[];
  onEvidence?: (event: TemplateEvidenceEvent) => void;
}

export const SlideRenderer: React.FC<SlideRendererProps> = ({
  slide,
  stageNumber,
  conditionMode,
  isStudioMode,
  bindingCueId,
  activeHighlightIndex,
  activeHotspotIndex,
  onSelectHotspot,
  onSelectElement,
  onBindCard,
  onJumpToCueByHighlight,
  pollSelection,
  onVotePoll,
  decisionSelection,
  onSelectDecision,
  checkedItems,
  onToggleCheck,
  assessmentRecord,
  onAnswerQuiz,
  onSubmitQuiz,
  onResetQuiz,
  onJumpToStage,
  gradeSummary,
  attributions,
  onEvidence,
}) => {
  const [cheatTab, setCheatTab] = useState<"takeaways" | "checklist" | "sources">(slide.checklist?.length?"checklist":"takeaways");
  const [tappedIndex, setTappedIndex] = useState<number | null>(null);
  const [lastSlideId, setLastSlideId] = useState<string>(slide.id);
  if (lastSlideId !== slide.id) {
    setLastSlideId(slide.id);
    setTappedIndex(null);
    setCheatTab(slide.checklist?.length?"checklist":"takeaways");
  }
  const isLight = conditionMode === "daylight";
  const items = slide.items ?? [];
  const effectiveActiveIndex = activeHighlightIndex ?? tappedIndex;

  // When a card is active (via narration or tap), switch the main hero image above to that card's image
  const activeItem = effectiveActiveIndex !== null ? items[effectiveActiveIndex] : null;
  const displayMedia = activeItem?.imageUrl
    ? {
        ...(slide.media ?? { kind: "stock" as const, alt: activeItem.title, focalPoint: { x: 50, y: 50 } }),
        url: activeItem.imageUrl,
        alt: activeItem.imageSource?.alt || activeItem.title,
        ...(activeItem.imageSource ? { kind: "stock" as const, sourceProvider: activeItem.imageSource.id.startsWith("met-")?"met-open-access" as const:"wikimedia" as const,
          attribution: activeItem.imageSource.attribution, licenseUrl: activeItem.imageSource.licenseUrl } : {}),
      }
    : slide.media;

  // Native Peebee Home Page UI tokens (matches apps/customer & apps/learn home screens)
  const cardSurface = isLight
    ? "bg-white border-black/[0.08] text-[#0A0A0A] shadow-[0_4px_16px_rgba(10,10,10,0.05)]"
    : "bg-[#1C1C1C] border-white/[0.09] text-[#F5F5F5]";
  const cardActive = isLight
    ? "bg-white border-[#C9A227] ring-2 ring-[#C9A227] text-[#0A0A0A] shadow-[0_8px_22px_-8px_rgba(201,162,39,0.55)]"
    : "bg-[#221D10] border-[#C9A227] ring-2 ring-[#C9A227] text-[#F5F5F5] shadow-[0_8px_22px_-8px_rgba(201,162,39,0.45)]";
  const mutedText = isLight ? "text-[#5C6670]" : "text-[#A6A6A6]";
  const subtlePill = isLight ? "bg-black/[0.05] text-[#5C6670]" : "bg-white/[0.08] text-[#BDBDBD]";
  // Strictly Peebee Black or Gold icons depending on mode & active state
  const iconChipBase = isLight ? "bg-[#C9A227]/15 text-[#0A0A0A]" : "bg-[#C9A227]/15 text-[#C9A227]";
  const iconChipActive = "bg-[#C9A227] text-[#0A0A0A]";

  const handleCardClick = (index: number) => {
    if (isStudioMode) {
      if (bindingCueId && onBindCard) {
        onBindCard(index);
      } else {
        onSelectElement({ kind: "item", index });
      }
    } else {
      setTappedIndex(index);
      onJumpToCueByHighlight?.(index);
    }
  };

  const getItemCardClass = (index: number) => {
    const isActive = effectiveActiveIndex === index;
    const isDimmed = effectiveActiveIndex !== null && effectiveActiveIndex !== index;
    const base = isActive ? cardActive : cardSurface;
    return `${base} ${isDimmed ? "opacity-60" : "opacity-100"} transition-all duration-200 ${
      isStudioMode && bindingCueId ? "cursor-crosshair hover:ring-2 hover:ring-[#C9A227]" : "cursor-pointer"
    }`;
  };

  const renderSectionKicker = () => (
    <div
      onClick={(e) => {
        if (isStudioMode) {
          e.stopPropagation();
          onSelectElement({ kind: "slide" });
        }
      }}
      className={`space-y-1 ${isStudioMode ? "cursor-pointer" : ""}`}
    >
      <span className="inline-flex items-center rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
        {slide.tag}
      </span>
      {slide.subtitle && (
        <p className={`text-sm leading-relaxed ${mutedText} pt-0.5`}>
          {slide.subtitle}
        </p>
      )}
    </div>
  );

  const renderPeebeeItemRow = (item: SlideItem, idx: number, badgeOverride?: string) => {
    const isActive = effectiveActiveIndex === idx;
    const badge = badgeOverride ?? item.badge ?? String(idx + 1).padStart(2, "0");
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleCardClick(idx)}
        className={`w-full text-left rounded-[22px] border p-4 flex items-center gap-3.5 ${getItemCardClass(idx)}`}
      >
        <div
          className={`w-11 h-11 rounded-2xl shrink-0 flex items-center justify-center font-extrabold text-sm transition-colors ${
            isActive ? iconChipActive : iconChipBase
          }`}
        >
          {item.icon ? (
            <UnifiedIcon
              icon={item.icon}
              size={20}
              className={isActive ? "text-[#0A0A0A]" : isLight ? "text-[#0A0A0A]" : "text-[#C9A227]"}
            />
          ) : (
            <span className="font-mono-tabular">{badge}</span>
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[15px] font-bold leading-snug">{item.title}</h3>
            {item.meta && (
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0 ${subtlePill}`}>
                {item.meta}
              </span>
            )}
          </div>
          {item.subtitle && (
            <p className={`text-[13px] leading-relaxed ${mutedText}`}>
              {item.subtitle}
            </p>
          )}
        </div>
      </button>
    );
  };

  // ================= ALL 40 ADAPTIVE TEMPLATES =================
  if (slide.template === "playable_narrated_lesson" && slide.narratedLesson) {
    return (
      <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24">
        <PlayableNarratedLesson data={slide.narratedLesson} blockId={slide.id} onEvidence={onEvidence} />
      </div>
    );
  }

  if (slide.template === "explorer_map" && slide.explorerMap) {
    return (
      <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24">
        <ExplorerMap data={slide.explorerMap} blockId={slide.id} onEvidence={onEvidence} />
      </div>
    );
  }

  if (slide.template === "variable_explorer" && slide.variableExplorer) {
    return (
      <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24">
        <VariableExplorer data={slide.variableExplorer} blockId={slide.id} onEvidence={onEvidence} />
      </div>
    );
  }

  if (slide.template === "branching_scenario" && slide.branchingScenario) {
    return (
      <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24">
        <BranchingScenario data={slide.branchingScenario} blockId={slide.id} onEvidence={onEvidence} />
      </div>
    );
  }

  if (
    (slide.template === "quick_knowledge_check" ||
      slide.template === "diagnostic_check" ||
      slide.template === "exam_simulator") &&
    slide.dynamicQuiz
  ) {
    return (
      <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24">
        <DynamicQuizPlayer data={slide.dynamicQuiz} blockId={slide.id} onEvidence={onEvidence} />
      </div>
    );
  }

  if (CANONICAL_ADAPTIVE_IDS.has(slide.template) && slide.adaptivePayload) {
    return (
      <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24">
        <AdaptiveTemplateRenderer
          templateId={slide.template as AdaptiveTemplateId}
          payload={slide.adaptivePayload}
          blockId={slide.id}
          onEvidence={onEvidence}
        />
      </div>
    );
  }

  // ================= LEGACY FALLBACK FIXES: TEXT_IMAGE_SPLIT & CARDS_GROUP =================
  if (slide.template === "text_image_split") {
    return (
      <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24 space-y-4">
        {renderSectionKicker()}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-start">
          <div className="w-full aspect-[16/10] rounded-[24px] overflow-hidden border border-black/10 dark:border-white/10 shadow-sm relative">
            <SlideMediaFrame
              media={displayMedia}
              theme="amber"
              conditionMode={conditionMode}
              fallbackIcon={items[0]?.icon}
              fallbackTitle={slide.subtitle}
              activeHotspotIndex={activeHotspotIndex}
              onSelectHotspot={onSelectHotspot}
              isStudioMode={isStudioMode}
              onClickFrame={isStudioMode ? () => onSelectElement({ kind: "media" }) : undefined}
              className="w-full h-full"
            />
          </div>
          <div className="space-y-2.5">
            {items.map((item, idx) => renderPeebeeItemRow(item, idx))}
          </div>
        </div>
      </div>
    );
  }

  if (slide.template === "cards_group") {
    return (
      <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24 space-y-4">
        {renderSectionKicker()}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {items.map((item, idx) => renderPeebeeItemRow(item, idx))}
        </div>
      </div>
    );
  }

  // ================= 0. EDITABLE CHART VISUAL =================
  if (slide.template === "chart_visual" && slide.chart) {
    return (
      <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24 space-y-4">
        {renderSectionKicker()}
        <SlideChartRenderer chart={slide.chart} />
        {slide.subtitle && <p className={`text-sm leading-relaxed ${mutedText}`}>{slide.subtitle}</p>}
      </div>
    );
  }

  // ================= 1. HERO COVER =================
  if (slide.template === "hero_cover") {
    return (
      <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24 space-y-4">
        {renderSectionKicker()}

        {/* Home-page 16:10 rounded media frame */}
        <div className="w-full aspect-[16/10] max-h-60 rounded-[24px] overflow-hidden border border-black/10 dark:border-white/10 shadow-sm relative">
          <SlideMediaFrame
            media={displayMedia}
            theme="amber"
            conditionMode={conditionMode}
            fallbackIcon={items[0]?.icon}
            fallbackTitle={slide.subtitle}
            kenBurns
            activeHotspotIndex={activeHotspotIndex}
            onSelectHotspot={onSelectHotspot}
            isStudioMode={isStudioMode}
            onClickFrame={isStudioMode ? () => onSelectElement({ kind: "media" }) : undefined}
            className="w-full h-full"
          />
        </div>

        {/* Clean stacked key points — never truncated mini-pills */}
        {items.length > 0 && (
          <div className="space-y-2.5">
            {items.map((item, idx) => renderPeebeeItemRow(item, idx))}
          </div>
        )}
      </div>
    );
  }

  // ================= 2. POINTERS GRID / PROCESS FLOW / TIMELINE =================
  if (
    slide.template === "pointers_grid" ||
    slide.template === "process_flow" ||
    slide.template === "timeline_story"
  ) {
    const showMedia = Boolean(displayMedia?.url && !/svg-diagram/i.test(displayMedia.attribution || ""));
    return (
      <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24 space-y-3.5">
        {renderSectionKicker()}

        {showMedia && (
          <div className="w-full aspect-[16/9] max-h-48 rounded-[22px] overflow-hidden border border-black/10 dark:border-white/10 relative">
            <SlideMediaFrame
              media={displayMedia}
              theme="amber"
              conditionMode={conditionMode}
              fallbackIcon={items[0]?.icon}
              activeHotspotIndex={activeHotspotIndex}
              onSelectHotspot={onSelectHotspot}
              isStudioMode={isStudioMode}
              onClickFrame={isStudioMode ? () => onSelectElement({ kind: "media" }) : undefined}
              className="w-full h-full"
            />
          </div>
        )}

        {slide.template === "pointers_grid" ? (
          <div className="grid grid-cols-2 gap-2.5">
            {items.map((item, idx) => (
              <div
                key={item.id ?? idx}
                className={`flex flex-col gap-1.5 rounded-[20px] border p-3.5 ${cardSurface}`}
              >
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-[#C9A227]/15 text-[11px] font-black text-[#9A7815] dark:text-[#E0B93D]">
                  {item.badge || `0${idx + 1}`}
                </span>
                <p className="text-[13px] font-extrabold leading-snug">{item.title}</p>
                {item.subtitle && (
                  <p className="text-[11px] leading-snug opacity-75">{item.subtitle}</p>
                )}
              </div>
            ))}
          </div>
        ) : slide.template === "process_flow" ? (
          <div className="relative space-y-2.5 pl-4 before:absolute before:bottom-4 before:left-[15px] before:top-4 before:w-0.5 before:bg-[#C9A227]/40">
            {items.map((item, idx) => (
              <div key={item.id ?? idx} className="relative flex items-start gap-3">
                <span className="relative z-10 -ml-4 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#C9A227] text-xs font-black text-black shadow-sm">
                  {idx + 1}
                </span>
                <div className={`min-w-0 flex-1 rounded-[18px] border px-3.5 py-2.5 ${cardSurface}`}>
                  <p className="text-[13px] font-extrabold leading-snug">{item.title}</p>
                  {item.subtitle && (
                    <p className="mt-0.5 text-[11px] leading-snug opacity-75">{item.subtitle}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="relative space-y-2.5 pl-5 before:absolute before:bottom-3 before:left-[7px] before:top-3 before:w-0.5 before:bg-[#C9A227]/35">
            {items.map((item, idx) => (
              <div key={item.id ?? idx} className="relative">
                <span className="absolute -left-[18px] top-4 h-3 w-3 rounded-full border-2 border-[#C9A227] bg-[rgb(var(--surface-card,255_255_255))]" />
                {renderPeebeeItemRow(item, idx, item.badge)}
              </div>
            ))}
          </div>
        )}

        {/* Optional Decision Card on Timeline / Deep Dive */}
        {slide.decision && (
          <div className={`rounded-[22px] border p-4 space-y-3 ${cardSurface}`}>
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
              Quick Decision
            </div>
            <p className="text-sm font-bold leading-snug">{slide.decision.prompt}</p>
            <div className="space-y-2">
              {slide.decision.choices.map((ch) => {
                const chosen = decisionSelection === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => onSelectDecision(ch.id)}
                    className={`w-full text-left rounded-2xl border px-4 py-3 text-sm font-semibold transition ${
                      chosen
                        ? ch.isBest
                          ? "border-[#1B7A4E] bg-[#1B7A4E]/15 text-[#1B7A4E] dark:text-[#3EC480]"
                          : "border-rose-500 bg-rose-500/15 text-rose-600 dark:text-rose-400"
                        : cardSurface
                    }`}
                  >
                    <div>{ch.label}</div>
                    {chosen && <p className="mt-1 text-xs font-normal opacity-90">{ch.feedback}</p>}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ================= 3. SPLIT SPOTLIGHT =================
  if (slide.template === "split_spotlight") {
    return (
      <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24 space-y-3.5">
        {renderSectionKicker()}

        <div className="w-full aspect-[16/10] max-h-56 rounded-[24px] overflow-hidden border border-black/10 dark:border-white/10 shadow-sm relative">
          <SlideMediaFrame
            media={displayMedia}
            theme="amber"
            conditionMode={conditionMode}
            fallbackIcon={items[0]?.icon}
            fallbackTitle={slide.subtitle}
            activeHotspotIndex={activeHotspotIndex}
            onSelectHotspot={onSelectHotspot}
            isStudioMode={isStudioMode}
            onClickFrame={isStudioMode ? () => onSelectElement({ kind: "media" }) : undefined}
            className="w-full h-full"
          />
        </div>

        <div className="space-y-2.5">
          {items.map((item, idx) => renderPeebeeItemRow(item, idx))}
        </div>
      </div>
    );
  }

  // ================= 4. STAT IMPACT =================
  if (slide.template === "stat_impact") {
    const showMedia = Boolean(displayMedia?.url && !/svg-diagram/i.test(displayMedia.attribution || ""));
    return (
      <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24 space-y-4">
        {renderSectionKicker()}

        {showMedia && (
          <div className="w-full aspect-[16/9] max-h-48 rounded-[22px] overflow-hidden border border-black/10 dark:border-white/10 relative">
            <SlideMediaFrame
              media={displayMedia}
              theme="amber"
              conditionMode={conditionMode}
              fallbackIcon={items[0]?.icon}
              activeHotspotIndex={activeHotspotIndex}
              onSelectHotspot={onSelectHotspot}
              isStudioMode={isStudioMode}
              onClickFrame={isStudioMode ? () => onSelectElement({ kind: "media" }) : undefined}
              className="w-full h-full"
            />
          </div>
        )}

        {slide.statValue ? (
          <>
            <div className={`rounded-[24px] border p-6 text-center space-y-1.5 ${cardSurface}`}>
              <div className="flex items-baseline justify-center gap-1.5">
                <span className="text-5xl font-black tracking-tight text-[#C9A227] font-mono-tabular">
                  {slide.statValue}
                </span>
                {slide.statUnit && (
                  <span className="text-xl font-extrabold text-[#9A7815] dark:text-[#E0B93D]">
                    {slide.statUnit}
                  </span>
                )}
              </div>
              {slide.statLabel && (
                <p className={`text-sm font-semibold ${mutedText}`}>{slide.statLabel}</p>
              )}
            </div>
            <div className="space-y-2.5">
              {items.map((item, idx) => renderPeebeeItemRow(item, idx))}
            </div>
          </>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {items.slice(0, 4).map((item, idx) => {
              const metricMatch = item.subtitle?.match(/(\d+(?:\s*[-–]\s*\d+)?\s*(?:%|°[CF]|x|hrs?|min|days?|weeks?|kg|g)?)/i);
              const statHighlight = metricMatch?.[1]?.trim();
              return (
                <div
                  key={item.id ?? idx}
                  className={`rounded-[20px] border p-3.5 text-center space-y-1 ${cardSurface} ${
                    idx === 2 && items.length === 3 ? "col-span-2" : ""
                  }`}
                >
                  {statHighlight && (
                    <div className="text-2xl font-black tracking-tight text-[#C9A227] font-mono-tabular">
                      {statHighlight}
                    </div>
                  )}
                  <p className="text-xs font-extrabold leading-snug">{item.title}</p>
                  {item.subtitle && (
                    <p className={`text-[11px] leading-snug ${mutedText}`}>{item.subtitle}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ================= 5. MYTH VS FACT =================
  if (slide.template === "myth_vs_fact") {
    const showMedia = Boolean(displayMedia?.url && !/svg-diagram/i.test(displayMedia.attribution || ""));
    return (
      <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24 space-y-3.5">
        {renderSectionKicker()}

        {showMedia && (
          <div className="w-full aspect-[16/9] max-h-48 rounded-[22px] overflow-hidden border border-black/10 dark:border-white/10 relative">
            <SlideMediaFrame
              media={displayMedia}
              theme="amber"
              conditionMode={conditionMode}
              fallbackIcon={items[0]?.icon}
              activeHotspotIndex={activeHotspotIndex}
              onSelectHotspot={onSelectHotspot}
              isStudioMode={isStudioMode}
              onClickFrame={isStudioMode ? () => onSelectElement({ kind: "media" }) : undefined}
              className="w-full h-full"
            />
          </div>
        )}

        <div className="space-y-2.5">
          {items.map((item, idx) => {
            const isActive = effectiveActiveIndex === idx;
            const isNegative = item.variant === "negative" || /myth|don't/i.test(item.badge || "");
            const isPositive = item.variant === "positive" || /fact|do\b/i.test(item.badge || "");
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleCardClick(idx)}
                className={`w-full text-left rounded-[22px] border p-4 flex items-center gap-3.5 ${getItemCardClass(idx)}`}
              >
                <div
                  className={`w-11 h-11 rounded-2xl shrink-0 flex items-center justify-center font-extrabold text-sm transition-colors ${
                    isActive ? iconChipActive : iconChipBase
                  }`}
                >
                  {item.icon ? (
                    <UnifiedIcon
                      icon={item.icon}
                      size={20}
                      className={isActive ? "text-[#0A0A0A]" : isLight ? "text-[#0A0A0A]" : "text-[#C9A227]"}
                    />
                  ) : (
                    <span>{isNegative ? "✗" : isPositive ? "✓" : idx + 1}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold uppercase ${
                      isNegative
                        ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                        : isPositive
                          ? "bg-[#1B7A4E]/15 text-[#1B7A4E] dark:text-[#3EC480]"
                          : subtlePill
                    }`}
                  >
                    {isNegative ? "✗ Myth" : isPositive ? "✓ Fact" : item.badge || `Point ${idx + 1}`}
                  </span>
                  <h3 className="text-[15px] font-bold leading-snug">{item.title}</h3>
                  {item.subtitle && (
                    <p className={`text-[13px] leading-relaxed ${mutedText}`}>{item.subtitle}</p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // ================= 6. INTERACTIVE POLL =================
  if (slide.template === "interactive_poll" && slide.poll) {
    const totalVotes =
      slide.poll.options.reduce((s, o) => s + o.votes, 0) + (pollSelection ? 1 : 0);

    return (
      <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24 space-y-4">
        {renderSectionKicker()}

        <div className={`rounded-[24px] border p-5 space-y-4 ${cardSurface}`}>
          <h3 className="text-base font-extrabold leading-snug">{slide.poll.question}</h3>

          <div className="space-y-2.5">
            {slide.poll.options.map((opt) => {
              const selected = pollSelection === opt.id;
              const votes = opt.votes + (selected ? 1 : 0);
              const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;

              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onVotePoll(opt.id, opt.followUpCaption)}
                  className={`w-full text-left rounded-2xl border p-3.5 transition-all ${
                    selected ? cardActive : cardSurface
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-sm font-bold">
                    <span>{opt.label}</span>
                    {pollSelection && (
                      <span className="font-mono-tabular text-xs font-extrabold text-[#9A7815] dark:text-[#E0B93D]">
                        {pct}%
                      </span>
                    )}
                  </div>
                  {pollSelection && (
                    <div className="mt-2 h-2 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#C9A227] transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ================= 7. SCENARIO QUIZ & FINAL EXAM =================
  if (slide.template === "scenario_quiz") {
    const questions = slide.quiz ?? [];
    const answers = assessmentRecord?.answers ?? {};
    const submitted = Boolean(assessmentRecord?.submitted);
    const answeredCount = Object.keys(answers).length;
    const scorePct =
      submitted && assessmentRecord && assessmentRecord.total > 0
        ? Math.round((assessmentRecord.correct / assessmentRecord.total) * 100)
        : null;

    return (
      <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24 space-y-4">
        {renderSectionKicker()}

        {/* Final Exam / Quiz Result Summary Banner */}
        {submitted && scorePct !== null && (
          <div
            className={`rounded-[24px] border p-5 space-y-2 ${
              stageNumber === 10 && gradeSummary.failedHardFloor
                ? "border-rose-500/40 bg-rose-500/10"
                : scorePct >= 50
                  ? "border-[#1B7A4E]/40 bg-[#1B7A4E]/10"
                  : "border-[#C9A227]/50 bg-[#C9A227]/15"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-extrabold text-base">
                {stageNumber === 10 && gradeSummary.failedHardFloor ? (
                  <>
                    <ShieldAlert className="w-5 h-5 text-rose-500" />
                    <span>Below 40% Final Floor</span>
                  </>
                ) : (
                  <>
                    <Award className="w-5 h-5 text-[#C9A227]" />
                    <span>
                      Score: {scorePct}% ({assessmentRecord?.correct}/{assessmentRecord?.total})
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => onResetQuiz(stageNumber)}
                className="inline-flex items-center gap-1 rounded-full bg-black/10 dark:bg-white/10 px-3 py-1 text-xs font-bold"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retry
              </button>
            </div>
            {stageNumber === 10 && (
              <p className={`text-xs font-semibold ${mutedText}`}>
                Composite Course Grade: {gradeSummary.weightedScore}% ·{" "}
                {gradeSummary.status === "distinction"
                  ? "Pass with Distinction"
                  : gradeSummary.status === "merit"
                    ? "Pass with Merit"
                    : gradeSummary.status === "pass"
                      ? "Pass"
                      : "Review weak areas & retry"}
              </p>
            )}
          </div>
        )}

        {/* Questions */}
        <div className="space-y-3.5">
          {questions.map((q, qi) => {
            const chosenId = answers[q.id];
            const isCorrect = submitted && chosenId === q.correctOptionId;
            return (
              <div key={q.id} className={`rounded-[24px] border p-4 space-y-3 ${cardSurface}`}>
                <div className="space-y-1">
                  {q.scenario && (
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
                      {q.scenario}
                    </div>
                  )}
                  <h3 className="text-[15px] font-bold leading-snug">
                    {qi + 1}. {q.prompt}
                  </h3>
                </div>

                <div className="space-y-2">
                  {q.options.map((opt) => {
                    const selected = chosenId === opt.id;
                    const optCorrect = submitted && opt.id === q.correctOptionId;
                    const optWrong = submitted && selected && opt.id !== q.correctOptionId;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={submitted}
                        onClick={() => onAnswerQuiz(stageNumber, q.id, opt.id)}
                        className={`w-full text-left rounded-2xl border px-3.5 py-3 flex items-center gap-3 text-sm font-semibold transition ${
                          optCorrect
                            ? "border-[#1B7A4E] bg-[#1B7A4E]/15 text-[#1B7A4E] dark:text-[#3EC480]"
                            : optWrong
                              ? "border-rose-500 bg-rose-500/15 text-rose-600 dark:text-rose-400"
                              : selected
                                ? cardActive
                                : cardSurface
                        }`}
                      >
                        <span
                          className={`w-7 h-7 rounded-xl shrink-0 flex items-center justify-center text-xs font-black ${
                            selected ? "bg-[#C9A227] text-[#0A0A0A]" : subtlePill
                          }`}
                        >
                          {opt.label}
                        </span>
                        <span className="flex-1 leading-snug">{opt.text}</span>
                        {optCorrect && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                        {optWrong && <XCircle className="w-4 h-4 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                {submitted && (
                  <div className="pt-2 border-t border-black/10 dark:border-white/10 space-y-2">
                    <p className={`text-xs leading-relaxed ${mutedText}`}>
                      <strong className={isCorrect ? "text-[#1B7A4E] dark:text-[#3EC480]" : "text-rose-500"}>
                        {isCorrect ? "Correct: " : "Explanation: "}
                      </strong>
                      {q.explanation}
                    </p>
                    {!isCorrect && (
                      <button
                        type="button"
                        onClick={() => onJumpToStage(q.remediationStage)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#C9A227]/20 px-3 py-1.5 text-xs font-extrabold text-[#9A7815] dark:text-[#E0B93D]"
                      >
                        <span>Review {q.remediationLabel}</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {!submitted && questions.length > 0 && (
          <button
            type="button"
            disabled={answeredCount < questions.length}
            onClick={() => onSubmitQuiz(stageNumber, questions.length)}
            className="w-full min-h-12 rounded-2xl bg-[#C9A227] text-[#0A0A0A] text-sm font-extrabold shadow-sm disabled:opacity-40 transition active:scale-[0.99]"
          >
            Check Answers ({answeredCount}/{questions.length})
          </button>
        )}
      </div>
    );
  }

  // ================= 8. CHEAT SHEET & REFERENCES =================
  return (
    <div className="h-full w-full overflow-y-auto studio-scroll px-4 pt-4 pb-24 space-y-4">
      <div className="flex items-start justify-between gap-2">
        {renderSectionKicker()}
        <button
          type="button"
          onClick={() => window.print()}
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold shrink-0 ${subtlePill}`}
        >
          <Printer className="w-3.5 h-3.5" />
          <span>Print</span>
        </button>
      </div>

      {/* Sub-tabs */}
      <div className={`inline-flex rounded-2xl p-1 text-xs font-bold ${subtlePill}`}>
        {(
          [
            { id: "takeaways", label: "Takeaways" },
            ...(slide.checklist?.length ? [{ id: "checklist", label: "Checklist" }] : []),
            { id: "sources", label: "Sources" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setCheatTab(t.id as "takeaways" | "checklist" | "sources")}
            aria-pressed={cheatTab === t.id}
            className={`px-3.5 py-1.5 rounded-xl transition ${
              cheatTab === t.id ? "bg-[#C9A227] text-[#0A0A0A]" : ""
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {cheatTab === "takeaways" && (
        <div className="space-y-2.5">
          {items.map((item, idx) => renderPeebeeItemRow(item, idx))}
        </div>
      )}

      {cheatTab === "checklist" && slide.checklist && (
        <div className="space-y-2.5">
          {slide.checklist.map((item) => {
            const done = Boolean(checkedItems[item.id]);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onToggleCheck(item.id)}
                aria-pressed={done}
                className={`w-full text-left rounded-[22px] border p-4 flex items-center gap-3 ${
                  done ? cardActive : cardSurface
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-lg shrink-0 flex items-center justify-center border ${
                    done
                      ? "bg-[#C9A227] border-[#C9A227] text-[#0A0A0A]"
                      : "border-black/20 dark:border-white/25"
                  }`}
                >
                  {done && <Check className="w-4 h-4 stroke-[3]" />}
                </span>
                <span className={`text-sm font-semibold ${done ? "line-through opacity-70" : ""}`}>
                  {item.text}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {cheatTab === "sources" && (
        <div className="space-y-2.5">
          {(slide.sources ?? []).map((src, i) => (
            <div key={i} className={`rounded-[22px] border p-4 space-y-1 ${cardSurface}`}>
              <div className="text-sm font-bold">{src.title}</div>
              <div className="text-xs font-semibold text-[#9A7815] dark:text-[#E0B93D]">{src.org}</div>
              <p className={`text-xs leading-relaxed ${mutedText}`}>{src.note}</p>
            </div>
          ))}
          {attributions.map((attr, i) => (
            <div key={`attr-${i}`} className={`rounded-[22px] border p-3.5 text-xs space-y-0.5 ${cardSurface}`}>
              <div className="font-bold">{attr.slideTitle}</div>
              <div className={mutedText}>{attr.attribution}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
