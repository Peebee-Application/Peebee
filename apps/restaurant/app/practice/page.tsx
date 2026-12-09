"use client";
import { providerPath } from "@peebee/shared/provider-path";


import { launchPractice } from "@peebee/shared";
import { useEffect } from "react";

export default function PracticeEntryPage() {
  useEffect(() => { void launchPractice("restaurant").then((path) => window.location.replace(providerPath(path))); }, []);
  return <p className="p-5 text-sm text-ink-500">Opening the Food app with safe practice data…</p>;
}
