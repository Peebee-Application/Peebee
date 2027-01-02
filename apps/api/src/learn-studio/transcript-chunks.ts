import { parseOriginalAccessibility } from "@peebee/shared/learn-original-captions";
import { getR2Bucket, r2IsReady } from "../storage/r2.js";

export type TranscriptChunk = {
  startSeconds: number;
  endSeconds: number;
  text: string;
};

const MAX_CHUNKS = 2000;
const R2_PREFIX = "learn-studio/video-transcripts";

function parseTimestamp(raw: string): number | null {
  const clean = raw.trim().replace(",", ".");
  const parts = clean.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 3) return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
  if (parts.length === 2) return parts[0]! * 60 + parts[1]!;
  return null;
}

/**
 * Parses a WebVTT caption string into canonical timestamped chunks.
 * Uses `@peebee/shared/learn-original-captions` first for strict safety, with a
 * tolerant cue fallback for real-world exported `.vtt` files (e.g. YouTube/Zoom).
 */
export function parseVttToChunks(vtt: string): TranscriptChunk[] {
  const trimmed = vtt.trim();
  if (!trimmed) return [];

  const strict = parseOriginalAccessibility({
    transcript: "",
    captionLanguage: "en",
    captionsVtt: trimmed,
  });
  if (strict?.captions?.length) {
    return strict.captions.slice(0, MAX_CHUNKS).map((cue) => ({
      startSeconds: Math.max(0, cue.startMs / 1000),
      endSeconds: Math.max(cue.startMs / 1000, cue.endMs / 1000),
      text: cue.text.trim(),
    })).filter((c) => c.text.length > 0);
  }

  return parseCueBlocks(trimmed.replace(/^WEBVTT[^\n]*\n?/i, ""));
}

/** Parses an SRT caption string into canonical timestamped chunks. */
export function parseSrtToChunks(srt: string): TranscriptChunk[] {
  const trimmed = srt.trim();
  if (!trimmed) return [];
  return parseCueBlocks(trimmed);
}

function parseCueBlocks(body: string): TranscriptChunk[] {
  const blocks = body.replace(/\r\n/g, "\n").split(/\n{2,}/);
  const out: TranscriptChunk[] = [];

  for (const block of blocks) {
    if (out.length >= MAX_CHUNKS) break;
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    const timingIdx = lines.findIndex((l) => l.includes("-->"));
    if (timingIdx < 0) continue;
    const timingLine = lines[timingIdx]!;
    const [rawStart, rawEndPart] = timingLine.split("-->");
    const rawEnd = rawEndPart?.trim().split(/\s+/)[0] ?? "";
    const startSeconds = parseTimestamp(rawStart ?? "");
    const endSeconds = parseTimestamp(rawEnd);
    if (startSeconds === null || endSeconds === null || endSeconds < startSeconds) continue;
    const text = lines
      .slice(timingIdx + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;
    out.push({ startSeconds, endSeconds, text });
  }

  return out;
}

/**
 * Deterministic fallback chunker when a creator pastes plain text without timestamps.
 * Spreads sentences evenly across `durationSeconds` (or assumes ~140 words/minute).
 */
export function chunkPlainText(text: string, durationSeconds?: number | null): TranscriptChunk[] {
  const clean = text.replace(/\r\n/g, "\n").replace(/\s+/g, " ").trim();
  if (!clean) return [];

  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (!sentences.length) return [];

  const wordCount = clean.split(/\s+/).length;
  const totalSec =
    durationSeconds && durationSeconds > 0
      ? durationSeconds
      : Math.max(30, Math.round((wordCount / 140) * 60));

  const perSentence = totalSec / sentences.length;
  return sentences.slice(0, MAX_CHUNKS).map((sentence, idx) => ({
    startSeconds: Number((idx * perSentence).toFixed(2)),
    endSeconds: Number(((idx + 1) * perSentence).toFixed(2)),
    text: sentence,
  }));
}

/** Auto-detects WebVTT, SRT, or plain text and normalizes into `TranscriptChunk[]`. */
export function normalizeTranscriptInput(
  raw: string,
  format: "auto" | "vtt" | "srt" | "text" = "auto",
  durationSeconds?: number | null,
): TranscriptChunk[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (format === "vtt" || (format === "auto" && /^WEBVTT/i.test(trimmed))) {
    return parseVttToChunks(trimmed);
  }
  if (format === "srt" || (format === "auto" && /\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/.test(trimmed))) {
    return parseSrtToChunks(trimmed);
  }
  return chunkPlainText(trimmed, durationSeconds);
}

/** Returns only the transcript lines overlapping `[startSeconds, endSeconds]`. */
export function sliceTranscript(
  chunks: TranscriptChunk[],
  startSeconds: number,
  endSeconds: number,
): TranscriptChunk[] {
  const start = Math.max(0, startSeconds);
  const end = Math.max(start, endSeconds);
  return chunks.filter((c) => c.endSeconds > start && c.startSeconds < end);
}

export function formatTranscriptText(chunks: TranscriptChunk[]): string {
  return chunks.map((c) => c.text).join(" ").replace(/\s+/g, " ").trim();
}

// In-memory fallback for local Node/unit tests where R2 is not bound.
const memoryTranscripts = new Map<string, TranscriptChunk[]>();

export async function saveTranscriptChunks(assetId: string, chunks: TranscriptChunk[]): Promise<string> {
  const r2Key = `${R2_PREFIX}/${assetId}.json`;
  const payload = JSON.stringify({ version: 1, assetId, chunks });
  if (r2IsReady()) {
    await getR2Bucket().put(r2Key, payload, {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    });
  } else {
    memoryTranscripts.set(r2Key, chunks);
  }
  return r2Key;
}

export async function loadTranscriptChunks(r2Key: string | null | undefined): Promise<TranscriptChunk[]> {
  if (!r2Key) return [];
  if (r2IsReady()) {
    const obj = await getR2Bucket().get(r2Key);
    if (!obj) return [];
    try {
      const parsed = JSON.parse(await new Response(obj.body).text()) as { chunks?: TranscriptChunk[] };
      return Array.isArray(parsed?.chunks) ? parsed.chunks : [];
    } catch {
      return [];
    }
  }
  return memoryTranscripts.get(r2Key) ?? [];
}
