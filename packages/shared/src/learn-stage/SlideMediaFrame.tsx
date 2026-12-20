"use client";

import React, { useEffect, useState } from "react";
import { WifiOff, X } from "lucide-react";
import type { ConditionMode, IconRef, MediaAsset, SlideTheme } from "../ai/providers.js";
import { UnifiedIcon } from "./UnifiedIcon.js";

interface SlideMediaFrameProps {
  media?: MediaAsset;
  theme: SlideTheme;
  conditionMode: ConditionMode;
  fallbackIcon?: IconRef;
  fallbackTitle?: string;
  kenBurns?: boolean;
  scrim?: boolean;
  activeHotspotIndex: number | null;
  onSelectHotspot?: (index: number | null) => void;
  isStudioMode?: boolean;
  onClickFrame?: () => void;
  className?: string;
}

const MESH_GRADIENTS: Record<SlideTheme, string> = {
  emerald: "from-emerald-900 via-teal-900 to-slate-950",
  sky: "from-sky-900 via-cyan-950 to-slate-950",
  amber: "from-amber-900 via-orange-950 to-slate-950",
  rose: "from-rose-900 via-slate-900 to-slate-950",
  indigo: "from-indigo-900 via-slate-900 to-slate-950",
  daylight: "from-stone-200 via-amber-100/70 to-stone-300",
};

export const SlideMediaFrame: React.FC<SlideMediaFrameProps> = ({
  media,
  theme,
  conditionMode,
  fallbackIcon,
  fallbackTitle,
  kenBurns = false,
  scrim = false,
  activeHotspotIndex,
  onSelectHotspot,
  isStudioMode = false,
  onClickFrame,
  className = "",
}) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [media?.url]);

  const isDataSaver = conditionMode === "data_saver";
  const isDaylight = conditionMode === "daylight" || theme === "daylight";
  const isLegacyTextSvg = Boolean(
    media?.attribution && /svg-diagram/i.test(media.attribution),
  );
  const showFallback = isDataSaver || !media?.url || media.kind === "icon_fallback" || isLegacyTextSvg || imgError;

  const focalX = media?.focalPoint?.x ?? 50;
  const focalY = media?.focalPoint?.y ?? 50;
  const hotspots = media?.hotspots ?? [];
  const activeHotspot =
    activeHotspotIndex !== null && hotspots[activeHotspotIndex]
      ? hotspots[activeHotspotIndex]
      : null;

  return (
    <div
      onClick={(e) => {
        if (onClickFrame) {
          e.stopPropagation();
          onClickFrame();
        }
      }}
      className={`relative overflow-hidden select-none ${
        isStudioMode ? "cursor-pointer group/media" : ""
      } ${className}`}
    >
      {showFallback ? (
        <div
          className={`absolute inset-0 w-full h-full bg-gradient-to-br ${
            isDaylight ? MESH_GRADIENTS.daylight : MESH_GRADIENTS[theme]
          } flex flex-col items-center justify-center p-4 text-center`}
        >
          <svg
            aria-hidden="true"
            className="absolute inset-0 w-full h-full opacity-20 pointer-events-none"
            viewBox="0 0 400 240"
            preserveAspectRatio="none"
          >
            <defs>
              <pattern id="peebee-grid" width="28" height="28" patternUnits="userSpaceOnUse">
                <path d="M 28 0 L 0 0 0 28" fill="none" stroke="currentColor" strokeWidth="0.6" />
              </pattern>
            </defs>
            <rect width="400" height="240" fill="url(#peebee-grid)" />
          </svg>

          <div className="relative z-10 flex flex-col items-center gap-2">
            <UnifiedIcon
              icon={
                fallbackIcon ?? {
                  pack: "health",
                  name: "shield-health",
                  fallbackEmoji: "🛡️",
                  tone: theme === "daylight" ? "emerald" : theme,
                }
              }
              size={38}
              boxed
              className="shadow-sm"
            />
            {isDataSaver && (
              <span
                className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                  isDaylight ? "text-stone-700" : "text-slate-200/90"
                }`}
              >
                <WifiOff className="w-3.5 h-3.5" />
                Data Saver Vector Mode
              </span>
            )}
            {fallbackTitle && (
              <p
                className={`text-xs max-w-[22ch] leading-snug ${
                  isDaylight ? "text-stone-600" : "text-slate-300/85"
                }`}
              >
                {fallbackTitle}
              </p>
            )}
          </div>
        </div>
      ) : (
        <img
          src={media.url}
          alt={media.alt}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          style={{ objectPosition: `${focalX}% ${focalY}%` }}
          className={`absolute inset-0 w-full h-full object-cover block transition-transform duration-500 ${
            kenBurns ? "animate-ken-burns" : ""
          }`}
        />
      )}

      {scrim && !showFallback && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/50 to-slate-950/20 pointer-events-none"
        />
      )}

      {hotspots.length > 0 && !isDataSaver && (
        <>
          {hotspots.map((hs, idx) => {
            const isActive = activeHotspotIndex === idx;
            return (
              <button
                key={hs.id}
                type="button"
                aria-label={`Inspect hotspot ${idx + 1}: ${hs.label}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectHotspot?.(isActive ? null : idx);
                }}
                style={{ left: `${hs.x}%`, top: `${hs.y}%` }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold font-mono-tabular transition-transform duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  isActive
                    ? "bg-[#D6A931] text-[#13120F] scale-110 shadow-lg ring-2 ring-white"
                    : "bg-[#13120F]/85 text-white border border-white/75 hover:scale-110"
                }`}
              >
                {!isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full border-2 border-[#D6A931] animate-hotspot-ring pointer-events-none"
                  />
                )}
                {idx + 1}
              </button>
            );
          })}

          {activeHotspot && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute left-3 right-3 bottom-3 z-30 rounded-xl bg-[#13120F]/95 backdrop-blur-md border border-[#D6A931]/35 px-3.5 py-2.5 text-white shadow-xl"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono-tabular text-[#E5BD4B] font-semibold">
                    {activeHotspot.label}
                  </div>
                  <p className="text-xs text-stone-100/95 leading-snug mt-0.5">
                    {activeHotspot.detail}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close hotspot detail"
                  onClick={() => onSelectHotspot?.(null)}
                  className="p-1 rounded-lg text-stone-300 hover:text-white hover:bg-white/10 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {isStudioMode && (
        <div className="absolute top-2.5 right-2.5 z-20 opacity-0 group-hover/media:opacity-100 transition-opacity pointer-events-none bg-[#13120F]/85 text-[#F7F5EE] text-[11px] font-medium px-2.5 py-1 rounded-md border border-[#D6A931]/30">
          Edit media
        </div>
      )}
    </div>
  );
};
