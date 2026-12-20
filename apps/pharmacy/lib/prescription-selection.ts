/** Only select a case from the current authorised store. No implicit fallback. */
export function prescriptionInbox<T extends { id: string; pharmacyId: string }>(
  rows: readonly T[], pharmacyId: string, caseId: string | null,
) {
  const cases = rows.filter((row) => row.pharmacyId === pharmacyId);
  return { cases, active: caseId === null ? null : cases.find((row) => row.id === caseId) ?? null };
}
