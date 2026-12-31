import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const files = execSync('rg -l "font-family\\s*:" --glob "*.css" apps packages/shared', {
  encoding: "utf8",
})
  .trim()
  .split("\n")
  .filter(Boolean)
  .filter((f) => !f.endsWith("packages/shared/ui-toolkit.css"));

let changedFiles = 0;
let changedDecls = 0;

for (const file of files) {
  const raw = fs.readFileSync(file, "utf8");
  // Split while preserving line endings / structure
  const next = raw.replace(
    /(@font-face\s*\{[^}]*\})|(font-family\s*:\s*([^;{}]+))/gi,
    (match, fontFace, decl, value) => {
      // Never touch @font-face declarations
      if (fontFace) return match;
      const v = String(value).trim();
      const vl = v.toLowerCase();

      // Leave already-tokenized, inherited, emoji, Google sign-in brand font, or icon fonts alone
      if (
        vl.includes("--ui-font-") ||
        vl === "inherit" ||
        vl === "initial" ||
        vl.includes("emoji") ||
        vl.includes("peebeegooglesans") ||
        vl.includes("material symbols") ||
        vl.includes("provider inter") ||
        vl.includes("provider instrument serif") ||
        vl.includes("--provider-site-")
      ) {
        return match;
      }

      changedDecls++;
      if (
        vl.includes("monospace") ||
        vl.includes("sfmono") ||
        vl.includes("menlo") ||
        vl.includes("consolas") ||
        vl.includes("courier")
      ) {
        return "font-family: var(--ui-font-mono)";
      }
      return "font-family: var(--ui-font-primary)";
    },
  );

  if (next !== raw) {
    fs.writeFileSync(file, next);
    changedFiles++;
  }
}

console.log(`Normalized ${changedDecls} font-family declarations across ${changedFiles} CSS files.`);
