"use client";
import { Suspense, useCallback } from "react";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { LearningStudy } from "@peebee/shared/learning-study";
import { homeFont } from "../../../../components/home/home-font";
import { api } from "../../../../lib/api";
import { useAuth } from "../../../../lib/auth-context";
import { rememberReturnTo } from "../../../../lib/return-to";
function Study() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>(),
    params = useSearchParams(),
    { user, ready } = useAuth();
  // Native Learn courses have no creator publication; open them in the course player.
  const openNativeCourse = useCallback(
    () => router.replace(id ? `/learn/course/${encodeURIComponent(id)}` : "/learn"),
    [id, router],
  );
  if (!ready) return <p className="text-sm text-ink-500">Opening course…</p>;
  return (
    <LearningStudy
      api={api}
      courseId={id}
      onPublicationMissing={openNativeCourse}
      inviteToken={params.get("invite") || undefined}
      signedIn={!!user}
      onSignIn={() => {
        rememberReturnTo(window.location.pathname + window.location.search);
        router.push("/login");
      }}
    />
  );
}
export default function Page() {
  return (
    <div className={`mx-auto max-w-6xl px-4 pb-32 pt-5 ${homeFont.className}`}>
      <Suspense fallback={<p className="text-sm text-ink-500">Opening course…</p>}>
        <Study />
      </Suspense>
    </div>
  );
}
