"use client";

import type { AppMode } from "@peebee/shared";
import { LearnStageScreen } from "@peebee/shared/learn-stage";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { api } from "../../../../lib/api";

function CustomerLearnPlayInner() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const courseId = decodeURIComponent(String(params?.id || ""));
  const mode: AppMode = searchParams.get("mode") === "studio" ? "studio" : "learner";
  const trailer = searchParams.get("mode") === "trailer";

  return (
    <LearnStageScreen
      api={api}
      courseId={courseId}
      initialMode={mode}
      initialTrailerMode={trailer}
      backHref="/learn"
      examHref={`/learn/play/${encodeURIComponent(courseId)}/exam`}
      shareBasePath="/learn/play"
    />
  );
}

export default function CustomerLearnPlayPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[#0B0A08] text-[#F7F5EE] flex items-center justify-center text-sm">Loading Peebee Stage…</div>}>
      <CustomerLearnPlayInner />
    </Suspense>
  );
}
