import type {
  CourseStudioAdapter,
  StudioUploadSession,
  StudioVideoAsset,
  StudioVideoConfig,
  StudioVideoJob,
} from "@peebee/shared/course-studio";
import type { VideoChapterPlayback } from "@peebee/shared/video-chapter-player";
import { getStoredToken } from "./api";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";

async function req<T>(path: string, init: RequestInit = {}): Promise<{ status: number; data: T }> {
  const token = getStoredToken();
  const res = await fetch(`${BASE}/v1/learn-studio${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { message?: string; error?: string };
  if (!res.ok) {
    throw new Error(data.message || data.error || `Request failed (${res.status})`);
  }
  return { status: res.status, data };
}

export const learnCourseStudioAdapter: CourseStudioAdapter = {
  mode: "provider",
  getVideoConfig: async () => (await req<StudioVideoConfig>("/video-studio/config")).data,
  listVideoAssets: async () => (await req<{ assets: StudioVideoAsset[] }>("/video-studio/assets")).data,
  startVideoUpload: async (input) =>
    (await req<StudioUploadSession>("/video-studio/uploads", { method: "POST", body: JSON.stringify(input) })).data,
  finalizeVideoUpload: async (assetId) =>
    (await req<{ asset: StudioVideoAsset }>(`/video-studio/uploads/${encodeURIComponent(assetId)}/finalize`, { method: "POST" })).data,
  attachVideoCaptions: async (assetId, input) =>
    (
      await req<{ asset: StudioVideoAsset; chunkCount: number }>(
        `/video-studio/uploads/${encodeURIComponent(assetId)}/captions`,
        { method: "POST", body: JSON.stringify(input) },
      )
    ).data,
  registerYouTubeVideo: async (input) =>
    (
      await req<{ asset: StudioVideoAsset; chunkCount: number }>("/video-studio/youtube", {
        method: "POST",
        body: JSON.stringify(input),
      })
    ).data,
  createVideoCourseJob: async (input) => {
    const res = await req<{ jobId: string; ok?: boolean; courseId?: string | null; status?: string; error?: string }>(
      "/video-studio/jobs",
      { method: "POST", body: JSON.stringify(input) },
    );
    return {
      status: res.status,
      jobId: res.data.jobId,
      ok: res.data.ok,
      courseId: res.data.courseId,
      jobStatus: res.data.status,
      error: res.data.error,
    };
  },
  getVideoCourseJob: async (jobId) =>
    (await req<{ job: StudioVideoJob }>(`/video-studio/jobs/${encodeURIComponent(jobId)}`)).data,
  getLessonVideoPlayback: async (lessonId) =>
    (await req<{ playback: VideoChapterPlayback }>(`/lessons/${encodeURIComponent(lessonId)}/video-playback`)).data,
  saveLessonChapter: async (courseId, lessonId, range) =>
    (
      await req<{ ok: boolean; startSeconds: number; endSeconds: number }>(
        `/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/chapter`,
        { method: "PATCH", body: JSON.stringify(range) },
      )
    ).data,
};
