"use client";

import { useState } from "react";
import { Download, Mail } from "lucide-react";
import { petitionResultLines, petitionResultsMailto, type PublicPetitionView } from "@peebee/shared";
import { getStoredToken } from "../../lib/api";

export function PetitionResults({ petition }: { petition: PublicPetitionView }) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!petition.viewerCanManage) return null;
  const draft = petition.status === "draft";
  const mailto = petitionResultsMailto(petition, email);
  async function download() {
    setBusy(true);
    setError("");
    try {
      const token = getStoredToken();
      if (!token) throw new Error();
      const base = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";
      const response = await fetch(base + "/v1/clarion/petitions/" + encodeURIComponent(petition.id) + "/results.pdf", {
        headers: { Authorization: "Bearer " + token }, cache: "no-store", redirect: "error",
      });
      if (!response.ok || !response.headers.get("Content-Type")?.startsWith("application/pdf")) throw new Error();
      const href = URL.createObjectURL(await response.blob());
      const a = document.createElement("a");
      a.href = href;
      a.download = draft ? "clarion-draft-preview.pdf" : "clarion-results.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 60000);
    } catch {
      setError("Could not download the PDF. Check your connection and organizer access, then try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="cp-pet-card space-y-3" aria-label="Petition results">
      <h3 className="text-base font-extrabold text-ink">{draft ? "Results preview" : "Petition results"}</h3>
      <p className="text-sm text-ink-500">Only totals and the petition title are shared. Peebee never submits your petition to an authority.</p>
      <details>
        <summary className="cursor-pointer font-semibold">Review results</summary>
        <div className="space-y-1 break-words py-2 text-sm">
          {petitionResultLines(petition).map((line, index) => <p key={index}>{line}</p>)}
        </div>
      </details>
      <button type="button" className="cp-pet-btn cp-pet-btn--muted" disabled={busy} onClick={() => void download()}>
        <Download size={16} aria-hidden />{busy ? "Preparing PDF…" : draft ? "Download draft preview PDF" : "Download printable results PDF"}
      </button>
      {error && <p role="alert">{error}</p>}
      {petition.environment === "practice" ? <p>Practice results stay here. No email is sent.</p>
        : draft ? <p>Email sharing becomes available after publication.</p> : (
          <form className="space-y-2" onSubmit={event => {
            event.preventDefault();
            if (mailto) window.location.href = mailto;
          }}>
            <label className="cp-pet-label" htmlFor="results-recipient">Recipient email
              <input id="results-recipient" type="email" required autoComplete="off" maxLength={254}
                placeholder="name@example.org" value={email} onChange={e => setEmail(e.target.value)} />
            </label>
            {email && !mailto && <p role="alert">Enter one valid email address.</p>}
            <p className="text-xs text-ink-500">Review and send from your email app. Attach the downloaded PDF there if needed. Peebee does not store the address.</p>
            <button type="submit" disabled={!mailto} className="cp-pet-btn cp-pet-btn--gold">
              <Mail size={16} aria-hidden />Open email draft
            </button>
          </form>
        )}
    </section>
  );
}
