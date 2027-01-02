"use client";

import { BookOpen, Check, Clock, Film, Heart, Play, Share2, Sparkles, Users } from "lucide-react";
import { useState } from "react";
import { LessonRoomNav } from "./LessonRoomNav.js";

export interface CourseEntryScreenProps {
  title: string;
  coverImageUrl?: string | null;
  coverProvider?: string | null;
  coverAttribution?: string | null;
  category?: string;
  depth?: string;
  creatorName?: string;
  creatorSubtitle?: string;
  creatorAvatarUrl?: string | null;
  studentsCount?: number;
  likesCount?: number;
  sharesCount?: number;
  lessonsCount?: number;
  estimatedMinutes?: number;
  learningGoals?: string[];
  trailerHref?: string | null;
  backHref: string;
  ctaLabel: string;
  ctaHref?: string;
  onCtaPress?: () => void;
  ctaBusy?: boolean;
  onShare?: () => void;
  isDaylight?: boolean;
}

function compactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}m`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return n.toLocaleString("en-UG");
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "PL";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Full-width Course Entry screen (Screen G):
 * - 330px hero with attribution badge and translucent Share button.
 * - Overlapping 28px-top sheet with curved top-only inset shadow.
 * - Stats tiles (hiding any undefined values), "YOU WILL LEARN" check card, optional trailer link.
 * - Primary Enroll CTA lives inside the bottom floating nav.
 */
export function CourseEntryScreen({
  title,
  coverImageUrl,
  coverProvider,
  coverAttribution,
  category,
  depth,
  creatorName = "Peebee Learn",
  creatorSubtitle = "Course creator",
  creatorAvatarUrl,
  studentsCount,
  likesCount,
  sharesCount,
  lessonsCount,
  estimatedMinutes,
  learningGoals = [],
  trailerHref,
  backHref,
  ctaLabel,
  ctaHref,
  onCtaPress,
  ctaBusy = false,
  onShare,
  isDaylight = true,
}: CourseEntryScreenProps) {
  const [showAttribution, setShowAttribution] = useState(false);

  const chipText = [category, depth].filter(Boolean).join(" · ").toUpperCase();

  const row1Stats = [
    typeof studentsCount === "number" ? { label: "Students", value: compactCount(studentsCount), icon: Users } : null,
    typeof likesCount === "number" ? { label: "Likes", value: compactCount(likesCount), icon: Heart } : null,
    typeof sharesCount === "number" ? { label: "Shares", value: compactCount(sharesCount), icon: Share2 } : null,
  ].filter((x): x is NonNullable<typeof x> => x !== null);

  const row2Stats = [
    typeof lessonsCount === "number" ? { label: lessonsCount === 1 ? "Lesson" : "Lessons", value: `${lessonsCount}`, icon: BookOpen } : null,
    typeof estimatedMinutes === "number" && estimatedMinutes > 0
      ? { label: "min", value: `${estimatedMinutes}`, icon: Clock }
      : null,
  ].filter((x): x is NonNullable<typeof x> => x !== null);

  const isSourced = Boolean(coverProvider && coverProvider !== "ai" && coverProvider !== "cloudflare");

  return (
    <div
      data-testid="course-entry"
      className={`relative flex min-h-dvh w-full flex-col ${
        isDaylight ? "bg-[#FBF9F4] text-[#0A0A0A]" : "bg-[#171717] text-[#F5F5F5]"
      }`}
    >
      {/* Hero image */}
      <div className="relative h-[330px] w-full shrink-0 overflow-hidden bg-[#222222]">
        {coverImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={coverImageUrl}
            alt={title}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_30%_20%,rgba(224,185,61,0.35),rgba(34,34,34,1))]">
            <BookOpen className="h-16 w-16 text-[#E0B93D]" strokeWidth={1.6} aria-hidden />
          </div>
        )}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[110px] bg-gradient-to-b from-black/55 to-transparent"
          aria-hidden
        />
        {onShare && (
          <button
            type="button"
            onClick={onShare}
            aria-label="Share course"
            className="absolute right-4 top-[max(16px,env(safe-area-inset-top))] flex h-11 w-11 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-md transition hover:bg-black/55"
          >
            <Share2 className="h-5 w-5" aria-hidden />
          </button>
        )}
        {coverImageUrl && (
          <button
            type="button"
            onClick={() => setShowAttribution((v) => !v)}
            className="absolute bottom-10 left-4 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1 text-[11px] font-bold text-white backdrop-blur-sm"
          >
            <Sparkles className="h-3 w-3 text-[#E0B93D]" aria-hidden />
            <span>{isSourced ? "Sourced" : "AI-generated"}</span>
          </button>
        )}
        {showAttribution && (coverAttribution || coverProvider) && (
          <div className="absolute bottom-[74px] left-4 max-w-[85%] rounded-xl bg-black/80 px-3 py-2 text-[11px] text-white backdrop-blur-md">
            {coverAttribution || coverProvider}
          </div>
        )}
      </div>

      {/* Overlapping full-width content sheet with curved top-only inset shadow */}
      <div
        className={`relative -mt-[30px] flex-1 overflow-hidden rounded-t-[28px] shadow-[0_-8px_20px_-14px_rgba(0,0,0,0.5)] before:pointer-events-none before:absolute before:inset-0 before:z-[3] before:rounded-[inherit] before:shadow-[inset_0_14px_14px_-12px_rgba(0,0,0,0.18)] dark:before:shadow-[inset_0_14px_14px_-12px_rgba(0,0,0,0.6)] ${
          isDaylight ? "bg-[#FBF9F4] text-[#0A0A0A]" : "bg-[#171717] text-[#F5F5F5]"
        }`}
      >
        <div className="mx-auto w-full max-w-[540px] px-5 pb-[140px] pt-6">
          {chipText && (
            <span
              className={`inline-block rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.06em] ${
                isDaylight
                  ? "bg-[#F6EDD0] text-[#8A6A10]"
                  : "bg-[rgba(201,162,39,0.16)] text-[#E0B93D]"
              }`}
            >
              {chipText}
            </span>
          )}

          <h1 className="mt-3 line-clamp-3 text-[28px] font-extrabold leading-[1.12] tracking-[-0.02em]">
            {title}
          </h1>

          {/* Creator row */}
          <div className="mt-4 flex items-center gap-3">
            {creatorAvatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={creatorAvatarUrl}
                alt={creatorName}
                className="h-9 w-9 rounded-full object-cover"
              />
            ) : (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#E0B93D] to-[#B8921F] text-[13px] font-extrabold text-[#0A0A0A]">
                {initialsOf(creatorName)}
              </span>
            )}
            <div className="min-w-0">
              <p className="truncate text-[15px] font-extrabold leading-tight">{creatorName}</p>
              <p className={`truncate text-[13px] font-medium ${isDaylight ? "text-[#5B5648]" : "text-[#B5B0A3]"}`}>
                {creatorSubtitle}
              </p>
            </div>
          </div>

          {/* Stats row 1 */}
          {row1Stats.length > 0 && (
            <div
              className="mt-5 grid gap-2.5"
              style={{ gridTemplateColumns: `repeat(${row1Stats.length}, minmax(0, 1fr))` }}
            >
              {row1Stats.map((s) => {
                const Icon = s.icon;
                return (
                  <div
                    key={s.label}
                    className={`flex flex-col items-center justify-center rounded-[18px] px-2 py-3 text-center ${
                      isDaylight
                        ? "border border-black/[0.08] bg-white"
                        : "border border-white/[0.08] bg-[#222222]"
                    }`}
                  >
                    <Icon className="h-[18px] w-[18px] text-[#C9A227]" strokeWidth={2} aria-hidden />
                    <p className="mt-1 text-[18px] font-extrabold leading-tight">{s.value}</p>
                    <p className={`text-[12px] font-medium ${isDaylight ? "text-[#5B5648]" : "text-[#B5B0A3]"}`}>
                      {s.label}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {/* Stats row 2 */}
          {row2Stats.length > 0 && (
            <div
              className="mt-2.5 grid gap-2.5"
              style={{ gridTemplateColumns: `repeat(${row2Stats.length}, minmax(0, 1fr))` }}
            >
              {row2Stats.map((s) => {
                const Icon = s.icon;
                return (
                  <div
                    key={s.label}
                    className={`flex items-center justify-center gap-2 rounded-[16px] px-3 py-3 ${
                      isDaylight
                        ? "border border-black/[0.08] bg-white"
                        : "border border-white/[0.08] bg-[#222222]"
                    }`}
                  >
                    <Icon className="h-[18px] w-[18px] text-[#C9A227]" strokeWidth={2} aria-hidden />
                    <span className="text-[16px] font-extrabold">{s.value}</span>
                    <span className={`text-[13px] font-semibold ${isDaylight ? "text-[#5B5648]" : "text-[#B5B0A3]"}`}>
                      {s.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {/* You will learn */}
          {learningGoals.length > 0 && (
            <div className="mt-6">
              <p className={`text-[11px] font-extrabold uppercase tracking-[0.1em] ${isDaylight ? "text-[#5B5648]" : "text-[#B5B0A3]"}`}>
                You will learn
              </p>
              <ul
                className={`mt-2.5 divide-y rounded-[18px] px-4 ${
                  isDaylight
                    ? "divide-black/[0.07] border border-black/[0.08] bg-white"
                    : "divide-white/[0.07] border border-white/[0.08] bg-[#222222]"
                }`}
              >
                {learningGoals.slice(0, 3).map((goal) => (
                  <li key={goal} className="flex items-start gap-3 py-3.5 text-[14px] font-semibold leading-snug">
                    <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${isDaylight ? "bg-[#F6EDD0] text-[#8A6A10]" : "bg-[rgba(201,162,39,0.2)] text-[#E0B93D]"}`}>
                      <Check className="h-3 w-3" strokeWidth={3} aria-hidden />
                    </span>
                    <span>{goal}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Optional trailer row */}
          {trailerHref && (
            <a
              href={trailerHref}
              className={`mt-4 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[16px] border px-4 text-[14px] font-extrabold transition ${
                isDaylight
                  ? "border-black/15 bg-white text-[#0A0A0A] hover:bg-black/5"
                  : "border-white/15 bg-[#222222] text-[#F5F5F5] hover:bg-white/10"
              }`}
            >
              <Film className="h-4 w-4 text-[#C9A227]" aria-hidden />
              <span>Watch interactive trailer</span>
            </a>
          )}
        </div>
      </div>

      {/* Floating bottom nav with full-width gold CTA */}
      <div className="fixed inset-x-0 bottom-0 z-30">
        <LessonRoomNav
          exitHref={backHref}
          onPrevLesson={() => {}}
          onNextLesson={() => {}}
          playing={false}
          onTogglePlay={() => {}}
          singleGoldCta={{
            label: ctaBusy ? "Enrolling…" : ctaLabel,
            icon: Play,
            href: ctaHref,
            onPress: onCtaPress,
            disabled: ctaBusy,
          }}
        />
      </div>
    </div>
  );
}
