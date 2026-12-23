"use client";

import { isPracticeMode } from "@peebee/shared";
import { useEffect, useState } from "react";
import { isCustomerUiPractice } from "../lib/practice/mode";

/** Never attach sample photographs to a live vehicle or driver. */
export function usePracticeVehiclePhotos() {
  const [active, setActive] = useState(false);
  useEffect(() => {
    setActive(isCustomerUiPractice() || isPracticeMode());
  }, []);
  return active;
}

export const practiceVehiclePhotoUrl = (name: string) => `/vehicles/practice/${name}.webp`;

export function PracticeVehiclePhoto({ name, alt, className = "" }: { name: string; alt: string; className?: string }) {
  const active = usePracticeVehiclePhotos();
  if (!active) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={practiceVehiclePhotoUrl(name)} alt={alt} className={`block rounded-xl bg-[rgb(var(--surface-muted))] object-contain ${className}`} loading="lazy" />;
}

export function PracticeVehiclePhotoCredits() {
  const active = usePracticeVehiclePhotos();
  if (!active) return null;
  return <p className="text-[11px] text-ink-500">Example vehicle photos · <a href="/vehicles/practice/credits.html" target="_blank" rel="noreferrer" className="underline">Photo credits</a></p>;
}
