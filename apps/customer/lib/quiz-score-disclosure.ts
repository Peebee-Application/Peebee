/** Explain the reported score alongside the earned points. Never decide a pass or alter a grade. */
export function quizScoreDisclosure(earned: number, total: number, reportedPercent: number): string | null {
  if (![earned, total, reportedPercent].every(Number.isFinite) || total <= 0 || earned < 0 || earned > total || reportedPercent < 0 || reportedPercent > 100) return null;
  const fromPoints = earned / total * 100;
  if (Math.abs(reportedPercent - fromPoints) < 1e-9) return null;
  const rounded = Number(fromPoints.toFixed(2));
  const pointText = rounded === 100 && fromPoints < 100 ? "less than 100%" : rounded === 0 && fromPoints > 0 ? "more than 0%" : `approximately ${rounded.toLocaleString("en-UG", { maximumFractionDigits: 2 })}%`;
  const reportedLabel = reportedPercent === Math.round(fromPoints) ? "Rounded reported score" : "Reported score";
  return `${reportedLabel}: ${reportedPercent}%. Your points correspond to ${pointText}. The recorded grading outcome is shown above.`;
}
