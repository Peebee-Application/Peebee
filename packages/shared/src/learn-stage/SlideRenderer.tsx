"use client";

import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  ChevronRight,
  Printer,
  RotateCcw,
  ShieldAlert,
  Volume2,
  XCircle,
} from 'lucide-react';
import type {
  AssessmentRecord,
  ConditionMode,
  CourseSlideV2,
  SelectedElementTarget,
  SlideItem,
  SlideTheme,
} from '../ai/providers.js';
import type { AttributionEntry, GradeSummary } from './grading.js';
import { SlideMediaFrame } from './SlideMediaFrame.js';
import { UnifiedIcon } from './UnifiedIcon.js';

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
}

interface ThemeTokens {
  surface: string;
  card: string;
  cardActive: string;
  cardMuted: string;
  border: string;
  accentText: string;
  accentBg: string;
  accentSolid: string;
  headingText: string;
  bodyText: string;
  mutedText: string;
}

function getThemeTokens(theme: SlideTheme, conditionMode: ConditionMode): ThemeTokens {
  // Peebee signature Warm Ivory Paper canvas in Daylight or default clean light look
  const isDaylight = conditionMode === 'daylight' || theme === 'daylight';
  if (isDaylight) {
    return {
      surface: 'bg-[#F7F5EE] text-[#141310]',
      card: 'bg-white border-[#E5DFCE] text-[#141310]',
      cardActive:
        'bg-[#FDF9EC] border-[#C99D2B] ring-2 ring-[#C99D2B]/35 text-[#141310] shadow-md scale-[1.012]',
      cardMuted: 'opacity-55',
      border: 'border-[#E5DFCE]',
      accentText: 'text-[#9F7816]',
      accentBg: 'bg-[#C99D2B]/14',
      accentSolid: 'bg-[#C99D2B] text-[#141310]',
      headingText: 'text-[#141310]',
      bodyText: 'text-[#34312B]',
      mutedText: 'text-[#6B665B]',
    };
  }

  // Peebee Obsidian Charcoal canvas with Peebee Gold primary highlight
  return {
    surface: 'bg-[#141310] text-[#F7F5EE]',
    card: 'bg-[#1E1C17] border-[#2E2A21] text-[#F7F5EE]',
    cardActive:
      'border-[#D6A931] ring-2 ring-[#D6A931]/40 bg-[#2A2416] text-white shadow-lg scale-[1.012]',
    cardMuted: 'opacity-45',
    border: 'border-[#2E2A21]',
    accentText: 'text-[#E5BD4B]',
    accentBg: 'bg-[#D6A931]/16',
    accentSolid: 'bg-[#D6A931] text-[#141310]',
    headingText: 'text-[#FAF8F2]',
    bodyText: 'text-[#DFDACB]',
    mutedText: 'text-[#9C9688]',
  };
}

function getNormalizedItems(slide: CourseSlideV2): SlideItem[] {
  if (slide.items && slide.items.length > 0) return slide.items;
  return [
    {
      id: `${slide.id}-fallback-1`,
      title: slide.title,
      subtitle: slide.subtitle || 'Key concept summary.',
      badge: '01',
      icon: { pack: 'phosphor', name: 'sparkle-duotone', fallbackEmoji: '✨', tone: 'amber' },
    },
  ];
}

const AnimatedStatValue: React.FC<{ value: string; unit?: string }> = ({ value, unit }) => {
  const numeric = Number.parseFloat(value.replace(/[^0-9.]/g, ''));
  const isNumber = !Number.isNaN(numeric);
  const [display, setDisplay] = useState(isNumber ? 0 : value);

  useEffect(() => {
    if (!isNumber) {
      setDisplay(value);
      return;
    }
    let frame = 0;
    const totalFrames = 24;
    const timer = window.setInterval(() => {
      frame += 1;
      const progress = 1 - Math.pow(1 - frame / totalFrames, 3);
      setDisplay(Math.round(numeric * progress));
      if (frame >= totalFrames) {
        window.clearInterval(timer);
        setDisplay(numeric);
      }
    }, 24);
    return () => window.clearInterval(timer);
  }, [value, isNumber, numeric]);

  return (
    <span className="font-display font-bold tracking-tight tabular-nums">
      {display}
      {unit ? <span className="text-[0.46em] font-semibold ml-1 opacity-85">{unit}</span> : null}
    </span>
  );
};

export const SlideRenderer: React.FC<SlideRendererProps> = ({
  slide,
  stageNumber,
  conditionMode,
  isStudioMode,
  isPlaying,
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
}) => {
  const theme = slide.theme ?? 'daylight';
  const tokens = getThemeTokens(theme, conditionMode);
  const items = getNormalizedItems(slide);
  const [cheatTab, setCheatTab] = useState<'takeaways' | 'checklist' | 'sources'>('takeaways');
  const [activeQuizIdx, setActiveQuizIdx] = useState(0);

  useEffect(() => {
    setActiveQuizIdx(0);
    setCheatTab('takeaways');
  }, [slide.id]);

  const handleCardClick = (idx: number) => {
    if (isStudioMode && bindingCueId && onBindCard) {
      onBindCard(idx);
      return;
    }
    if (isStudioMode) {
      onSelectElement({ kind: 'item', index: idx });
      return;
    }
    if (onJumpToCueByHighlight) {
      onJumpToCueByHighlight(idx);
    }
  };

  const getCardStateClass = (idx: number) => {
    const isHighlighted = activeHighlightIndex === idx;
    const isDimmed = activeHighlightIndex !== null && !isHighlighted;
    const bindingOutline =
      isStudioMode && bindingCueId
        ? 'ring-2 ring-dashed ring-[#D6A931] cursor-crosshair'
        : isStudioMode
          ? 'hover:border-[#D6A931]/70 cursor-pointer'
          : 'cursor-pointer';

    return `${isHighlighted ? tokens.cardActive : tokens.card} ${
      isDimmed ? tokens.cardMuted : ''
    } ${bindingOutline} transition-all duration-200`;
  };

  const renderSpeakingIndicator = (idx: number) =>
    isPlaying && activeHighlightIndex === idx ? (
      <Volume2 className={`w-3.5 h-3.5 shrink-0 ${tokens.accentText}`} aria-hidden="true" />
    ) : null;

  const renderHeader = (compact = false) => (
    <div
      onClick={(e) => {
        if (isStudioMode) {
          e.stopPropagation();
          onSelectElement({ kind: 'slide' });
        }
      }}
      className={`shrink-0 ${isStudioMode ? 'cursor-pointer hover:opacity-90' : ''}`}
    >
      <div className={`text-[11px] font-semibold tracking-wide ${tokens.accentText} mb-0.5`}>
        {slide.tag}
      </div>
      <h2
        style={{ textWrap: 'balance' }}
        className={`font-display font-bold tracking-tight ${tokens.headingText} ${
          compact ? 'cq-title-lg' : 'cq-title-xl'
        }`}
      >
        {slide.title}
      </h2>
      {slide.subtitle && !compact && (
        <p className={`cq-subtitle ${tokens.mutedText} mt-0.5 max-w-xl line-clamp-1`}>
          {slide.subtitle}
        </p>
      )}
    </div>
  );

  // ================= 1. HERO COVER =================
  if (slide.template === 'hero_cover') {
    const isDaylight = conditionMode === 'daylight' || theme === 'daylight';
    return (
      <div className={`h-full w-full flex flex-col justify-between cq-slide-pad overflow-hidden ${tokens.surface}`}>
        <div className="relative flex-[3.4] min-h-0 rounded-2xl overflow-hidden border border-black/10">
          <SlideMediaFrame
            media={slide.media}
            theme={theme}
            conditionMode={conditionMode}
            fallbackIcon={items[0]?.icon}
            fallbackTitle={slide.title}
            kenBurns
            scrim
            activeHotspotIndex={activeHotspotIndex}
            onSelectHotspot={onSelectHotspot}
            isStudioMode={isStudioMode}
            onClickFrame={() => onSelectElement({ kind: 'media' })}
            className="w-full h-full"
          />
          <div
            onClick={(e) => {
              if (isStudioMode) {
                e.stopPropagation();
                onSelectElement({ kind: 'slide' });
              }
            }}
            className={`absolute inset-x-0 bottom-0 p-4 sm:p-5 z-10 ${
              conditionMode === 'data_saver' && isDaylight ? 'text-[#141310]' : 'text-white'
            }`}
          >
            <div className="text-[11px] font-semibold text-[#E5BD4B] mb-1">
              {slide.tag}
            </div>
            <h2
              style={{ textWrap: 'balance' }}
              className="font-display font-bold cq-hero-title max-w-xl"
            >
              {slide.title}
            </h2>
          </div>
        </div>

        {items.length > 0 && (
          <div className="grid grid-cols-2 gap-2.5 shrink-0 cq-hero-footer">
            {items.slice(0, 2).map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleCardClick(idx)}
                className={`text-left rounded-xl border p-2.5 flex items-center gap-2.5 min-h-[48px] ${getCardStateClass(idx)}`}
              >
                <UnifiedIcon icon={item.icon} size={18} boxed />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <div className="text-xs font-semibold truncate">{item.title}</div>
                    {renderSpeakingIndicator(idx)}
                  </div>
                  {item.subtitle && (
                    <p className={`text-[11px] ${tokens.mutedText} line-clamp-1`}>
                      {item.subtitle}
                    </p>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ================= 2. POINTERS GRID =================
  if (slide.template === 'pointers_grid') {
    return (
      <div className={`h-full w-full flex flex-col justify-between cq-slide-pad overflow-hidden ${tokens.surface}`}>
        {renderHeader(true)}
        <div
          className="flex-1 min-h-0 grid gap-3 cq-pointers-grid items-stretch"
          style={{
            gridTemplateColumns: `repeat(${Math.min(Math.max(items.length, 2), 4)}, minmax(0, 1fr))`,
          }}
        >
          {items.slice(0, 4).map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleCardClick(idx)}
              className={`cq-pointer-card text-left rounded-2xl border p-4 flex flex-col justify-between gap-3 h-full min-h-0 ${getCardStateClass(idx)}`}
            >
              <div className="cq-pointer-head flex items-center justify-between gap-2 w-full shrink-0">
                <UnifiedIcon icon={item.icon} size={22} boxed />
                <div className="flex items-center gap-1.5">
                  {renderSpeakingIndicator(idx)}
                  <span className={`font-mono-tabular text-xs font-semibold ${tokens.mutedText}`}>
                    {item.badge || `0${idx + 1}`}
                  </span>
                </div>
              </div>
              <div className="min-w-0 flex-1 flex flex-col justify-center">
                <h3 className="font-display font-semibold text-sm leading-snug">
                  {item.title}
                </h3>
                {item.subtitle && (
                  <p className={`text-xs ${tokens.mutedText} mt-1 leading-snug line-clamp-2`}>
                    {item.subtitle}
                  </p>
                )}
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // ================= 3. PROCESS FLOW =================
  if (slide.template === 'process_flow') {
    const steps = items.slice(0, 4);
    return (
      <div className={`h-full w-full flex flex-col justify-between cq-slide-pad overflow-hidden ${tokens.surface}`}>
        {renderHeader(true)}
        {slide.media && (
          <div className="cq-process-hero rounded-2xl overflow-hidden border border-black/15 relative">
            <SlideMediaFrame
              media={slide.media}
              theme={theme}
              conditionMode={conditionMode}
              fallbackIcon={steps[0]?.icon}
              activeHotspotIndex={null}
              isStudioMode={isStudioMode}
              onClickFrame={() => onSelectElement({ kind: 'media' })}
              className="w-full h-full"
            />
          </div>
        )}
        <div className="cq-process-cards min-h-0">
          {steps.map((step, idx) => (
            <React.Fragment key={step.id}>
              <button
                type="button"
                onClick={() => handleCardClick(idx)}
                className={`flex-1 min-w-0 h-full text-left rounded-xl border p-2.5 flex flex-col justify-between gap-1.5 ${getCardStateClass(idx)}`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`w-6 h-6 rounded-lg font-mono-tabular text-xs font-bold flex items-center justify-center shrink-0 ${
                      activeHighlightIndex === idx
                        ? tokens.accentSolid
                        : `${tokens.accentBg} ${tokens.accentText}`
                    }`}
                  >
                    {step.badge || idx + 1}
                  </span>
                  <div className="flex items-center gap-1">
                    {renderSpeakingIndicator(idx)}
                    <UnifiedIcon icon={step.icon} size={19} />
                  </div>
                </div>
                <div className="min-w-0">
                  <h3 className="font-display font-semibold text-xs leading-snug truncate">
                    {step.title}
                  </h3>
                  {step.subtitle && (
                    <p className={`text-[11px] ${tokens.mutedText} mt-0.5 leading-snug line-clamp-2`}>
                      {step.subtitle}
                    </p>
                  )}
                </div>
              </button>
              {idx < steps.length - 1 && (
                <div className="cq-process-arrow flex items-center justify-center shrink-0">
                  <ArrowRight className={`w-4 h-4 ${tokens.mutedText}`} />
                </div>
              )}
            </React.Fragment>
          ))}
        </div>
      </div>
    );
  }

  // ================= 4. SPLIT SPOTLIGHT =================
  if (slide.template === 'split_spotlight') {
    return (
      <div className={`h-full w-full flex flex-col justify-between cq-slide-pad overflow-hidden ${tokens.surface}`}>
        {renderHeader(true)}
        <div className="flex-1 min-h-0 cq-split-layout">
          <SlideMediaFrame
            media={slide.media}
            theme={theme}
            conditionMode={conditionMode}
            fallbackIcon={items[0]?.icon}
            fallbackTitle={slide.title}
            activeHotspotIndex={activeHotspotIndex}
            onSelectHotspot={onSelectHotspot}
            isStudioMode={isStudioMode}
            onClickFrame={() => onSelectElement({ kind: 'media' })}
            className="rounded-2xl border border-black/15 cq-split-media h-full min-h-0"
          />
          <div className="flex flex-col justify-between gap-2 min-h-0 cq-split-items">
            {items.slice(0, 4).map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  handleCardClick(idx);
                  if (slide.media?.hotspots?.[idx]) {
                    onSelectHotspot(idx);
                  }
                }}
                className={`flex-1 min-h-0 text-left rounded-xl border px-3 py-2 flex items-center gap-2.5 ${getCardStateClass(idx)}`}
              >
                <UnifiedIcon icon={item.icon} size={18} boxed />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display font-semibold text-xs leading-snug truncate">
                      {item.title}
                    </h3>
                    <div className="flex items-center gap-1 shrink-0">
                      {renderSpeakingIndicator(idx)}
                      {item.badge && (
                        <span className={`font-mono-tabular text-[10px] font-semibold ${tokens.accentText}`}>
                          {item.badge}
                        </span>
                      )}
                    </div>
                  </div>
                  {item.subtitle && (
                    <p className={`text-[11px] ${tokens.mutedText} mt-0.5 leading-snug line-clamp-2`}>
                      {item.subtitle}
                    </p>
                  )}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ================= 5. STAT IMPACT =================
  if (slide.template === 'stat_impact') {
    const statValue = slide.statValue || '85';
    const statUnit = slide.statUnit || '%';
    const statLabel = slide.statLabel || slide.subtitle || 'Target action window.';
    return (
      <div className={`h-full w-full flex flex-col justify-between cq-slide-pad overflow-hidden ${tokens.surface}`}>
        {renderHeader(true)}
        <div className={`flex-[1.35] min-h-0 rounded-2xl border p-4 flex flex-col items-center justify-center text-center ${tokens.card}`}>
          <div className={`cq-stat-num ${tokens.accentText}`}>
            <AnimatedStatValue value={statValue} unit={statUnit} />
          </div>
          <p className={`cq-subtitle ${tokens.bodyText} mt-2 max-w-md`}>
            {statLabel}
          </p>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-2 gap-2.5 cq-stat-subgrid items-stretch">
          {items.slice(0, 2).map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleCardClick(idx)}
              className={`h-full text-left rounded-xl border p-3 flex items-center gap-3 ${getCardStateClass(idx)}`}
            >
              <UnifiedIcon icon={item.icon} size={20} boxed />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <div className="text-xs font-semibold leading-snug truncate">{item.title}</div>
                  {renderSpeakingIndicator(idx)}
                </div>
                {item.subtitle && (
                  <p className={`text-[11px] ${tokens.mutedText} mt-0.5 leading-snug line-clamp-2`}>
                    {item.subtitle}
                  </p>
                )}
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // ================= 6. MYTH VS FACT =================
  if (slide.template === 'myth_vs_fact') {
    return (
      <div className={`h-full w-full flex flex-col justify-between cq-slide-pad overflow-hidden ${tokens.surface}`}>
        {renderHeader(true)}
        <div className="flex-1 min-h-0 flex flex-col justify-between gap-2">
          {items.slice(0, 3).map((item, idx) => (
            <div
              key={item.id}
              onClick={() => handleCardClick(idx)}
              className={`flex-1 min-h-0 grid grid-cols-2 gap-2 cq-myth-grid rounded-xl border p-2 ${getCardStateClass(idx)}`}
            >
              <div className="rounded-lg bg-rose-500/10 border border-rose-500/25 px-2.5 py-1.5 flex items-center gap-2 min-h-0">
                <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold text-rose-500 leading-none">Myth</div>
                  <p className="text-[11px] leading-snug mt-0.5 line-clamp-2">{item.title}</p>
                </div>
              </div>
              <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1.5 flex items-center gap-2 min-h-0">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-semibold text-emerald-500 leading-none">Fact</span>
                    {renderSpeakingIndicator(idx)}
                  </div>
                  <p className="text-[11px] leading-snug mt-0.5 line-clamp-2">
                    {item.subtitle || 'Verified guidance.'}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ================= 7. TIMELINE STORY =================
  if (slide.template === 'timeline_story') {
    const milestones = items.slice(0, 3);
    const activeProgress =
      activeHighlightIndex === null
        ? 34
        : Math.round(((activeHighlightIndex + 1) / Math.max(milestones.length, 1)) * 100);

    return (
      <div className={`h-full w-full flex flex-col justify-between cq-slide-pad overflow-hidden ${tokens.surface}`}>
        {renderHeader(true)}

        <div className="flex-1 min-h-0 cq-timeline-media-split">
          {slide.media && (
            <SlideMediaFrame
              media={slide.media}
              theme={theme}
              conditionMode={conditionMode}
              fallbackIcon={milestones[0]?.icon}
              activeHotspotIndex={null}
              isStudioMode={isStudioMode}
              onClickFrame={() => onSelectElement({ kind: 'media' })}
              className="rounded-2xl border border-black/15 cq-timeline-photo h-full min-h-0"
            />
          )}

          <div className="flex flex-col justify-between gap-2 min-h-0">
            <div className="cq-timeline-line-h h-1.5 w-full rounded-full bg-black/15 dark:bg-white/10 overflow-hidden shrink-0">
              <div
                className="h-full bg-[#D6A931] transition-all duration-300"
                style={{ width: `${activeProgress}%` }}
              />
            </div>

            <div className="flex-1 min-h-0 flex flex-col justify-between gap-2 cq-timeline-track">
              {milestones.map((m, idx) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleCardClick(idx)}
                  className={`flex-1 min-h-0 cq-timeline-card text-left rounded-xl border px-3 py-2 flex items-center gap-2.5 ${getCardStateClass(idx)}`}
                >
                  <UnifiedIcon icon={m.icon} size={18} boxed />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className={`font-mono-tabular text-[10px] font-bold ${tokens.accentText}`}>
                        {m.badge || `Step ${idx + 1}`}
                      </span>
                      {renderSpeakingIndicator(idx)}
                    </div>
                    <h3 className="font-display font-semibold text-xs leading-snug truncate">
                      {m.title}
                    </h3>
                    {m.subtitle && (
                      <p className={`text-[11px] ${tokens.mutedText} leading-snug line-clamp-1`}>
                        {m.subtitle}
                      </p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {slide.decision && (
          <div className={`rounded-xl border px-3 py-2 shrink-0 ${tokens.card}`}>
            <div className="text-[11px] font-semibold mb-1.5 leading-snug line-clamp-1">
              {slide.decision.prompt}
            </div>
            <div className="grid grid-cols-2 gap-1.5 cq-quiz-options">
              {slide.decision.choices.map((choice) => {
                const isPicked = decisionSelection === choice.id;
                const showResult = decisionSelection !== null;
                let stateCls = `${tokens.border} hover:border-[#D6A931]`;
                if (showResult && isPicked && choice.isBest) {
                  stateCls = 'border-emerald-500 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300';
                } else if (showResult && isPicked && !choice.isBest) {
                  stateCls = 'border-rose-500 bg-rose-500/15 text-rose-600 dark:text-rose-300';
                } else if (showResult && choice.isBest) {
                  stateCls = 'border-emerald-500/50 bg-emerald-500/10';
                }
                return (
                  <button
                    key={choice.id}
                    type="button"
                    onClick={() => onSelectDecision(choice.id)}
                    className={`text-left text-[11px] rounded-lg border px-2.5 py-1.5 min-h-[38px] transition-colors ${stateCls}`}
                  >
                    {choice.label}
                  </button>
                );
              })}
            </div>
            {decisionSelection && (
              <p className={`text-[11px] mt-1.5 leading-snug line-clamp-2 ${tokens.bodyText}`}>
                {slide.decision.choices.find((c) => c.id === decisionSelection)?.feedback}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  // ================= 8. INTERACTIVE POLL =================
  if (slide.template === 'interactive_poll') {
    const poll = slide.poll ?? {
      question: slide.subtitle || 'Select an option:',
      options: items.slice(0, 3).map((it, idx) => ({
        id: it.id,
        label: it.title,
        votes: [44, 34, 22][idx] ?? 25,
        followUpCaption: it.subtitle || 'Thanks for sharing.',
      })),
    };
    const totalVotes =
      poll.options.reduce((sum, opt) => sum + opt.votes, 0) + (pollSelection ? 1 : 0);

    return (
      <div className={`h-full w-full flex flex-col justify-between cq-slide-pad overflow-hidden ${tokens.surface}`}>
        {renderHeader(true)}
        <div className={`flex-1 min-h-0 rounded-2xl border p-4 flex flex-col justify-between gap-2.5 ${tokens.card}`}>
          <p className="font-display font-semibold text-sm leading-snug shrink-0">
            {poll.question}
          </p>
          <div className="flex flex-col gap-2 flex-1 justify-center min-h-0">
            {poll.options.map((opt) => {
              const isSelected = pollSelection === opt.id;
              const votes = opt.votes + (isSelected ? 1 : 0);
              const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;

              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onVotePoll(opt.id, opt.followUpCaption)}
                  className={`flex-1 min-h-[44px] relative overflow-hidden text-left rounded-xl border px-3.5 py-2 flex items-center transition-all duration-200 ${
                    isSelected
                      ? 'border-[#C99D2B] ring-2 ring-[#C99D2B]/30'
                      : `${tokens.border} hover:border-[#C99D2B]/60`
                  }`}
                >
                  {pollSelection && (
                    <div
                      aria-hidden="true"
                      className={`absolute inset-y-0 left-0 transition-all duration-500 ${
                        isSelected ? 'bg-[#C99D2B]/25' : 'bg-stone-500/12'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  )}
                  <div className="relative z-10 flex items-center justify-between gap-3 w-full">
                    <span className="text-xs font-medium leading-snug">{opt.label}</span>
                    {pollSelection && (
                      <span className="font-mono-tabular text-xs font-bold shrink-0">
                        {pct}%
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
          {pollSelection && (
            <div className={`rounded-xl border border-[#C99D2B]/35 px-3 py-2 text-[11px] leading-snug shrink-0 ${tokens.accentBg}`}>
              {poll.options.find((o) => o.id === pollSelection)?.followUpCaption}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ================= 9. SCENARIO QUIZ =================
  if (slide.template === 'scenario_quiz') {
    const questions = slide.quiz ?? [
      {
        id: `${slide.id}-q1`,
        scenario: slide.subtitle,
        prompt: slide.title,
        options: [
          { id: 'a', label: 'A', text: items[0]?.title || 'Recommended action' },
          { id: 'b', label: 'B', text: items[1]?.title || 'Wait and observe' },
        ],
        correctOptionId: 'a',
        explanation: items[0]?.subtitle || 'Follow verified clinical protocol.',
        remediationStage: Math.max(1, stageNumber - 1),
        remediationLabel: `Stage ${Math.max(1, stageNumber - 1)}`,
      },
    ];

    const currentQ = questions[Math.min(activeQuizIdx, questions.length - 1)];
    const answers = assessmentRecord?.answers ?? {};
    const selectedOptId = answers[currentQ.id];
    const isSubmitted = assessmentRecord?.submitted ?? false;
    const isCorrect = selectedOptId === currentQ.correctOptionId;
    const allAnswered = questions.every((q) => Boolean(answers[q.id]));
    const showFinalOutcome = stageNumber === 10 && isSubmitted;

    const courseworkEarned = gradeSummary.breakdown
      .filter((b) => b.stageNumber !== 10)
      .reduce((sum, b) => sum + b.earnedWeight, 0);
    const finalEarned =
      gradeSummary.breakdown.find((b) => b.stageNumber === 10)?.earnedWeight ?? 0;

    return (
      <div className={`h-full w-full flex flex-col justify-between cq-slide-pad overflow-hidden ${tokens.surface}`}>
        <div className="flex items-start justify-between gap-2 shrink-0">
          <div className="min-w-0 flex-1">{renderHeader(true)}</div>
          {questions.length > 1 && (
            <div className="flex items-center gap-1 shrink-0 pt-0.5">
              {questions.map((q, idx) => {
                const answered = Boolean(answers[q.id]);
                const right = isSubmitted && answers[q.id] === q.correctOptionId;
                const wrong = isSubmitted && answers[q.id] !== q.correctOptionId;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setActiveQuizIdx(idx)}
                    className={`w-7 h-7 rounded-lg font-mono-tabular text-xs font-semibold border transition-colors ${
                      idx === activeQuizIdx
                        ? 'border-[#C99D2B] bg-[#C99D2B] text-[#141310]'
                        : right
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-500'
                          : wrong
                            ? 'border-rose-500/50 bg-rose-500/15 text-rose-500'
                            : answered
                              ? 'border-[#C99D2B]/50 bg-[#C99D2B]/15'
                              : `${tokens.border} ${tokens.mutedText}`
                    }`}
                  >
                    Q{idx + 1}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {showFinalOutcome ? (
          <div className={`flex-1 min-h-0 rounded-2xl border p-4 flex flex-col justify-between gap-2.5 ${tokens.card}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                    gradeSummary.failedHardFloor || gradeSummary.status === 'fail_overall'
                      ? 'text-rose-500'
                      : tokens.accentText
                  }`}
                >
                  {gradeSummary.failedHardFloor ? (
                    <>
                      <ShieldAlert className="w-4 h-4" />
                      Below 40% Final Floor
                    </>
                  ) : gradeSummary.status === 'distinction' ? (
                    <>
                      <Award className="w-4 h-4" />
                      Distinction
                    </>
                  ) : gradeSummary.status === 'pass' ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      Certified
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-4 h-4" />
                      Retake Needed
                    </>
                  )}
                </div>
                <h3 className="font-display text-lg font-bold mt-0.5">
                  {gradeSummary.failedHardFloor
                    ? 'Final Test Retake Required'
                    : gradeSummary.status === 'distinction'
                      ? 'Distinction Certificate'
                      : 'Course Result'}
                </h3>
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono-tabular text-2xl font-bold">
                  {gradeSummary.weightedScore}%
                </div>
                <div className={`text-[10px] ${tokens.mutedText}`}>
                  Final: {gradeSummary.finalExamPercent ?? 0}%
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className={`rounded-xl border p-2.5 ${tokens.border}`}>
                <div className={`text-[10px] ${tokens.mutedText}`}>Coursework (40%)</div>
                <div className="font-mono-tabular text-sm font-bold mt-0.5">
                  {Math.round(courseworkEarned * 10) / 10} / 40
                </div>
              </div>
              <div
                className={`rounded-xl border p-2.5 ${
                  gradeSummary.failedHardFloor ? 'border-rose-500/60 bg-rose-500/10' : tokens.border
                }`}
              >
                <div className={`text-[10px] ${tokens.mutedText}`}>Final Test (60% · 40% Floor)</div>
                <div className="font-mono-tabular text-sm font-bold mt-0.5">
                  {Math.round(finalEarned * 10) / 10} / 60
                </div>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {gradeSummary.breakdown.map((b) => (
                <div key={b.stageNumber} className={`rounded-lg border p-2 ${tokens.border}`}>
                  <div className={`text-[10px] ${tokens.mutedText}`}>S{b.stageNumber}</div>
                  <div className="font-mono-tabular text-xs font-bold mt-0.5">
                    {b.percent !== null ? `${b.percent}%` : '—'}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => onResetQuiz(10)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border ${tokens.border} hover:border-[#C99D2B] transition-colors whitespace-nowrap`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retake
              </button>
              <div className="flex items-center gap-2">
                {gradeSummary.failedHardFloor && (
                  <button
                    type="button"
                    onClick={() => onJumpToStage(7)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-500 text-white hover:bg-rose-400 transition-colors whitespace-nowrap"
                  >
                    Review Stage 7
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onJumpToStage(11)}
                  className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#C99D2B] text-[#141310] hover:bg-[#D6A931] transition-colors whitespace-nowrap"
                >
                  References
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className={`flex-1 min-h-0 rounded-2xl border p-3.5 flex flex-col justify-between gap-2 ${tokens.card}`}>
            <div className="shrink-0">
              {currentQ.scenario && (
                <p className={`text-[11px] ${tokens.mutedText} leading-snug mb-0.5 line-clamp-2`}>
                  {currentQ.scenario}
                </p>
              )}
              <p className="font-display font-semibold text-xs sm:text-sm leading-snug">
                {currentQ.prompt}
              </p>
            </div>

            <div className="flex-1 min-h-0 grid grid-cols-2 gap-2 cq-quiz-options items-stretch">
              {currentQ.options.map((opt) => {
                const isSelected = selectedOptId === opt.id;
                const isRightOpt = opt.id === currentQ.correctOptionId;
                let cls = `${tokens.border} hover:border-[#C99D2B]`;

                if (isSubmitted) {
                  if (isRightOpt) {
                    cls = 'border-emerald-500 bg-emerald-500/15';
                  } else if (isSelected && !isRightOpt) {
                    cls = 'border-rose-500 bg-rose-500/15';
                  }
                } else if (isSelected) {
                  cls = 'border-[#C99D2B] bg-[#C99D2B]/15 ring-1 ring-[#C99D2B]/40';
                }

                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isSubmitted}
                    onClick={() => onAnswerQuiz(stageNumber, currentQ.id, opt.id)}
                    className={`text-left rounded-xl border px-3 py-2 flex items-center gap-2.5 min-h-[42px] transition-all ${cls}`}
                  >
                    <span className="font-mono-tabular text-xs font-bold w-5 h-5 rounded-md bg-[#2A261E] text-[#F7F5EE] flex items-center justify-center shrink-0">
                      {opt.label}
                    </span>
                    <span className="text-xs leading-snug flex-1 line-clamp-2">{opt.text}</span>
                    {isSubmitted && isRightOpt && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    )}
                    {isSubmitted && isSelected && !isRightOpt && (
                      <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className={`flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t ${tokens.border} shrink-0`}>
              {isSubmitted ? (
                <>
                  <div className="text-[11px] leading-snug flex-1 min-w-[140px] line-clamp-2">
                    <span className={`font-semibold mr-1 ${isCorrect ? 'text-emerald-500' : 'text-rose-500'}`}>
                      {isCorrect ? 'Correct:' : 'Review:'}
                    </span>
                    <span className={tokens.bodyText}>{currentQ.explanation}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isCorrect && (
                      <button
                        type="button"
                        onClick={() => onJumpToStage(currentQ.remediationStage)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#C99D2B] text-[#141310] hover:bg-[#D6A931] transition-colors whitespace-nowrap"
                      >
                        Stage {currentQ.remediationStage}
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onResetQuiz(stageNumber)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border ${tokens.border} whitespace-nowrap`}
                    >
                      <RotateCcw className="w-3 h-3" />
                      Retry
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className={`text-[11px] font-mono-tabular ${tokens.mutedText}`}>
                    {Object.keys(answers).length}/{questions.length}
                  </span>
                  <div className="flex items-center gap-2">
                    {activeQuizIdx < questions.length - 1 && selectedOptId && (
                      <button
                        type="button"
                        onClick={() => setActiveQuizIdx((i) => i + 1)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${tokens.border} hover:border-[#C99D2B] whitespace-nowrap`}
                      >
                        Next
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!allAnswered}
                      onClick={() => onSubmitQuiz(stageNumber, questions.length)}
                      className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        allAnswered
                          ? 'bg-[#C99D2B] text-[#141310] hover:bg-[#D6A931]'
                          : 'bg-stone-500/20 text-stone-400 cursor-not-allowed'
                      }`}
                    >
                      Check
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ================= 10. CHEAT SHEET =================
  const checklist = slide.checklist ?? [
    { id: `${slide.id}-c1`, text: 'Review core takeaways' },
    { id: `${slide.id}-c2`, text: 'Share with household' },
  ];
  const staticSources = slide.sources ?? [];

  return (
    <div className={`h-full w-full flex flex-col justify-between cq-slide-pad overflow-hidden ${tokens.surface}`}>
      <div className="flex items-start justify-between gap-2 shrink-0">
        <div className="min-w-0 flex-1">{renderHeader(true)}</div>
        <button
          type="button"
          onClick={() => window.print()}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border shrink-0 whitespace-nowrap transition-colors ${tokens.border} hover:border-[#C99D2B]`}
        >
          <Printer className="w-3.5 h-3.5" />
          PDF
        </button>
      </div>

      {/* Mobile paged sub-tabs (@container <= 540px) */}
      <div className="cq-cheatsheet-mobile flex-col flex-1 min-h-0 gap-2">
        <div className={`flex items-center gap-1 p-1 rounded-lg border ${tokens.border} shrink-0`}>
          {(['takeaways', 'checklist', 'sources'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setCheatTab(tab)}
              className={`flex-1 py-1.5 rounded-md text-xs font-semibold capitalize transition-colors ${
                cheatTab === tab ? tokens.accentSolid : tokens.mutedText
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 flex flex-col justify-between gap-2">
          {cheatTab === 'takeaways' &&
            items.slice(0, 4).map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleCardClick(idx)}
                className={`flex-1 min-h-0 text-left rounded-xl border px-3 py-2 flex items-center gap-2.5 ${getCardStateClass(idx)}`}
              >
                <UnifiedIcon icon={item.icon} size={18} boxed />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <div className="text-xs font-semibold truncate">{item.title}</div>
                    {renderSpeakingIndicator(idx)}
                  </div>
                  {item.subtitle && (
                    <p className={`text-[11px] ${tokens.mutedText} line-clamp-1 leading-snug`}>
                      {item.subtitle}
                    </p>
                  )}
                </div>
              </button>
            ))}

          {cheatTab === 'checklist' &&
            checklist.map((chk) => {
              const done = Boolean(checkedItems[chk.id]);
              return (
                <button
                  key={chk.id}
                  type="button"
                  onClick={() => onToggleCheck(chk.id)}
                  className={`flex-1 min-h-0 text-left rounded-xl border px-3 py-2 flex items-center gap-2.5 ${tokens.card}`}
                >
                  <span
                    className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                      done ? 'bg-[#C99D2B] border-[#C99D2B] text-[#141310]' : tokens.border
                    }`}
                  >
                    {done && <Check className="w-3.5 h-3.5" />}
                  </span>
                  <span className={`text-xs leading-snug ${done ? 'line-through opacity-60' : ''}`}>
                    {chk.text}
                  </span>
                </button>
              );
            })}

          {cheatTab === 'sources' && (
            <div className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-y-auto studio-scroll">
              {staticSources.map((src, i) => (
                <div key={i} className={`rounded-xl border p-2.5 ${tokens.card}`}>
                  <div className="text-xs font-semibold">{src.title}</div>
                  <div className={`text-[11px] ${tokens.mutedText}`}>
                    {src.org} · {src.note}
                  </div>
                </div>
              ))}
              {stageNumber === 11 &&
                attributions.map((attr, i) => (
                  <div key={`attr-${i}`} className={`rounded-xl border p-2.5 ${tokens.card}`}>
                    <div className={`text-[10px] font-mono-tabular ${tokens.accentText}`}>
                      S{attr.stageNumber} · {attr.provider}
                    </div>
                    <div className="text-[11px] mt-0.5 leading-snug">{attr.attribution}</div>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* Desktop 2-column scannable cheat sheet */}
      <div className="cq-cheatsheet-desktop grid-cols-2 gap-3 flex-1 min-h-0">
        <div className="flex flex-col justify-between gap-2 min-h-0">
          {items.slice(0, 4).map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleCardClick(idx)}
              className={`flex-1 min-h-0 text-left rounded-xl border px-3 py-2 flex items-center gap-2.5 ${getCardStateClass(idx)}`}
            >
              <UnifiedIcon icon={item.icon} size={19} boxed />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <div className="text-xs font-semibold truncate">{item.title}</div>
                  {renderSpeakingIndicator(idx)}
                </div>
                {item.subtitle && (
                  <p className={`text-[11px] ${tokens.mutedText} mt-0.5 line-clamp-2 leading-snug`}>
                    {item.subtitle}
                  </p>
                )}
              </div>
            </button>
          ))}
        </div>

        <div className="flex flex-col justify-between gap-2.5 min-h-0">
          {slide.media && stageNumber === 9 && (
            <SlideMediaFrame
              media={slide.media}
              theme={theme}
              conditionMode={conditionMode}
              fallbackIcon={items[0]?.icon}
              activeHotspotIndex={null}
              isStudioMode={isStudioMode}
              onClickFrame={() => onSelectElement({ kind: 'media' })}
              className="h-28 rounded-xl border border-black/15 shrink-0"
            />
          )}
          <div className={`flex-1 min-h-0 rounded-2xl border p-3.5 flex flex-col justify-between gap-2 overflow-y-auto studio-scroll ${tokens.card}`}>
            <div>
              <div className={`text-xs font-semibold ${tokens.accentText} mb-1.5`}>
                Checklist
              </div>
              <div className="flex flex-col gap-1">
                {checklist.map((chk) => {
                  const done = Boolean(checkedItems[chk.id]);
                  return (
                    <button
                      key={chk.id}
                      type="button"
                      onClick={() => onToggleCheck(chk.id)}
                      className="text-left flex items-start gap-2 py-0.5 hover:opacity-90"
                    >
                      <span
                        className={`w-4 h-4 mt-0.5 rounded border flex items-center justify-center shrink-0 ${
                          done ? 'bg-[#C99D2B] border-[#C99D2B] text-[#141310]' : tokens.border
                        }`}
                      >
                        {done && <Check className="w-3 h-3" />}
                      </span>
                      <span className={`text-xs leading-snug ${done ? 'line-through opacity-60' : ''}`}>
                        {chk.text}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={`pt-2 border-t ${tokens.border}`}>
              <div className={`text-xs font-semibold ${tokens.accentText} mb-1`}>
                {stageNumber === 11 ? 'Sources & Attribution' : 'Sources'}
              </div>
              <div className="flex flex-col gap-1">
                {staticSources.slice(0, 3).map((src, idx) => (
                  <div key={idx} className="text-[11px] leading-snug">
                    <span className="font-semibold">{src.title}</span>
                    <span className={tokens.mutedText}> · {src.org}</span>
                  </div>
                ))}
                {stageNumber === 11 &&
                  attributions.slice(0, 4).map((attr, idx) => (
                    <div key={`ledger-${idx}`} className={`text-[11px] leading-snug ${tokens.mutedText}`}>
                      <span className={`font-mono-tabular font-semibold ${tokens.accentText} mr-1`}>
                        [S{attr.stageNumber}]
                      </span>
                      {attr.attribution}
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
