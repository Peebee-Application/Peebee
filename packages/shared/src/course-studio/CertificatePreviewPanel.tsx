"use client";

import { Award, BookOpen, GraduationCap, ListChecks, QrCode } from "lucide-react";
import { StudioCard, StudioToggle } from "./studio-ui";

export type CertificateSettings = {
  issuedBy: "school" | "creator";
  requireAllLessons: boolean;
  requireFinalExam: boolean;
  passScorePct: number;
  requireQuickReviews: boolean;
  verifyQrCode: boolean;
};

/**
 * Shared Certificate live black-and-gold preview + Completion criteria panel (Screen 10).
 * Always renders the certificate canvas in obsidian black-and-gold in both light and dark modes.
 */
export function CertificatePreviewPanel({
  courseTitle,
  recipientName = "Aisha Namatovu",
  schoolName = "Peebee Learn",
  creatorName = "Course by Peebee",
  lessonCount = 9,
  issuedDate = "2 Jan 2027",
  certificateId = "PBL-MM-00412",
  settings,
  onChange,
}: {
  courseTitle: string;
  recipientName?: string;
  schoolName?: string;
  creatorName?: string;
  lessonCount?: number;
  issuedDate?: string;
  certificateId?: string;
  settings: CertificateSettings;
  onChange: (next: CertificateSettings) => void;
}) {
  const issuerLabel = settings.issuedBy === "school" ? schoolName : creatorName;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Live black-and-gold Certificate preview */}
      <div className="lg:col-span-7">
        <div className="relative overflow-hidden rounded-3xl border border-gold/40 bg-[#0A0A0A] p-6 text-center text-white shadow-2xl sm:p-8">
          <div
            aria-hidden
            className="pointer-events-none absolute -top-24 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full bg-gold/15 blur-3xl"
          />
          <div className="relative rounded-2xl border border-gold/35 px-4 py-6 sm:px-6 sm:py-8">
            <div className="flex items-center justify-center gap-2 text-xs font-extrabold uppercase tracking-[0.2em] text-[#E6C554]">
              <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-black">
                <span className="h-2 w-2 rounded-full bg-gold" />
              </span>
              <span>Peebee Learn</span>
            </div>

            <p className="mt-4 text-[11px] font-bold uppercase tracking-[0.28em] text-white/75">
              Certificate of Completion
            </p>
            <p className="mt-2 text-xs text-white/55">Awarded to</p>
            <p className="mt-2 border-b border-gold/30 pb-2 font-serif text-3xl italic text-white sm:text-4xl">
              {recipientName}
            </p>

            <p className="mt-4 text-xs text-white/55">for completing</p>
            <h3 className="mt-1 text-xl font-black text-[#E6C554] sm:text-2xl">
              {courseTitle}
            </h3>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-[11px] font-semibold text-white/85">
              {settings.requireAllLessons && (
                <span className="inline-flex items-center gap-1 rounded-full border border-gold/30 bg-white/5 px-3 py-1">
                  <BookOpen className="h-3 w-3 text-[#E6C554]" aria-hidden />
                  <span>
                    {lessonCount} of {lessonCount} lessons
                  </span>
                </span>
              )}
              {settings.requireFinalExam && (
                <span className="inline-flex items-center gap-1 rounded-full border border-gold/30 bg-white/5 px-3 py-1">
                  <GraduationCap className="h-3 w-3 text-[#E6C554]" aria-hidden />
                  <span>Final exam {settings.passScorePct}%+</span>
                </span>
              )}
              {settings.requireQuickReviews && (
                <span className="inline-flex items-center gap-1 rounded-full border border-gold/30 bg-white/5 px-3 py-1">
                  <ListChecks className="h-3 w-3 text-[#E6C554]" aria-hidden />
                  <span>All quick reviews</span>
                </span>
              )}
            </div>

            <div className="mt-7 grid grid-cols-3 items-end gap-2">
              <div className="border-t border-white/15 pt-2 text-left">
                <p className="truncate text-xs font-extrabold text-white">{issuerLabel}</p>
                <p className="text-[10px] text-white/55">
                  {settings.issuedBy === "school" ? "School" : "Creator"}
                </p>
              </div>
              <div className="flex justify-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#E6C554] bg-gradient-to-b from-[#E6C554] to-[#B68F1E] p-1 text-[#0A0A0A] shadow-lg">
                  <div className="flex h-full w-full items-center justify-center rounded-full border border-[#0A0A0A]/40">
                    <Award className="h-6 w-6" aria-hidden />
                  </div>
                </div>
              </div>
              <div className="border-t border-white/15 pt-2 text-right">
                <p className="text-xs font-extrabold text-white">{issuedDate}</p>
                <p className="font-mono text-[10px] text-white/55">{certificateId}</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Completion rules panel */}
      <StudioCard className="space-y-4 p-4 lg:col-span-5">
        <div className="flex items-center gap-2">
          <Award className="h-4 w-4 text-gold" aria-hidden />
          <h4 className="text-sm font-extrabold text-ink">Completion</h4>
        </div>

        <div className="space-y-2">
          <span className="text-xs font-bold text-ink-500">Issued by</span>
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-1">
            {(
              [
                ["school", "School name"],
                ["creator", "Creator name"],
              ] as const
            ).map(([id, label]) => {
              const active = settings.issuedBy === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChange({ ...settings, issuedBy: id })}
                  className={`min-h-10 rounded-lg text-xs font-extrabold transition ${
                    active
                      ? "border border-gold bg-[rgb(var(--surface-card))] text-ink shadow-sm"
                      : "text-ink-500 hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="divide-y divide-[var(--border-faint)]">
          <div className="flex items-center justify-between gap-3 py-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold">
                <BookOpen className="h-4 w-4" aria-hidden />
              </span>
              <span className="text-sm font-bold text-ink">All lessons done</span>
            </div>
            <StudioToggle
              checked={settings.requireAllLessons}
              onChange={(v) => onChange({ ...settings, requireAllLessons: v })}
              ariaLabel="Require all lessons done"
            />
          </div>

          <div className="flex items-center justify-between gap-3 py-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold">
                <GraduationCap className="h-4 w-4" aria-hidden />
              </span>
              <div>
                <p className="text-sm font-bold text-ink">Pass final exam</p>
                <p className="text-[11px] font-semibold text-ink-500">
                  {settings.passScorePct}%
                </p>
              </div>
            </div>
            <StudioToggle
              checked={settings.requireFinalExam}
              onChange={(v) => onChange({ ...settings, requireFinalExam: v })}
              ariaLabel="Require passing final exam"
            />
          </div>

          <div className="flex items-center justify-between gap-3 py-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold">
                <ListChecks className="h-4 w-4" aria-hidden />
              </span>
              <span className="text-sm font-bold text-ink">Pass quick reviews</span>
            </div>
            <StudioToggle
              checked={settings.requireQuickReviews}
              onChange={(v) => onChange({ ...settings, requireQuickReviews: v })}
              ariaLabel="Require passing quick reviews"
            />
          </div>

          <div className="flex items-center justify-between gap-3 py-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold">
                <QrCode className="h-4 w-4" aria-hidden />
              </span>
              <span className="text-sm font-bold text-ink">Verify QR code</span>
            </div>
            <StudioToggle
              checked={settings.verifyQrCode}
              onChange={(v) => onChange({ ...settings, verifyQrCode: v })}
              ariaLabel="Enable verification QR code"
            />
          </div>
        </div>
      </StudioCard>
    </div>
  );
}
