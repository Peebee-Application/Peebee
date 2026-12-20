import type { AssessmentRating } from "@peebee/shared";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function buildCertificateSvg(input: {
  learnerName: string;
  courseTitle: string;
  creatorName: string;
  scorePct: number;
  rating: Exclude<AssessmentRating, "Fail">;
  issuedAt: string;
  verificationCode: string;
}): string {
  const learner = escapeXml(input.learnerName);
  const course = escapeXml(input.courseTitle.slice(0, 76));
  const creator = escapeXml(input.creatorName);
  const dateLabel = escapeXml(input.issuedAt.slice(0, 10));
  const code = escapeXml(input.verificationCode);
  const rating = escapeXml(input.rating.toUpperCase());

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 850" width="1200" height="850">
  <rect width="1200" height="850" fill="#F7F3EE"/>
  <rect x="34" y="34" width="1132" height="782" rx="28" fill="#FFFFFF" stroke="#C9A227" stroke-width="6"/>
  <rect x="52" y="52" width="1096" height="746" rx="20" fill="none" stroke="#0A0A0A" stroke-opacity="0.12" stroke-width="2"/>

  <rect x="92" y="92" width="230" height="44" rx="22" fill="#0A0A0A"/>
  <text x="207" y="120" text-anchor="middle" fill="#C9A227" font-family="system-ui, -apple-system, sans-serif" font-size="18" font-weight="800" letter-spacing="2">PEEBEE LEARN</text>

  <rect x="866" y="92" width="242" height="44" rx="22" fill="#1B7A4E" fill-opacity="0.14"/>
  <text x="987" y="120" text-anchor="middle" fill="#1B7A4E" font-family="system-ui, -apple-system, sans-serif" font-size="17" font-weight="800">${rating} · ${input.scorePct}%</text>

  <text x="600" y="218" text-anchor="middle" fill="#5C6670" font-family="system-ui, -apple-system, sans-serif" font-size="20" font-weight="700" letter-spacing="4">CERTIFICATE OF ACHIEVEMENT</text>
  <text x="600" y="280" text-anchor="middle" fill="#5C6670" font-family="system-ui, -apple-system, sans-serif" font-size="22">This proudly certifies that</text>
  <text x="600" y="356" text-anchor="middle" fill="#0A0A0A" font-family="system-ui, -apple-system, sans-serif" font-size="52" font-weight="800">${learner}</text>
  <line x1="250" y1="380" x2="950" y2="380" stroke="#C9A227" stroke-width="3"/>

  <text x="600" y="438" text-anchor="middle" fill="#5C6670" font-family="system-ui, -apple-system, sans-serif" font-size="22">has successfully completed all assessments and earned mastery in</text>
  <text x="600" y="502" text-anchor="middle" fill="#0A0A0A" font-family="system-ui, -apple-system, sans-serif" font-size="34" font-weight="800">${course}</text>

  <g transform="translate(110, 610)">
    <text x="0" y="0" fill="#5C6670" font-family="system-ui, sans-serif" font-size="16" font-weight="700">ISSUED BY</text>
    <text x="0" y="34" fill="#0A0A0A" font-family="system-ui, sans-serif" font-size="24" font-weight="700">${creator}</text>
    <text x="0" y="66" fill="#5C6670" font-family="system-ui, sans-serif" font-size="16">Issued on ${dateLabel}</text>
  </g>

  <g transform="translate(600, 646)">
    <circle cx="0" cy="0" r="54" fill="#C9A227" fill-opacity="0.18" stroke="#C9A227" stroke-width="4"/>
    <circle cx="0" cy="0" r="40" fill="#C9A227"/>
    <text x="0" y="-4" text-anchor="middle" fill="#0A0A0A" font-family="system-ui, sans-serif" font-size="14" font-weight="800">VERIFIED</text>
    <text x="0" y="16" text-anchor="middle" fill="#0A0A0A" font-family="system-ui, sans-serif" font-size="13" font-weight="800">${rating}</text>
  </g>

  <g transform="translate(1090, 610)">
    <text x="0" y="0" text-anchor="end" fill="#5C6670" font-family="system-ui, sans-serif" font-size="16" font-weight="700">VERIFICATION CODE</text>
    <text x="0" y="34" text-anchor="end" fill="#1B7A4E" font-family="monospace" font-size="24" font-weight="800">${code}</text>
    <text x="0" y="66" text-anchor="end" fill="#5C6670" font-family="system-ui, sans-serif" font-size="15">learn.peebee.online/verify/${code}</text>
  </g>
</svg>`;
}
