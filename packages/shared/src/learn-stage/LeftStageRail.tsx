"use client";

import React from "react";
import { Award, CheckCircle2, ChevronRight, Lock, RotateCcw, ShieldAlert, X } from "lucide-react";
import type { AssessmentRecord, CourseData } from "../ai/providers.js";
import type { GradeSummary } from "./grading.js";

interface LeftStageRailProps {
  course: CourseData;
  currentStageNumber: number;
  currentSlideIndex: number;
  visitedSlideIds: Record<string, boolean>;
  assessments: Record<number, AssessmentRecord>;
  gradeSummary: GradeSummary;
  isTrailerMode: boolean;
  onSelectSlide: (stageNumber: number, slideIndex?: number) => void;
  onResetCourseData: () => void;
  onCloseDrawer?: () => void;
}

export const LeftStageRail: React.FC<LeftStageRailProps> = ({
  course,
  currentStageNumber,
  currentSlideIndex,
  visitedSlideIds,
  assessments,
  gradeSummary,
  isTrailerMode,
  onSelectSlide,
  onResetCourseData,
  onCloseDrawer,
}) => {
  const modules = Array.from(new Set(course.stages.map((s) => s.moduleNumber))).sort(
    (a, b) => a - b,
  );

  const finalStageNum =
    course.stages.find((s) => s.hardFloorPercent && s.hardFloorPercent > 0)?.stageNumber ?? 10;

  const courseworkEarned =
    Math.round(
      gradeSummary.breakdown
        .filter((b) => b.stageNumber !== finalStageNum)
        .reduce((sum, b) => sum + b.earnedWeight, 0) * 10,
    ) / 10;

  const finalEarned =
    Math.round(
      (gradeSummary.breakdown.find((b) => b.stageNumber === finalStageNum)?.earnedWeight ?? 0) * 10,
    ) / 10;

  return (
    <div className="flex flex-col h-full bg-[#F7F3EE] dark:bg-[#0E0E0E] border-r border-black/[0.08] dark:border-white/[0.09] text-[#0A0A0A] dark:text-[#F5F5F5]">
      {/* Drag handle on mobile */}
      <div className="lg:hidden flex justify-center pt-2.5 pb-1 shrink-0">
        <div className="h-1.5 w-11 rounded-full bg-black/15 dark:bg-white/20" />
      </div>

      {/* Header */}
      <div className="px-5 py-3.5 border-b border-black/[0.08] dark:border-white/[0.09] flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="text-lg font-extrabold tracking-tight leading-tight">Lessons</div>
          <div className="text-[13px] font-medium text-[#5C6670] dark:text-[#A6A6A6] truncate mt-0.5">
            {course.title}
          </div>
        </div>
        {onCloseDrawer && (
          <button
            type="button"
            aria-label="Close lessons"
            onClick={onCloseDrawer}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.09] text-[#0A0A0A] dark:text-[#F5F5F5] active:scale-95 transition"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Peebee-Style Lesson List */}
      <div className="flex-1 overflow-y-auto studio-scroll px-4 py-4 space-y-5">
        {modules.map((modNum) => {
          const modStages = course.stages.filter((s) => s.moduleNumber === modNum);
          if (modStages.length === 0) return null;
          const groupTitle = modStages[0]?.moduleTitle || `Module ${modNum}`;

          return (
            <div key={modNum} className="space-y-2">
              <div className="px-1 text-xs font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D] truncate">
                {groupTitle}
              </div>

              <div className="space-y-2">
                {modStages.map((stage) => {
                  const isActiveStage = stage.stageNumber === currentStageNumber;
                  const isLockedInTrailer = isTrailerMode && stage.stageNumber > 3;
                  const rec = assessments[stage.stageNumber];
                  const allVisited = stage.slides.every((s) => visitedSlideIds[s.id]);

                  return (
                    <div key={stage.stageNumber} className="space-y-1.5">
                      <button
                        type="button"
                        disabled={isLockedInTrailer}
                        onClick={() => {
                          onSelectSlide(stage.stageNumber, 0);
                          onCloseDrawer?.();
                        }}
                        className={`w-full text-left px-4 py-3.5 rounded-[22px] border flex items-center justify-between gap-3 transition-all min-h-[58px] ${
                          isActiveStage
                            ? "bg-[#C9A227] border-[#C9A227] text-[#0A0A0A] shadow-[0_8px_22px_-10px_rgba(201,162,39,0.65)]"
                            : isLockedInTrailer
                              ? "opacity-40 cursor-not-allowed bg-white dark:bg-[#1C1C1C] border-black/[0.08] dark:border-white/[0.09]"
                              : "bg-white dark:bg-[#1C1C1C] border-black/[0.08] dark:border-white/[0.09] hover:border-[#C9A227]/70 active:scale-[0.99]"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-mono-tabular text-sm font-extrabold ${
                              isActiveStage
                                ? "bg-[#0A0A0A]/15 text-[#0A0A0A]"
                                : "bg-[#C9A227]/15 text-[#9A7815] dark:text-[#E0B93D]"
                            }`}
                          >
                            {stage.stageNumber}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-[15px] font-bold leading-snug truncate">
                              {stage.title}
                            </div>
                            <div
                              className={`text-xs font-medium mt-0.5 ${
                                isActiveStage
                                  ? "text-[#0A0A0A]/75"
                                  : "text-[#5C6670] dark:text-[#A6A6A6]"
                              }`}
                            >
                              {stage.assessmentWeight
                                ? rec?.submitted
                                  ? `Score: ${Math.round((rec.correct / Math.max(rec.total, 1)) * 100)}%`
                                  : `Quiz · ${stage.assessmentWeight}% weight`
                                : `${stage.slides.length} ${stage.slides.length === 1 ? "slide" : "slides"}`}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isLockedInTrailer ? (
                            <Lock className="w-4 h-4 opacity-60" />
                          ) : rec?.submitted || allVisited ? (
                            <CheckCircle2
                              className={`w-5 h-5 ${
                                isActiveStage ? "text-[#0A0A0A]" : "text-[#1B7A4E] dark:text-[#3EC480]"
                              }`}
                            />
                          ) : (
                            <ChevronRight
                              className={`w-5 h-5 ${
                                isActiveStage ? "text-[#0A0A0A]/70" : "text-[#5C6670] dark:text-[#A6A6A6]"
                              }`}
                            />
                          )}
                        </div>
                      </button>

                      {stage.slides.length > 1 && !isLockedInTrailer && (
                        <div className="ml-5 pl-3.5 border-l-2 border-[#C9A227]/35 space-y-1.5">
                          {stage.slides.map((sl, sIdx) => {
                            const isCurrentSub = isActiveStage && sIdx === currentSlideIndex;
                            return (
                              <button
                                key={sl.id}
                                type="button"
                                onClick={() => {
                                  onSelectSlide(stage.stageNumber, sIdx);
                                  onCloseDrawer?.();
                                }}
                                className={`w-full text-left px-3.5 py-2.5 rounded-2xl text-[14px] font-semibold flex items-center justify-between gap-2 transition-colors ${
                                  isCurrentSub
                                    ? "bg-[#C9A227]/20 text-[#9A7815] dark:text-[#E0B93D] font-bold"
                                    : "text-[#5C6670] dark:text-[#BDBDBD] hover:bg-black/5 dark:hover:bg-white/5"
                                }`}
                              >
                                <span className="truncate">{sl.title}</span>
                                <ChevronRight className="w-4 h-4 shrink-0 opacity-60" />
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Mastery Grade Footer */}
      <div className="p-4 border-t border-black/[0.08] dark:border-white/[0.09] bg-white/80 dark:bg-[#161616] shrink-0 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-extrabold">Mastery Progress</span>
          <span className="font-mono-tabular text-base font-black text-[#9A7815] dark:text-[#E0B93D]">
            {gradeSummary.weightedScore}%
          </span>
        </div>

        <div className="h-2 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              gradeSummary.failedHardFloor ? "bg-rose-500" : "bg-[#C9A227]"
            }`}
            style={{ width: `${Math.min(100, gradeSummary.weightedScore)}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#5C6670] dark:text-[#A6A6A6]">
          <span className="font-mono-tabular">
            Checks {courseworkEarned}/40 · Final {finalEarned}/60
          </span>
          <button
            type="button"
            onClick={onResetCourseData}
            className="inline-flex items-center gap-1 font-bold text-[#0A0A0A] dark:text-[#F5F5F5] hover:text-[#C9A227] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>

        {(gradeSummary.failedHardFloor ||
          gradeSummary.status === "distinction" ||
          gradeSummary.status === "merit") && (
          <div className="text-xs font-bold">
            {gradeSummary.failedHardFloor ? (
              <span className="inline-flex items-center gap-1 text-rose-500">
                <ShieldAlert className="w-4 h-4" />
                Below 40% Final Floor
              </span>
            ) : gradeSummary.status === "distinction" ? (
              <span className="inline-flex items-center gap-1 text-[#9A7815] dark:text-[#E0B93D]">
                <Award className="w-4 h-4" />
                Distinction
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                <Award className="w-4 h-4" />
                Merit
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
