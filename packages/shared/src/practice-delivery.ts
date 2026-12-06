import { haversineKm } from "./geo.js";

type Point = { lat: number; lng: number };

/** A deterministic street-shaped route, shared by the practice GPS and routing port. */
export function practiceDeliveryRoute(from: Point, to: Point): [number, number][] {
  return [[from.lng, from.lat], [to.lng, from.lat], [to.lng, to.lat]];
}

export function practiceDeliveryPosition(from: Point, to: Point, progress: number): Point {
  const points = practiceDeliveryRoute(from, to);
  const lengths = points.slice(1).map(([lng, lat], i) => haversineKm(points[i][1], points[i][0], lat, lng));
  let remaining = lengths.reduce((sum, length) => sum + length, 0) * Math.max(0, Math.min(1, progress));
  for (let i = 0; i < lengths.length; i++) {
    if (remaining <= lengths[i] && lengths[i] > 0) {
      const fraction = remaining / lengths[i];
      return { lat: points[i][1] + (points[i + 1][1] - points[i][1]) * fraction, lng: points[i][0] + (points[i + 1][0] - points[i][0]) * fraction };
    }
    remaining -= lengths[i];
  }
  return to;
}
