import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const screen = readFileSync(new URL("../components/wallet/WalletScreen.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../components/wallet/wallet.css", import.meta.url), "utf8");
const i18n = readFileSync(new URL("./i18n.tsx", import.meta.url), "utf8");

test("wallet load keeps a stable identity so the mount effect cannot loop", () => {
  assert.match(screen, /const load = useCallback\(async \(force = false\) => \{[\s\S]*?\}, \[\]\);/);
  assert.match(i18n, /export function useTranslate\(\) \{[\s\S]*?useCallback\([\s\S]*?\[language\]\);/);
});

test("a failed refresh keeps the last wallet and backs off", () => {
  assert.match(screen, /if \(!hasData\.current\) setLoadError/);
  assert.match(screen, /Math\.min\(30_000, 1_000 \* 2 \*\* failures\.current\)/);
});

test("wallet surfaces use theme tokens, not hardcoded dark colours", () => {
  for (const hex of ["#232326", "#2a2a2d", "#1c1c1e", "#faf8ef", "#0a0a0a"]) {
    assert.ok(!css.toLowerCase().includes(hex), `wallet.css still hardcodes ${hex}`);
  }
  assert.doesNotMatch(css, /--wallet-fg/);
});
