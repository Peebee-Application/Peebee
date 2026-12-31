import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildUiToolkitCss,
  DEFAULT_UI_TOOLKIT,
  hexToRgbTriple,
  resolveEffectiveUiToolkit,
  resolveUiToolkit,
  resolveUiToolkitBundle,
} from "./ui-toolkit.js";

describe("ui-toolkit", () => {
  it("defaults match Peebee Home design tokens", () => {
    assert.equal(DEFAULT_UI_TOOLKIT.enabled, true);
    assert.equal(DEFAULT_UI_TOOLKIT.icons.library, "lucide");
    assert.equal(DEFAULT_UI_TOOLKIT.icons.strokeWidth, 2);
    assert.equal(DEFAULT_UI_TOOLKIT.icons.colorMode, "ink");
    assert.equal(DEFAULT_UI_TOOLKIT.icons.badge.shape, "circle");
    assert.equal(DEFAULT_UI_TOOLKIT.icons.badge.bgMode, "goldTint");
    assert.equal(DEFAULT_UI_TOOLKIT.icons.badge.sizePx, 44);
    assert.equal(DEFAULT_UI_TOOLKIT.typography.h1.sizePx, 30);
    assert.equal(DEFAULT_UI_TOOLKIT.typography.h1.weight, 750);
    assert.equal(DEFAULT_UI_TOOLKIT.surfaces.light.pageBg, "#FAF8EF");
    assert.equal(DEFAULT_UI_TOOLKIT.surfaces.light.cardBg, "#FFFFFF");
    assert.equal(DEFAULT_UI_TOOLKIT.surfaces.light.gold, "#C9A227");
  });

  it("resolveUiToolkit clamps invalid values safely", () => {
    const resolved = resolveUiToolkit({
      fonts: { primaryFamily: "Bad;Font{inject}", globalScale: 99 },
      typography: { h1: { sizePx: 500, weight: 50 } },
      icons: { library: "unknown-lib", strokeWidth: 99 },
      surfaces: { light: { pageBg: "not-a-color" } },
    });

    assert.equal(resolved.fonts.primaryFamily, DEFAULT_UI_TOOLKIT.fonts.primaryFamily);
    assert.equal(resolved.fonts.globalScale, 1.25);
    assert.equal(resolved.typography.h1.sizePx, 56);
    assert.equal(resolved.typography.h1.weight, 100);
    assert.equal(resolved.icons.library, "lucide");
    assert.equal(resolved.icons.strokeWidth, 3.25);
    assert.equal(resolved.surfaces.light.pageBg, "#FAF8EF");
  });

  it("hexToRgbTriple converts hex to Tailwind RGB triple", () => {
    assert.equal(hexToRgbTriple("#C9A227"), "201 162 39");
    assert.equal(hexToRgbTriple("#FAF8EF"), "250 248 239");
  });

  it("buildUiToolkitCss emits custom @font-face and :root overrides", () => {
    const css = buildUiToolkitCss(DEFAULT_UI_TOOLKIT, [
      {
        id: "font_1",
        family: "Peebee Sans",
        fileName: "peebee.woff2",
        format: "woff2",
        weight: "100 900",
        style: "normal",
        url: "https://api.example.com/v1/ui-fonts/font_1",
        sizeBytes: 42000,
        uploadedAt: "2026-12-31T00:00:00Z",
      },
    ]);

    assert.match(css, /@font-face \{ font-family: 'Peebee Sans'/);
    assert.match(css, /--ui-h1-size: 30px;/);
    assert.match(css, /--ui-icon-stroke: 2;/);
    assert.match(css, /--color-cream: 250 248 239;/);
  });

  it("resolves unified, unlinked provider, and individual provider overrides", () => {
    const bundle = resolveUiToolkitBundle({
      unifyProviderWithCustomer: true,
      customer: { icons: { library: "phosphor", phosphorWeight: "duotone" } },
      provider: { icons: { library: "lucide" } },
      providerApps: {
        rider: {
          customEnabled: true,
          config: {
            icons: {
              library: "phosphor",
              phosphorWeight: "fill",
              overrides: { ride: { customIconId: "icon_abc123", phosphorWeight: "bold" } },
            },
          },
        },
        merchant: { customEnabled: false, config: { icons: { library: "lucide" } } },
      },
    });

    assert.equal(resolveEffectiveUiToolkit(bundle, "customer").icons.library, "phosphor");
    assert.equal(resolveEffectiveUiToolkit(bundle, "customer").icons.phosphorWeight, "duotone");
    // Unified: provider & merchant inherit customer
    assert.equal(resolveEffectiveUiToolkit(bundle, "provider").icons.library, "phosphor");
    assert.equal(resolveEffectiveUiToolkit(bundle, "provider:merchant").icons.library, "phosphor");
    // Rider has its own custom override enabled
    const rider = resolveEffectiveUiToolkit(bundle, "provider:rider");
    assert.equal(rider.icons.phosphorWeight, "fill");
    assert.equal(rider.icons.overrides.ride?.customIconId, "icon_abc123");

    // Unlink provider from customer
    bundle.unifyProviderWithCustomer = false;
    assert.equal(resolveEffectiveUiToolkit(bundle, "provider").icons.library, "lucide");
    assert.equal(resolveEffectiveUiToolkit(bundle, "provider:merchant").icons.library, "lucide");
    assert.equal(resolveEffectiveUiToolkit(bundle, "provider:rider").icons.library, "phosphor");
  });

  it("falls back removed CDN libraries safely to lucide and upgrades legacy single configs", () => {
    const upgraded = resolveUiToolkitBundle({ icons: { library: "fontawesome" } });
    assert.equal(upgraded.unifyProviderWithCustomer, true);
    assert.equal(upgraded.customer.icons.library, "lucide");
    assert.equal(resolveEffectiveUiToolkit(upgraded, "provider").icons.library, "lucide");
  });
});
