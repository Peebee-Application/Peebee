const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function rslaReportMonth(key: string, full = false) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(key);
  if (!match) return "Unknown month";
  const month = MONTH_NAMES[Number(match[2]) - 1];
  return full ? `${month} ${match[1]}` : month;
}

export function rslaBarPercent(value: number, maximum: number) {
  if (!Number.isFinite(value) || !Number.isFinite(maximum) || value <= 0 || maximum <= 0) return 0;
  return Math.min(100, (value / maximum) * 100);
}
