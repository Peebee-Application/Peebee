import { getPlatformEnvironment } from "../lib/settings.js";
import { one } from "./studio.js";

export async function sandbox() {
  return (
    process.env.LEARN_TEST_DATABASE === "isolated" &&
    (await getPlatformEnvironment()) === "sandbox"
  );
}

export async function verifiedSeat(buyer: string, course: string) {
  return (await sandbox())
    ? one(
        "SELECT publication AS publication_id FROM edu_verified WHERE buyer=? AND course=? ORDER BY verified,id LIMIT 1",
        [buyer, course],
      )
    : null;
}

export function android(ua: string | undefined) {
  return /Android.*(?:; wv|Version\/4\.0)|PeebeePlay/i.test(ua || "");
}
