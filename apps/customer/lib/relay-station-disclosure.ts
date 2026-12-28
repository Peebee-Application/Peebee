/** Display-only disclosure. The eventual rider price is a new quote, never a committed fee. */
export function relayStationDisclosure(collectTotal: number | null | undefined, doorTotal: number | null | undefined) {
  const valid = (value: number | null | undefined): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  const amount = valid(collectTotal) ? `UGX ${collectTotal.toLocaleString("en-UG")} to the station now.` : "Station price to be confirmed.";
  const difference = valid(collectTotal) && valid(doorTotal) && doorTotal > collectTotal ? doorTotal - collectTotal : null;
  const rider = difference !== null
    ? `Optional rider later: currently estimated at UGX ${difference.toLocaleString("en-UG")} extra. A fresh quote is needed before booking.`
    : "Optional rider later: price to be confirmed with a fresh quote before booking.";
  return { amount, rider };
}
