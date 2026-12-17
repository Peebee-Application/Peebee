"use client";

import { LearnCoursePlayer } from "@peebee/shared/learn-course-player";
import { useParams } from "next/navigation";
import { homeFont } from "../../../../components/home/home-font";
import { api } from "../../../../lib/api";

export default function CustomerLearnPlayPage() {
  const params = useParams<{ id: string }>();
  const courseId = decodeURIComponent(String(params?.id || ""));

  return (
    <div className={`mx-auto max-w-3xl px-4 pb-32 pt-5 ${homeFont.className}`}>
      <LearnCoursePlayer
        api={api}
        courseId={courseId}
        customerTitleOnly
        examHref={(cid) => `/learn/play/${encodeURIComponent(cid)}/exam`}
      />
    </div>
  );
}
