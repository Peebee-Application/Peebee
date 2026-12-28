import type { StayQuote, StaySelection } from "@peebee/shared";

const eatDateTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Kampala",
  year: "numeric",
  month: "short",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function stayQuoteWindow(
  quote: Pick<StayQuote, "startsAt" | "endsAt">,
  selection: Pick<StaySelection, "mode" | "guests">,
) {
  const validDate = (value: number) => Number.isFinite(new Date(value).getTime());
  if (!validDate(quote.startsAt) || !validDate(quote.endsAt) || quote.endsAt <= quote.startsAt) return null;
  if (!Number.isInteger(selection.guests) || selection.guests < 1) return null;
  return {
    start: eatDateTime.format(quote.startsAt),
    end: eatDateTime.format(quote.endsAt),
    mode: selection.mode === "hourly" ? "Hourly stay" : "Overnight stay",
    guests: selection.guests === 1 ? "1 guest" : `${selection.guests} guests`,
  };
}
