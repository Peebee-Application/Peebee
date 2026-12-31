"use client";

import {
  badgeBgCss,
  badgeRadiusCss,
  buildCustomFontFacesCss,
  buttonShadowCss,
  ICON_LIBRARIES,
  iconColorCss,
  shadowCssForPreset,
  type IconLibraryId,
  type UiCustomFont,
  type UiToolkitConfig,
} from "@peebee/shared";
import { UiIcon } from "@peebee/shared/ui-icons";
import { useEffect, useState } from "react";

type PreviewTab = "home" | "billers" | "kit";

export function UiToolkitPreview({
  config,
  customFonts,
  scopeLabel,
}: {
  config: UiToolkitConfig;
  customFonts: UiCustomFont[];
  scopeLabel?: string;
}) {
  const [screen, setScreen] = useState<PreviewTab>("home");
  const [dark, setDark] = useState(false);

  // Dynamically load selected external icon library CSS inside Admin for live preview.
  useEffect(() => {
    const libs = new Set<IconLibraryId>([config.icons.library]);
    for (const ov of Object.values(config.icons.overrides ?? {})) {
      if (ov.library) libs.add(ov.library);
    }
    libs.forEach((lib) => {
      const url = ICON_LIBRARIES[lib]?.stylesheetUrl;
      if (!url) return;
      const id = `peebee-preview-icon-lib-${lib}`;
      if (document.getElementById(id)) return;
      const link = document.createElement("link");
      link.id = id;
      link.rel = "stylesheet";
      link.href = url;
      link.crossOrigin = "anonymous";
      document.head.appendChild(link);
    });
  }, [config.icons.library, config.icons.overrides]);

  // Inject uploaded custom @font-face rules so previews show native uploaded fonts instantly.
  useEffect(() => {
    const id = "peebee-preview-custom-fonts";
    let el = document.getElementById(id) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement("style");
      el.id = id;
      document.head.appendChild(el);
    }
    el.textContent = buildCustomFontFacesCss(customFonts);
  }, [customFonts]);

  const pal = dark ? config.surfaces.dark : config.surfaces.light;
  const scale = config.fonts.globalScale || 1;
  const px = (n: number) => `${Math.round(n * scale * 10) / 10}px`;

  const primaryFont = `${config.fonts.primaryFamily}, system-ui, -apple-system, sans-serif`;
  const headingFont =
    config.fonts.headingFamily && config.fonts.headingFamily !== "inherit"
      ? `${config.fonts.headingFamily}, ${primaryFont}`
      : primaryFont;

  const borderColor = dark
    ? `rgba(247, 243, 238, ${Math.min(0.4, config.surfaces.borderOpacity * 1.3)})`
    : `rgba(10, 10, 10, ${config.surfaces.borderOpacity})`;
  const dividerColor = dark
    ? `rgba(247, 243, 238, ${Math.min(0.4, config.lists.dividerOpacity * 1.3)})`
    : `rgba(10, 10, 10, ${config.lists.dividerOpacity})`;
  const cardShadow = shadowCssForPreset(config.surfaces.shadowPreset);

  // Resolve badge fill using actual hex palette so preview works in both light & dark
  const resolvedBadgeBg = !config.icons.badge.enabled
    ? "transparent"
    : config.icons.badge.bgMode === "goldTint"
      ? `color-mix(in srgb, ${pal.gold} ${Math.round(config.icons.badge.bgOpacity * 100)}%, transparent)`
      : config.icons.badge.bgMode === "muted"
        ? pal.mutedBg
        : config.icons.badge.bgMode === "card"
          ? pal.cardBg
          : config.icons.badge.bgMode === "goldSolid"
            ? pal.gold
            : config.icons.badge.bgMode === "inkSolid"
              ? pal.ink
              : "transparent";

  const resolvedIconColor =
    config.icons.badge.bgMode === "goldSolid"
      ? "#0A0A0A"
      : config.icons.badge.bgMode === "inkSolid"
        ? pal.cardBg
        : config.icons.colorMode === "gold"
          ? pal.gold
          : config.icons.colorMode === "muted"
            ? pal.inkMuted
            : pal.ink;

  const badgeStyle: React.CSSProperties = {
    width: config.icons.badge.sizePx,
    height: config.icons.badge.sizePx,
    minWidth: config.icons.badge.sizePx,
    borderRadius: badgeRadiusCss(config.icons.badge.shape),
    background: resolvedBadgeBg,
    color: resolvedIconColor,
    border: config.icons.badge.borderWidthPx > 0 ? `${config.icons.badge.borderWidthPx}px solid ${borderColor}` : "none",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  };

  const cardStyle: React.CSSProperties = {
    background: pal.cardBg,
    borderRadius: config.surfaces.cardRadiusPx,
    border: `${config.surfaces.borderWidthPx}px solid ${borderColor}`,
    boxShadow: cardShadow,
  };

  const h1Style: React.CSSProperties = {
    fontFamily: headingFont,
    fontSize: px(config.typography.h1.sizePx),
    fontWeight: config.typography.h1.weight,
    lineHeight: config.typography.h1.lineHeight,
    letterSpacing: `${config.typography.h1.letterSpacingEm}em`,
    textTransform: config.typography.h1.textTransform,
    color: pal.ink,
    margin: 0,
  };

  const h2Style: React.CSSProperties = {
    fontFamily: headingFont,
    fontSize: px(config.typography.h2.sizePx),
    fontWeight: config.typography.h2.weight,
    lineHeight: config.typography.h2.lineHeight,
    letterSpacing: `${config.typography.h2.letterSpacingEm}em`,
    textTransform: config.typography.h2.textTransform,
    color: pal.ink,
    margin: 0,
  };

  const h3Style: React.CSSProperties = {
    fontFamily: headingFont,
    fontSize: px(config.typography.h3.sizePx),
    fontWeight: config.typography.h3.weight,
    lineHeight: config.typography.h3.lineHeight,
    letterSpacing: `${config.typography.h3.letterSpacingEm}em`,
    color: pal.ink,
    margin: 0,
  };

  const h4Style: React.CSSProperties = {
    fontFamily: headingFont,
    fontSize: px(config.typography.h4.sizePx),
    fontWeight: config.typography.h4.weight,
    lineHeight: config.typography.h4.lineHeight,
    color: pal.ink,
    margin: 0,
  };

  const h5Style: React.CSSProperties = {
    fontFamily: headingFont,
    fontSize: px(config.typography.h5.sizePx),
    fontWeight: config.typography.h5.weight,
    lineHeight: config.typography.h5.lineHeight,
    color: pal.ink,
    margin: 0,
  };

  const pStyle: React.CSSProperties = {
    fontFamily: primaryFont,
    fontSize: px(config.typography.p.sizePx),
    fontWeight: config.typography.p.weight,
    lineHeight: config.typography.p.lineHeight,
    letterSpacing: `${config.typography.p.letterSpacingEm}em`,
    color: pal.inkMuted,
    margin: 0,
  };

  // Unused imports check note: badgeBgCss and iconColorCss exported for reference
  void badgeBgCss;
  void iconColorCss;

  const homeTiles = [
    { slot: "ride", label: "Ride" },
    { slot: "buy", label: "Buy" },
    { slot: "eat", label: "Eat" },
    { slot: "learn", label: "Learn" },
    { slot: "work", label: "Work" },
    { slot: "spaces", label: "Spaces" },
  ];

  const billerCards = [
    { slot: "power", title: "UEDCL Light", sub: "Utilities" },
    { slot: "water", title: "NWSC", sub: "Utilities" },
    { slot: "phone", title: "MTN Uganda", sub: "Airtime & Data" },
    { slot: "phone", title: "Airtel Uganda", sub: "Airtime & Data" },
    { slot: "tv", title: "DStv", sub: "Pay TV" },
    { slot: "tv", title: "GOtv", sub: "Pay TV" },
  ];

  return (
    <div className="space-y-3">
      {/* Preview toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="filter-bar !p-1" role="tablist" aria-label="Preview screen">
          {(
            [
              { id: "home", label: "Home" },
              { id: "billers", label: "Billers" },
              { id: "kit", label: "Elements" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={screen === t.id}
              onClick={() => setScreen(t.id)}
              className="px-3 py-1.5 text-xs font-semibold"
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setDark((d) => !d)}
          className="rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-1.5 text-xs font-semibold text-ink"
        >
          {dark ? "Dark preview" : "Light preview"}
        </button>
      </div>

      {/* Phone frame */}
      <div
        className="mx-auto w-full max-w-[360px] overflow-hidden rounded-[34px] border-[6px] border-[#181818] shadow-2xl"
        style={{ background: "#0A0A0A" }}
      >
        {/* Top app bar */}
        <div
          className="flex items-center justify-between px-4 py-3 text-white"
          style={{ background: "#1A1A1A", fontFamily: primaryFont }}
        >
          <div className="flex items-center gap-2.5">
            <UiIcon slot="menu" size={20} color="#FFFFFF" overrideConfig={config} />
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-xs font-black text-black">
              P
            </div>
            <div className="leading-tight">
              <div className="text-[15px] font-extrabold tracking-tight">
                {scopeLabel ? `Peebee · ${scopeLabel}` : "Peebee"}
              </div>
              <div className="flex items-center gap-1 text-[11px] text-white/75">
                <UiIcon slot="location" size={11} color={pal.gold} overrideConfig={config} />
                <span>Kitaasa, Entebbe City</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <UiIcon slot="bell" size={18} color="#FFFFFF" overrideConfig={config} />
            <UiIcon slot="chat" size={18} color="#FFFFFF" overrideConfig={config} />
          </div>
        </div>

        {/* Screen body */}
        <div
          className="min-h-[500px] space-y-5 px-4 pb-20 pt-5"
          style={{
            background: pal.pageBg,
            color: pal.ink,
            fontFamily: primaryFont,
            borderTopLeftRadius: config.surfaces.drawerRadiusPx,
            borderTopRightRadius: config.surfaces.drawerRadiusPx,
          }}
        >
          {screen === "home" && (
            <>
              <div className="flex items-center justify-between">
                <h2 style={h2Style}>Explore Peebee</h2>
                <span style={{ color: pal.inkMuted, fontSize: 18, fontWeight: 700 }}>•••</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {homeTiles.map((tile) => (
                  <div
                    key={tile.slot}
                    style={{
                      ...cardStyle,
                      minHeight: 74,
                      padding: 10,
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <span style={badgeStyle}>
                      <UiIcon
                        slot={tile.slot}
                        size={config.icons.sizes.tile}
                        color={resolvedIconColor}
                        overrideConfig={config}
                      />
                    </span>
                    <span
                      style={{
                        fontFamily: headingFont,
                        fontSize: px(config.typography.labels.tileLabel.sizePx),
                        fontWeight: config.typography.labels.tileLabel.weight,
                        letterSpacing: `${config.typography.labels.tileLabel.letterSpacingEm}em`,
                        color: pal.ink,
                      }}
                    >
                      {tile.label}
                    </span>
                  </div>
                ))}
              </div>

              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between">
                  <h2 style={h2Style}>Your lists</h2>
                  <span style={{ fontSize: px(config.typography.labels.listMeta.sizePx), fontWeight: 650, color: pal.ink }}>
                    View all
                  </span>
                </div>
                <div
                  style={{
                    ...cardStyle,
                    borderRadius: config.lists.radiusPx,
                    overflow: "hidden",
                  }}
                >
                  {[1, 2].map((n, idx) => (
                    <div
                      key={n}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: config.lists.gapPx,
                        minHeight: config.lists.rowMinHeightPx,
                        padding: `${config.lists.rowPaddingY}px ${config.lists.rowPaddingX}px`,
                        borderTop: idx > 0 && config.lists.dividerEnabled ? `1px solid ${dividerColor}` : "none",
                      }}
                    >
                      <span style={badgeStyle}>
                        <UiIcon slot="buy" size={config.icons.sizes.list} color={resolvedIconColor} overrideConfig={config} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div
                          style={{
                            fontSize: px(config.typography.labels.listTitle.sizePx),
                            fontWeight: config.typography.labels.listTitle.weight,
                            color: pal.ink,
                          }}
                        >
                          New shopping list
                        </div>
                        <div
                          style={{
                            fontSize: px(config.typography.labels.listMeta.sizePx),
                            fontWeight: config.typography.labels.listMeta.weight,
                            color: pal.inkMuted,
                          }}
                        >
                          3 items
                        </div>
                      </div>
                      {config.lists.showChevrons && (
                        <UiIcon slot="chevronRight" size={18} color={pal.inkMuted} overrideConfig={config} />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {screen === "billers" && (
            <>
              <h2 style={h2Style}>Billers</h2>
              <div className="grid grid-cols-2 gap-3">
                {billerCards.map((b) => (
                  <div
                    key={b.title}
                    style={{
                      ...cardStyle,
                      padding: Math.max(12, Math.min(24, config.surfaces.cardPaddingPx - 4)),
                      display: "flex",
                      flexDirection: "column",
                      gap: 10,
                    }}
                  >
                    <span style={badgeStyle}>
                      <UiIcon
                        slot={b.slot}
                        size={config.icons.sizes.tile}
                        color={resolvedIconColor}
                        overrideConfig={config}
                      />
                    </span>
                    <div>
                      <div
                        style={{
                          fontSize: px(config.typography.labels.listTitle.sizePx),
                          fontWeight: config.typography.labels.listTitle.weight,
                          color: pal.ink,
                        }}
                      >
                        {b.title}
                      </div>
                      <div
                        style={{
                          fontSize: px(config.typography.labels.listMeta.sizePx),
                          fontWeight: config.typography.labels.listMeta.weight,
                          color: pal.inkMuted,
                        }}
                      >
                        {b.sub}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {screen === "kit" && (
            <div className="space-y-4">
              <div style={cardStyle} className="space-y-2 p-4">
                <h1 style={h1Style}>H1 Page Title</h1>
                <h2 style={h2Style}>H2 Section Heading</h2>
                <h3 style={h3Style}>H3 Card Heading</h3>
                <h4 style={h4Style}>H4 List Title</h4>
                <h5 style={h5Style}>H5 Sub-heading</h5>
                <p style={pStyle}>
                  Paragraph body text uses your primary native font with clear line height for fast reading.
                </p>
              </div>

              {/* Tabs */}
              <div
                style={{
                  background: dark ? pal.mutedBg : config.tabs.trackBg,
                  borderRadius: config.tabs.radiusPx,
                  padding: config.tabs.paddingPx,
                  display: "grid",
                  gridTemplateColumns: "repeat(3, 1fr)",
                  gap: 4,
                }}
              >
                {["All", "Active", "Done"].map((t, i) => (
                  <div
                    key={t}
                    className="py-1.5 text-center"
                    style={{
                      borderRadius: config.tabs.itemRadiusPx,
                      background: i === 0 ? (dark ? pal.cardBg : config.tabs.activeBg) : "transparent",
                      color: i === 0 ? (dark ? pal.ink : config.tabs.activeText) : (dark ? pal.inkMuted : config.tabs.inactiveText),
                      fontSize: px(config.typography.labels.tab.sizePx),
                      fontWeight: config.typography.labels.tab.weight,
                      boxShadow: i === 0 && config.tabs.activeShadow ? "0 1px 4px rgba(10,10,10,0.12)" : "none",
                    }}
                  >
                    {t}
                  </div>
                ))}
              </div>

              {/* Buttons */}
              <div className="space-y-2.5">
                <button
                  type="button"
                  className="w-full"
                  style={{
                    minHeight: config.buttons.minHeightPx,
                    borderRadius: config.buttons.radiusPx,
                    paddingInline: config.buttons.paddingX,
                    background: config.buttons.primaryBg,
                    color: config.buttons.primaryText,
                    fontSize: px(config.typography.labels.button.sizePx),
                    fontWeight: config.typography.labels.button.weight,
                    boxShadow: buttonShadowCss(config.buttons.shadowMode),
                  }}
                >
                  Primary Action
                </button>
                <button
                  type="button"
                  className="w-full"
                  style={{
                    minHeight: config.buttons.minHeightPx,
                    borderRadius: config.buttons.radiusPx,
                    paddingInline: config.buttons.paddingX,
                    background: dark ? pal.cardBg : config.buttons.secondaryBg,
                    color: dark ? pal.ink : config.buttons.secondaryText,
                    border: `${config.buttons.borderWidthPx}px solid ${borderColor}`,
                    fontSize: px(config.typography.labels.button.sizePx),
                    fontWeight: config.typography.labels.button.weight,
                  }}
                >
                  Secondary Action
                </button>
              </div>

              {/* Chips & Input Label */}
              <div className="flex flex-wrap gap-2">
                {["Verified", "Pending", "Active"].map((c, idx) => (
                  <span
                    key={c}
                    className="rounded-full px-3 py-1"
                    style={{
                      fontSize: px(config.typography.labels.chip.sizePx),
                      fontWeight: config.typography.labels.chip.weight,
                      letterSpacing: `${config.typography.labels.chip.letterSpacingEm}em`,
                      background: idx === 0 ? `${pal.green}22` : idx === 1 ? `${pal.gold}28` : pal.mutedBg,
                      color: idx === 0 ? pal.green : pal.ink,
                    }}
                  >
                    {c}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Bottom navigation pill */}
        <div
          className="relative -mt-16 mx-3 mb-3 flex items-center justify-between overflow-hidden rounded-full px-2 py-2 shadow-lg"
          style={{ background: "#0A0A0A" }}
        >
          <div className="flex items-center gap-1 px-2 text-white">
            <div className="flex flex-col items-center gap-0.5">
              <UiIcon slot="stream" size={config.icons.sizes.nav - 4} color="#FFFFFF" overrideConfig={config} />
              <span className="text-[10px] font-semibold">Stream</span>
            </div>
          </div>
          <div
            className="flex flex-1 items-center justify-around rounded-full py-1.5"
            style={{ background: pal.gold, color: "#0A0A0A" }}
          >
            {(screen === "billers"
              ? [
                  { slot: "bills", label: "Bills" },
                  { slot: "give", label: "Give" },
                  { slot: "accounts", label: "Accounts" },
                  { slot: "transactions", label: "Transactions" },
                ]
              : [
                  { slot: "ride", label: "Ride" },
                  { slot: "buy", label: "Buy" },
                  { slot: "eat", label: "Eat" },
                  { slot: "clarion", label: "Clarion" },
                ]
            ).map((item) => (
              <div key={item.label} className="flex flex-col items-center gap-0.5 px-1.5">
                <UiIcon slot={item.slot} size={config.icons.sizes.nav - 4} color="#0A0A0A" overrideConfig={config} />
                <span className="text-[10px] font-bold">{item.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <p className="text-center text-xs text-ink-500">
        Live preview reflects your unsaved changes. Default values match Peebee&apos;s Home screen.
      </p>
    </div>
  );
}
