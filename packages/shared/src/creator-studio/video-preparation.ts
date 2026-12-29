import type { VideoAssetView } from "../video-ads-client.js";

type PreparationStatus = VideoAssetView["status"];
type Schedule = (callback: () => void, delayMs: number) => () => void;

export function isVideoPreparing(status: PreparationStatus): boolean {
  return status === "uploading" || status === "processing";
}

export function canUseVideoDraft(status: PreparationStatus): boolean {
  return status !== "failed" && status !== "deleted";
}

export function videoPreparationDetail(asset: Pick<VideoAssetView, "status" | "durationSeconds" | "error">, progress: number | null, checkUnavailable: boolean): string {
  if (asset.status === "deleted") return "This video is no longer available. Choose another video.";
  if (asset.status === "failed") return asset.error || "This video could not be used.";
  if (asset.status === "ready") {
    const seconds = asset.durationSeconds;
    if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return "Media ready";
    const total = Math.round(seconds);
    return `Media ready · ${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  }
  if (checkUnavailable) return "Could not confirm preparation status; checking again.";
  if (progress !== null && Number.isFinite(progress)) return `Uploading… ${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%`;
  return asset.status === "uploading" ? "Waiting for upload confirmation…" : "Getting it ready…";
}

/** Poll one selected asset serially. A superseded selection never updates its successor. */
export function watchVideoPreparation<T extends { status: PreparationStatus }>(
  read: () => Promise<T>, update: (asset: T) => void, unavailable: (value: boolean) => void,
  schedule: Schedule = (callback, delayMs) => {
    const timer = setTimeout(callback, delayMs);
    return () => clearTimeout(timer);
  },
): () => void {
  let active = true;
  let cancelTimer = () => {};
  const queue = () => { cancelTimer = schedule(() => { void poll(); }, 3000); };
  async function poll() {
    if (!active) return;
    let result: T;
    try {
      result = await read();
    } catch {
      if (active) {
        unavailable(true);
        queue();
      }
      return;
    }
    if (!active) return;
    unavailable(false);
    update(result);
    if (active && isVideoPreparing(result.status)) queue();
  }
  queue();
  return () => { active = false; cancelTimer(); };
}
