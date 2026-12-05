"use client";

import type { LearnerBadge, LearnerCertificate } from "@peebee/shared";
import { Award, BookOpen, ChevronRight, Flame, GraduationCap, Sparkles, Star, Trophy } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { homeFont } from "../../../components/home/home-font";
import { api, errorMessage } from "../../../lib/api";

function BadgeIcon({ badgeKey }: { badgeKey: string }) {
  const k = badgeKey.toLowerCase();
  if (k.includes("streak") || k.includes("flame") || k.includes("day")) return <Flame size={21} aria-hidden />;
  if (k.includes("quiz") || k.includes("score") || k.includes("ace")) return <Star size={21} aria-hidden />;
  if (k.includes("first") || k.includes("start") || k.includes("lesson")) return <Sparkles size={21} aria-hidden />;
  if (k.includes("course") || k.includes("grad") || k.includes("cert")) return <GraduationCap size={21} aria-hidden />;
  if (k.includes("book") || k.includes("read")) return <BookOpen size={21} aria-hidden />;
  return <Trophy size={21} aria-hidden />;
}

export default function CertificatesPage() {
  const [certs, setCerts] = useState<LearnerCertificate[] | null>(null);
  const [badges, setBadges] = useState<LearnerBadge[]>([]);
  const [badgesOn, setBadgesOn] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.learnCertificates().then((r) => setCerts(r.certificates)).catch((err) => setError(errorMessage(err)));
    api
      .learnBadges()
      .then((r) => {
        setBadges(r.badges);
        setBadgesOn(r.enabled);
      })
      .catch(() => undefined);
  }, []);

  return (
    <div className={`ln-page ${homeFont.className}`}>
      <header>
        <h1 className="page-title">Certificates &amp; badges</h1>
      </header>

      {error && (
        <p role="alert" className="ln-alert-row !border-red-500/40 text-sm text-ink">
          {error}
        </p>
      )}

      <section aria-labelledby="certs-h" className="flex flex-col gap-3">
        <div className="ln-sec-head">
          <h2 id="certs-h">Certificates</h2>
          {certs && certs.length > 0 && <span className="ln-pill-soft">{certs.length} earned</span>}
        </div>
        {certs === null ? (
          <div className="h-24 animate-pulse rounded-[24px] bg-[rgb(var(--surface-muted))]" />
        ) : certs.length === 0 ? (
          <div className="ln-card items-center py-7 text-center">
            <span className="ph-icon-chip is-gold" aria-hidden>
              <Award size={22} />
            </span>
            <strong className="text-base font-bold text-ink">No certificates yet</strong>
            <p className="max-w-xs text-sm text-ink-500">
              Finish every lesson in a course and your verified certificate will appear here.
            </p>
            <Link href="/learn" className="ph-secondary mt-1 !min-h-[48px] !text-base">
              Browse courses
            </Link>
          </div>
        ) : (
          <ul className="ph-list-rows">
            {certs.map((c) => (
              <li key={c.id}>
                <Link href={`/learn/certificates/${c.id}`}>
                  <span className="ph-icon-chip is-gold" aria-hidden>
                    <Award size={21} />
                  </span>
                  <span className="ph-list-copy">
                    <strong>{c.courseTitle}</strong>
                    <small>
                      {c.schoolName} ·{" "}
                      {new Date(c.issuedAt.replace(" ", "T") + "Z").toLocaleDateString("en-UG", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </small>
                  </span>
                  <ChevronRight className="ph-list-chev" size={18} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {badgesOn && (
        <section aria-labelledby="badges-h" className="flex flex-col gap-3">
          <div className="ln-sec-head">
            <h2 id="badges-h">Badges</h2>
            {badges.length > 0 && (
              <span className="ln-pill-soft">
                {badges.filter((b) => b.awardedAt).length} / {badges.length}
              </span>
            )}
          </div>
          {badges.length === 0 ? (
            <p className="text-sm text-ink-500">Complete lessons and quizzes to unlock learning badges.</p>
          ) : (
            <ul className="grid grid-cols-2 gap-3">
              {badges.map((b) => (
                <li key={b.key} className={`ln-badge-tile ${b.awardedAt ? "" : "is-locked"}`}>
                  <span className={`ph-icon-chip ${b.awardedAt ? "is-gold" : ""}`} aria-hidden>
                    <BadgeIcon badgeKey={b.key} />
                  </span>
                  <strong>{b.title}</strong>
                  <small>{b.awardedAt ? "Earned" : b.description}</small>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
