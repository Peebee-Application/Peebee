import { GraduationCap } from "lucide-react";
import Link from "next/link";
import { homeFont } from "../home/home-font";

export function LearnComingSoon({ title }: { title: string }) {
  return (
    <div className={`ln-page ${homeFont.className}`}>
      <header>
        <h1 className="page-title">{title}</h1>
      </header>
      <div className="ln-card items-center py-8 text-center">
        <span className="ph-icon-chip !h-14 !w-14 !basis-14" aria-hidden>
          <GraduationCap size={26} />
        </span>
        <h2 className="text-2xl font-bold text-ink">Coming soon</h2>
        <p className="max-w-xs text-sm text-ink-500">A new part of your learning journey is on its way.</p>
        <Link href="/learn" className="ph-primary mt-2">
          Discover Learn
        </Link>
      </div>
    </div>
  );
}
