"use client";

import { useState } from "react";
import { Download, FileText, Mail } from "lucide-react";
import { CcDisclosure } from "../clarion/circles/controls";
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
      setError("Download failed. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="cp-pet-results" aria-label="Petition results">
      <CcDisclosure icon={FileText} title={draft ? "Results preview" : "Results"}>
        <div className="cp-pet-result-lines">{petitionResultLines(petition).map((line, index) => <p key={index}>{line}</p>)}</div>
      </CcDisclosure>
      <button type="button" className="cp-pet-btn cp-pet-btn--muted" disabled={busy} onClick={() => void download()}>
        <Download size={18} aria-hidden />{busy ? "Preparing PDF…" : draft ? "Download draft preview PDF" : "Download results PDF"}
      </button>
      {error && <p className="cp-pet-alert cp-pet-alert--error" role="alert">{error}</p>}
      {petition.environment !== "practice" && !draft && (
        <form className="cc-col g12" onSubmit={event => { event.preventDefault(); if (mailto) window.location.href = mailto; }}>
          <label className="cc-fieldwrap" htmlFor="results-recipient"><span className="cc-label">Send to</span>
            <span className="cc-field"><Mail size={20} aria-hidden /><input className="cc-input-bare" id="results-recipient" type="email" required autoComplete="off" maxLength={254}
              placeholder="name@example.org" value={email} onChange={e => setEmail(e.target.value)} /></span>
          </label>
          {email && !mailto && <p className="cp-pet-alert cp-pet-alert--error" role="alert">Enter one valid email.</p>}
          <button type="submit" disabled={!mailto} className="cp-pet-btn cp-pet-btn--muted"><Mail size={18} aria-hidden />Open email draft</button>
        </form>
      )}
    </section>
  );
}
