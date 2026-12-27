"use client";

import { useEffect, useRef, useState } from "react";
import { usableSchoolPrivateViewer, type SchoolPrivateViewerGrant } from "./school-private-viewer.js";

export type SchoolPrivateViewerResponse = {
  ok: boolean;
  mode: string;
  media: SchoolPrivateViewerGrant | null;
};

export function SchoolPrivateViewer({ request, blocked }: {
  request: () => Promise<SchoolPrivateViewerResponse>;
  blocked: () => boolean;
}) {
  const [grant, setGrant] = useState<SchoolPrivateViewerGrant | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const requestVersion = useRef(0);
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  useEffect(() => () => { requestVersion.current++; }, []);

  useEffect(() => {
    if (!grant) return;
    const expires = Date.parse(grant.expiresAt);
    const timer = window.setTimeout(() => {
      requestVersion.current++;
      setPending(false);
      setGrant(null);
      setNotice("Your private viewer access expired. Reconnect to request current authorization.");
    }, Math.max(0, expires - Date.now()));
    return () => window.clearTimeout(timer);
  }, [grant]);

  function stopVideo() {
    requestVersion.current++;
    setGrant(null);
    setPending(false);
    setNotice("Low-data mode: private questions and polls remain available without video.");
  }

  async function connect() {
    if (blockedRef.current() || pending) return;
    const version = ++requestVersion.current;
    setGrant(null);
    setPending(true);
    setNotice("");
    try {
      const next = await request();
      if (version !== requestVersion.current || blockedRef.current()) return;
      if (next.ok && usableSchoolPrivateViewer(next.media)) setGrant(next.media);
      else setNotice("Private video is not available. Continue with questions and polls, or retry.");
    } catch {
      // Do not render upstream errors that might contain a signed media URL.
      if (version === requestVersion.current) setNotice("Private video could not connect. Continue in low-data mode or retry.");
    } finally {
      if (version === requestVersion.current) setPending(false);
    }
  }

  const current = !blocked() && usableSchoolPrivateViewer(grant);
  return <section className="border-t pt-3 space-y-3">
    <h3 className="font-semibold">Private live video</h3>
    {current && <iframe title="Authorized school classroom video" src={grant.playerUrl}
      className="w-full aspect-video rounded-xl border bg-black" sandbox="allow-scripts allow-same-origin allow-presentation"
      allow="fullscreen; encrypted-media" referrerPolicy="origin" allowFullScreen
    />}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={pending || blocked()} className="rounded-xl bg-gold text-black p-3" onClick={() => void connect()}>
        {pending ? "Checking access…" : current ? "Reconnect video" : "Load private video"}
      </button>
      {(current || pending) && <button type="button" className="rounded-xl border p-3" onClick={stopVideo}>Use low-data mode</button>}
    </div>
    <p className="text-sm">Questions and polls use less data and do not require video. Video access is private and expires automatically.</p>
  </section>;
}
