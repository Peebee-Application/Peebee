import { normalizeNarrationLanguage } from "./ai/tts-service.js";

export const ENGLISH_ONLY_MESSAGE =
  "Peebee Learn currently produces courses in English. Support for additional languages will be enabled later.";

export const ENGLISH_ONLY_ENROLL_MESSAGE =
  "Peebee Learn currently supports English courses for new enrolment.";

const EXPLICIT_OUTPUT_LANG_PATTERN =
  /\b(?:in|into|using|write\s+in|create\s+in|generate\s+in|teach\s+in|explain\s+in|narrate\s+in|speak\s+in|translated\s+(?:to|into)|mu|kwa)\s+(luganda|swahili|kiswahili|runyankole|acholi|ateso|french|spanish|german|arabic|portuguese|hindi|chinese|mandarin|amharic|somali|kinyarwanda|lusoga|runyoro|rutooro|luo)\b/i;

export function isLanguageAllowed(lang: string | null | undefined, activeLanguages: string[]): boolean {
  const code = normalizeNarrationLanguage(lang || "English");
  const allowedCodes = new Set(activeLanguages.map((l) => normalizeNarrationLanguage(l)));
  if (allowedCodes.size === 0) allowedCodes.add("en");
  return allowedCodes.has(code);
}

export function isEnglishOnlyPolicy(activeLanguages: string[]): boolean {
  if (activeLanguages.length === 0) return true;
  return activeLanguages.every((l) => normalizeNarrationLanguage(l) === "en");
}

export function activeLanguageSqlValues(activeLanguages: string[]): string[] {
  const values = new Set<string>();
  const effective = activeLanguages.length > 0 ? activeLanguages : ["English"];
  for (const lang of effective) {
    const clean = lang.trim().toLowerCase();
    if (clean) values.add(clean);
    const code = normalizeNarrationLanguage(lang);
    values.add(code);
    if (code === "en") {
      values.add("english");
      values.add("en");
      values.add("en-ug");
      values.add("en-us");
      values.add("en-gb");
    } else if (code === "lug") {
      values.add("luganda");
      values.add("lug");
    } else if (code === "sw") {
      values.add("swahili");
      values.add("kiswahili");
      values.add("sw");
      values.add("swa");
    }
  }
  return [...values];
}

/**
 * Resolves the output language for a Customer course generation request against Admin's activeLanguages.
 * - When non-English is disabled (default English-only rollout):
 *   - Explicitly requesting another language (either via `requestedLanguage` or phrasing like "in Luganda"/"in Swahili")
 *     returns an explicit rejection so we explain English-only instead of silently generating in another language.
 *   - Otherwise enforces "English" (never silently auto-infers Luganda or Swahili).
 */
export function resolveCustomerCourseLanguage(
  topic: string,
  requestedLanguage: string | undefined,
  activeLanguages: string[],
): { ok: true; language: string } | { ok: false; requested: string; message: string } {
  const cleanRequested = requestedLanguage?.trim();
  const hasExplicitParam = Boolean(cleanRequested && cleanRequested.toLowerCase() !== "auto");

  if (hasExplicitParam && !isLanguageAllowed(cleanRequested, activeLanguages)) {
    return {
      ok: false,
      requested: cleanRequested!,
      message: ENGLISH_ONLY_MESSAGE,
    };
  }

  // Check if the customer explicitly asked for another output language inside their topic prompt
  const promptMatch = EXPLICIT_OUTPUT_LANG_PATTERN.exec(topic);
  if (promptMatch?.[1]) {
    const requestedFromPrompt = promptMatch[1];
    if (!isLanguageAllowed(requestedFromPrompt, activeLanguages)) {
      return {
        ok: false,
        requested: requestedFromPrompt,
        message: ENGLISH_ONLY_MESSAGE,
      };
    }
    if (!hasExplicitParam) {
      const normalized = requestedFromPrompt.charAt(0).toUpperCase() + requestedFromPrompt.slice(1).toLowerCase();
      return { ok: true, language: normalized === "Kiswahili" ? "Swahili" : normalized };
    }
  }

  if (hasExplicitParam) {
    if (normalizeNarrationLanguage(cleanRequested) === "en") {
      return { ok: true, language: "English" };
    }
    return { ok: true, language: cleanRequested! };
  }

  // In English-only mode, always enforce English without auto-detecting other languages
  if (isEnglishOnlyPolicy(activeLanguages)) {
    return { ok: true, language: "English" };
  }

  // When Admin has enabled additional languages, preserve prompt inference for enabled languages only
  const lower = topic.toLowerCase();
  if (/\b(luganda|okuyiga|enkola|obusuubuzi|omusujja|ekitabo)\b/.test(lower) && isLanguageAllowed("Luganda", activeLanguages)) {
    return { ok: true, language: "Luganda" };
  }
  if (/\b(kiswahili|kilimo|biashara|jinsi ya|elimu)\b/.test(lower) && isLanguageAllowed("Swahili", activeLanguages)) {
    return { ok: true, language: "Swahili" };
  }
  return { ok: true, language: "English" };
}
