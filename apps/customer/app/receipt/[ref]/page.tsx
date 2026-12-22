"use client";

import type { PublicReceipt } from "@peebee/shared";
import { BadgeCheck, ShieldAlert } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { PaperReceipt, ReceiptRow } from "../../../components/PaperReceipt";
import { api, errorMessage } from "../../../lib/api";

const ugx = (n: number) => `UGX ${n.toLocaleString("en-UG")}`;

/** What scanning a receipt's QR opens: confirms Peebee issued it, and shows what it was for. Needs no sign-in. */
export default function ReceiptVerifyPage() {
  const { ref } = useParams<{ ref: string }>();
  const reference = decodeURIComponent(ref ?? "");
  const [receipt, setReceipt] = useState<PublicReceipt | null>(null);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let live = true;
    api.verifyReceipt(reference)
      .then((r) => { if (live) setReceipt(r); })
      .catch((err) => { if (live) setError(errorMessage(err)); })
      .finally(() => { if (live) setLoaded(true); });
    return () => { live = false; };
  }, [reference]);

  const issuedLabel = receipt
    ? new Date(receipt.issuedAt.includes("T") ? receipt.issuedAt : `${receipt.issuedAt.replace(" ", "T")}Z`).toLocaleString("en-UG")
    : "";

  return (
    <main className="mx-auto max-w-md space-y-5 px-4 pb-10 pt-6">
      <h1 className="page-title">{receipt ? "Payment receipt" : "Receipt check"}</h1>

      {!loaded ? (
        <p className="text-sm text-ink-500" role="status">Checking this receipt…</p>
      ) : receipt ? (
        <PaperReceipt
          stamp={{ label: "PAID", tone: "paid" }}
          referenceCode={reference.toUpperCase()}
          footerNote={receipt.demo ? "PRACTICE RECEIPT · NOT REAL MONEY" : "ISSUED BY PEEBEE UGANDA · VERIFIED"}
          hero={
            <div className="space-y-2 pb-1 pt-1 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-green/15 text-green">
                <BadgeCheck className="h-6 w-6" aria-hidden />
              </div>
              <p className="font-mono text-3xl font-black tabular-nums tracking-tight text-ink">
                {ugx(receipt.amountUgx)}
              </p>
              <p className="text-xs font-semibold text-ink-500">
                {receipt.title}
                {receipt.demo ? " · practice money, not real" : ""}
              </p>
              <p className="font-mono text-[11px] text-ink-500">{issuedLabel}</p>
            </div>
          }
        >
          <div className="space-y-2.5">
            {receipt.lines.map((line) => (
              <ReceiptRow key={line.label} label={line.label} value={line.value} />
            ))}
          </div>
        </PaperReceipt>
      ) : (
        <PaperReceipt
          eyebrow="Verification failed"
          title="Not a Peebee receipt"
          meta={reference}
          stamp={{ label: "INVALID", tone: "cancelled" }}
          footerNote="UNVERIFIED REFERENCE"
        >
          <div className="space-y-2 text-center" role="alert">
            <ShieldAlert className="mx-auto h-9 w-9 text-danger" aria-hidden />
            <p className="text-sm text-ink-500">{error || "No Peebee receipt has this reference."}</p>
          </div>
        </PaperReceipt>
      )}
    </main>
  );
}
