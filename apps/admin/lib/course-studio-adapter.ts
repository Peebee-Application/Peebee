import type {
  CourseStudioAdapter,
  StudioUploadSession,
  StudioVideoAsset,
  StudioVideoConfig,
  StudioVideoJob,
} from "@peebee/shared/course-studio";
import type { VideoChapterPlayback } from "@peebee/shared/video-chapter-player";
import { adminRequest } from "./admin-request";

export const adminCourseStudioAdapter: CourseStudioAdapter = {
  mode: "admin",
  getVideoConfig: () => adminRequest<StudioVideoConfig>("/learn-studio/video-studio/config"),
  listVideoAssets: () => adminRequest<{ assets: StudioVideoAsset[] }>("/learn-studio/video-studio/assets"),
  startVideoUpload: (input) =>
    adminRequest<StudioUploadSession>("/learn-studio/video-studio/uploads", {
      method: "POST",
      body: input,
    }),
  finalizeVideoUpload: (assetId) =>
    adminRequest<{ asset: StudioVideoAsset }>(
      `/learn-studio/video-studio/uploads/${encodeURIComponent(assetId)}/finalize`,
      { method: "POST" },
    ),
  attachVideoCaptions: (assetId, input) =>
    adminRequest<{ asset: StudioVideoAsset; chunkCount: number }>(
      `/learn-studio/video-studio/uploads/${encodeURIComponent(assetId)}/captions`,
      { method: "POST", body: input },
    ),
  registerYouTubeVideo: (input) =>
    adminRequest<{ asset: StudioVideoAsset; chunkCount: number }>("/learn-studio/video-studio/youtube", {
      method: "POST",
      body: input,
    }),
  createVideoCourseJob: async (input) => {
    const data = await adminRequest<{ jobId: string; ok?: boolean; courseId?: string | null; status?: string; error?: string }>(
      "/learn-studio/video-studio/jobs",
      { method: "POST", body: input },
    );
    return {
      status: data.status === "queued" ? 202 : 201,
      jobId: data.jobId,
      ok: data.ok,
      courseId: data.courseId,
      jobStatus: data.status,
      error: data.error,
    };
  },
  getVideoCourseJob: (jobId) =>
    adminRequest<{ job: StudioVideoJob }>(`/learn-studio/video-studio/jobs/${encodeURIComponent(jobId)}`),
  getLessonVideoPlayback: (lessonId) =>
    adminRequest<{ playback: VideoChapterPlayback }>(`/learn-studio/lessons/${encodeURIComponent(lessonId)}/video-playback`),
  saveLessonChapter: (courseId, lessonId, range) =>
    adminRequest<{ ok: boolean; startSeconds: number; endSeconds: number }>(
      `/learn-studio/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/chapter`,
      { method: "PATCH", body: range },
    ),
};
