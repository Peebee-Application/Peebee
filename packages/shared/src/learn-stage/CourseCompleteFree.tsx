"use client";

import { Award, Check, FileText, Layers, PartyPopper, Target } from "lucide-react";

export interface CourseCompleteFreeProps {
  courseTitle: string;
  completedLessons: number;
  totalLessons: number;
  isDaylight?: boolean;
  /** Shows the Peebee Learn Pro upsell card when true. */
  showProCard?: boolean;
  /** Price in UGX from the API; when omitted or <= 0, the price row is hidden. */
  priceUgx?: number;
  durationDays?: number;
  autoRenews?: boolean;
  onDismiss: () => void;
}

/**
 * Free course complete screen (Screen H):
 * - Reuses the player shell (header, curved content sheet, bottom nav).
 * - Bottom nav shows Back (exit), Lessons, Previous (back to summary), and the wide
 *   Admin-configurable Pro CTA stretched to the right edge (no Finish button).
 * - Never claims a certificate was earned for the free course.
 */
export function CourseCompleteFree({
  courseTitle,
  completedLessons,
  totalLessons,
  isDaylight = true,
  showProCard = true,
  priceUgx,
  durationDays = 30,
  autoRenews = false,
  onDismiss,
}: CourseCompleteFreeProps) {
  const periodTitle = autoRenews ? "Monthly" : `${durationDays} days`;
  const periodSubtitle = autoRenews ? "Cancel anytime" : "No auto-renew";

  const proCardStyle = isDaylight
    ? {
        color: "#FFFFFF",
        background:
          "radial-gradient(120% 90% at 100% 0%, rgba(224,185,61,.14) 0%, rgba(224,185,61,.05) 45%, rgba(224,185,61,0) 70%), #222222",
      }
    : {
        color: "#0A0A0A",
        background:
          "radial-gradient(120% 90% at 100% 0%, rgba(255,236,170,.32) 0%, rgba(255,236,170,.10) 45%, rgba(255,236,170,0) 70%), linear-gradient(160deg, #CDA62B 0%, #C9A227 55%, #BC9620 100%)",
      };

  const tileClass = isDaylight
    ? "bg-white/[0.08] text-[#E0B93D]"
    : "bg-[#0A0A0A]/[0.10] text-[#0A0A0A]";
  const dividerClass = isDaylight
    ? "border-white/[0.08]"
    : "border-[#0A0A0A]/[0.12]";
  const mutedClass = isDaylight ? "text-white/[0.72]" : "text-[#0A0A0A]/[0.75]";

  const benefits = [
    {
      icon: Layers,
      title: "In-depth advanced courses",
      subtitle: `First up: Advanced ${courseTitle}`,
    },
    {
      icon: FileText,
      title: "Study notes to download or print",
    },
    {
      icon: Award,
      title: "A certificate on every advanced course",
    },
    {
      icon: Target,
      title: "Made for your level, with a final exam",
    },
  ];

  return (
    <div
      data-testid="course-complete-free"
      className="mx-auto w-full max-w-[540px] px-5 pt-5 pb-4"
    >
      {/* Completion row */}
      <div className="flex items-center gap-3.5">
        <span className="flex h-[60px] w-[60px] shrink-0 items-center justify-center rounded-[18px] bg-[#C9A227] text-[#0A0A0A]">
          <PartyPopper className="h-7 w-7" strokeWidth={2} aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-[26px] font-extrabold leading-[1.12] tracking-[-0.02em]">
            Course complete
          </h2>
          <p
            className={`mt-0.5 truncate text-[15px] font-medium ${
              isDaylight ? "text-[#5B5648]" : "text-[#B5B0A3]"
            }`}
            title={courseTitle}
          >
            {courseTitle}
          </p>
        </div>
      </div>

      {/* Chips (no certificate wording for free course) */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span
          className={`rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.06em] ${
            isDaylight
              ? "bg-[#F6EDD0] text-[#8A6A10]"
              : "bg-[rgba(201,162,39,0.16)] text-[#E0B93D]"
          }`}
        >
          Free course
        </span>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-bold ${
            isDaylight
              ? "bg-black/[0.06] text-[#5B5648]"
              : "bg-white/[0.10] text-[#B5B0A3]"
          }`}
        >
          <Check className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden />
          <span>
            {completedLessons} of {totalLessons} lessons
          </span>
        </span>
      </div>

      {/* Peebee Learn Pro upsell card */}
      {showProCard && (
        <section
          className="mt-5 rounded-[22px] px-[18px] py-[18px]"
          style={proCardStyle}
        >
          <p
            className={`text-[11px] font-extrabold uppercase tracking-[0.12em] ${
              isDaylight ? "text-[#E0B93D]" : "text-[#0A0A0A]/80"
            }`}
          >
            Go deeper
          </p>
          <h3 className="mt-1 text-[21px] font-extrabold leading-tight tracking-[-0.015em]">
            Peebee Learn Pro
          </h3>
          <p className={`mt-0.5 text-[14px] font-semibold ${mutedClass}`}>
            Create deeper courses on any topic
          </p>

          <ul className="mt-4 divide-y divide-transparent">
            {benefits.map((b, idx) => {
              const Icon = b.icon;
              return (
                <li
                  key={b.title}
                  className={`flex items-center gap-3 py-2.5 ${
                    idx > 0 ? `border-t ${dividerClass}` : ""
                  }`}
                >
                  <span
                    className={`flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[12px] ${tileClass}`}
                  >
                    <Icon className="h-[19px] w-[19px]" strokeWidth={2} aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-bold leading-snug">{b.title}</p>
                    {b.subtitle && (
                      <p className={`mt-0.5 text-[12.5px] leading-snug ${mutedClass}`}>
                        {b.subtitle}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {typeof priceUgx === "number" && priceUgx > 0 && (
            <div className={`mt-3 flex items-end justify-between border-t pt-3.5 ${dividerClass}`}>
              <div>
                <p className="text-[15px] font-semibold leading-tight">{periodTitle}</p>
                <p className={`mt-0.5 text-[13px] font-semibold ${mutedClass}`}>
                  {periodSubtitle}
                </p>
              </div>
              <p className="text-right text-[22px] font-extrabold leading-none tracking-[-0.02em]">
                UGX {priceUgx.toLocaleString("en-UG")}
              </p>
            </div>
          )}
        </section>
      )}

      {/* Quiet dismiss action */}
      <div className="mt-3 flex justify-center">
        <button
          type="button"
          onClick={onDismiss}
          className={`min-h-[44px] rounded-xl px-5 text-[14px] font-bold transition hover:opacity-80 ${
            isDaylight ? "text-[#5B5648]" : "text-[#B5B0A3]"
          }`}
        >
          Maybe later
        </button>
      </div>
    </div>
  );
}
