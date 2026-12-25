"use client";

import { LearnOneFormStudio } from "@peebee/shared/learn-one-form-studio";
import { LearningCreator } from "@peebee/shared/learning-creator";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { homeFont } from "../../../components/home/home-font";
import { api } from "../../../lib/api";

function Create() {
  const params = useSearchParams();
  const router = useRouter();
  const isClassic = Boolean(
    params.get("course") || params.get("review") === "1" || params.get("classic") === "1",
  );

  if (isClassic) {
    return (
      <LearningCreator
        api={api}
        initialCourseId={params.get("course") || undefined}
        reviewOnly={params.get("review") === "1"}
        studyBase={
          typeof window !== "undefined"
            ? `${window.location.origin}/learn/study`
            : "/learn/study"
        }
      />
    );
  }

  return (
    <LearnOneFormStudio
      api={api}
      initialTopic={params.get("topic") || ""}
      autoStart={params.get("auto") === "1"}
      title="Create a course"
      customerTitleOnly
      playHref={(id) => `/learn/play/${encodeURIComponent(id)}`}
      onBackground={() => router.push("/learn/ai-courses")}
      onCourseReady={(id) => router.push(`/learn/play/${encodeURIComponent(id)}`)}
    />
  );
}

export default function Page() {
  return (
    <div className={`mx-auto max-w-5xl px-4 pb-32 pt-5 ${homeFont.className}`}>
      <Suspense fallback={<p className="text-sm text-ink-500">Loading…</p>}>
        <Create />
      </Suspense>
    </div>
  );
}
