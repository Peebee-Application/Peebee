"use client";

import { DatePicker } from "@peebee/shared/date-time-picker";
import { DEFAULT_MODULE_NOTICE, MODULES, syncedFlag, getModule, MODULE_CLUSTERS, MODULE_NOTICE_MESSAGE_MAX, MODULE_NOTICE_REASONS, MODULE_OFFLINE_DISPLAYS, type ModuleOfflineDisplay, childrenOf, cleanModuleNotice, resolveModuleAvailability, WEBSITE_SECTIONS, type ModuleDef, type ModuleFlags, type ModuleNotice, type ModuleNotices, type ModuleWorld } from "@peebee/shared";
import { Building2, Car, ChevronDown, Flame, GraduationCap, Megaphone, Package, Pill, Shirt, ShoppingBag, Stethoscope, UserCheck, UtensilsCrossed, Wrench } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { SettingsPageShell, SettingsSaveBar } from "../../../components/SettingsPageShell";
import { SegmentedControl } from "../../../components/ui/AdminKit";
import { Select } from "../../../components/ui/Select";
import { Switch } from "../../../components/ui/Switch";
import { api, errorMessage } from "../../../lib/api";

const CLUSTER_ICONS: Record<string, LucideIcon> = {
  ride: Car,
  deliver: Package,
  buy: ShoppingBag,
  eat: UtensilsCrossed,
  gas: Flame,
  pharmacy: Pill,
  laundry: Shirt,
  work: Wrench,
  hire: UserCheck,
  talent: UserCheck,
  learn: GraduationCap,
  clarion: Megaphone,
  spaces: Building2,
  care: Stethoscope,
};

export default function ServicesPage() {
  const [saved, setSaved] = useState<ModuleFlags | null>(null);
  const [flags, setFlags] = useState<ModuleFlags | null>(null);
  const [savedNotices, setSavedNotices] = useState<ModuleNotices>({});
  const [notices, setNotices] = useState<ModuleNotices>({});
  const [world, setWorld] = useState<ModuleWorld>("live");
  const [savedSync, setSavedSync] = useState(false);
  const [sync, setSync] = useState(false);
  const [savedDisplay, setSavedDisplay] = useState<ModuleOfflineDisplay>("hide");
  const [display, setDisplay] = useState<ModuleOfflineDisplay>("hide");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    api.adminGetModules()
      .then(({ modules }) => { setSavedSync(!!modules.sync); setSync(!!modules.sync); setSavedDisplay(modules.display ?? "hide"); setDisplay(modules.display ?? "hide"); setSaved(modules.flags); setFlags(structuredClone(modules.flags)); setSavedNotices(modules.notices ?? {}); setNotices(structuredClone(modules.notices ?? {})); })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  const available = useMemo(() => (flags ? resolveModuleAvailability(flags, sync) : null), [flags, sync]);
  const changes = useMemo(() => {
    const out: { live: Record<string, boolean>; practice: Record<string, boolean>; notices: Record<string, ModuleNotice | null>; sync?: boolean; display?: ModuleOfflineDisplay } = { live: {}, practice: {}, notices: {} };
    if (sync !== savedSync) out.sync = sync;
    if (display !== savedDisplay) out.display = display;
    if (!flags || !saved) return out;
    for (const def of MODULES) for (const w of ["live", "practice"] as const) if (flags[def.key]![w] !== saved[def.key]![w]) out[w][def.key] = flags[def.key]![w];
    for (const key of new Set([...Object.keys(notices), ...Object.keys(savedNotices)])) {
      if (JSON.stringify(notices[key] ?? null) !== JSON.stringify(savedNotices[key] ?? null)) out.notices[key] = notices[key] ?? null;
    }
    return out;
  }, [flags, saved, notices, savedNotices, sync, savedSync, display, savedDisplay]);
  const dirty = (changes.sync === undefined ? 0 : 1) + (changes.display === undefined ? 0 : 1) + Object.keys(changes.live).length + Object.keys(changes.practice).length + Object.keys(changes.notices).length;

  function setNotice(key: string, notice: ModuleNotice | null) {
    setDone(false);
    setNotices((n) => { const next = { ...n }; if (notice) next[key] = notice; else delete next[key]; return next; });
  }

  function toggle(key: string, w: ModuleWorld, on: boolean) {
    setDone(false);
    const both = sync && getModule(key)?.practice.coverage !== "none";
    setFlags((f) => (f ? { ...f, [key]: both ? { live: on, practice: on } : { ...f[key]!, [w]: on } } : f));
  }

  function setKeepSame(on: boolean) {
    setDone(false);
    setSync(on);
    if (on) setFlags((f) => (f ? Object.fromEntries(MODULES.map((m) => [m.key, syncedFlag(m, f[m.key]!, true)])) : f));
  }

  function discard() {
    if (!saved) return;
    setSync(savedSync);
    setDisplay(savedDisplay);
    setFlags(structuredClone(saved));
    setNotices(structuredClone(savedNotices));
    setDone(false);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!dirty) return;
    setBusy(true); setError(null); setDone(false);
    try {
      const { modules } = await api.adminUpdateModules(changes);
      setSavedSync(!!modules.sync); setSync(!!modules.sync); setSavedDisplay(modules.display ?? "hide"); setDisplay(modules.display ?? "hide"); setSaved(modules.flags); setFlags(structuredClone(modules.flags)); setSavedNotices(modules.notices ?? {}); setNotices(structuredClone(modules.notices ?? {})); setDone(true);
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  const shown: ModuleWorld = sync ? "live" : world;

  return (
    <SettingsPageShell
      eyebrow="System & Infrastructure"
      title="Services"
      loading={loading}
      actions={
        !sync ? (
          <SegmentedControl
            label="World"
            value={world}
            onChange={setWorld}
            options={[
              { id: "live", label: "Live" },
              { id: "practice", label: "Practice" },
            ]}
          />
        ) : undefined
      }
    >
      {flags && available && (
        <form onSubmit={onSubmit} className="space-y-5 pb-20 md:pb-0">
          {/* Top 2 Control Cards matching services-switch.png */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <label className="admin-card px-5 py-4">
              <Switch
                aria-label="Keep Live and Practice the same"
                checked={sync}
                onChange={(e) => setKeepSame(e.target.checked)}
              />
              <span className="text-sm font-bold text-ink">Keep Live and Practice the same</span>
            </label>

            <div className="admin-card flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
              <span className="text-sm font-bold text-ink">When a module is off</span>
              <SegmentedControl
                label="When a module is off"
                value={display}
                onChange={(d) => {
                  setDisplay(d);
                  setDone(false);
                }}
                options={MODULE_OFFLINE_DISPLAYS.map((d) => ({ id: d.id, label: d.label }))}
              />
            </div>
          </div>

          {!sync && world === "practice" && (
            <p className="text-xs text-ink-500">
              Practice world data is managed on{" "}
              <Link href="/practice" className="font-bold text-ink underline">
                Practice world
              </Link>
              .
            </p>
          )}

          {/* 3-Column Module Toggle Cards Grid matching services-switch.png & tablet mockup */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 md:grid-cols-3">
            {MODULE_CLUSTERS.map((cluster) => (
              <ClusterCard
                key={cluster.id}
                cluster={cluster}
                world={shown}
                flags={flags}
                available={available}
                onToggle={toggle}
                notices={notices}
                onNotice={setNotice}
              />
            ))}
          </div>

          <SettingsSaveBar
            busy={busy}
            error={error}
            saved={done}
            changeCount={dirty}
            onDiscard={dirty > 0 ? discard : undefined}
          />
        </form>
      )}
      {!flags && error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
    </SettingsPageShell>
  );
}

type Available = ReturnType<typeof resolveModuleAvailability>;
type Toggle = (key: string, world: ModuleWorld, on: boolean) => void;
type NoticeProps = { notices: ModuleNotices; onNotice: (key: string, notice: ModuleNotice | null) => void };

function ClusterCard({ cluster, world, flags, available, onToggle, notices, onNotice }: {
  cluster: (typeof MODULE_CLUSTERS)[number]; world: ModuleWorld; flags: ModuleFlags; available: Available; onToggle: Toggle;
} & NoticeProps) {
  const [open, setOpen] = useState(false);
  const root = MODULES.find((m) => m.key === cluster.id);
  const inside = MODULES.filter((m) => m.cluster === cluster.id && m.key !== cluster.id);
  const topLevel = inside.filter((m) => !m.parent || m.parent === cluster.id);
  const on = inside.filter((m) => available[m.key]![world]).length;
  const rootOn = root ? flags[root.key]![world] : true;
  const liveOnly = root?.practice.coverage === "none";
  const Icon = CLUSTER_ICONS[cluster.id] ?? Package;

  return (
    <section className="admin-card flex flex-col justify-between p-4">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => inside.length > 0 && setOpen((o) => !o)}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <span className="pb-icon-chip h-10 w-10 shrink-0">
            <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold text-ink">{cluster.label}</p>
            <p className="truncate text-xs text-ink-500">
              {world === "practice" && liveOnly
                ? "Live only"
                : !rootOn
                  ? `0 of ${Math.max(1, inside.length)} on`
                  : inside.length > 0
                    ? `${on} of ${inside.length} on`
                    : "1 of 1 on"}
            </p>
          </div>
          {inside.length > 0 && (
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-ink-500 transition-transform ${open ? "rotate-180" : ""}`}
              aria-hidden
            />
          )}
        </button>

        {root && !(world === "practice" && liveOnly) ? (
          <Switch
            aria-label={`${cluster.label} in ${world}`}
            checked={rootOn}
            onChange={(e) => onToggle(root.key, world, e.target.checked)}
          />
        ) : null}
      </div>

      {root && !rootOn && !(world === "practice" && liveOnly) && (
        <div className="mt-3 border-t border-[var(--border-faint)] pt-3">
          <NoticeEditor def={root} notice={notices[root.key]} onChange={(n) => onNotice(root.key, n)} />
        </div>
      )}
      {open && rootOn && !(world === "practice" && liveOnly) && root && topLevel.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-[var(--border-faint)] pt-2">
          {topLevel.map((c) => (
            <ModuleRow
              key={c.key}
              def={c}
              depth={0}
              world={world}
              flags={flags}
              available={available}
              onToggle={onToggle}
              notices={notices}
              onNotice={onNotice}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function ModuleRow({ def, depth, world, flags, available, onToggle, notices, onNotice }: {
  def: ModuleDef; depth: number; world: ModuleWorld; flags: ModuleFlags;
  available: Available;
  onToggle: Toggle;
} & NoticeProps) {
  const own = flags[def.key]![world];
  const practiceOnly = world === "live" && flags[def.key]!.practice && !flags[def.key]!.live;
  return (
    <li>
      <div className="flex items-start gap-3 rounded-xl px-2 py-2" style={{ marginLeft: depth * 20 }}>
        <Switch aria-label={`${def.label} in ${world}`} checked={own} onChange={(e) => onToggle(def.key, world, e.target.checked)} className="mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-base font-bold text-ink">
            {def.label}{" "}
            <span className="font-normal text-ink-500">— {own ? "on" : "off"}</span>
          </p>
          <p className="text-xs text-ink-500">{def.description}</p>
          {world === "live" && <WebsiteReach moduleKey={def.key} />}
          {practiceOnly && <p className="mt-0.5 text-xs font-semibold text-ink">On in Practice only. Switch it on here to make it live.</p>}
          {!own && childrenOf(def.key).length > 0 && <p className="mt-0.5 text-xs text-ink-500">{countInside(def.key)} inside are offline while this is off.</p>}
          {!own && <NoticeEditor def={def} notice={notices[def.key]} onChange={(n) => onNotice(def.key, n)} />}
        </div>
      </div>
      {own && childrenOf(def.key).length > 0 && (
        <ul className="space-y-1">
          {childrenOf(def.key).map((c) => <ModuleRow key={c.key} def={c} depth={depth + 1} world={world} flags={flags} available={available} onToggle={onToggle} notices={notices} onNotice={onNotice} />)}
        </ul>
      )}
    </li>
  );
}

/** What people see on the screens of a module that is off: why, an optional message, and an optional launch or return date. */
function NoticeEditor({ def, notice, onChange }: { def: ModuleDef; notice: ModuleNotice | undefined; onChange: (notice: ModuleNotice | null) => void }) {
  const current = notice ?? DEFAULT_MODULE_NOTICE;
  const reason = MODULE_NOTICE_REASONS.find((r) => r.id === current.reason)!;
  // An untouched "Not available" with no words is the default, so it is stored as nothing.
  const update = (patch: Partial<ModuleNotice>) => {
    const merged = { ...current, ...patch };
    // Keep the message as typed (a trailing space is how the next word starts); the server trims what it stores.
    const next: ModuleNotice = { reason: merged.reason, ...(merged.message?.trim() ? { message: merged.message } : {}), ...(merged.returnAt && cleanModuleNotice({ reason: merged.reason, returnAt: merged.returnAt })?.returnAt ? { returnAt: merged.returnAt } : {}) };
    onChange(next.reason === "unavailable" && !next.message && !next.returnAt ? null : next);
  };
  return (
    <div className="mt-2 space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
      <p className="text-xs font-bold text-ink">What people see for {def.label}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Select aria-label={`Why ${def.label} is off`} value={current.reason} onValueChange={(v) => update({ reason: v as ModuleNotice["reason"] })}>
          {MODULE_NOTICE_REASONS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
        </Select>
        <DatePicker aria-label={`${reason.dateLabel} date for ${def.label}`} value={(current.returnAt ?? "").slice(0, 10)} onValueChange={(__val) => update({ returnAt: __val })} />
      </div>
      <input type="text" maxLength={MODULE_NOTICE_MESSAGE_MAX} placeholder="Optional message, for example: We are adding more taxis" aria-label={`Message for ${def.label}`} value={current.message ?? ""} onChange={(e) => update({ message: e.target.value })} className="w-full" />
      <p className="text-xs text-ink-500">{reason.hint} Shown on every screen of this module and everything under it.</p>
    </div>
  );
}

/** How many modules sit anywhere under this one. */
function countInside(key: string): number {
  return childrenOf(key).reduce((n, c) => n + 1 + countInside(c.key), 0);
}

/** What the Live switch also reaches on the website, so staff know a switch is not only about the apps. */
function WebsiteReach({ moduleKey }: { moduleKey: string }) {
  const sections = WEBSITE_SECTIONS[moduleKey];
  if (!sections?.length) return null;
  const shown = sections.slice(0, 5).join(", ");
  return (
    <p className="mt-0.5 text-xs text-ink-500" title={sections.join(", ")}>
      Also on the website: {shown}{sections.length > 5 ? ` and ${sections.length - 5} more` : ""}.
    </p>
  );
}
