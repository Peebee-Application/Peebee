export function downloadCalendarEvent(start: Date, end: Date, title: string, place: string) {
  const format = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const escape = (value: string) => value.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
  const calendar = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Peebee//Booking//EN", "BEGIN:VEVENT",
    `UID:${crypto.randomUUID()}@peebee.online`, `DTSTAMP:${format(new Date())}`,
    `DTSTART:${format(start)}`, `DTEND:${format(end)}`,
    `SUMMARY:Peebee · ${escape(title)}`, `LOCATION:${escape(place)}`, "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([calendar], { type: "text/calendar" }));
  link.download = "peebee-ride.ics";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
}
