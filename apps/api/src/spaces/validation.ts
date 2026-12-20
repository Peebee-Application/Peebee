import { z } from "zod";
import type { Fields, Values } from "@peebee/shared";
export const values = z.record(z.string(), z.string().trim().max(1500));
export function contact(s: string) {
  const normalized = s
    .normalize("NFKC")
    .replace(/[\p{Cf}\p{Mn}]/gu, "")
    .toLowerCase();
  return (
    /@|https?:|www|whats\s*app|telegram|instagram|snapchat|facebook|tiktok|(?:[\p{L}\d-]+(?:\.|\s+dot\s+))+[a-z]{2,}\b|(?:\b(?:zero|one|two|three|four|five|six|seven|eight|nine|oh)\b\W*){3}/iu.test(
      normalized,
    ) || normalized.replace(/[^\p{N}]/gu, "").length >= 7
  );
}
export function valid(f: Fields, v: Values) {
  return (
    Object.entries(f).every(([k, t]) => {
      const x = v[k];
      if (typeof t !== "string") return t.includes(x);
      if (!x) return t.startsWith("?");
      if (t === "decimal") return /^-?\d+(\.\d+)?$/.test(x);
      if (t === "positive" || t === "number") return /^\d{1,10}$/.test(x) && (t === "number" || +x > 0);
      if (t === "email") return z.string().email().safeParse(x).success;
      if (t === "tel") return /^\+?\d{9,15}$/.test(x);
      return true;
    }) && Object.keys(v).every((k) => Object.hasOwn(f, k))
  );
}
export function safePublic(v: Values) {
  return Object.entries(v).every(([k, x]) =>
    k === "photos"
      ? x.split("\n").every((line) => /^[\p{L} ]+:identity_[a-zA-Z0-9_-]+$/u.test(line))
      : k === "stay_id" ||
        (/^\d+$/.test(x) &&
          ["rate", "deposit", "move_out_cleaning", "extra_hour", "projector", "refreshments"].includes(k)) ||
        !contact(x),
  );
}
