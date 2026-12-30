"use client";

import { useState } from "react";
import { ArrowLeft, CheckCircle2, RotateCcw } from "lucide-react";
import type { ProviderType } from "@peebee/shared/provider-workspaces";
import { SERVICE_META } from "../components/services";

type Task = [tab: string, title: string, detail: string, action: string, complete: string];
const examples: Record<ProviderType, Task[]> = {
  pharmacy: [
    [
      "Rx",
      "Prescription #104",
      "One request is waiting for review. Check the sample order and mark it for collection.",
      "Mark ready",
      "Ready for collection",
    ],
    [
      "Medicines",
      "Sample stock · 12 packs",
      "Receive a delivery of 3 packs and check the updated stock count.",
      "Receive 3 packs",
      "15 packs in stock",
    ],
    [
      "Licence",
      "Community Pharmacy",
      "Sample premises licence · DEMO-001",
      "Check review status",
      "Approved in practice only",
    ],
  ],
  merchant: [
    ["Orders", "Order #218", "2 cotton shirts · Pickup at Kampala Central", "Pack order", "Ready for pickup"],
    ["Products", "Cotton shirt", "8 available · Add 2 to inventory.", "Receive stock", "10 available"],
  ],
  food: [
    ["Orders", "Lunch order #32", "Two vegetable wraps for collection.", "Start preparing", "In the kitchen"],
    ["Menu", "Mango juice", "Listed on today’s menu.", "Mark sold out", "Unavailable until restocked"],
  ],
  rider: [
    ["Jobs", "Delivery offer", "Nakasero to Kololo · Small parcel", "Accept job", "Assigned to you"],
    [
      "Pickup",
      "Parcel #42",
      "Collection desk · Match the sample reference before pickup.",
      "Confirm pickup",
      "Ready for delivery",
    ],
  ],
  car: [
    ["Trips", "Ride request", "Acacia Mall to Bugolobi · 1 passenger", "Accept ride", "Head to pickup"],
    [
      "Vehicles",
      "Sample saloon",
      "Vehicle available for today’s shift.",
      "Select vehicle",
      "Selected for driving",
    ],
  ],
  work: [
    ["Jobs", "Home cleaning", "Ntinda · Two hours requested", "Accept booking", "Booking confirmed"],
    ["Schedule", "Tomorrow · 10 am", "Open appointment slot", "Block time", "Time blocked"],
  ],
  learn: [
    ["Classes", "Introduction to design", "Draft class · 3 lessons", "Publish class", "Class published"],
    ["Students", "Enrolment request", "One learner is waiting to join.", "Admit learner", "1 learner enrolled"],
  ],
  gas: [
    ["Pump", "Fuel order #81", "Pump 2 · Sample collection code 4021", "Confirm collection", "Order completed"],
    ["Shifts", "Evening shift", "Two sample sales to reconcile.", "Close shift", "Shift closed"],
  ],
  studio: [
    [
      "Posts",
      "Behind the scenes",
      "A draft for your sample channel.",
      "Publish post",
      "Published to practice channel",
    ],
    [
      "Live",
      "Studio rehearsal",
      "Preview a broadcast without using the camera.",
      "Start rehearsal",
      "Rehearsal in progress",
    ],
  ],
  care: [
    [
      "Bookings",
      "Appointment #PB-CARE-104",
      "Mengo Medical Clinic · 10:30 EAT · Patient awaiting confirmation.",
      "Confirm slot",
      "Confirmed — discreet reference sent",
    ],
    [
      "Queue",
      "Ticket A04",
      "Checked in at reception · Estimated wait 12 min.",
      "Call patient",
      "Called to consulting room 2",
    ],
    [
      "Licence",
      "UMDPC-UG-4821",
      "Verified clinician & separately verified consulting room.",
      "Check credential status",
      "Verified in practice only",
    ],
  ],
};

// No API, live account, device permissions or persistent storage in this workspace.
export function PracticeWorkspace({ service, exit }: { service: ProviderType; exit: () => void }) {
  const [tab, setTab] = useState(0);
  const [done, setDone] = useState<string[]>([]);
  const tasks = examples[service];
  const task = tasks[tab];
  const meta = SERVICE_META[service];
  const Icon = meta.icon;
  return (
    <section className="pv-card pv-form-card" aria-label="Practice workspace">
      <div className="pv-detail-head">
        <span className="pv-well pv-well--lg">
          <Icon size={24} />
        </span>
        <div>
          <p className="pv-label">Practice only</p>
          <h2 className="pv-h2">{meta.label}</h2>
        </div>
      </div>
      <p className="pv-note">Sample data only. Nothing is sent, paid or saved when you leave.</p>
      <div className="pv-demo-tabs" aria-label="Practice sections">
        {[...tasks.map((t) => t[0]), "Wallet"].map((label, i) => (
          <button
            key={label}
            className={"pv-button" + (i === tab ? " pv-button--primary" : "")}
            aria-pressed={i === tab}
            onClick={() => setTab(i)}
          >
            {label}
          </button>
        ))}
      </div>
      {task ? (
        <>
          <h3 className="pv-h2">{task[1]}</h3>
          {done.includes(task[0]) ? (
            <p role="status" className="pv-info pv-info--success">
              <CheckCircle2 />
              {task[4]}
            </p>
          ) : (
            <>
              <p>{task[2]}</p>
              <button
                type="button"
                className="pv-button pv-button--ink"
                onClick={() => setDone([...done, task[0]])}
              >
                {task[3]}
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <h3 className="pv-h2">Sample wallet</h3>
          <div className="pv-rows">
            <div className="pv-row">
              <span className="pv-row-text">Income</span>
              <strong style={{ color: "rgb(var(--color-green))" }}>+UGX 45,000</strong>
            </div>
            <div className="pv-row">
              <span className="pv-row-text">Payout</span>
              <strong style={{ color: "rgb(var(--color-danger))" }}>−UGX 20,000</strong>
            </div>
          </div>
        </>
      )}
      <div className="pv-footer-actions">
        <button className="pv-button" onClick={exit}>
          <ArrowLeft size={16} />
          Exit practice
        </button>
        <button
          className="pv-button"
          onClick={() => {
            setDone([]);
            setTab(0);
          }}
        >
          <RotateCcw size={16} />
          Reset
        </button>
      </div>
    </section>
  );
}
