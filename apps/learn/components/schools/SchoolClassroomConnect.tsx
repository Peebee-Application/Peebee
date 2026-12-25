"use client";

import { useCallback, useEffect, useState } from "react";
import {
  SCHOOL_CLASSROOM_PATHWAYS,
  isPracticeMode,
  type SchoolClassroomConnectOrder,
  type SchoolClassroomPathway,
} from "@peebee/shared";
import { api, errorMessage } from "../../lib/api";

export function SchoolClassroomConnect({ schoolId }: { schoolId: string }) {
  const [orders, setOrders] = useState<SchoolClassroomConnectOrder[] | null>(null);
  const [env, setEnv] = useState<"live" | "sandbox" | null>(null);
  const [siteRef, setSiteRef] = useState("");
  const [pathway, setPathway] = useState<SchoolClassroomPathway>("targeted_upgrade");
  const [uplinkKbps, setUplinkKbps] = useState(10000);
  const [serviceQuoteUgx, setServiceQuoteUgx] = useState(0);
  const [equipmentBudgetUgx, setEquipmentBudgetUgx] = useState(0);
  const [supportTier, setSupportTier] = useState<"standard" | "priority" | "managed">("standard");
  const [customerFunded, setCustomerFunded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (isPracticeMode()) {
      setOrders(null);
      return;
    }
    try {
      const res = await api.schoolClassroomConnectOrders(schoolId);
      if (res.ready) {
        setOrders(res.orders);
        setEnv(res.environment);
      } else {
        setOrders(null);
      }
    } catch {
      setOrders(null);
    }
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit() {
    if (!customerFunded || busy || !siteRef.trim()) return;
    setBusy(true);
    setNotice("");
    try {
      await api.createSchoolClassroomConnectOrder(schoolId, {
        siteRef: siteRef.trim(),
        pathway,
        customerFundedOnly: true,
        equipmentCompatibility: {
          powerVerified: true,
          internetUplinkKbps: uplinkKbps,
          audioCaptureReady: true,
          cameraMountReady: true,
          lightingChecked: true,
          notes: "Submitted via school operations desk",
        },
        serviceQuoteUgx,
        equipmentBudgetEstimateUgx: equipmentBudgetUgx,
        supportTier,
      });
      setSiteRef("");
      setCustomerFunded(false);
      setNotice("Classroom Connect site assessment and customer-funded service quote submitted for independent review.");
      await load();
    } catch (e) {
      setNotice(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (orders === null) return null;

  return (
    <section className="rounded-2xl border p-4 space-y-3">
      <h2 className="font-bold text-lg">Classroom Connect service operations</h2>
      <p className="text-sm opacity-80">
        Commercial site assessment, installation, training and support — strictly separated from classroom interactions
        and media streaming. Equipment is customer-funded only; Peebee does not automatically purchase or hold inventory.
      </p>
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {orders.map((o) => (
        <article key={o.id} className="rounded-xl border p-3 text-sm space-y-1">
          <p className="font-semibold">
            {o.siteRef} · {o.pathway.replaceAll("_", " ")} · {o.status}
          </p>
          <p className="text-xs opacity-75">
            Service quote: UGX {o.serviceQuoteUgx.toLocaleString("en-UG")} · Customer-funded equipment estimate: UGX{" "}
            {o.equipmentBudgetEstimateUgx.toLocaleString("en-UG")} · Support: {o.supportTier}
          </p>
          {o.commissioningId && <p className="text-xs">Linked commissioning: {o.commissioningId}</p>}
        </article>
      ))}
      <div className="grid gap-3 md:grid-cols-2 border-t pt-3">
        <label className="text-sm font-semibold">
          Site / room reference
          <input
            value={siteRef}
            onChange={(e) => setSiteRef(e.target.value)}
            placeholder={env === "sandbox" ? "DEMO-ROOM-1" : "CAMPUS-ROOM-101"}
            className="mt-1 w-full rounded-xl border px-3 py-2"
          />
        </label>
        <label className="text-sm font-semibold">
          Pathway
          <select value={pathway} onChange={(e) => setPathway(e.target.value as SchoolClassroomPathway)} className="mt-1 w-full rounded-xl border px-3 py-2">
            {SCHOOL_CLASSROOM_PATHWAYS.map((p) => (
              <option key={p} value={p}>{p.replaceAll("_", " ")}</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-semibold">
          Service quote (UGX)
          <input type="number" min={0} value={serviceQuoteUgx} onChange={(e) => setServiceQuoteUgx(Number(e.target.value))} className="mt-1 w-full rounded-xl border px-3 py-2" />
        </label>
        <label className="text-sm font-semibold">
          Customer-funded equipment budget (UGX)
          <input type="number" min={0} value={equipmentBudgetUgx} onChange={(e) => setEquipmentBudgetUgx(Number(e.target.value))} className="mt-1 w-full rounded-xl border px-3 py-2" />
        </label>
        <label className="text-sm font-semibold">
          Verified internet uplink (kbps)
          <input type="number" min={0} value={uplinkKbps} onChange={(e) => setUplinkKbps(Number(e.target.value))} className="mt-1 w-full rounded-xl border px-3 py-2" />
        </label>
        <label className="text-sm font-semibold">
          Support tier
          <select value={supportTier} onChange={(e) => setSupportTier(e.target.value as typeof supportTier)} className="mt-1 w-full rounded-xl border px-3 py-2">
            <option value="standard">Standard</option>
            <option value="priority">Priority</option>
            <option value="managed">Managed</option>
          </select>
        </label>
        <label className="md:col-span-2 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={customerFunded} onChange={(e) => setCustomerFunded(e.target.checked)} />
          I confirm all classroom hardware is customer-funded and requires independent commissioning approval before live media activation.
        </label>
        <div className="md:col-span-2">
          <button
            type="button"
            disabled={busy || !customerFunded || !siteRef.trim()}
            onClick={() => void submit()}
            className="rounded-xl bg-gold px-4 py-2 text-sm font-semibold text-black disabled:opacity-50"
          >
            Submit Classroom Connect request
          </button>
        </div>
      </div>
    </section>
  );
}
