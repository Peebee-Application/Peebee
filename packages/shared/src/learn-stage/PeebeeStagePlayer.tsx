"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Award,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Contrast,
  Edit3,
  Globe,
  Menu,
  Monitor,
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

type LearnStudioApi = ReturnType<typeof learnStudioMethods>;
import { LeftStageRail } from "./LeftStageRail.js";
import { ShareOfflineModal } from "./ShareOfflineModal.js";
import { SlideRenderer } from "./SlideRenderer.js";
import { StudioInspector } from "./StudioInspector.js";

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
  backHref = "/",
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
  const [conditionMode, setConditionMode] = useState<ConditionMode>("standard");
  const [voiceEngine, setVoiceEngine] = useState<VoiceEngine>("browser_tts");

  const [lessonsOpen, setLessonsOpen] = useState<boolean>(false);
  const [toolsOpen, setToolsOpen] = useState<boolean>(false);
  const [shareModalOpen, setShareModalOpen] = useState<boolean>(false);
  const [simMenuOpen, setSimMenuOpen] = useState<boolean>(false);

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
      showToast("Stage changes saved to course.");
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
  }, [isPlaying, activeCueIndex, currentSlide, voiceEngine, language, stopPlaybackMedia]);

  // Quiz handlers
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

  // State Simulator presets
  const simulateState = (preset: "poll" | "remediation" | "fail_floor" | "distinction") => {
    setSimMenuOpen(false);
    if (preset === "poll") {
      navigateToSlide(3, 0);
      showToast("Simulated: Stage 3 Interactive Poll");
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
      showToast("Simulated: Quiz Remediation state");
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
      showToast("Simulated: <40% Final Exam Floor fail");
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
      showToast("Simulated: Distinction Certificate (100%)");
    }
  };

  if (!currentSlide || !currentStage) return null;

  const activeCue = currentSlide.captions[activeCueIndex] ?? currentSlide.captions[0] ?? null;
  const activeHighlightIndex = isPlaying || cueManuallyFocused ? (activeCue?.highlightIndex ?? null) : null;
  const isDaylight = conditionMode === "daylight";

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
      className={`stage-container relative flex flex-col overflow-hidden rounded-2xl border shadow-2xl transition-all duration-300 ${
        isDaylight
          ? "bg-[#FAF8F2] border-[#E0D8C3] text-[#141310]"
          : "bg-[#141310] border-[#2B271E] text-[#F7F5EE]"
      } ${isMobileSim ? "w-[390px] max-w-full h-full max-h-[760px]" : "w-full h-full max-w-5xl"}`}
    >
      {/* Top Segmented Story Progress Bar */}
      <div className="px-3 pt-2.5 pb-1 flex items-center gap-1 shrink-0">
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
                  ? "w-full bg-[#C99D2B]/70"
                  : idx === flatIndex
                    ? "w-full bg-[#D6A931]"
                    : "w-0"
              }`}
            />
          </button>
        ))}
      </div>

      {/* Main Zero-Scroll Slide Canvas */}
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

        {/* Video-like Center Play/Pause Overlay (Learner Mode when paused on non-quiz slides) */}
        {appMode === "learner" && !isPlaying && currentSlide.template !== "scenario_quiz" && currentSlide.template !== "interactive_poll" && (
          <button
            type="button"
            aria-label="Play slide narration"
            onClick={() => setIsPlaying(true)}
            className="absolute right-4 bottom-4 z-30 flex items-center gap-2 rounded-full bg-[#C99D2B] hover:bg-[#D6A931] text-[#141310] px-4 py-2.5 text-xs font-bold shadow-xl transition-transform hover:scale-105"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Play Narration</span>
          </button>
        )}
      </div>

      {/* Live Synced Caption Bar + Transport Controls */}
      <div
        className={`shrink-0 border-t px-3.5 py-2.5 flex flex-col gap-2 ${
          isDaylight ? "bg-[#F3EFE4] border-[#E6E0D0]" : "bg-[#11100D] border-[#2B271E]"
        }`}
      >
        <div className="flex items-center gap-2.5 min-h-[34px]">
          <div className="flex items-end gap-0.5 h-4 shrink-0" aria-hidden="true">
            {[0, 1, 2, 3].map((b) => (
              <span
                key={b}
                style={{ animationDelay: `${b * 140}ms` }}
                className={`w-1 rounded-full ${
                  isPlaying ? "h-full bg-[#D6A931] eq-bar" : "h-1.5 bg-[#8C867A]/50"
                }`}
              />
            ))}
          </div>
          <p className="text-xs sm:text-[13px] leading-snug font-medium flex-1 line-clamp-2">
            {audioLoading
              ? "Synthesizing narration…"
              : captionOverride || activeCue?.text || currentSlide.subtitle || currentSlide.title}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsPlaying((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#C99D2B] hover:bg-[#D6A931] text-[#141310] text-xs font-bold"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              <span>{isPlaying ? "Pause" : "Play"}</span>
            </button>
            <button
              type="button"
              onClick={replaySlide}
              aria-label="Replay slide"
              className="p-1.5 rounded-lg border border-black/10 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/10"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono-tabular text-[11px] text-[#8C867A] ml-1">
              {flatIndex + 1} / {flatSlides.length}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {examHref && currentStageNumber >= 10 && (
              <Link
                href={examHref}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
              >
                <Award className="w-3.5 h-3.5" />
                <span>Official Exam</span>
              </Link>
            )}
            <button
              type="button"
              disabled={flatIndex <= 0}
              onClick={goPrev}
              aria-label="Previous slide"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-black/10 dark:border-white/15 text-xs font-semibold disabled:opacity-35"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Prev</span>
            </button>
            <button
              type="button"
              disabled={flatIndex >= flatSlides.length - 1}
              onClick={goNext}
              aria-label="Next slide"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#141310] dark:bg-[#F7F5EE] text-[#F7F5EE] dark:text-[#141310] text-xs font-bold disabled:opacity-35"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div
      data-theme={isDaylight ? "light" : "dark"}
      className={`h-[100dvh] w-full overflow-hidden flex flex-col select-none ${
        isDaylight ? "bg-[#EFEAE0] text-[#141310]" : "bg-[#0B0A08] text-[#F7F5EE]"
      }`}
    >
      {/* TOP STUDIO BAR */}
      <header className="h-14 shrink-0 px-3 border-b border-[#E6E0D0] dark:border-[#2B271E] bg-[#FAF8F2] dark:bg-[#141310] flex items-center justify-between gap-2 z-30">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            href={backHref}
            aria-label="Back to Peebee Learn"
            className="p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <button
            type="button"
            onClick={() => setLessonsOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[#E6E0D0] dark:border-[#2B271E] text-xs font-semibold hover:border-[#C99D2B] shrink-0"
          >
            <Menu className="w-4 h-4 text-[#C99D2B]" />
            <span className="hidden sm:inline">11 Stages</span>
          </button>
          <div className="min-w-0 hidden md:block">
            <div className="text-xs font-bold truncate max-w-[220px]">{course.title}</div>
            <div className="text-[10px] text-[#8C867A] truncate">
              Depth: {course.depth} · Stage {currentStageNumber}/11
              {isTrailerMode ? " · Trailer Preview" : ""}
            </div>
          </div>
        </div>

        {/* Center Mode Switch & Device/Condition Simulator */}
        <div className="flex items-center gap-1.5">
          {isOwner && (
            <div className="flex items-center p-0.5 rounded-xl bg-[#EFEAE0] dark:bg-[#1E1C16] border border-[#E6E0D0] dark:border-[#2B271E]">
              <button
                type="button"
                onClick={() => setAppMode("learner")}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  appMode === "learner" ? "bg-[#C99D2B] text-[#141310]" : "text-[#8C867A]"
                }`}
              >
                <Play className="w-3 h-3" />
                <span className="hidden sm:inline">Preview</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAppMode("studio");
                  setToolsOpen(true);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  appMode === "studio" ? "bg-[#C99D2B] text-[#141310]" : "text-[#8C867A]"
                }`}
              >
                <Edit3 className="w-3 h-3" />
                <span className="hidden sm:inline">Edit Slide</span>
              </button>
            </div>
          )}

          {/* Device Viewport Simulator (desktop screens) */}
          <div className="hidden lg:flex items-center p-0.5 rounded-xl bg-[#EFEAE0] dark:bg-[#1E1C16] border border-[#E6E0D0] dark:border-[#2B271E]">
            {(
              [
                { id: "mobile", icon: Smartphone, label: "Mobile 390px" },
                { id: "desktop", icon: Monitor, label: "Desktop" },
                { id: "compare", icon: Columns2, label: "Compare" },
              ] as const
            ).map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                type="button"
                title={label}
                aria-label={label}
                onClick={() => setViewLayout(id)}
                className={`p-1.5 rounded-lg transition-colors ${
                  viewLayout === id ? "bg-[#C99D2B] text-[#141310]" : "text-[#8C867A] hover:text-current"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>

          {/* Condition Simulator: Standard / Data Saver / Daylight */}
          <div className="flex items-center p-0.5 rounded-xl bg-[#EFEAE0] dark:bg-[#1E1C16] border border-[#E6E0D0] dark:border-[#2B271E]">
            <button
              type="button"
              title="Toggle Daylight High-Contrast"
              onClick={() => setConditionMode((c) => (c === "daylight" ? "standard" : "daylight"))}
              className={`p-1.5 rounded-lg transition-colors ${
                conditionMode === "daylight" ? "bg-[#C99D2B] text-[#141310]" : "text-[#8C867A]"
              }`}
            >
              <Contrast className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Toggle Data Saver Vector Mode"
              onClick={() => setConditionMode((c) => (c === "data_saver" ? "standard" : "data_saver"))}
              className={`p-1.5 rounded-lg transition-colors ${
                conditionMode === "data_saver" ? "bg-[#C99D2B] text-[#141310]" : "text-[#8C867A]"
              }`}
            >
              <WifiOff className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Voice Engine Toggle */}
          <button
            type="button"
            title={`Voice: ${voiceEngine}`}
            onClick={() =>
              setVoiceEngine((v) =>
                v === "browser_tts" ? "server_tts" : v === "server_tts" ? "silent" : "browser_tts",
              )
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#E6E0D0] dark:border-[#2B271E] text-xs font-semibold"
          >
            {voiceEngine === "silent" ? (
              <VolumeX className="w-3.5 h-3.5 text-[#8C867A]" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-[#C99D2B]" />
            )}
            <span className="hidden xl:inline">
              {voiceEngine === "browser_tts" ? "Web TTS" : voiceEngine === "server_tts" ? "AI Voice" : "Silent"}
            </span>
          </button>
        </div>

        {/* Right Actions: State Simulator, Save, Publish, Share */}
        <div className="flex items-center gap-1.5 shrink-0">
          {appMode === "studio" && (
            <div className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => setSimMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#E6E0D0] dark:border-[#2B271E] text-xs font-semibold hover:border-[#C99D2B]"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#C99D2B]" />
                <span className="hidden xl:inline">Simulate</span>
              </button>
              {simMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-[#FAF8F2] dark:bg-[#171612] border border-[#E6E0D0] dark:border-[#2B271E] shadow-2xl p-1.5 z-50 text-xs">
                  <button type="button" onClick={() => simulateState("poll")} className="w-full text-left px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10">
                    Stage 3 Poll
                  </button>
                  <button type="button" onClick={() => simulateState("remediation")} className="w-full text-left px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10">
                    Quiz Remediation
                  </button>
                  <button type="button" onClick={() => simulateState("fail_floor")} className="w-full text-left px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-rose-500">
                    Fail (&lt;40% Floor)
                  </button>
                  <button type="button" onClick={() => simulateState("distinction")} className="w-full text-left px-3 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-emerald-600 dark:text-emerald-400">
                    Distinction Certificate
                  </button>
                </div>
              )}
            </div>
          )}

          {isOwner && onSaveCourse && hasUnsavedChanges && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveCourse()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? "Saving…" : "Save"}</span>
            </button>
          )}

          {isOwner && onOpenPublish && (
            <button
              type="button"
              onClick={onOpenPublish}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#C99D2B] hover:bg-[#D6A931] text-[#141310] text-xs font-bold"
            >
              <Globe className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {visibility === "private" ? "Publish & Share" : visibility === "unlisted" ? "Shared Link" : "Public"}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShareModalOpen(true)}
            aria-label="Share or save offline"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#E6E0D0] dark:border-[#2B271E] text-xs font-semibold hover:border-[#C99D2B]"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Share</span>
          </button>

          {appMode === "studio" && (
            <button
              type="button"
              onClick={() => setToolsOpen((v) => !v)}
              aria-label="Toggle studio inspector"
              className={`p-2 rounded-xl border transition-colors ${
                toolsOpen
                  ? "bg-[#C99D2B] text-[#141310] border-[#C99D2B]"
                  : "border-[#E6E0D0] dark:border-[#2B271E]"
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* BODY: Collapsible Left Rail + Center 100dvh Stage + Contextual Right Inspector */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Desktop Left Rail */}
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

        {/* Center Interactive Stage */}
        <main className="flex-1 min-w-0 h-full p-2 sm:p-4 flex items-center justify-center gap-4 overflow-hidden">
          {viewLayout === "compare" ? (
            <>
              <div className="flex-1 min-w-0 h-full flex items-center justify-center">{renderStageFrame(false)}</div>
              <div className="hidden xl:flex shrink-0 h-full items-center justify-center">{renderStageFrame(true)}</div>
            </>
          ) : (
            renderStageFrame(viewLayout === "mobile")
          )}
        </main>

        {/* Desktop Right Studio Inspector */}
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

        {/* Mobile Left Rail Bottom Sheet (70dvh) */}
        {lessonsOpen && (
          <div
            onClick={() => setLessonsOpen(false)}
            className="lg:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-end"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full h-[70dvh] rounded-t-3xl overflow-hidden shadow-2xl"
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

        {/* Mobile Studio Inspector Bottom Sheet (70dvh) */}
        {appMode === "studio" && toolsOpen && (
          <div
            onClick={() => setToolsOpen(false)}
            className="lg:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-end"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full h-[70dvh] rounded-t-3xl overflow-hidden shadow-2xl"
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

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 rounded-full bg-[#141310] text-[#F7F5EE] border border-[#C99D2B]/50 px-4 py-2 text-xs font-semibold shadow-2xl">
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
