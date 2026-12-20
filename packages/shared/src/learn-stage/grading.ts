import type { AssessmentRecord, CourseData, CourseSlideV2 } from "../ai/providers.js";

export interface GradeSummary {
  weightedScore: number; // 0-100
  completedWeight: number; // 0-100
  finalExamPercent: number | null;
  failedHardFloor: boolean;
  status: "in_progress" | "fail_floor" | "fail_overall" | "pass" | "merit" | "distinction";
  breakdown: Array<{
    stageNumber: number;
    label: string;
    weight: number;
    percent: number | null;
    earnedWeight: number;
    hardFloor?: number;
  }>;
}

export function computeWeightedGrade(
  course: CourseData,
  records: Record<number, AssessmentRecord>,
): GradeSummary {
  const assessmentStages = course.stages.filter((s) => typeof s.assessmentWeight === "number");
  let weightedScore = 0;
  let completedWeight = 0;
  let finalExamPercent: number | null = null;
  let failedHardFloor = false;

  const breakdown = assessmentStages.map((stage) => {
    const weight = stage.assessmentWeight ?? 0;
    const rec = records[stage.stageNumber];
    let percent: number | null = null;
    let earnedWeight = 0;

    if (rec && rec.submitted && rec.total > 0) {
      percent = Math.round((rec.correct / rec.total) * 100);
      earnedWeight = (rec.correct / rec.total) * weight;
      weightedScore += earnedWeight;
      completedWeight += weight;

      if (stage.stageNumber === 10) {
        finalExamPercent = percent;
        if (stage.hardFloorPercent && percent < stage.hardFloorPercent) {
          failedHardFloor = true;
        }
      }
    }

    return {
      stageNumber: stage.stageNumber,
      label: stage.shortTitle,
      weight,
      percent,
      earnedWeight: Math.round(earnedWeight * 10) / 10,
      hardFloor: stage.hardFloorPercent,
    };
  });

  const roundedWeighted = Math.round(weightedScore);

  let status: GradeSummary["status"] = "in_progress";
  if (failedHardFloor) {
    status = "fail_floor";
  } else if (finalExamPercent !== null) {
    if (roundedWeighted >= 85) {
      status = "distinction";
    } else if (roundedWeighted >= 70) {
      status = "merit";
    } else if (roundedWeighted >= 50) {
      status = "pass";
    } else {
      status = "fail_overall";
    }
  }

  return {
    weightedScore: roundedWeighted,
    completedWeight,
    finalExamPercent,
    failedHardFloor,
    status,
    breakdown,
  };
}

export interface AttributionEntry {
  slideTitle: string;
  stageNumber: number;
  attribution: string;
  provider: string;
  licenseUrl?: string;
}

export function collectMediaAttributions(course: CourseData): AttributionEntry[] {
  const entries: AttributionEntry[] = [];
  const seen = new Set<string>();

  for (const stage of course.stages) {
    for (const slide of stage.slides) {
      const media = slide.media;
      if (media?.attribution && !seen.has(media.attribution)) {
        seen.add(media.attribution);
        entries.push({
          slideTitle: slide.title,
          stageNumber: stage.stageNumber,
          attribution: media.attribution,
          provider: media.sourceProvider ?? "open-license",
          licenseUrl: media.licenseUrl,
        });
      }
    }
  }
  return entries;
}

export function getSlideCharWarnings(slide: CourseSlideV2): {
  titleOver: boolean;
  subtitleOver: boolean;
  overItemIndices: number[];
  hasAnyWarning: boolean;
} {
  const titleOver = slide.title.length > 55;
  const subtitleOver = (slide.subtitle?.length ?? 0) > 95;
  const overItemIndices: number[] = [];
  (slide.items ?? []).forEach((item, idx) => {
    if (item.title.length > 42 || (item.subtitle?.length ?? 0) > 85) {
      overItemIndices.push(idx);
    }
  });
  return {
    titleOver,
    subtitleOver,
    overItemIndices,
    hasAnyWarning: titleOver || subtitleOver || overItemIndices.length > 0,
  };
}
