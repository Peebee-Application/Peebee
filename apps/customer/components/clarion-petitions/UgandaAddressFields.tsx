"use client";

import {
  ALL_UGANDA_AREA_DISTRICTS,
  findUgandaDistrict,
  type StructuredUgandaAddress,
} from "@peebee/shared";
import { Building2, Landmark, MapPin, Map as MapIcon } from "lucide-react";
import { CcSelect, CcTextField } from "../clarion/circles/controls";

interface Props {
  value: StructuredUgandaAddress;
  onChange: (next: StructuredUgandaAddress) => void;
  disabled?: boolean;
  idPrefix?: string;
}

/**
 * Structured Ugandan local address: district, sub-county, parish and village as
 * bottom-sheet lists, then an optional landmark and plot. Never collects GPS or National ID.
 */
export function UgandaAddressFields({ value, onChange, disabled }: Props) {
  const district = findUgandaDistrict(value.districtCode || value.districtName);
  const municipalities = district?.municipalities ?? [];
  const selectedMun = municipalities.find((m) => m.code === value.municipalityCode || m.name === value.municipalityName);
  const wards = selectedMun?.wards ?? [];

  return (
    <div className="cc-col g12 cp-pet-address">
      <CcSelect label="District" sheetTitle="District" icon={MapIcon} disabled={disabled} placeholder="Choose" value={value.districtCode}
        options={ALL_UGANDA_AREA_DISTRICTS.map((d) => ({ value: d.code, label: d.name, icon: MapPin }))}
        onChange={(code) => {
          const d = findUgandaDistrict(code);
          onChange({ ...value, districtCode: d?.code ?? code, districtName: d?.name ?? "", municipalityCode: "", municipalityName: "", ward: "" });
        }} />
      {municipalities.length > 0
        ? <CcSelect label="Sub-county" sheetTitle="Sub-county" icon={Building2} disabled={disabled} placeholder="Choose" value={value.municipalityCode ?? ""}
            options={municipalities.map((m) => ({ value: m.code, label: m.name, icon: MapPin }))}
            onChange={(code) => { const m = municipalities.find((item) => item.code === code); onChange({ ...value, municipalityCode: m?.code ?? "", municipalityName: m?.name ?? "", ward: "" }); }} />
        : <CcTextField label="Sub-county" disabled={disabled} placeholder="Entebbe Division B" value={value.municipalityName ?? ""} onChange={(v) => onChange({ ...value, municipalityCode: null, municipalityName: v })} />}
      {wards.length > 0
        ? <CcSelect label="Parish / Ward" sheetTitle="Parish / Ward" icon={Landmark} disabled={disabled} placeholder="Choose" value={value.ward ?? ""}
            options={wards.map((w) => ({ value: w, label: w, icon: MapPin }))} onChange={(w) => onChange({ ...value, ward: w })} />
        : <CcTextField label="Parish / Ward" disabled={disabled} placeholder="Nakiwogo" value={value.ward ?? ""} onChange={(v) => onChange({ ...value, ward: v })} />}
      <CcTextField label="Village / Zone" disabled={disabled} placeholder="Nakiwogo Central Cell" value={value.village ?? ""} onChange={(v) => onChange({ ...value, village: v })} />
      <CcTextField label="Landmark" disabled={disabled} placeholder="Opposite the market borehole" value={value.landmark ?? ""} onChange={(v) => onChange({ ...value, landmark: v })} />
      <CcTextField label="Street / Plot (optional)" disabled={disabled} value={value.streetAddress ?? ""} onChange={(v) => onChange({ ...value, streetAddress: v })} />
    </div>
  );
}
