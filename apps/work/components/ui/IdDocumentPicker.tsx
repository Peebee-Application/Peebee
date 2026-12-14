"use client";

import { WORK_ID_TYPES, type WorkProviderIdType } from "@peebee/shared";
import { Check } from "lucide-react";

/** Document type list (shared by onboarding and Settings → Verification). */
export function IdDocumentPicker({ idType, onChange }: { idType: WorkProviderIdType; onChange: (id: WorkProviderIdType) => void }) {
  return (
    <div className="wk-stack">
      <span className="pv-label">Document type</span>
      <div className="wk-list">
        {WORK_ID_TYPES.map((t) => {
          const on = idType === t.id;
          return (
            <button key={t.id} type="button" aria-pressed={on} onClick={() => onChange(t.id)} className="pv-row wk-opt">
              <span>{t.label}</span>
              
            </button>
          );
        })}
      </div>
    </div>
  );
}
