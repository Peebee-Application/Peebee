import type { ReactNode } from "react";
import type { ChapterTranscriptChunk, VideoChapterPlayback } from "../VideoChapterPlayer";

export type StudioMode = "provider" | "admin";
export type VideoToCourseMode = "single_long" | "multi_video" | "youtube_embed";

export type StudioVideoConfig = {
  ready: boolean;
  activeMediaProvider: string;
  paidCourseProviderOverride: string;
  allowYoutubeCuration: boolean;
  maxVideoMinutesPerJob: number;
};

export type StudioUploadSession = {
  sessionId: string;
  assetId: string;
  provider: string;
  accessMode: "public" | "signed_private";
  usedFallback?: boolean;
  upload: {
    externalId: string;
    uploadUrl: string;
    method: "POST" | "PUT" | "PATCH";
    protocol: "tus" | "form" | "raw";
    headers?: Record<string, string>;
    fields?: Record<string, string>;
    expiresAt: string;
  };
};

export type StudioVideoAsset = {
  id: string;
  course_id?: string | null;
  provider: string;
  access_mode?: string;
  title?: string | null;
  status: string;
  duration_seconds?: number | null;
  file_size_bytes?: number;
  poster_url?: string | null;
  transcript_status?: string;
  error_message?: string | null;
  created_at?: string;
};

export type StudioVideoJob = {
  id: string;
  courseId: string | null;
  mode: string;
  stage: string;
  progressPct: number;
  status: "queued" | "running" | "completed" | "failed";
  errorMessage: string | null;
  stageLog: Array<{ stage: string; label: string; at: string }>;
};

export type StudioExtraTab = {
  id: string;
  label: string;
  badge?: string | number;
  render: () => ReactNode;
};

export type StudioChapterLesson = {
  id: string;
  courseId: string;
  title: string;
  sourceAssetId: string;
  startSeconds: number | null;
  endSeconds: number | null;
  summary?: string;
  transcriptSlice?: ChapterTranscriptChunk[];
};

export interface CourseStudioAdapter {
  mode: StudioMode;
  getVideoConfig(): Promise<StudioVideoConfig>;
  listVideoAssets(): Promise<{ assets: StudioVideoAsset[] }>;
  startVideoUpload(input: {
    title?: string;
    courseId?: string;
    isPaidCourse?: boolean;
    protectedPlayback?: boolean;
    fileSizeBytes?: number;
    rightsConfirmed: true;
  }): Promise<StudioUploadSession>;
  finalizeVideoUpload(assetId: string): Promise<{ asset: StudioVideoAsset }>;
  attachVideoCaptions(
    assetId: string,
    input: { transcript: string; format?: "auto" | "vtt" | "srt" | "text"; language?: string },
  ): Promise<{ asset: StudioVideoAsset; chunkCount: number }>;
  registerYouTubeVideo(input: {
    url: string;
    title?: string;
    durationSeconds?: number;
    transcript?: string;
    transcriptFormat?: "auto" | "vtt" | "srt" | "text";
    rightsConfirmed: true;
  }): Promise<{ asset: StudioVideoAsset; chunkCount: number }>;
  createVideoCourseJob(input: {
    mode: VideoToCourseMode;
    assetIds: string[];
    wait?: boolean;
    options?: {
      title?: string;
      description?: string;
      category?: string;
      difficulty?: string;
      language?: string;
      monetizationType?: "free" | "paid" | "certificate_paid";
      priceAmount?: number;
      targetChapters?: number;
    };
  }): Promise<{ status: number; jobId: string; ok?: boolean; courseId?: string | null; jobStatus?: string; error?: string }>;
  getVideoCourseJob(jobId: string): Promise<{ job: StudioVideoJob }>;
  getLessonVideoPlayback(lessonId: string): Promise<{ playback: VideoChapterPlayback }>;
  saveLessonChapter(
    courseId: string,
    lessonId: string,
    range: { startSeconds: number; endSeconds: number },
  ): Promise<{ ok: boolean; startSeconds: number; endSeconds: number }>;
}
