/**
 * Secondary-source discovery. Only public, canonical Wikipedia articles are
 * cached; learner queries, diagnostics, generated lessons and notes are never
 * stored in the shared cache. References are not independent fact verification.
 */
import { getR2Bucket, r2IsReady } from "../../storage/r2.js";

export interface ResearchedSource {
  title: string;
  url: string;
  extract: string;
  sections: string[];
  pageId: number;
  revisionId: number;
  fetchedAt: number;
}
export interface ResearchDossier {
  topic: string;
  sources: ResearchedSource[];
  brief: string;
}

const PREFIX = "public-cache/learn-research/v1/enwiki/";
const TTL_MS = 24 * 60 * 60 * 1000;
const validId = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;
const headers = { "User-Agent": "PeebeeLearnBrain/2.0 (Educational Course Architect)", Accept: "application/json" };
type Article = { pageid?: number; lastrevid?: number; title?: string; extract?: string; ns?: number };
type ArticleCache = { get(id: number): Promise<unknown>; put(id: number, value: ResearchedSource): Promise<void> };
function durableCache(): ArticleCache | undefined {
  if (!r2IsReady()) return;
  const bucket = getR2Bucket();
  return {
    async get(id) {
      const obj = await bucket.get(PREFIX + id + ".json");
      if (!obj || (obj.size != null && obj.size > 12_000)) return null;
      return new Response(obj.body).json();
    },
    async put(id, value) {
      await bucket.put(PREFIX + id + ".json", JSON.stringify(value), { httpMetadata: { contentType: "application/json" } });
    },
  };
}
const articleUrl = (id: number, revision: number) => `https://en.wikipedia.org/w/index.php?curid=${id}&oldid=${revision}`;
function validCached(value: unknown, id: number, now: number): value is ResearchedSource {
  const s = value as ResearchedSource | null;
  return Boolean(s && s.pageId === id && validId(s.revisionId) && s.url === articleUrl(id, s.revisionId)
    && typeof s.title === "string" && s.title.length > 0 && s.title.length <= 200
    && typeof s.extract === "string" && s.extract.length >= 40 && s.extract.length <= 900
    && Array.isArray(s.sections) && s.sections.length <= 6 && s.sections.every(x => typeof x === "string" && x.length <= 120)
    && Number.isFinite(s.fetchedAt) && s.fetchedAt <= now && now - s.fetchedAt < TTL_MS);
}
function parseArticle(p: Article, now: number): ResearchedSource | null {
  if (!validId(p.pageid) || !validId(p.lastrevid) || p.ns !== 0 || typeof p.title !== "string" || typeof p.extract !== "string") return null;
  const title = p.title.trim().slice(0, 200);
  const sections = [...p.extract.matchAll(/^={2,3}\s*([^=]+?)\s*={2,3}$/gm)]
    .map(m => m[1].trim().slice(0, 120)).filter(x => x && !/^(See also|References|External links|Further reading|Notes)$/i.test(x)).slice(0, 6);
  const extract = p.extract.replace(/^={2,4}\s*[^=]+?\s*={2,4}$/gm, " ").replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim().slice(0, 900);
  if (!title || extract.length < 40) return null;
  return { title, url: articleUrl(p.pageid, p.lastrevid), extract, sections, pageId: p.pageid, revisionId: p.lastrevid, fetchedAt: now };
}

export function createResearchService(getCache = durableCache, request: typeof fetch = (...args) => fetch(...args), now = Date.now) {
  return async function researchTopicForCourse(topic: string): Promise<ResearchDossier> {
    const cleanTopic = topic.trim().slice(0, 160);
    const empty = { topic: cleanTopic, sources: [], brief: "" };
    if (!cleanTopic) return empty;
    // Never forward obvious private contact details to the encyclopedia search.
    // Only the topic is used here, never the intake answers or profile.
    if (/@|https?:\/\/|\b(?:\+?\d[\s()-]*){8,}\b/i.test(cleanTopic)) return empty;
    const query = cleanTopic.replace(/^(the\s+)?(creation|making|history|basics|fundamentals|introduction|guide|overview|effects|causes)\s+(of|to|on|for)\s+/i, "")
      .replace(/^(how\s+to|understanding|learning|about)\s+/i, "").trim() || cleanTopic;
    try {
      const search = new URLSearchParams({ action: "query", list: "search", srsearch: query, srnamespace: "0", srlimit: "3", format: "json" });
      const res = await request(`https://en.wikipedia.org/w/api.php?${search}`, { headers, signal: AbortSignal.timeout(4500) });
      if (!res.ok) return empty;
      const data = await res.json() as { query?: { search?: Array<{ pageid: number }> } };
      const ids = [...new Set((data.query?.search ?? []).map(hit => hit.pageid).filter(validId))].slice(0, 3);
      if (!ids.length) return empty;
      const cache = getCache();
      const time = now();
      const found = new Map<number, ResearchedSource>();
      await Promise.all(ids.map(async id => {
        try {
          const cached = await cache?.get(id);
          if (validCached(cached, id, time)) found.set(id, cached);
        } catch { /* Cache failure must not destroy research. */ }
      }));
      const missing = ids.filter(id => !found.has(id));
      if (missing.length) {
        const query = new URLSearchParams({ action: "query", prop: "extracts|info", exintro: "1", explaintext: "1", exchars: "1400", pageids: missing.join("|"), format: "json" });
        try {
          const resp = await request(`https://en.wikipedia.org/w/api.php?${query}`, { headers, signal: AbortSignal.timeout(5000) });
          if (resp.ok) {
            const body = await resp.json() as { query?: { pages?: Record<string, Article> } };
            await Promise.all(Object.values(body.query?.pages ?? {}).map(async article => {
              const source = parseArticle(article, time);
              if (!source || !missing.includes(source.pageId)) return;
              found.set(source.pageId, source);
              try { await cache?.put(source.pageId, source); } catch { /* Useful response still available. */ }
            }));
          }
        } catch { /* Do not return expired or fabricated references. */ }
      }
      const sources = ids.flatMap(id => found.has(id) ? [found.get(id)!] : []);
      const brief = sources.map((s, i) => `[Secondary reference ${i + 1}: ${s.title}] (${s.url})\nThemes: ${s.sections.join(", ") || "General overview"}\nExtract (reference only; paraphrase): ${s.extract}`).join("\n\n").slice(0, 3500);
      return { topic: cleanTopic, sources, brief };
    } catch { return empty; }
  };
}

export const researchTopicForCourse = createResearchService();
