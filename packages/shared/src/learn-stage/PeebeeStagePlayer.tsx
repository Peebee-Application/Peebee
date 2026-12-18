"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Award,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Contrast,
  Edit3,
  Globe,
  List,
  Monitor,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  Save,
  Share2,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Volume2,
  VolumeX,
  WifiOff,
} from "lucide-react";
import type {
  AppMode,
  AssessmentRecord,
  ConditionMode,
  CourseData,
  CourseSlideV2,
  CourseVisibility,
  InspectorTab,
  SelectedElementTarget,
  VoiceEngine,
} from "../ai/providers.js";
import type { learnStudioMethods } from "../learn-studio-client.js";
import { collectMediaAttributions, computeWeightedGrade } from "./grading.js";
import { LeftStageRail } from "./LeftStageRail.js";
import { ShareOfflineModal } from "./ShareOfflineModal.js";
import { SlideRenderer } from "./SlideRenderer.js";
import { StudioInspector } from "./StudioInspector.js";

type LearnStudioApi = ReturnType<typeof learnStudioMethods>;
type ViewLayoutMode = "desktop" | "mobile" | "compare";

interface FlatSlideRef {
  stageNumber: number;
  slideIndex: number;
  slideId: string;
}

function flattenCourseSlides(course: CourseData, trailerOnly: boolean): FlatSlideRef[] {
  const list: FlatSlideRef[] = [];
  for (const stage of course.stages) {
    if (trailerOnly && stage.stageNumber > 4) continue;
    stage.slides.forEach((sl, idx) => {
      list.push({ stageNumber: stage.stageNumber, slideIndex: idx, slideId: sl.id });
    });
  }
  return list;
}

export interface PeebeeStagePlayerProps {
  api: LearnStudioApi;
  initialCourse: CourseData;
  language?: string;
  visibility?: CourseVisibility;
  isOwner?: boolean;
  initialMode?: AppMode;
  initialTrailerMode?: boolean;
  backHref?: string;
  examHref?: string;
  onSaveCourse?: (course: CourseData) => Promise<void>;
  onOpenPublish?: () => void;
  onSaveOffline?: () => Promise<string | void>;
}

export const PeebeeStagePlayer: React.FC<PeebeeStagePlayerProps> = ({
  api,
  initialCourse,
  language = "English",
  visibility = "private",
  isOwner = false,
  initialMode = "learner",
  initialTrailerMode = false,
  backHref = "/learn",
  examHref,
  onSaveCourse,
  onOpenPublish,
  onSaveOffline,
}) => {
  const assessStorageKey = `peebee_stage_assess_${initialCourse.id}`;

  const [course, setCourse] = useState<CourseData>(initialCourse);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [saving, setSaving] = useState(false);

  const [assessments, setAssessments] = useState<Record<number, AssessmentRecord>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const saved = localStorage.getItem(assessStorageKey);
      if (saved) return JSON.parse(saved) as Record<number, AssessmentRecord>;
    } catch {
      /* ignore */
    }
    return {};
  });

  const [appMode, setAppMode] = useState<AppMode>(isOwner ? initialMode : "learner");
  const [isTrailerMode, setIsTrailerMode] = useState<boolean>(initialTrailerMode);
  const [viewLayout, setViewLayout] = useState<ViewLayoutMode>("desktop");
  const [conditionMode, setConditionMode] = useState<ConditionMode>(() => {
    if (typeof document !== "undefined" && document.documentElement.getAttribute("data-theme") === "light") {
      return "daylight";
    }
    return "standard";
  });
  const [voiceEngine, setVoiceEngine] = useState<VoiceEngine>("browser_tts");

  const [lessonsOpen, setLessonsOpen] = useState<boolean>(false);
  const [toolsOpen, setToolsOpen] = useState<boolean>(false);
  const [shareModalOpen, setShareModalOpen] = useState<boolean>(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState<boolean>(false);

  const [currentStageNumber, setCurrentStageNumber] = useState<number>(1);
  const [currentSlideIndex, setCurrentSlideIndex] = useState<number>(0);
  const [visitedSlideIds, setVisitedSlideIds] = useState<Record<string, boolean>>(() => {
    const firstId = initialCourse.stages[0]?.slides[0]?.id;
    return firstId ? { [firstId]: true } : {};
  });

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [activeCueIndex, setActiveCueIndex] = useState<number>(0);
  const [cueManuallyFocused, setCueManuallyFocused] = useState<boolean>(false);
  const [activeHotspotIndex, setActiveHotspotIndex] = useState<number | null>(null);
  const [captionOverride, setCaptionOverride] = useState<string | null>(null);
  const [audioLoading, setAudioLoading] = useState<boolean>(false);

  const [pollSelections, setPollSelections] = useState<Record<string, string>>({});
  const [decisionSelections, setDecisionSelections] = useState<Record<string, string>>({});
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});

  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("layout");
  const [selectedTarget, setSelectedTarget] = useState<SelectedElementTarget>({ kind: "slide" });
  const [bindingCueId, setBindingCueId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const timerRef = useRef<number | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const ttsCacheRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    try {
      localStorage.setItem(assessStorageKey, JSON.stringify(assessments));
    } catch {
      /* ignore */
    }
  }, [assessments, assessStorageKey]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2600);
  }, []);

  const flatSlides = useMemo(() => flattenCourseSlides(course, isTrailerMode), [course, isTrailerMode]);

  const currentStage = useMemo(
    () => course.stages.find((s) => s.stageNumber === currentStageNumber) ?? course.stages[0],
    [course, currentStageNumber],
  );

  const currentSlide = useMemo(
    () => currentStage?.slides[currentSlideIndex] ?? currentStage?.slides[0],
    [currentStage, currentSlideIndex],
  );

  const flatIndex = useMemo(() => {
    if (!currentSlide) return 0;
    const idx = flatSlides.findIndex((f) => f.slideId === currentSlide.id);
    return idx >= 0 ? idx : 0;
  }, [flatSlides, currentSlide]);

  const gradeSummary = useMemo(() => computeWeightedGrade(course, assessments), [course, assessments]);
  const mediaAttributions = useMemo(() => collectMediaAttributions(course), [course]);

  const stopPlaybackMedia = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
    }
    setAudioLoading(false);
  }, []);

  useEffect(() => () => stopPlaybackMedia(), [stopPlaybackMedia]);

  const navigateToSlide = useCallback(
    (stageNumber: number, slideIndex = 0) => {
      if (isTrailerMode && stageNumber > 4) {
        showToast("Trailer Preview covers Stages 1–4. Unlock full access to continue.");
        return;
      }
      stopPlaybackMedia();
      setIsPlaying(false);
      setActiveCueIndex(0);
      setCueManuallyFocused(false);
      setActiveHotspotIndex(null);
      setCaptionOverride(null);
      setBindingCueId(null);
      setSelectedTarget({ kind: "slide" });

      const targetStage = course.stages.find((s) => s.stageNumber === stageNumber) ?? course.stages[0];
      if (!targetStage) return;
      const clampedIdx = Math.max(0, Math.min(slideIndex, targetStage.slides.length - 1));
      setCurrentStageNumber(targetStage.stageNumber);
      setCurrentSlideIndex(clampedIdx);
      const targetSlide = targetStage.slides[clampedIdx];
      if (targetSlide) {
        setVisitedSlideIds((prev) => ({ ...prev, [targetSlide.id]: true }));
      }
    },
    [course.stages, isTrailerMode, showToast, stopPlaybackMedia],
  );

  const goPrev = useCallback(() => {
    if (flatIndex <= 0) return;
    const prev = flatSlides[flatIndex - 1];
    if (prev) navigateToSlide(prev.stageNumber, prev.slideIndex);
  }, [flatIndex, flatSlides, navigateToSlide]);

  const goNext = useCallback(() => {
    if (flatIndex >= flatSlides.length - 1) return;
    const next = flatSlides[flatIndex + 1];
    if (next) navigateToSlide(next.stageNumber, next.slideIndex);
  }, [flatIndex, flatSlides, navigateToSlide]);

  const replaySlide = useCallback(() => {
    stopPlaybackMedia();
    setActiveCueIndex(0);
    setCueManuallyFocused(false);
    setCaptionOverride(null);
    setIsPlaying(true);
  }, [stopPlaybackMedia]);

  const updateCurrentSlide = useCallback(
    (updater: (prev: CourseSlideV2) => CourseSlideV2) => {
      setCourse((prevCourse) => ({
        ...prevCourse,
        stages: prevCourse.stages.map((st) =>
          st.stageNumber === currentStageNumber
            ? {
                ...st,
                slides: st.slides.map((sl, idx) => (idx === currentSlideIndex ? updater(sl) : sl)),
              }
            : st,
        ),
      }));
      setHasUnsavedChanges(true);
    },
    [currentStageNumber, currentSlideIndex],
  );

  const handleSaveCourse = async () => {
    if (!onSaveCourse || saving) return;
    setSaving(true);
    try {
      await onSaveCourse(course);
      setHasUnsavedChanges(false);
      showToast("Saved changes to course.");
    } catch {
      showToast("Could not save changes. Please retry.");
    } finally {
      setSaving(false);
    }
  };

  // Synced caption + audio playback engine
  useEffect(() => {
    if (!isPlaying || !currentSlide) {
      stopPlaybackMedia();
      return;
    }

    const cues = currentSlide.captions;
    if (!cues || cues.length === 0) {
      setIsPlaying(false);
      return;
    }

    const cue = cues[activeCueIndex];
    if (!cue) {
      setIsPlaying(false);
      return;
    }

    if (typeof cue.hotspotIndex === "number") {
      setActiveHotspotIndex(cue.hotspotIndex);
    } else {
      setActiveHotspotIndex(null);
    }

    let cancelled = false;

    const advance = () => {
      if (cancelled) return;
      if (activeCueIndex < cues.length - 1) {
        setActiveCueIndex((i) => i + 1);
      } else {
        setIsPlaying(false);
      }
    };

    if (voiceEngine === "silent") {
      timerRef.current = window.setTimeout(advance, Math.max(2500, cue.estSeconds * 1000));
    } else if (voiceEngine === "browser_tts" && typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(cue.text);
        utter.rate = 0.98;
        utter.onend = () => advance();
        utter.onerror = () => {
          timerRef.current = window.setTimeout(advance, Math.max(2500, cue.estSeconds * 1000));
        };
        window.speechSynthesis.speak(utter);
      } catch {
        timerRef.current = window.setTimeout(advance, Math.max(2500, cue.estSeconds * 1000));
      }
    } else if (voiceEngine === "server_tts") {
      const cacheKey = `${language}:${cue.text}`;
      const playUrl = (url: string) => {
        if (cancelled) return;
        const audio = audioElRef.current ?? new Audio();
        audioElRef.current = audio;
        audio.src = url;
        audio.onended = () => advance();
        audio.onerror = () => {
          timerRef.current = window.setTimeout(advance, Math.max(2500, cue.estSeconds * 1000));
        };
        audio.play().catch(() => {
          timerRef.current = window.setTimeout(advance, Math.max(2500, cue.estSeconds * 1000));
        });
      };

      const cached = ttsCacheRef.current.get(cacheKey);
      if (cached) {
        playUrl(cached);
      } else {
        setAudioLoading(true);
        api
          .learnStudioSynthesizeTts({ text: cue.text, lang: language, lessonId: currentSlide.lessonId })
          .then((res) => {
            if (cancelled) return;
            setAudioLoading(false);
            const resolved = api.learnStudioMediaUrl(res.audioUrl);
            if (resolved && !res.fallbackToBrowser) {
              ttsCacheRef.current.set(cacheKey, resolved);
              playUrl(resolved);
            } else {
              timerRef.current = window.setTimeout(advance, Math.max(2500, cue.estSeconds * 1000));
            }
          })
          .catch(() => {
            if (cancelled) return;
            setAudioLoading(false);
            timerRef.current = window.setTimeout(advance, Math.max(2500, cue.estSeconds * 1000));
          });
      }
    } else {
      timerRef.current = window.setTimeout(advance, Math.max(2500, cue.estSeconds * 1000));
    }

    return () => {
      cancelled = true;
      stopPlaybackMedia();
    };
  }, [isPlaying, activeCueIndex, currentSlide, voiceEngine, language, api, stopPlaybackMedia]);

  const handleSelectQuizAnswer = (stageNumber: number, questionId: string, optionId: string) => {
    setAssessments((prev) => {
      const stage = course.stages.find((s) => s.stageNumber === stageNumber);
      const total = stage?.slides[0]?.quiz?.length ?? 0;
      const existing = prev[stageNumber] ?? {
        stageNumber,
        weight: stage?.assessmentWeight ?? 0,
        correct: 0,
        total,
        answers: {},
        submitted: false,
      };
      return {
        ...prev,
        [stageNumber]: {
          ...existing,
          answers: { ...existing.answers, [questionId]: optionId },
        },
      };
    });
  };

  const handleSubmitQuiz = (stageNumber: number) => {
    const stage = course.stages.find((s) => s.stageNumber === stageNumber);
    const questions = stage?.slides[0]?.quiz ?? [];
    if (questions.length === 0) return;

    setAssessments((prev) => {
      const existing = prev[stageNumber];
      const answers = existing?.answers ?? {};
      const correct = questions.filter((q) => answers[q.id] === q.correctOptionId).length;
      return {
        ...prev,
        [stageNumber]: {
          stageNumber,
          weight: stage?.assessmentWeight ?? 0,
          correct,
          total: questions.length,
          answers,
          submitted: true,
        },
      };
    });
  };

  const handleResetQuiz = (stageNumber: number) => {
    setAssessments((prev) => {
      const next = { ...prev };
      delete next[stageNumber];
      return next;
    });
  };

  const simulateState = (preset: "poll" | "remediation" | "fail_floor" | "distinction") => {
    setMoreMenuOpen(false);
    if (preset === "poll") {
      navigateToSlide(3, 0);
      showToast("Simulated: Stage 3 Poll");
    } else if (preset === "remediation") {
      const stage6 = course.stages.find((s) => s.stageNumber === 6);
      const qs = stage6?.slides[0]?.quiz ?? [];
      const wrongAnswers: Record<string, string> = {};
      qs.forEach((q) => {
        const wrong = q.options.find((o) => o.id !== q.correctOptionId);
        if (wrong) wrongAnswers[q.id] = wrong.id;
      });
      setAssessments((prev) => ({
        ...prev,
        6: { stageNumber: 6, weight: 15, correct: 0, total: qs.length, answers: wrongAnswers, submitted: true },
      }));
      navigateToSlide(6, 0);
      showToast("Simulated: Quiz Remediation");
    } else if (preset === "fail_floor") {
      const next: Record<number, AssessmentRecord> = {};
      [4, 6, 8].forEach((sn) => {
        const st = course.stages.find((s) => s.stageNumber === sn);
        const qs = st?.slides[0]?.quiz ?? [];
        const ans: Record<string, string> = {};
        qs.forEach((q) => {
          ans[q.id] = q.correctOptionId;
        });
        next[sn] = { stageNumber: sn, weight: st?.assessmentWeight ?? 0, correct: qs.length, total: qs.length, answers: ans, submitted: true };
      });
      const st10 = course.stages.find((s) => s.stageNumber === 10);
      const qs10 = st10?.slides[0]?.quiz ?? [];
      const ans10: Record<string, string> = {};
      qs10.forEach((q, idx) => {
        const opt = idx === 0 ? q.correctOptionId : (q.options.find((o) => o.id !== q.correctOptionId)?.id ?? q.correctOptionId);
        ans10[q.id] = opt;
      });
      next[10] = { stageNumber: 10, weight: 60, correct: Math.min(1, qs10.length), total: qs10.length, answers: ans10, submitted: true };
      setAssessments(next);
      navigateToSlide(10, 0);
      showToast("Simulated: <40% Final Exam Floor");
    } else if (preset === "distinction") {
      const next: Record<number, AssessmentRecord> = {};
      [4, 6, 8, 10].forEach((sn) => {
        const st = course.stages.find((s) => s.stageNumber === sn);
        const qs = st?.slides[0]?.quiz ?? [];
        const ans: Record<string, string> = {};
        qs.forEach((q) => {
          ans[q.id] = q.correctOptionId;
        });
        next[sn] = { stageNumber: sn, weight: st?.assessmentWeight ?? 0, correct: qs.length, total: qs.length, answers: ans, submitted: true };
      });
      setAssessments(next);
      navigateToSlide(10, 0);
      showToast("Simulated: Distinction Certificate");
    }
  };

  if (!currentSlide || !currentStage) return null;

  const activeCue = currentSlide.captions[activeCueIndex] ?? currentSlide.captions[0] ?? null;
  const activeHighlightIndex = isPlaying || cueManuallyFocused ? (activeCue?.highlightIndex ?? null) : null;
  const isDaylight = conditionMode === "daylight";
  const isLastSlide = flatIndex >= flatSlides.length - 1;

  const handleElementClickInStudio = (target: SelectedElementTarget) => {
    if (appMode !== "studio") return;
    if (bindingCueId && target.kind === "item" && typeof target.index === "number") {
      updateCurrentSlide((prev) => ({
        ...prev,
        captions: prev.captions.map((c) => (c.id === bindingCueId ? { ...c, highlightIndex: target.index! } : c)),
      }));
      setBindingCueId(null);
      showToast(`Bound caption cue to item #${target.index + 1}`);
      return;
    }
    setSelectedTarget(target);
    if (target.kind === "media" || target.kind === "hotspot") setInspectorTab("media");
    else if (target.kind === "item") setInspectorTab("icons");
    else if (target.kind === "caption") setInspectorTab("sync");
    else setInspectorTab("layout");
    setToolsOpen(true);
  };

  const renderStageFrame = (isMobileSim = false) => (
    <div
      className={`stage-container relative flex flex-col overflow-hidden rounded-[24px] border shadow-sm transition-all duration-300 ${
        isDaylight
          ? "bg-white border-black/10 text-[#0A0A0A]"
          : "bg-[#161614] border-white/10 text-[#F5F5F5]"
      } ${isMobileSim ? "w-[390px] max-w-full h-full max-h-[720px]" : "w-full h-full max-w-4xl"}`}
    >
      {/* Clean Segmented Progress Bar */}
      <div className="px-3.5 pt-3 pb-1 flex items-center gap-1 shrink-0">
        {flatSlides.map((ref, idx) => (
          <button
            key={ref.slideId}
            type="button"
            aria-label={`Jump to slide ${idx + 1}`}
            onClick={() => navigateToSlide(ref.stageNumber, ref.slideIndex)}
            className="flex-1 h-1.5 rounded-full overflow-hidden bg-black/10 dark:bg-white/15 transition-all"
          >
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                idx < flatIndex
                  ? "w-full bg-[#C9A227]/65"
                  : idx === flatIndex
                    ? "w-full bg-[#C9A227]"
                    : "w-0"
              }`}
            />
          </button>
        ))}
      </div>

      {/* Zero-Scroll Slide Canvas */}
      <div className="relative flex-1 min-h-0 overflow-hidden">
        <SlideRenderer
          slide={currentSlide}
          stageNumber={currentStage.stageNumber}
          conditionMode={conditionMode}
          isStudioMode={appMode === "studio"}
          isPlaying={isPlaying}
          bindingCueId={bindingCueId}
          activeHighlightIndex={activeHighlightIndex}
          activeHotspotIndex={activeHotspotIndex}
          onSelectHotspot={setActiveHotspotIndex}
          onSelectElement={handleElementClickInStudio}
          onBindCard={(idx: number) => handleElementClickInStudio({ kind: "item", index: idx })}
          onJumpToCueByHighlight={(idx: number) => {
            const cueIdx = currentSlide.captions.findIndex((c) => c.highlightIndex === idx);
            if (cueIdx >= 0) {
              setActiveCueIndex(cueIdx);
              setCueManuallyFocused(true);
            }
          }}
          pollSelection={pollSelections[currentSlide.id] ?? null}
          onVotePoll={(optionId: string, followUp: string) => {
            setPollSelections((prev) => ({ ...prev, [currentSlide.id]: optionId }));
            setCaptionOverride(followUp);
          }}
          decisionSelection={decisionSelections[currentSlide.id] ?? null}
          onSelectDecision={(choiceId: string) => {
            setDecisionSelections((prev) => ({ ...prev, [currentSlide.id]: choiceId }));
            const found = currentSlide.decision?.choices.find((c) => c.id === choiceId);
            if (found) setCaptionOverride(found.feedback);
          }}
          checkedItems={checkedItems}
          onToggleCheck={(id: string) => setCheckedItems((prev) => ({ ...prev, [id]: !prev[id] }))}
          assessmentRecord={assessments[currentStage.stageNumber]}
          onAnswerQuiz={(stageNum: number, qId: string, optId: string) =>
            handleSelectQuizAnswer(stageNum, qId, optId)
          }
          onSubmitQuiz={(stageNum: number) => handleSubmitQuiz(stageNum)}
          onResetQuiz={(stageNum: number) => handleResetQuiz(stageNum)}
          onJumpToStage={(stNum: number) => navigateToSlide(stNum, 0)}
          gradeSummary={gradeSummary}
          attributions={mediaAttributions}
        />
      </div>

      {/* Compact Live Caption Bar (always visible above bottom course nav) */}
      <div
        className={`shrink-0 border-t px-4 py-2.5 flex items-center gap-2.5 ${
          isDaylight ? "bg-[#F7F5F0] border-black/8" : "bg-[#111110] border-white/10"
        }`}
      >
        <div className="flex items-end gap-0.5 h-3.5 shrink-0" aria-hidden="true">
          {[0, 1, 2, 3].map((b) => (
            <span
              key={b}
              style={{ animationDelay: `${b * 140}ms` }}
              className={`w-1 rounded-full ${
                isPlaying ? "h-full bg-[#C9A227] eq-bar" : "h-1.5 bg-current opacity-30"
              }`}
            />
          ))}
        </div>
        <p className="text-xs sm:text-[13px] leading-snug font-medium flex-1 line-clamp-2 opacity-90">
          {audioLoading
            ? "Preparing voice…"
            : captionOverride || activeCue?.text || currentSlide.subtitle || currentSlide.title}
        </p>
        <span className="font-mono-tabular text-[11px] opacity-55 shrink-0">
          {flatIndex + 1}/{flatSlides.length}
        </span>
      </div>
    </div>
  );

  return (
    <div
      data-theme={isDaylight ? "light" : "dark"}
      className={`h-[100dvh] w-full overflow-hidden flex flex-col select-none ${
        isDaylight ? "bg-[#F5F3EE] text-[#0A0A0A]" : "bg-[#0E0E0E] text-[#F5F5F5]"
      }`}
    >
      {/* SIMPLE, CLEAN PEEBEE HOME-STYLE HEADER */}
      <header
        className={`safe-top shrink-0 px-4 py-2.5 flex items-center justify-between gap-2 z-30 border-b ${
          isDaylight ? "bg-white/95 border-black/8" : "bg-[#141414]/95 border-white/10"
        }`}
      >
        <div className="min-w-0 flex-1">
          <h1 className="text-sm sm:text-base font-extrabold truncate tracking-tight">
            {course.title}
          </h1>
          <p className="text-[11px] opacity-60 truncate">
            Stage {currentStageNumber} of 11 · {currentStage.shortTitle}
            {isTrailerMode ? " · Trailer" : ""}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isOwner && onSaveCourse && hasUnsavedChanges && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveCourse()}
              className="inline-flex items-center gap-1 rounded-full bg-[#1B7A4E] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? "Saving…" : "Save"}</span>
            </button>
          )}

          {isOwner && (
            <button
              type="button"
              onClick={() => {
                const next = appMode === "studio" ? "learner" : "studio";
                setAppMode(next);
                setToolsOpen(next === "studio");
              }}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                appMode === "studio"
                  ? "bg-[#C9A227] text-[#0A0A0A]"
                  : isDaylight
                    ? "bg-black/5 text-[#0A0A0A]"
                    : "bg-white/10 text-white"
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{appMode === "studio" ? "Done" : "Edit"}</span>
            </button>
          )}

          {isOwner && onOpenPublish && (
            <button
              type="button"
              onClick={onOpenPublish}
              className="inline-flex items-center gap-1 rounded-full bg-[#C9A227] px-3 py-1.5 text-xs font-bold text-[#0A0A0A]"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{visibility === "private" ? "Share" : "Shared"}</span>
            </button>
          )}

          {appMode === "studio" && (
            <button
              type="button"
              onClick={() => setToolsOpen((v) => !v)}
              aria-label="Slide tools"
              className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition ${
                toolsOpen
                  ? "bg-[#C9A227] text-[#0A0A0A]"
                  : isDaylight
                    ? "bg-black/5 text-[#0A0A0A]"
                    : "bg-white/10 text-white"
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          )}

          {/* Clean Overflow Menu for Secondary Controls */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              aria-label="Course options"
              className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition ${
                isDaylight ? "bg-black/5 text-[#0A0A0A]" : "bg-white/10 text-white"
              }`}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {moreMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMoreMenuOpen(false)} />
                <div
                  className={`absolute right-0 mt-2 w-56 rounded-2xl border shadow-2xl p-1.5 z-50 text-xs space-y-0.5 ${
                    isDaylight
                      ? "bg-white border-black/10 text-[#0A0A0A]"
                      : "bg-[#1A1A1A] border-white/15 text-[#F5F5F5]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setVoiceEngine((v) =>
                        v === "browser_tts" ? "server_tts" : v === "server_tts" ? "silent" : "browser_tts",
                      );
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 font-semibold"
                  >
                    <span className="inline-flex items-center gap-2">
                      {voiceEngine === "silent" ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5 text-[#C9A227]" />}
                      Voice
                    </span>
                    <span className="opacity-65">
                      {voiceEngine === "browser_tts" ? "Web TTS" : voiceEngine === "server_tts" ? "AI Voice" : "Silent"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setConditionMode((c) => (c === "daylight" ? "standard" : "daylight"));
                      setMoreMenuOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 font-semibold"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Contrast className="w-3.5 h-3.5 text-[#C9A227]" />
                      Theme
                    </span>
                    <span className="opacity-65">{isDaylight ? "Light" : "Dark"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setConditionMode((c) => (c === "data_saver" ? "standard" : "data_saver"));
                      setMoreMenuOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 font-semibold"
                  >
                    <span className="inline-flex items-center gap-2">
                      <WifiOff className="w-3.5 h-3.5 text-[#C9A227]" />
                      Data Saver
                    </span>
                    <span className="opacity-65">{conditionMode === "data_saver" ? "On" : "Off"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      replaySlide();
                      setMoreMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 font-semibold"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#C9A227]" />
                    Replay slide
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setShareModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 font-semibold"
                  >
                    <Share2 className="w-3.5 h-3.5 text-[#C9A227]" />
                    Share link &amp; Offline
                  </button>

                  {/* Desktop viewport simulator */}
                  <div className="hidden lg:block pt-1 mt-1 border-t border-black/10 dark:border-white/10">
                    <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider opacity-50">
                      Preview Frame
                    </div>
                    <div className="flex gap-1 px-2 pb-1">
                      {(
                        [
                          { id: "mobile", icon: Smartphone, label: "390px" },
                          { id: "desktop", icon: Monitor, label: "Full" },
                          { id: "compare", icon: Columns2, label: "Split" },
                        ] as const
                      ).map(({ id, icon: Icon, label }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            setViewLayout(id);
                            setMoreMenuOpen(false);
                          }}
                          className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] font-bold ${
                            viewLayout === id ? "bg-[#C9A227] text-[#0A0A0A]" : "bg-black/5 dark:bg-white/10"
                          }`}
                        >
                          <Icon className="w-3 h-3" />
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {appMode === "studio" && (
                    <div className="pt-1 mt-1 border-t border-black/10 dark:border-white/10">
                      <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider opacity-50 flex items-center gap-1">
                        <Sparkles className="w-3 h-3" /> State Simulator
                      </div>
                      <button type="button" onClick={() => simulateState("poll")} className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10">
                        Stage 3 Poll
                      </button>
                      <button type="button" onClick={() => simulateState("remediation")} className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10">
                        Quiz Remediation
                      </button>
                      <button type="button" onClick={() => simulateState("fail_floor")} className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-rose-500">
                        Fail (&lt;40% Floor)
                      </button>
                      <button type="button" onClick={() => simulateState("distinction")} className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-emerald-600 dark:text-emerald-400">
                        Distinction Certificate
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* MAIN STAGE BODY */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {lessonsOpen && (
          <aside className="hidden lg:block w-64 shrink-0 h-full">
            <LeftStageRail
              course={course}
              currentStageNumber={currentStageNumber}
              currentSlideIndex={currentSlideIndex}
              visitedSlideIds={visitedSlideIds}
              assessments={assessments}
              gradeSummary={gradeSummary}
              isTrailerMode={isTrailerMode}
              onSelectSlide={navigateToSlide}
              onResetCourseData={() => {
                setCourse(initialCourse);
                setAssessments({});
                setHasUnsavedChanges(false);
                showToast("Reset stage state.");
              }}
              onCloseDrawer={() => setLessonsOpen(false)}
            />
          </aside>
        )}

        <main className="flex-1 min-w-0 h-full px-3 pt-2.5 pb-2 flex items-center justify-center gap-4 overflow-hidden">
          {viewLayout === "compare" ? (
            <>
              <div className="flex-1 min-w-0 h-full flex items-center justify-center">{renderStageFrame(false)}</div>
              <div className="hidden xl:flex shrink-0 h-full items-center justify-center">{renderStageFrame(true)}</div>
            </>
          ) : (
            renderStageFrame(viewLayout === "mobile")
          )}
        </main>

        {appMode === "studio" && toolsOpen && (
          <aside className="hidden lg:block w-80 xl:w-96 shrink-0 h-full">
            <StudioInspector
              api={api}
              slide={currentSlide}
              activeTab={inspectorTab}
              onChangeTab={setInspectorTab}
              selectedTarget={selectedTarget}
              onSelectTarget={setSelectedTarget}
              bindingCueId={bindingCueId}
              onSetBindingCueId={setBindingCueId}
              onUpdateSlide={updateCurrentSlide}
              onPreviewCueAudio={(cueId) => {
                const idx = currentSlide.captions.findIndex((c) => c.id === cueId);
                if (idx >= 0) {
                  setActiveCueIndex(idx);
                  setCueManuallyFocused(true);
                  setIsPlaying(true);
                }
              }}
            />
          </aside>
        )}

        {/* Mobile 11-Stages Bottom Sheet */}
        {lessonsOpen && (
          <div
            onClick={() => setLessonsOpen(false)}
            className="lg:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-end"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full h-[72dvh] rounded-t-3xl overflow-hidden shadow-2xl"
            >
              <LeftStageRail
                course={course}
                currentStageNumber={currentStageNumber}
                currentSlideIndex={currentSlideIndex}
                visitedSlideIds={visitedSlideIds}
                assessments={assessments}
                gradeSummary={gradeSummary}
                isTrailerMode={isTrailerMode}
                onSelectSlide={navigateToSlide}
                onResetCourseData={() => {
                  setCourse(initialCourse);
                  setAssessments({});
                  setHasUnsavedChanges(false);
                }}
                onCloseDrawer={() => setLessonsOpen(false)}
              />
            </div>
          </div>
        )}

        {/* Mobile Studio Inspector Bottom Sheet */}
        {appMode === "studio" && toolsOpen && (
          <div
            onClick={() => setToolsOpen(false)}
            className="lg:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-end"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full h-[72dvh] rounded-t-3xl overflow-hidden shadow-2xl"
            >
              <StudioInspector
                api={api}
                slide={currentSlide}
                activeTab={inspectorTab}
                onChangeTab={setInspectorTab}
                selectedTarget={selectedTarget}
                onSelectTarget={setSelectedTarget}
                bindingCueId={bindingCueId}
                onSetBindingCueId={setBindingCueId}
                onUpdateSlide={updateCurrentSlide}
                onPreviewCueAudio={(cueId) => {
                  const idx = currentSlide.captions.findIndex((c) => c.id === cueId);
                  if (idx >= 0) {
                    setActiveCueIndex(idx);
                    setCueManuallyFocused(true);
                    setIsPlaying(true);
                  }
                }}
                onCloseMobile={() => setToolsOpen(false)}
              />
            </div>
          </div>
        )}
      </div>

      {/* INTEGRATED PEEBEE HOME-STYLE FLOATING BLACK & GOLD COURSE BOTTOM NAVIGATION */}
      <nav
        aria-label="Course navigation"
        className="safe-bottom shrink-0 px-3 pb-3 pt-1 flex justify-center z-30"
      >
        <div className="w-full max-w-md rounded-full bg-[#111111] border border-white/10 p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.35)] flex items-center gap-1.5">
          {/* Left Back Pill — matches Peebee Home `<` button */}
          <Link
            href={backHref}
            aria-label="Back to Learn"
            className="h-12 w-12 shrink-0 rounded-full flex items-center justify-center text-white hover:bg-white/10 active:scale-95 transition"
          >
            <ChevronLeft className="w-5 h-5" />
          </Link>

          {/* Right Gold Pill Bar — Course Navigation Controls */}
          <div className="flex-1 rounded-full bg-[#C9A227] text-[#0A0A0A] grid grid-cols-4 items-center px-1 py-1">
            <button
              type="button"
              disabled={flatIndex <= 0}
              onClick={goPrev}
              className="flex flex-col items-center justify-center gap-0.5 py-1 rounded-full active:scale-95 transition disabled:opacity-35"
            >
              <ChevronLeft className="w-5 h-5 stroke-[2.4]" />
              <span className="text-[11px] font-extrabold leading-none">Prev</span>
            </button>

            <button
              type="button"
              onClick={() => setIsPlaying((v) => !v)}
              className="flex flex-col items-center justify-center gap-0.5 py-1 rounded-full active:scale-95 transition"
            >
              {isPlaying ? (
                <Pause className="w-5 h-5 stroke-[2.4]" />
              ) : (
                <Play className="w-5 h-5 stroke-[2.4] fill-current" />
              )}
              <span className="text-[11px] font-extrabold leading-none">
                {isPlaying ? "Pause" : "Play"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setLessonsOpen((v) => !v)}
              className="flex flex-col items-center justify-center gap-0.5 py-1 rounded-full active:scale-95 transition"
            >
              <List className="w-5 h-5 stroke-[2.4]" />
              <span className="text-[11px] font-extrabold leading-none">Stages</span>
            </button>

            {isLastSlide && examHref ? (
              <Link
                href={examHref}
                className="flex flex-col items-center justify-center gap-0.5 py-1 rounded-full active:scale-95 transition"
              >
                <Award className="w-5 h-5 stroke-[2.4]" />
                <span className="text-[11px] font-extrabold leading-none">Exam</span>
              </Link>
            ) : (
              <button
                type="button"
                disabled={isLastSlide}
                onClick={goNext}
                className="flex flex-col items-center justify-center gap-0.5 py-1 rounded-full active:scale-95 transition disabled:opacity-35"
              >
                <ChevronRight className="w-5 h-5 stroke-[2.4]" />
                <span className="text-[11px] font-extrabold leading-none">Next</span>
              </button>
            )}
          </div>
        </div>
      </nav>

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 rounded-full bg-[#111111] text-white border border-[#C9A227]/50 px-4 py-2 text-xs font-semibold shadow-2xl">
          {toastMessage}
        </div>
      )}

      {/* Share & Offline Modal */}
      {shareModalOpen && (
        <ShareOfflineModal
          course={course}
          visibility={visibility}
          isOwner={isOwner}
          isTrailerMode={isTrailerMode}
          onToggleTrailerPreview={(enable) => {
            setIsTrailerMode(enable);
            if (enable && currentStageNumber > 4) navigateToSlide(1, 0);
          }}
          onOpenPublish={onOpenPublish}
          onSaveOffline={onSaveOffline}
          onClose={() => setShareModalOpen(false)}
        />
      )}
    </div>
  );
};
