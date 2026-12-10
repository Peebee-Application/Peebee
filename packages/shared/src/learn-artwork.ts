/** Decorative cover themes, shared by the catalogue, authoring and study screens. */
export const LEARN_ART_THEMES = ["sprouts", "foundations", "academy", "compass", "skills", "business", "music", "computing"] as const;
export type LearnArtTheme = (typeof LEARN_ART_THEMES)[number];

export function learnArtTheme(title: string, stream = "academy"): LearnArtTheme {
  if (/\b(guitar|music|chords?|songs?)\b/i.test(title)) return "music";
  if (/\b(business|bookkeeping|money|finance|entrepreneur|accounting)\b/i.test(title)) return "business";
  if (/\b(comput(er|ing)|digital|smartphone|coding|software)\b/i.test(title)) return "computing";
  return LEARN_ART_THEMES.includes(stream as LearnArtTheme) ? stream as LearnArtTheme : "academy";
}

export function learnThemeArtUrl(title: string, stream?: string): string {
  return `/learn-art/${learnArtTheme(title, stream)}.webp?v=learn-art-1`;
}
