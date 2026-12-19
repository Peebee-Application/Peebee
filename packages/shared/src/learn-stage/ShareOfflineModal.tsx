"use client";

import React, { useState } from "react";
import { Check, Copy, Download, ExternalLink, Globe, HardDrive, Link2, Loader2, Lock, X } from "lucide-react";
import type { CourseData, CourseVisibility } from "../ai/providers.js";

interface ShareOfflineModalProps {
  course: CourseData;
  visibility?: CourseVisibility;
  isOwner?: boolean;
  isTrailerMode: boolean;
  onToggleTrailerPreview: (enable: boolean) => void;
  onOpenPublish?: () => void;
  onSaveOffline?: () => Promise<string | void>;
  onClose: () => void;
}

export const ShareOfflineModal: React.FC<ShareOfflineModalProps> = ({
  course,
  visibility = "private",
  isOwner = false,
  isTrailerMode,
  onToggleTrailerPreview,
  onOpenPublish,
  onSaveOffline,
  onClose,
}) => {
  const [linkMode, setLinkMode] = useState<"trailer" | "full">("trailer");
  const [copied, setCopied] = useState(false);
  const [caching, setCaching] = useState(false);
  const [cacheSummary, setCacheSummary] = useState<string | null>(null);
  const [cacheFailed, setCacheFailed] = useState(false);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const shareUrl =
    linkMode === "trailer"
      ? `${origin}/preview/${encodeURIComponent(course.id)}?mode=trailer`
      : `${origin}/preview/${encodeURIComponent(course.id)}?mode=learner`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(true);
    }
  };

  const handleOfflineDownload = async () => {
    setCaching(true);
    setCacheSummary(null);
    setCacheFailed(false);

    try {
      if (onSaveOffline) {
        const msg = await onSaveOffline();
        if (msg) {
          const failed = /incomplete|failed|cannot save|retry|unavailable/i.test(msg);
          setCacheFailed(failed);
          setCacheSummary(msg);
          setCaching(false);
          return;
        }
      }

      const slides = course.stages.flatMap((s) => s.slides);
      const audioUrls = Array.from(
        new Set(
          slides
            .filter((sl) => sl.narrationRequired !== false && sl.audioUrl)
            .map((sl) => sl.audioUrl as string),
        ),
      );
      const missingAudioCount = slides.filter(
        (sl) => sl.narrationRequired && (!sl.audioUrl || sl.narrationPlayable === false),
      ).length;

      if (missingAudioCount > 0) {
        setCacheFailed(true);
        setCacheSummary(`Cannot mark Ready offline: ${missingAudioCount} narrated lesson(s) are still preparing.`);
        setCaching(false);
        return;
      }

      const imageUrls = Array.from(
        new Set(
          slides
            .map((sl) => sl.media?.url)
            .filter((u): u is string => Boolean(u && !u.startsWith("data:"))),
        ),
      );

      let savedAudio = 0;
      let failedAudio = 0;
      let cachedImages = 0;

      if ("caches" in window) {
        const cache = await caches.open(`peebee-stage-offline-${course.id}`);
        for (const url of audioUrls) {
          try {
            const existing = await cache.match(url);
            if (existing && existing.ok && (await existing.clone().arrayBuffer()).byteLength > 0) {
              savedAudio += 1;
              continue;
            }
            const resp = await fetch(url);
            if (resp.ok && (await resp.clone().arrayBuffer()).byteLength > 0) {
              await cache.put(url, resp);
              if (await cache.match(url)) {
                savedAudio += 1;
                continue;
              }
            }
            failedAudio += 1;
          } catch {
            failedAudio += 1;
          }
        }

        await Promise.all(
          imageUrls.map(async (url) => {
            try {
              const resp = await fetch(url, { mode: "cors" });
              if (resp.ok) {
                await cache.put(url, resp);
                cachedImages += 1;
              }
            } catch {
              // Skip cross-origin restricted images cleanly
            }
          }),
        );
      } else if (audioUrls.length > 0) {
        failedAudio = audioUrls.length;
      }

      if (failedAudio > 0) {
        setCacheFailed(true);
        setCacheSummary(
          `Offline download incomplete (${savedAudio}/${audioUrls.length} lesson recordings saved). Tap Retry download to finish.`,
        );
        return;
      }

      localStorage.setItem(`peebee_offline_pack_${course.id}`, JSON.stringify(course));
      setCacheSummary(
        audioUrls.length > 0
          ? `Ready offline: all ${savedAudio} lesson recordings saved and playable (+ ${cachedImages}/${imageUrls.length} images).`
          : `Ready offline: ${course.stages.length} stages saved for offline study.`,
      );
    } catch {
      setCacheFailed(true);
      setCacheSummary("Offline download failed. Check your connection and tap Retry download.");
    } finally {
      setCaching(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[#13120F]/70 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-[#FAF8F2] dark:bg-[#171612] border border-[#E6E0D0] dark:border-[#2B271E] shadow-2xl overflow-hidden text-[#141310] dark:text-[#F7F5EE]"
      >
        <div className="px-5 py-4 border-b border-[#E6E0D0] dark:border-[#2B271E] flex items-center justify-between">
          <h3 className="font-display text-base font-bold">Share &amp; Offline</h3>
          <button
            type="button"
            aria-label="Close share dialog"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#6B665B] hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {isOwner && visibility === "private" && (
            <div className="rounded-xl border border-[#C99D2B]/40 bg-[#C99D2B]/15 p-3.5 space-y-2.5">
              <div className="flex items-start gap-2">
                <Lock className="w-4 h-4 text-[#C99D2B] shrink-0 mt-0.5" />
                <div className="space-y-0.5 text-xs">
                  <p className="font-bold">Private to your account</p>
                  <p className="text-[#6B665B] dark:text-[#BDB7A8]">
                    Other learners cannot open this course until you enable Shared Link or Public Marketplace access.
                  </p>
                </div>
              </div>
              {onOpenPublish && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPublish();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#C99D2B] hover:bg-[#D6A931] text-[#141310] text-xs font-bold"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>Enable Learner Access</span>
                </button>
              )}
            </div>
          )}

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-[#C99D2B]" />
                Interactive Preview Link
              </span>
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#EFEAE0] dark:bg-[#12110E]">
                <button
                  type="button"
                  onClick={() => setLinkMode("trailer")}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    linkMode === "trailer" ? "bg-[#C99D2B] text-[#141310]" : "text-[#6B665B]"
                  }`}
                >
                  Trailer (1–4)
                </button>
                <button
                  type="button"
                  onClick={() => setLinkMode("full")}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    linkMode === "full" ? "bg-[#C99D2B] text-[#141310]" : "text-[#6B665B]"
                  }`}
                >
                  Full (1–11)
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                className="flex-1 rounded-xl border border-[#E6E0D0] dark:border-[#2B271E] bg-white dark:bg-[#12110E] px-3 py-2 text-xs font-mono-tabular"
              />
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C99D2B] hover:bg-[#D6A931] text-[#141310] text-xs font-semibold transition-colors whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>

            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => {
                  onToggleTrailerPreview(!isTrailerMode);
                  onClose();
                }}
                className="inline-flex items-center gap-1 text-xs text-[#9F7816] dark:text-[#E5BD4B] font-semibold hover:underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {isTrailerMode ? "Exit Trailer" : "Preview Trailer Mode"}
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-[#E6E0D0] dark:border-[#2B271E] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <HardDrive className="w-4 h-4 text-[#C99D2B]" />
                Offline Study Pack
              </div>
              <button
                type="button"
                disabled={caching}
                onClick={() => void handleOfflineDownload()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#D8D1C0] dark:border-[#2B271E] hover:border-[#C99D2B] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                {caching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                {caching ? "Saving..." : cacheFailed ? "Retry download" : "Save Offline"}
              </button>
            </div>

            {cacheSummary && (
              <div
                role={cacheFailed ? "alert" : "status"}
                className={`rounded-xl px-3 py-2 text-xs ${
                  cacheFailed
                    ? "bg-red-500/15 border border-red-500/35 text-red-700 dark:text-red-300"
                    : "bg-[#C99D2B]/15 border border-[#C99D2B]/35"
                }`}
              >
                {cacheSummary}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
