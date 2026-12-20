"use client";
import { useState } from "react";
import { api } from "../lib/api";
export function StorageNodes() {
  const [nodes, set] =
    useState<{ zone: string; title: string; remaining: number; unit: string; kind: string }[]>();
  return (
    <details className="pv-card">
      <summary>Stage goods near buyers</summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const zone = String(new FormData(e.currentTarget).get("zone"));
          try {
            set(await api.spaces("/nodes?zone=" + encodeURIComponent(zone)));
          } catch {
            set([]);
          }
        }}
      >
        <input required name="zone" className="w-full rounded-xl p-3" placeholder="Buyer neighbourhood" />
        <button className="pv-button">Find verified storage</button>
      </form>
      {nodes?.length === 0 && <p>No available nodes here.</p>}
      {nodes?.map((node, i) => (
        <p key={i}>
          {node.title} · {node.zone} · {node.kind.replaceAll("_", " ")} · {node.remaining}{" "}
          {node.unit.replaceAll("_", " ")} available now
        </p>
      ))}
    </details>
  );
}
