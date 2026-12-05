"use client";

import type { TvDevice } from "@peebee/shared";
import { CheckCircle2, QrCode, Trash2, Tv } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState, type FormEvent } from "react";
import { homeFont } from "../../../components/home/home-font";
import { TvQrScanner } from "../../../components/learn/TvQrScanner";
import { api, errorMessage } from "../../../lib/api";

const TV_URL = (process.env.NEXT_PUBLIC_TV_URL ?? "https://tv.peebee.online").replace(/^https?:\/\//, "").replace(/\/$/, "");
const clean = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

function LinkTv() {
  const asked = useSearchParams().get("code");
  const initialCode = clean(asked ?? "");
  const [mode, setMode] = useState<"qr" | "code">(() => (initialCode.length === 6 ? "code" : "qr"));
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linked, setLinked] = useState<string | null>(null);
  const [devices, setDevices] = useState<TvDevice[] | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setDevices((await api.tvDevices()).devices);
    } catch {
      setDevices([]);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => clearInterval(timer);
  }, [load]);

  const pairCode = useCallback(
    async (rawCode: string) => {
      const normalized = clean(rawCode);
      if (normalized.length !== 6 || busy) return;
      setBusy(true);
      setError(null);
      setLinked(null);
      try {
        const res = await api.tvPair(normalized, name.trim(), "learn");
        setLinked(res.device.name);
        setCode("");
        setName("");
        await load();
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [busy, name, load],
  );

  async function link(e: FormEvent) {
    e.preventDefault();
    await pairCode(code);
  }

  async function remove(id: string) {
    setError(null);
    try {
      await api.tvRemove(id);
      setRemoving(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className={`ln-page ${homeFont.className}`}>
      <header>
        <h1 className="page-title">Watch on your TV</h1>
      </header>

      <section aria-labelledby="link-h" className="ln-card">
        <div role="tablist" aria-label="TV pairing method" className="ln-seg-track is-equal">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "qr"}
            onClick={() => setMode("qr")}
            className={`ln-seg-tab ${mode === "qr" ? "is-on" : ""}`}
          >
            <QrCode size={16} aria-hidden /> Scan QR
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "code"}
            onClick={() => setMode("code")}
            className={`ln-seg-tab ${mode === "code" ? "is-on" : ""}`}
          >
            Enter code
          </button>
        </div>

        {mode === "qr" ? (
          <div className="flex flex-col gap-3.5">
            <TvQrScanner
              tvUrl={TV_URL}
              onCode={(scanned) => {
                setCode(scanned);
                setMode("code");
                void pairCode(scanned);
              }}
            />
            <div className="field-box ln-field !min-h-[48px]">
              <input
                value={name}
                onChange={(e) => setName(e.target.value.slice(0, 60))}
                aria-label="Name for this TV (optional)"
                placeholder="Name this TV (optional, e.g. Living room)"
              />
            </div>
            <div className="ln-step-row">
              <span className="ln-step-num">1</span>
              <span>
                Open <b>{TV_URL}</b> on your TV and scan the QR code, or switch to <b>Enter code</b>.
              </span>
            </div>
          </div>
        ) : (
          <form onSubmit={link} className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-2">
              <div className="ln-step-row">
                <span className="ln-step-num">1</span>
                <span>
                  On your TV browser, open <b>{TV_URL}</b>.
                </span>
              </div>
              <div className="ln-step-row">
                <span className="ln-step-num">2</span>
                <span>Enter the 6-character code shown on screen, then tap Link TV.</span>
              </div>
              <div className="ln-step-row">
                <span className="ln-step-num">3</span>
                <span>Your courses appear on the TV within seconds.</span>
              </div>
            </div>

            <div className="field-box ln-field">
              <input
                inputMode="text"
                autoCapitalize="characters"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                maxLength={6}
                value={code}
                onChange={(e) => setCode(clean(e.target.value))}
                aria-label="Code shown on the TV"
                placeholder="ABC123"
                className="text-center font-mono !text-2xl font-extrabold tracking-[0.32em]"
              />
            </div>

            <div className="field-box ln-field !min-h-[48px]">
              <input
                value={name}
                onChange={(e) => setName(e.target.value.slice(0, 60))}
                aria-label="Name for this TV (optional)"
                placeholder="Name this TV (optional, e.g. Living room)"
              />
            </div>

            <button type="submit" disabled={busy || code.length !== 6} className="ph-primary disabled:opacity-50">
              {busy ? "Linking…" : "Link TV"}
            </button>

            <p className="text-xs text-ink-500">
              Only link a TV showing this code. The TV can open your courses and lessons, and can never spend your money.
            </p>
          </form>
        )}

        {error && (
          <p role="alert" className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-ink">
            {error}
          </p>
        )}
        {linked && (
          <p role="status" className="ln-alert-row !border-[rgb(var(--color-green)/0.45)] text-sm font-semibold text-green">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden /> {linked} is linked. Look at your TV — your courses are ready.
          </p>
        )}
      </section>

      <section aria-labelledby="tvs-h" className="ln-section">
        <h2 id="tvs-h" className="ln-section-title">
          Your TVs
        </h2>
        {devices === null ? (
          <div className="ph-skeleton h-20" />
        ) : devices.length === 0 ? (
          <div className="ln-card text-sm text-ink-500">No TV is linked yet.</div>
        ) : (
          <ul className="ph-list-rows">
            {devices.map((d) => (
              <li key={d.id} className="flex min-h-[76px] items-center gap-3 px-4 py-3">
                <span className="ph-icon-chip" aria-hidden>
                  <Tv size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <strong className="block truncate text-base font-bold text-ink">{d.name}</strong>
                  <small className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-500">
                    <span className={`inline-block h-2 w-2 rounded-full ${d.online ? "bg-green" : "bg-[rgb(var(--surface-muted))]"}`} aria-hidden />
                    {d.online ? "On now" : "Off or not connected"}
                  </small>
                </div>
                {removing === d.id ? (
                  <span className="flex shrink-0 items-center gap-2 text-xs">
                    <button type="button" onClick={() => void remove(d.id)} className="ln-pill-gold !py-1.5">
                      Unlink
                    </button>
                    <button type="button" onClick={() => setRemoving(null)} className="ln-pill-muted !py-1.5">
                      Keep
                    </button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setRemoving(d.id)} aria-label={`Unlink ${d.name}`} className="shrink-0 rounded-full p-2.5 text-ink-500 hover:text-ink">
                    <Trash2 size={18} aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function WatchOnTvPage() {
  return (
    <Suspense fallback={null}>
      <LinkTv />
    </Suspense>
  );
}
