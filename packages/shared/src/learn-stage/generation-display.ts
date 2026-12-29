import type { LearnStudioJobStatus } from "../ai/providers.js";

type DisplayCourseStatus = LearnStudioJobStatus["courseStatus"];

/** Generation is not evidence that an entire course is playable. Presentation only. */
export function generationDisplay(courseStatus: DisplayCourseStatus, job?: LearnStudioJobStatus) {
  const progress = job?.progressPct;
  const percent = typeof progress === "number" && Number.isFinite(progress) ? Math.max(0, Math.min(100, progress)) : 0;
  if (job?.cancelled) return { title: "Generation cancelled", detail: "Course generation was cancelled. Check the recorded course status.", percent };
  if (job?.status === "failed" || job?.interrupted || (courseStatus === "failed" && job?.status !== "completed")) {
    return { title: "Needs attention", detail: job?.errorMessage || "Check generation status or retry when available.", percent };
  }
  if (job?.status === "completed") {
    if (job.narration?.canOpenCourse === false) {
      return { title: job.narration.phase === "needs_attention" ? "Narration needs attention" : "Preparing course for study", detail: "Content generation finished. Playback is not yet available.", percent };
    }
    return { title: "Generation finished", detail: "Checking course availability in your library. Generation completion does not confirm playback.", percent };
  }
  return { title: job?.status === "queued" ? "Queued" : "Creating course", detail: job?.stageLog?.at(-1)?.label ?? "Waiting for generation to start", percent };
}
