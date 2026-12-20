const kampalaCalendar = new Intl.DateTimeFormat("en", {
  timeZone: "Africa/Kampala", year: "numeric", month: "2-digit", day: "2-digit",
});

/** A calendar day round trips exactly; JavaScript otherwise rolls 31 February into March. */
export function validTalentDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const time = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(time.getTime()) && time.toISOString().slice(0, 10) === day;
}

export function kampalaTalentDay(date: Date): string {
  const fields = Object.fromEntries(kampalaCalendar.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}

export function talentDayTime(day: string, end = false): Date | null {
  return validTalentDay(day) ? new Date(`${day}T${end ? "23:59:59" : "00:00:00"}+03:00`) : null;
}

export function shiftTalentDay(day: string, amount: number): string | null {
  if (!validTalentDay(day) || !Number.isInteger(amount)) return null;
  const time = new Date(`${day}T00:00:00Z`);
  time.setUTCDate(time.getUTCDate() + amount);
  return time.toISOString().slice(0, 10);
}

export function formatTalentDate(value: string): string {
  const instant = validTalentDay(value) ? talentDayTime(value) :
    new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value) ? value.replace(" ", "T") + "Z" : value);
  return !instant || !Number.isFinite(instant.getTime()) ? "—"
    : instant.toLocaleDateString("en-UG", { timeZone: "Africa/Kampala", day: "numeric", month: "short", year: "numeric" });
}
