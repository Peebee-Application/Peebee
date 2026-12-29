import { hasColumn, hasTable } from "../lib/schema.js";

export type RentalPeriodType = "hourly" | "half_day" | "full_day";

const TOLERANCE_MS = 6 * 60_000; // 6 minutes (0.1h) tolerance around whole-unit boundaries
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export type NormalizedInterval = {
  start: Date;
  end: Date;
  units: number;
  days: number;
  hours: number;
};

/**
 * Canonical time and period normalization (P0-1).
 * Eliminates millisecond/clock jitter across day and hour boundaries so a nominal 24h
 * booking with +1 ms drift never bills 2 days.
 */
export function normalizeRentalInterval(
  start: Date,
  end: Date,
  periodType: RentalPeriodType,
): { ok: true; value: NormalizedInterval } | { ok: false; error: string; message: string } {
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end.getTime() <= start.getTime()) {
    return { ok: false, error: "invalid_dates", message: "Choose a valid pickup and return time." };
  }
  const durationMs = end.getTime() - start.getTime();
  if (periodType === "hourly") {
    const rawHours = durationMs / HOUR_MS;
    const units = Math.round(rawHours);
    if (units < 1 || units > 24 || Math.abs(durationMs - units * HOUR_MS) > TOLERANCE_MS) {
      return { ok: false, error: "invalid_period", message: "Hourly bookings must be whole hours between 1 and 24 hours." };
    }
    const canonicalEnd = new Date(start.getTime() + units * HOUR_MS);
    return { ok: true, value: { start, end: canonicalEnd, units, hours: units, days: 1 } };
  }
  if (periodType === "half_day") {
    if (Math.abs(durationMs - 6 * HOUR_MS) > TOLERANCE_MS) {
      return { ok: false, error: "invalid_period", message: "Half-day rentals must be 6 hours." };
    }
    const canonicalEnd = new Date(start.getTime() + 6 * HOUR_MS);
    return { ok: true, value: { start, end: canonicalEnd, units: 1, hours: 6, days: 1 } };
  }
  // full_day
  const rawDays = durationMs / DAY_MS;
  const units = Math.round(rawDays);
  if (units < 1 || Math.abs(durationMs - units * DAY_MS) > TOLERANCE_MS) {
    return { ok: false, error: "invalid_period", message: "Full-day rentals must use whole 24-hour blocks." };
  }
  const canonicalEnd = new Date(start.getTime() + units * DAY_MS);
  return { ok: true, value: { start, end: canonicalEnd, units, hours: units * 24, days: units } };
}

const KAMPALA_OFFSET_MS = 3 * 3_600_000;

/** Strict calendar date parser for YYYY-MM-DD (rejects 2026-02-30 etc.). */
export function parseCalendarDate(value: string): { year: number; month: number; day: number; endOfDayUtc: Date; endOfDayKampala: Date } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const endOfDayUtc = new Date(Date.UTC(year, month - 1, day, 23, 59, 59));
  if (
    !Number.isFinite(endOfDayUtc.getTime())
    || endOfDayUtc.getUTCFullYear() !== year
    || endOfDayUtc.getUTCMonth() + 1 !== month
    || endOfDayUtc.getUTCDate() !== day
  ) {
    return null;
  }
  const endOfDayKampala = new Date(endOfDayUtc.getTime() - KAMPALA_OFFSET_MS);
  return { year, month, day, endOfDayUtc, endOfDayKampala };
}

/** Exact age in completed years on refDate using Africa/Kampala (EAT, UTC+3) calendar date. */
export function ageYearsOnDate(dobStr: string, refDate = new Date()): number | null {
  const dob = parseCalendarDate(dobStr);
  if (!dob) return null;
  const eat = new Date(refDate.getTime() + KAMPALA_OFFSET_MS);
  let age = eat.getUTCFullYear() - dob.year;
  const m = eat.getUTCMonth() + 1;
  const d = eat.getUTCDate();
  if (m < dob.month || (m === dob.month && d < dob.day)) age -= 1;
  return age;
}

/**
 * Compare a selected Self Drive period rent against eligible cheaper period alternatives
 * (e.g. 24h hourly at 120% daily vs full-day at 100% daily) without silently switching the contract.
 */
export function cheaperPeriodAlternative(input: {
  periodType: RentalPeriodType;
  hours: number;
  dailyPrice: number;
  currentRent: number;
  allowedPeriods: RentalPeriodType[];
}): { periodType: RentalPeriodType; rent: number; savings: number } | null {
  const { periodType, hours, dailyPrice, currentRent, allowedPeriods } = input;
  if (!Number.isFinite(dailyPrice) || dailyPrice <= 0 || !Number.isFinite(currentRent) || currentRent <= 0) return null;
  const candidates: Array<{ periodType: RentalPeriodType; rent: number }> = [];
  if (periodType === "hourly" && hours <= 6 && allowedPeriods.includes("half_day")) {
    candidates.push({ periodType: "half_day", rent: Math.round(dailyPrice * 0.6) });
  }
  if (periodType === "hourly" && hours <= 24 && allowedPeriods.includes("full_day")) {
    candidates.push({ periodType: "full_day", rent: Math.round(dailyPrice) });
  }
  const best = candidates
    .filter((c) => c.rent < currentRent)
    .sort((a, b) => a.rent - b.rent)[0];
  return best ? { periodType: best.periodType, rent: best.rent, savings: currentRent - best.rent } : null;
}

const INSPECTION_MAX_BYTES = 8 * 1024 * 1024;
const MIN_DIMENSION = 64;

/** Parse and structurally validate JPEG (SOI -> SOF dimensions -> SOS -> EOI). */
function decodeJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  let dims: { width: number; height: number } | null = null;
  let sawSos = false;
  while (offset + 2 <= bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length) return null;
    const marker = bytes[offset++];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9) break;
    if (offset + 2 > bytes.length) return null;
    const segLen = (bytes[offset] << 8) | bytes[offset + 1];
    if (segLen < 2 || offset + segLen > bytes.length) return null;
    if (
      (marker >= 0xc0 && marker <= 0xc3)
      || (marker >= 0xc5 && marker <= 0xc7)
      || (marker >= 0xc9 && marker <= 0xcb)
      || (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (segLen < 7) return null;
      const height = (bytes[offset + 3] << 8) | bytes[offset + 4];
      const width = (bytes[offset + 5] << 8) | bytes[offset + 6];
      dims = { width, height };
    }
    offset += segLen;
    if (marker === 0xda) {
      // Start of Scan: verify compressed entropy data ends with EOI (FFD9).
      sawSos = true;
      let foundEoi = false;
      for (let i = offset; i < bytes.length - 1; i++) {
        if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) {
          foundEoi = true;
          break;
        }
      }
      if (!foundEoi) return null;
      break;
    }
  }
  return sawSos && dims ? dims : null;
}

/** Parse and structurally validate PNG chunk chain (Signature -> IHDR -> IDAT+ -> IEND). */
function decodePngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (
    bytes.length < 33
    || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47
    || bytes[4] !== 0x0d || bytes[5] !== 0x0a || bytes[6] !== 0x1a || bytes[7] !== 0x0a
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let dims: { width: number; height: number } | null = null;
  let sawIdat = false;
  let sawIend = false;
  while (offset + 12 <= bytes.length) {
    const chunkLen = view.getUint32(offset, false);
    const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
    const nextOffset = offset + 12 + chunkLen;
    if (nextOffset > bytes.length) return null; // truncated chunk
    if (offset === 8) {
      if (type !== "IHDR" || chunkLen !== 13) return null;
      const width = view.getUint32(offset + 8, false);
      const height = view.getUint32(offset + 12, false);
      dims = { width, height };
    } else if (type === "IDAT") {
      if (chunkLen > 0) sawIdat = true;
    } else if (type === "IEND") {
      if (chunkLen !== 0) return null;
      sawIend = true;
      break;
    }
    offset = nextOffset;
  }
  return dims && sawIdat && sawIend ? dims : null;
}

/** Parse and structurally validate WebP RIFF container + VP8 / VP8L / VP8X headers. */
function decodeWebpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (
    bytes.length < 30
    || bytes[0] !== 0x52 || bytes[1] !== 0x49 || bytes[2] !== 0x46 || bytes[3] !== 0x46
    || bytes[8] !== 0x57 || bytes[9] !== 0x45 || bytes[10] !== 0x42 || bytes[11] !== 0x50
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riffSize = view.getUint32(4, true);
  if (riffSize < 22 || riffSize + 8 > bytes.length + 1) return null;
  const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  const chunkSize = view.getUint32(16, true);
  if (chunkSize === 0 || 20 + chunkSize > bytes.length + 1) return null;
  if (chunk === "VP8 " && bytes.length >= 30) {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    const width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
    const height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
    return { width, height };
  }
  if (chunk === "VP8L" && bytes.length >= 25) {
    if (bytes[20] !== 0x2f) return null;
    const b0 = bytes[21], b1 = bytes[22], b2 = bytes[23], b3 = bytes[24];
    const width = (b0 | ((b1 & 0x3f) << 8)) + 1;
    const height = (((b1 >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10))) + 1;
    return { width, height };
  }
  if (chunk === "VP8X" && bytes.length >= 30) {
    const width = (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)) + 1;
    const height = (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) + 1;
    return { width, height };
  }
  return null;
}

/**
 * Validates actual decodable image structure and minimum pixel dimensions (>= 64x64)
 * across PNG (IHDR+IDAT+IEND), JPEG (SOI+SOF+SOS+EOI), and WebP (RIFF+VP8/VP8L/VP8X) (SD3-03).
 */
export function validateDecodableInspectionImage(bytes: Uint8Array, mime: string): string | null {
  if (bytes.length === 0) return "Empty image file.";
  if (bytes.length > INSPECTION_MAX_BYTES) return "Image exceeds the 8 MB limit.";
  if (mime === "image/png") {
    const dims = decodePngDimensions(bytes);
    if (!dims) return "Invalid or truncated PNG image.";
    if (dims.width < MIN_DIMENSION || dims.height < MIN_DIMENSION) {
      return `Inspection photo resolution is too small (${dims.width}×${dims.height}; minimum ${MIN_DIMENSION}×${MIN_DIMENSION} pixels).`;
    }
    return null;
  }
  if (mime === "image/jpeg") {
    const dims = decodeJpegDimensions(bytes);
    if (!dims) return "Invalid or corrupt JPEG image.";
    if (dims.width < MIN_DIMENSION || dims.height < MIN_DIMENSION) {
      return `Inspection photo resolution is too small (${dims.width}×${dims.height}; minimum ${MIN_DIMENSION}×${MIN_DIMENSION} pixels).`;
    }
    return null;
  }
  if (mime === "image/webp") {
    const dims = decodeWebpDimensions(bytes);
    if (!dims) return "Invalid or corrupt WebP image.";
    if (dims.width < MIN_DIMENSION || dims.height < MIN_DIMENSION) {
      return `Inspection photo resolution is too small (${dims.width}×${dims.height}; minimum ${MIN_DIMENSION}×${MIN_DIMENSION} pixels).`;
    }
    return null;
  }
  return "Unsupported image type. Use JPG, PNG or WebP.";
}

const toDb = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");

/**
 * Unified cross-service vehicle availability SQL predicate (P0-4).
 * Checks:
 *  - Active rentals, unreturned disputed rentals (keys_returned_confirmed = 0), and overlapping rental reservations
 *  - Active or overlapping Car bookings
 *  - Future/active RideShare (carpool_trips) commitments on the same vehicle (with +/- 2h turnaround buffer)
 *  - Vehicle maintenance/blackout windows (vehicle_blackouts)
 */
export async function buildVehicleCalendarConflictSql(input: {
  vehicleExpr: string;
  environment: "live" | "sandbox";
  start: Date;
  end: Date;
  excludeRentalId?: string;
}): Promise<{ sql: string; args: (string | number | null)[] }> {
  const [hasKeysReturned, hasCarpoolTrips, hasBlackouts, hasScheduledFor] = await Promise.all([
    hasColumn("rentals", "keys_returned_confirmed"),
    hasTable("carpool_trips"),
    hasTable("vehicle_blackouts"),
    hasColumn("car_bookings", "scheduled_for"),
  ]);

  const startStr = toDb(input.start);
  const endStr = toDb(input.end);
  const bufferBefore = toDb(new Date(input.start.getTime() - 2 * HOUR_MS));
  const bufferAfter = toDb(new Date(input.end.getTime() + 2 * HOUR_MS));

  const clauses: string[] = [];
  const args: (string | number | null)[] = [];

  // 1. Rentals: active custody, unreturned disputed custody, or overlapping reservation
  const disputedCustody = hasKeysReturned ? "(r.status = 'disputed' AND COALESCE(r.keys_returned_confirmed, 0) = 0)" : "r.status = 'disputed'";
  clauses.push(`NOT EXISTS (
    SELECT 1 FROM rentals r
    WHERE r.vehicle_id = ${input.vehicleExpr}
      ${input.excludeRentalId ? "AND r.id <> ?" : ""}
      AND r.environment = ?
      AND (
        r.status = 'active'
        OR ${disputedCustody}
        OR (r.status IN ('requested', 'approved', 'active') AND r.starts_at < ? AND r.ends_at > ?)
      )
  )`);
  if (input.excludeRentalId) args.push(input.excludeRentalId);
  args.push(input.environment, endStr, startStr);

  // 2. Car bookings: active ride or future scheduled booking overlapping the window
  if (hasScheduledFor) {
    clauses.push(`NOT EXISTS (
      SELECT 1 FROM car_bookings cb
      WHERE cb.vehicle_id = ${input.vehicleExpr}
        AND cb.environment = ?
        AND (
          cb.status = 'active'
          OR (cb.status = 'requested' AND cb.scheduled_for IS NOT NULL AND cb.scheduled_for >= ? AND cb.scheduled_for <= ?)
        )
    )`);
    args.push(input.environment, bufferBefore, bufferAfter);
  } else {
    clauses.push(`NOT EXISTS (
      SELECT 1 FROM car_bookings cb
      WHERE cb.vehicle_id = ${input.vehicleExpr}
        AND cb.environment = ?
        AND cb.status = 'active'
    )`);
    args.push(input.environment);
  }

  // 3. RideShare (carpool_trips): open/full/departed trips on same physical vehicle
  if (hasCarpoolTrips) {
    clauses.push(`NOT EXISTS (
      SELECT 1 FROM carpool_trips ct
      WHERE ct.vehicle_id = ${input.vehicleExpr}
        AND ct.environment = ?
        AND ct.status IN ('open', 'full', 'departed')
        AND (
          ct.status = 'departed'
          OR (ct.depart_at >= ? AND ct.depart_at <= ?)
        )
    )`);
    args.push(input.environment, bufferBefore, bufferAfter);
  }

  // 4. Vehicle maintenance / owner blackouts
  if (hasBlackouts) {
    clauses.push(`NOT EXISTS (
      SELECT 1 FROM vehicle_blackouts vb
      WHERE vb.vehicle_id = ${input.vehicleExpr}
        AND vb.environment = ?
        AND vb.starts_at < ? AND vb.ends_at > ?
    )`);
    args.push(input.environment, endStr, startStr);
  }

  return { sql: clauses.join("\n            AND "), args };
}
