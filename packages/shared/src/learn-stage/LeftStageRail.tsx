"use client";

import React from "react";
import { Award, CheckCircle2, Lock, RotateCcw, ShieldAlert, X } from "lucide-react";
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
  const modules = [1, 2, 3, 4] as const;

  const courseworkEarned =
    Math.round(
      gradeSummary.breakdown
        .filter((b) => b.stageNumber !== 10)
        .reduce((sum, b) => sum + b.earnedWeight, 0) * 10,
    ) / 10;

  const finalEarned =
    Math.round(
      (gradeSummary.breakdown.find((b) => b.stageNumber === 10)?.earnedWeight ?? 0) * 10,
    ) / 10;

  return (
    <div className="flex flex-col h-full bg-[#FAF8F2] dark:bg-[#171612] border-r border-[#E6E0D0] dark:border-[#2B271E] text-[#141310] dark:text-[#F7F5EE]">
      <div className="px-4 py-3.5 border-b border-[#E6E0D0] dark:border-[#2B271E] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="font-display text-sm font-bold truncate">11 Stages</div>
          <div className="text-[11px] text-[#6B665B] dark:text-[#9C9688] truncate">
            {course.title}
          </div>
        </div>
        {onCloseDrawer && (
          <button
            type="button"
            aria-label="Close lessons"
            onClick={onCloseDrawer}
            className="p-1.5 rounded-lg text-[#6B665B] hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-4">
        {modules.map((modNum) => {
          const modStages = course.stages.filter((s) => s.moduleNumber === modNum);
          if (modStages.length === 0) return null;

          return (
            <div key={modNum}>
              <div className="px-2 mb-1 text-[11px] font-semibold text-[#9F7816] dark:text-[#E5BD4B] truncate">
                Module {modNum} · {modStages[0]?.moduleTitle}
              </div>
              <div className="space-y-0.5">
                {modStages.map((stage) => {
                  const isActiveStage = stage.stageNumber === currentStageNumber;
                  const isLockedInTrailer = isTrailerMode && stage.stageNumber > 4;
                  const rec = assessments[stage.stageNumber];
                  const allVisited = stage.slides.every((s) => visitedSlideIds[s.id]);

                  return (
                    <div key={stage.stageNumber}>
                      <button
                        type="button"
                        disabled={isLockedInTrailer}
                        onClick={() => {
                          onSelectSlide(stage.stageNumber, 0);
                          onCloseDrawer?.();
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 transition-colors min-h-[40px] ${
                          isActiveStage
                            ? "bg-[#C99D2B] text-[#141310] font-semibold"
                            : isLockedInTrailer
                              ? "opacity-40 cursor-not-allowed"
                              : "hover:bg-black/5 dark:hover:bg-white/5"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`font-mono-tabular text-[11px] w-4 shrink-0 ${
                              isActiveStage ? "text-[#141310]/70" : "text-[#8C867A]"
                            }`}
                          >
                            {stage.stageNumber}.
                          </span>
                          <span className="text-xs truncate">{stage.shortTitle}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {stage.assessmentWeight && (
                            <span
                              className={`font-mono-tabular text-[10px] ${
                                isActiveStage ? "text-[#141310]/80" : "text-[#8C867A]"
                              }`}
                            >
                              {rec?.submitted
                                ? `${Math.round((rec.correct / Math.max(rec.total, 1)) * 100)}%`
                                : `${stage.assessmentWeight}%`}
                            </span>
                          )}
                          {isLockedInTrailer ? (
                            <Lock className="w-3 h-3 opacity-60" />
                          ) : rec?.submitted || allVisited ? (
                            <CheckCircle2
                              className={`w-3.5 h-3.5 ${
                                isActiveStage ? "text-[#141310]" : "text-[#C99D2B]"
                              }`}
                            />
                          ) : null}
                        </div>
                      </button>

                      {stage.slides.length > 1 && !isLockedInTrailer && (
                        <div className="ml-6 mt-1 pl-2.5 border-l border-[#E6E0D0] dark:border-[#2B271E] space-y-0.5">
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
                                className={`w-full text-left px-2 py-1.5 rounded-lg text-[11px] truncate transition-colors ${
                                  isCurrentSub
                                    ? "text-[#9F7816] dark:text-[#E5BD4B] font-semibold bg-[#C99D2B]/15"
                                    : "text-[#6B665B] dark:text-[#9C9688] hover:text-[#141310] dark:hover:text-white"
                                }`}
                              >
                                {stage.stageNumber}.{sIdx + 1} · {sl.title}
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

      <div className="p-3.5 border-t border-[#E6E0D0] dark:border-[#2B271E] bg-[#F3EFE4] dark:bg-[#13120F] shrink-0 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold">Mastery Grade</span>
          <span className="font-mono-tabular text-sm font-bold text-[#9F7816] dark:text-[#E5BD4B]">
            {gradeSummary.weightedScore}%
          </span>
        </div>

        <div className="h-1.5 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              gradeSummary.failedHardFloor ? "bg-rose-500" : "bg-[#C99D2B]"
            }`}
            style={{ width: `${Math.min(100, gradeSummary.weightedScore)}%` }}
          />
        </div>

        <div className="flex items-center justify-between text-[10px] font-mono-tabular text-[#6B665B] dark:text-[#9C9688]">
          <span>Quizzes {courseworkEarned}/40</span>
          <span>Final {finalEarned}/60</span>
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px]">
          {gradeSummary.failedHardFloor ? (
            <span className="inline-flex items-center gap-1 text-rose-500 font-medium">
              <ShieldAlert className="w-3.5 h-3.5" />
              &lt;40% Floor
            </span>
          ) : gradeSummary.status === "distinction" ? (
            <span className="inline-flex items-center gap-1 text-[#9F7816] dark:text-[#E5BD4B] font-medium">
              <Award className="w-3.5 h-3.5" />
              Distinction
            </span>
          ) : gradeSummary.status === "merit" ? (
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
              <Award className="w-3.5 h-3.5" />
              Merit
            </span>
          ) : (
            <span className="text-[#6B665B] dark:text-[#9C9688]">40% Final Floor</span>
          )}
          <button
            type="button"
            onClick={onResetCourseData}
            className="inline-flex items-center gap-1 text-[#6B665B] hover:text-[#141310] dark:hover:text-white transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>
      </div>
    </div>
  );
};
