"use client";

import { LearnCourseExam } from "@peebee/shared/learn-course-exam";
import { useParams } from "next/navigation";
import { homeFont } from "../../../../../components/home/home-font";
import { api } from "../../../../../lib/api";

export default function CustomerLearnExamPage() {
  const params = useParams<{ id: string }>();
  const courseId = decodeURIComponent(String(params?.id || ""));

  return (
    <div className={`mx-auto max-w-3xl px-4 pb-32 pt-5 ${homeFont.className}`}>
      <LearnCourseExam
        api={api}
        courseId={courseId}
        customerTitleOnly
        playerHref={(cid) => `/learn/play/${encodeURIComponent(cid)}`}
        verifyHref={(code) => `/learn/verify/${encodeURIComponent(code)}`}
      />
    </div>
  );
}
