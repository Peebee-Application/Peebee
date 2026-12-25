"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Compass,
  GitCompare,
  Layers,
  List,
  Map as MapIcon,
  MapPin as MapPinIcon,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { ExplorerMapData, MapPin, TemplateEvidenceEvent } from "./types.js";

export interface ExplorerMapProps {
  data: ExplorerMapData;
  blockId?: string;
  attemptId?: string;
  onEvidence?: (event: TemplateEvidenceEvent) => void;
}

export const ExplorerMap: React.FC<ExplorerMapProps> = ({
  data,
  blockId = "block-map-06",
  attemptId = "local-attempt",
  onEvidence,
}) => {
  const [activeLayer, setActiveLayer] = useState<string>("all");
  const [selectedPinId, setSelectedPinId] = useState<string>(data.pins[0]?.id ?? "");
  const [comparePinId, setComparePinId] = useState<string | null>(null);
  const [discoveredIds, setDiscoveredIds] = useState<string[]>(() =>
    data.pins[0] ? [data.pins[0].id] : [],
  );
  const [viewMode, setViewMode] = useState<"map" | "list">("map");
  const [zoom, setZoom] = useState<number>(1);
  const [observation, setObservation] = useState("");
  const [markedStudied, setMarkedStudied] = useState(false);

  const visiblePins = useMemo(
    () =>
      activeLayer === "all"
        ? data.pins
        : data.pins.filter((p) => p.layerId === activeLayer),
    [activeLayer, data.pins],
  );

  const selectedPin: MapPin | undefined =
    data.pins.find((p) => p.id === selectedPinId) ?? visiblePins[0] ?? data.pins[0];
  const comparePin: MapPin | undefined = comparePinId
    ? data.pins.find((p) => p.id === comparePinId)
    : undefined;

  const emitEvidence = useCallback(
    (stage: TemplateEvidenceEvent["stage"], payload?: Record<string, unknown>) => {
      onEvidence?.({
        eventId: `${blockId}-${stage}-${Date.now()}`,
        attemptId,
        blockId,
        templateId: "explorer_map",
        templateVersion: "1.0.0",
        stage,
        timestamp: new Date().toISOString(),
        privacyScope: "learner_private",
        progressAnchor: selectedPin?.id,
        payload,
      });
    },
    [attemptId, blockId, onEvidence, selectedPin?.id],
  );

  useEffect(() => {
    emitEvidence("visited", { totalPins: data.pins.length });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blockId]);

  const handleSelectPin = (pin: MapPin) => {
    setSelectedPinId(pin.id);
    setDiscoveredIds((prev) => (prev.includes(pin.id) ? prev : [...prev, pin.id]));
    emitEvidence("interacted", { action: "select_pin", pinId: pin.id, layerId: pin.layerId });
  };

  const handleToggleCompare = (pinId: string) => {
    setComparePinId((prev) => (prev === pinId ? null : pinId));
    emitEvidence("interacted", { action: "compare_pin", pinId });
  };

  const handleMarkStudied = () => {
    setMarkedStudied(true);
    emitEvidence("studied", {
      discoveredPinIds: discoveredIds,
      hasObservation: Boolean(observation.trim()),
    });
  };

  const layerLabel = (layerId: string) =>
    data.layers.find((l) => l.id === layerId)?.label ?? layerId;

  return (
    <section
      aria-label={data.title}
      className="pb-tpl-shell w-full text-[rgb(var(--color-ink,10_10_10))]"
    >
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
              06 · Explorer Map
            </span>
            <span className="text-xs font-semibold text-[rgb(var(--color-ink-500,92_102_112))]">
              {discoveredIds.length}/{data.pins.length} locations discovered
            </span>
          </div>
          <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">{data.title}</h2>
          {data.subtitle && (
            <p className="max-w-2xl text-sm leading-relaxed text-[rgb(var(--color-ink-500,92_102_112))]">
              {data.subtitle}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={handleMarkStudied}
          aria-pressed={markedStudied}
          className={`inline-flex min-h-[42px] items-center gap-2 rounded-full border px-4 py-2 text-xs font-extrabold transition ${
            markedStudied
              ? "border-[#1B7A4E] bg-[#1B7A4E]/15 text-[#1B7A4E]"
              : "border-[var(--border-faint,rgba(10,10,10,0.1))] bg-[rgb(var(--surface-card,255_255_255))] hover:border-[#C9A227]"
          }`}
        >
          <CheckCircle2 className="h-4 w-4" aria-hidden />
          <span>{markedStudied ? "Exploration Logged" : "Mark Explored"}</span>
        </button>
      </div>

      {/* Layer controls + Map/List view switch (shared .filter-bar standard) */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="filter-bar" role="tablist" aria-label="Map layers">
          <button
            type="button"
            role="tab"
            aria-selected={activeLayer === "all"}
            onClick={() => setActiveLayer("all")}
          >
            <Layers className="h-4 w-4" aria-hidden />
            <span>All ({data.pins.length})</span>
          </button>
          {data.layers.map((layer) => {
            const count = data.pins.filter((p) => p.layerId === layer.id).length;
            return (
              <button
                key={layer.id}
                type="button"
                role="tab"
                aria-selected={activeLayer === layer.id}
                onClick={() => setActiveLayer(layer.id)}
              >
                {layer.label} ({count})
              </button>
            );
          })}
        </div>

        <div className="filter-bar" role="tablist" aria-label="View mode">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "map"}
            onClick={() => setViewMode("map")}
          >
            <MapIcon className="h-4 w-4" aria-hidden />
            <span>Map</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "list"}
            onClick={() => setViewMode("list")}
          >
            <List className="h-4 w-4" aria-hidden />
            <span>Accessible List</span>
          </button>
        </div>
      </div>

      {/* Adaptive 3-breakpoint composition:
          - Phone: Map (or List) stacked above detail card
          - Tablet (md): 2-column Map + Inspector
          - Desktop (lg): 3-column [Locations List | Wide Map | Inspector & Compare] */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-start">
        {/* Desktop Left Rail: Location directory */}
        <aside
          aria-label="Locations list"
          className="hidden rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-3.5 shadow-[var(--shadow-card)] lg:col-span-3 lg:block"
        >
          <h3 className="mb-2.5 px-1 text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]">
            Locations ({visiblePins.length})
          </h3>
          <ul className="space-y-1.5">
            {visiblePins.map((pin) => {
              const active = selectedPin?.id === pin.id;
              const discovered = discoveredIds.includes(pin.id);
              return (
                <li key={pin.id}>
                  <button
                    type="button"
                    onClick={() => handleSelectPin(pin)}
                    aria-current={active ? "location" : undefined}
                    className={`w-full rounded-2xl border px-3 py-2.5 text-left transition ${
                      active
                        ? "border-[#C9A227] bg-[#C9A227]/12"
                        : "border-transparent hover:bg-[rgb(var(--surface-muted,242_242_242))]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-bold">
                      <span className="truncate">{pin.label}</span>
                      {discovered && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#1B7A4E]" />}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[rgb(var(--color-ink-500,92_102_112))]">
                      {pin.region}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* Center: Interactive Map Surface or Accessible List */}
        <div className="md:col-span-7 lg:col-span-5">
          {viewMode === "map" ? (
            <div className="overflow-hidden rounded-[24px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] shadow-[var(--shadow-card)]">
              <div className="flex items-center justify-between border-b border-[var(--border-faint,rgba(10,10,10,0.08))] px-4 py-2.5">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <Compass className="h-4 w-4 text-[#C9A227]" aria-hidden />
                  <span>{data.regionLabel}</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
                    disabled={zoom <= 1}
                    aria-label="Zoom out map"
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-faint,rgba(10,10,10,0.1))] disabled:opacity-35"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <span className="min-w-[42px] text-center font-mono-tabular text-[11px] font-bold">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.25).toFixed(2))))}
                    disabled={zoom >= 1.5}
                    aria-label="Zoom in map"
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-faint,rgba(10,10,10,0.1))] disabled:opacity-35"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                  {zoom > 1 && (
                    <button
                      type="button"
                      onClick={() => setZoom(1)}
                      aria-label="Reset zoom"
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-faint,rgba(10,10,10,0.1))]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="relative aspect-[4/3] w-full overflow-auto bg-[#EDE6D6] dark:bg-[#191815]">
                <div
                  className="relative h-full w-full origin-center transition-transform duration-200"
                  style={{ transform: `scale(${zoom})` }}
                >
                  {data.mapImageUrl ? (
                    <img
                      src={data.mapImageUrl}
                      alt={data.mapImageAlt || data.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    /* Calibrated illustrative schematic map */
                    <svg
                      viewBox="0 0 400 300"
                      className="h-full w-full"
                      role="img"
                      aria-label={`${data.regionLabel} schematic map`}
                    >
                      {/* Coordinate grid */}
                      {[50, 100, 150, 200, 250, 300, 350].map((x) => (
                        <line
                          key={`gx-${x}`}
                          x1={x}
                          y1={0}
                          x2={x}
                          y2={300}
                          stroke="currentColor"
                          strokeOpacity="0.08"
                          strokeWidth="1"
                        />
                      ))}
                      {[50, 100, 150, 200, 250].map((y) => (
                        <line
                          key={`gy-${y}`}
                          x1={0}
                          y1={y}
                          x2={400}
                          y2={y}
                          stroke="currentColor"
                          strokeOpacity="0.08"
                          strokeWidth="1"
                        />
                      ))}
                      {/* Stylized plateau & basin contours */}
                      <path
                        d="M95,48 L225,38 L315,72 L345,155 L292,235 L165,260 L72,248 L60,175 L82,110 Z"
                        fill="#C9A227"
                        fillOpacity="0.14"
                        stroke="#C9A227"
                        strokeOpacity="0.5"
                        strokeWidth="2"
                      />
                      {/* Lake Victoria basin */}
                      <ellipse
                        cx="248"
                        cy="236"
                        rx="58"
                        ry="30"
                        fill="#1B7A4E"
                        fillOpacity="0.22"
                        stroke="#1B7A4E"
                        strokeOpacity="0.55"
                        strokeWidth="1.5"
                      />
                      {/* Victoria & Albert Nile river path */}
                      <path
                        d="M270,204 C255,165 215,150 175,138 C145,128 140,108 134,88 C130,72 135,52 142,35"
                        fill="none"
                        stroke="#1B7A4E"
                        strokeWidth="2.5"
                        strokeDasharray="5 4"
                        strokeOpacity="0.7"
                      />
                      {/* Compass rose */}
                      <g transform="translate(362, 34)" opacity="0.7">
                        <circle cx="0" cy="0" r="14" fill="none" stroke="currentColor" strokeWidth="1" />
                        <text x="0" y="-17" textAnchor="middle" fontSize="9" fontWeight="700" fill="currentColor">
                          N
                        </text>
                        <path d="M0,-9 L3,3 L0,0 L-3,3 Z" fill="#C9A227" />
                      </g>
                    </svg>
                  )}

                  {/* Interactive Pins */}
                  {visiblePins.map((pin) => {
                    const isSelected = selectedPin?.id === pin.id;
                    const isCompare = comparePin?.id === pin.id;
                    const isDiscovered = discoveredIds.includes(pin.id);
                    return (
                      <button
                        key={pin.id}
                        type="button"
                        onClick={() => handleSelectPin(pin)}
                        style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
                        aria-label={`${pin.label} (${pin.region})`}
                        aria-pressed={isSelected}
                        className={`group absolute -translate-x-1/2 -translate-y-1/2 rounded-full transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#C9A227] ${
                          isSelected ? "z-20 scale-110" : "z-10 hover:scale-105"
                        }`}
                      >
                        <span
                          className={`flex h-9 w-9 items-center justify-center rounded-full border-2 shadow-md ${
                            isSelected
                              ? "border-[#0A0A0A] bg-[#C9A227] text-[#0A0A0A]"
                              : isCompare
                                ? "border-[#1B7A4E] bg-[#1B7A4E] text-white"
                                : isDiscovered
                                  ? "border-[#1B7A4E] bg-[rgb(var(--surface-card,255_255_255))] text-[#1B7A4E]"
                                  : "border-[#0A0A0A]/40 bg-[rgb(var(--surface-card,255_255_255))] text-[rgb(var(--color-ink,10_10_10))]"
                          }`}
                        >
                          <MapPinIcon className="h-4 w-4" aria-hidden />
                        </span>
                        <span className="mt-1 block whitespace-nowrap rounded-full bg-black/80 px-2 py-0.5 text-[10px] font-bold text-[#F7F3EE]">
                          {pin.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {data.mapAttribution && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-faint,rgba(10,10,10,0.08))] px-4 py-2 text-[11px] text-[rgb(var(--color-ink-500,92_102_112))]">
                  <span>{data.mapAttribution}</span>
                  {data.isIllustrativeMap && (
                    <span className="rounded-full bg-[rgb(var(--surface-muted,242_242_242))] px-2 py-0.5 font-bold">
                      Illustrative schematic
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Full accessible non-spatial list alternative */
            <div className="space-y-2.5">
              {visiblePins.map((pin) => {
                const active = selectedPin?.id === pin.id;
                return (
                  <button
                    key={pin.id}
                    type="button"
                    onClick={() => handleSelectPin(pin)}
                    aria-pressed={active}
                    className={`w-full rounded-[20px] border p-4 text-left transition ${
                      active
                        ? "border-[#C9A227] bg-[#C9A227]/12"
                        : "border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-extrabold">{pin.label}</span>
                      <span className="rounded-full bg-[rgb(var(--surface-muted,242_242_242))] px-2.5 py-0.5 text-[11px] font-bold">
                        {layerLabel(pin.layerId)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[rgb(var(--color-ink-500,92_102_112))]">
                      {pin.region} {pin.coordinatesLabel ? `· ${pin.coordinatesLabel}` : ""}
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed">{pin.summary}</p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right / Bottom: Pin Inspector, Compare & Observation */}
        <div className="space-y-3.5 md:col-span-5 lg:col-span-4">
          {selectedPin && (
            <div className="rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 shadow-[var(--shadow-card)] space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="inline-flex rounded-full bg-[#C9A227]/15 px-2.5 py-0.5 text-[11px] font-extrabold text-[#9A7815] dark:text-[#E0B93D]">
                    {layerLabel(selectedPin.layerId)}
                  </span>
                  <h3 className="mt-1.5 text-lg font-extrabold">{selectedPin.label}</h3>
                  <p className="text-xs font-semibold text-[rgb(var(--color-ink-500,92_102_112))]">
                    {selectedPin.region}
                    {selectedPin.coordinatesLabel ? ` · ${selectedPin.coordinatesLabel}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleCompare(selectedPin.id)}
                  aria-pressed={comparePin?.id === selectedPin.id}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                    comparePin?.id === selectedPin.id
                      ? "border-[#1B7A4E] bg-[#1B7A4E]/15 text-[#1B7A4E]"
                      : "border-[var(--border-faint,rgba(10,10,10,0.12))] hover:border-[#C9A227]"
                  }`}
                >
                  <GitCompare className="h-3.5 w-3.5" aria-hidden />
                  <span>{comparePin?.id === selectedPin.id ? "Pinned" : "Compare"}</span>
                </button>
              </div>

              {selectedPin.elevationOrMetric && (
                <div className="rounded-2xl bg-[rgb(var(--surface-muted,242_242_242))] px-3.5 py-2 font-mono-tabular text-xs font-bold">
                  {selectedPin.elevationOrMetric}
                </div>
              )}

              <p className="text-sm leading-relaxed">{selectedPin.summary}</p>

              <ul className="space-y-1.5 text-xs leading-relaxed text-[rgb(var(--color-ink-500,92_102_112))]">
                {selectedPin.facts.map((fact, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#C9A227]" aria-hidden />
                    <span>{fact}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Side-by-Side Comparison Card when a second pin is pinned */}
          {comparePin && selectedPin && comparePin.id !== selectedPin.id && (
            <div className="rounded-[22px] border border-[#1B7A4E]/35 bg-[rgb(var(--surface-card,255_255_255))] p-4 shadow-[var(--shadow-card)] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#1B7A4E]">
                  Comparing Two Locations
                </span>
                <button
                  type="button"
                  onClick={() => setComparePinId(null)}
                  className="text-xs font-bold underline"
                >
                  Clear
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-2xl bg-[rgb(var(--surface-muted,242_242_242))] p-3 space-y-1">
                  <div className="font-extrabold">{selectedPin.label}</div>
                  <div className="opacity-75">{selectedPin.region}</div>
                  <div className="font-mono-tabular font-bold">{selectedPin.elevationOrMetric ?? "—"}</div>
                </div>
                <div className="rounded-2xl bg-[rgb(var(--surface-muted,242_242_242))] p-3 space-y-1">
                  <div className="font-extrabold">{comparePin.label}</div>
                  <div className="opacity-75">{comparePin.region}</div>
                  <div className="font-mono-tabular font-bold">{comparePin.elevationOrMetric ?? "—"}</div>
                </div>
              </div>
            </div>
          )}

          {/* Private Learner Observation */}
          <div className="rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 shadow-[var(--shadow-card)] space-y-2">
            <label
              htmlFor={`${blockId}-obs`}
              className="block text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]"
            >
              Field Observation (Private)
            </label>
            <div className="field-box rounded-2xl border border-[var(--border-faint,rgba(10,10,10,0.12))] p-3">
              <textarea
                id={`${blockId}-obs`}
                rows={2}
                value={observation}
                onChange={(e) => setObservation(e.target.value)}
                placeholder="Note a geographic pattern between two landmarks..."
                className="w-full resize-none text-xs leading-relaxed outline-none"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
