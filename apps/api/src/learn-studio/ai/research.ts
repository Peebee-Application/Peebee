/**
 * Live NotebookLM-style Research Pass for Peebee Learn Course Brain.
 * Queries Wikipedia's open API (no API key required) to gather real factual extracts,
 * domain terminology, and source citations before the LLM writes a single slide.
 */

export interface ResearchedSource {
  title: string;
  url: string;
  extract: string;
  sections: string[];
}

export interface ResearchDossier {
  topic: string;
  sources: ResearchedSource[];
  brief: string;
}

function cleanWikiText(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .replace(/\[[^\]]*\]/g, "")
    .trim();
}

export async function researchTopicForCourse(topic: string): Promise<ResearchDossier> {
  const cleanTopic = topic.trim().slice(0, 160);
  if (!cleanTopic) {
    return { topic: cleanTopic, sources: [], brief: "" };
  }

  // Strip conversational lead-ins so Wikipedia finds the core subject article first
  const searchQuery =
    cleanTopic
      .replace(/^(the\s+)?(creation|making|history|basics|fundamentals|introduction|guide|overview|effects|causes)\s+(of|to|on|for)\s+/i, "")
      .replace(/^(how\s+to|understanding|learning|about)\s+/i, "")
      .trim() || cleanTopic;

  try {
    // 1. Search top 3 relevant Wikipedia articles for the core subject
    const searchParams = new URLSearchParams({
      action: "query",
      list: "search",
      srsearch: searchQuery,
      srlimit: "3",
      format: "json",
      origin: "*",
    });

    const searchRes = await fetch(`https://en.wikipedia.org/w/api.php?${searchParams.toString()}`, {
      headers: { "User-Agent": "PeebeeLearnBrain/2.0 (Educational Course Architect)", Accept: "application/json" },
      signal: AbortSignal.timeout(4500),
    });

    if (!searchRes.ok) {
      return { topic: cleanTopic, sources: [], brief: "" };
    }

    const searchData = (await searchRes.json()) as {
      query?: { search?: Array<{ pageid: number; title: string }> };
    };
    const hits = searchData.query?.search ?? [];
    if (hits.length === 0) {
      return { topic: cleanTopic, sources: [], brief: "" };
    }

    const titles = hits.map((h) => h.title);

    // 2. Fetch rich plain-text extracts + canonical URLs for all matched articles in one batched request
    const extractParams = new URLSearchParams({
      action: "query",
      prop: "extracts|info",
      inprop: "url",
      exintro: "false",
      explaintext: "true",
      exchars: "1400",
      titles: titles.join("|"),
      format: "json",
      origin: "*",
    });

    const extRes = await fetch(`https://en.wikipedia.org/w/api.php?${extractParams.toString()}`, {
      headers: { "User-Agent": "PeebeeLearnBrain/2.0 (Educational Course Architect)", Accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });

    if (!extRes.ok) {
      return { topic: cleanTopic, sources: [], brief: "" };
    }

    const extData = (await extRes.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            fullurl?: string;
            extract?: string;
          }
        >;
      };
    };

    const sources: ResearchedSource[] = [];
    for (const page of Object.values(extData.query?.pages ?? {})) {
      const title = page.title?.trim();
      const rawExtract = page.extract?.trim();
      if (!title || !rawExtract) continue;

      // Extract section headings (== Heading ==) for syllabus inspiration
      const sections: string[] = [];
      for (const m of rawExtract.matchAll(/^={2,3}\s*([^=]+?)\s*={2,3}$/gm)) {
        const heading = m[1]?.trim();
        if (heading && !/^(See also|References|External links|Further reading|Notes)$/i.test(heading)) {
          sections.push(heading);
        }
      }

      const body = cleanWikiText(rawExtract.replace(/^={2,4}\s*[^=]+?\s*={2,4}$/gm, " ")).slice(0, 900);
      if (body.length < 40) continue;

      sources.push({
        title,
        url: page.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, "_"))}`,
        extract: body,
        sections: sections.slice(0, 6),
      });
    }

    const brief = sources
      .map(
        (s, idx) =>
          `[Source ${idx + 1}: ${s.title}] (${s.url})\nKey areas: ${s.sections.join(", ") || "General overview"}\nFacts: ${s.extract}`,
      )
      .join("\n\n")
      .slice(0, 2600);

    return { topic: cleanTopic, sources, brief };
  } catch {
    return { topic: cleanTopic, sources: [], brief: "" };
  }
}
