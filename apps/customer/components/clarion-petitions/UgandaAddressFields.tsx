"use client";

import {
  ALL_UGANDA_AREA_DISTRICTS,
  findUgandaDistrict,
  type StructuredUgandaAddress,
} from "@peebee/shared";

interface Props {
  value: StructuredUgandaAddress;
  onChange: (next: StructuredUgandaAddress) => void;
  disabled?: boolean;
  idPrefix?: string;
}

/**
 * Structured Ugandan local address selector.
 * Supports residents with no numbered street address via District, Municipality/Division,
 * Ward/Parish, Village/Cell, and Recognizable Landmark. Never collects GPS or National ID.
 */
export function UgandaAddressFields({ value, onChange, disabled, idPrefix = "ug-addr" }: Props) {
  const district = findUgandaDistrict(value.districtCode || value.districtName);
  const municipalities = district?.municipalities ?? [];
  const selectedMun = municipalities.find(
    (m) => m.code === value.municipalityCode || m.name === value.municipalityName,
  );
  const wards = selectedMun?.wards ?? [];

  return (
    <div className="cp-pet-field-grid cp-pet-field-grid--2">
      <label className="cp-pet-label" htmlFor={`${idPrefix}-district`}>
        District *
        <select
          id={`${idPrefix}-district`}
          disabled={disabled}
          value={value.districtCode}
          onChange={(e) => {
            const d = findUgandaDistrict(e.target.value);
            onChange({
              ...value,
              districtCode: d?.code ?? e.target.value,
              districtName: d?.name ?? "",
              municipalityCode: "",
              municipalityName: "",
              ward: "",
            });
          }}
        >
          <option value="">Select district</option>
          {ALL_UGANDA_AREA_DISTRICTS.map((d) => (
            <option key={d.code} value={d.code}>
              {d.name}
            </option>
          ))}
        </select>
      </label>

      <label className="cp-pet-label" htmlFor={`${idPrefix}-municipality`}>
        Municipality / Division / Sub-county
        {municipalities.length > 0 ? (
          <select
            id={`${idPrefix}-municipality`}
            disabled={disabled}
            value={value.municipalityCode ?? ""}
            onChange={(e) => {
              const m = municipalities.find((item) => item.code === e.target.value);
              onChange({
                ...value,
                municipalityCode: m?.code ?? "",
                municipalityName: m?.name ?? "",
                ward: "",
              });
            }}
          >
            <option value="">Select municipality or division</option>
            {municipalities.map((m) => (
              <option key={m.code} value={m.code}>
                {m.name}
              </option>
            ))}
          </select>
        ) : (
          <input
            id={`${idPrefix}-municipality`}
            type="text"
            disabled={disabled}
            placeholder="e.g. Entebbe Division B"
            value={value.municipalityName ?? ""}
            onChange={(e) =>
              onChange({
                ...value,
                municipalityCode: null,
                municipalityName: e.target.value,
              })
            }
          />
        )}
      </label>

      <label className="cp-pet-label" htmlFor={`${idPrefix}-ward`}>
        Ward / Parish
        {wards.length > 0 ? (
          <select
            id={`${idPrefix}-ward`}
            disabled={disabled}
            value={value.ward ?? ""}
            onChange={(e) => onChange({ ...value, ward: e.target.value })}
          >
            <option value="">Select ward / parish</option>
            {wards.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        ) : (
          <input
            id={`${idPrefix}-ward`}
            type="text"
            disabled={disabled}
            placeholder="e.g. Nakiwogo"
            value={value.ward ?? ""}
            onChange={(e) => onChange({ ...value, ward: e.target.value })}
          />
        )}
      </label>

      <label className="cp-pet-label" htmlFor={`${idPrefix}-village`}>
        Village / Cell / Zone
        <input
          id={`${idPrefix}-village`}
          type="text"
          disabled={disabled}
          placeholder="e.g. Nakiwogo Central Cell"
          value={value.village ?? ""}
          onChange={(e) => onChange({ ...value, village: e.target.value })}
        />
      </label>

      <label className="cp-pet-label" htmlFor={`${idPrefix}-landmark`}>
        Recognizable landmark (if no street number)
        <input
          id={`${idPrefix}-landmark`}
          type="text"
          disabled={disabled}
          placeholder="e.g. Opposite Nakiwogo market borehole"
          value={value.landmark ?? ""}
          onChange={(e) => onChange({ ...value, landmark: e.target.value })}
        />
        <small>No numbered street address or GPS coordinates required.</small>
      </label>

      <label className="cp-pet-label" htmlFor={`${idPrefix}-street`}>
        Street / Plot (optional)
        <input
          id={`${idPrefix}-street`}
          type="text"
          disabled={disabled}
          placeholder="Optional — leave blank if none"
          value={value.streetAddress ?? ""}
          onChange={(e) => onChange({ ...value, streetAddress: e.target.value })}
        />
      </label>
    </div>
  );
}
