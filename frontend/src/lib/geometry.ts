/** Small dependency-free geodesic utilities for interactive measuring.
 * Distances are great-circle estimates on the WGS 84 authalic sphere.
 * Area is spherical approximate, not survey-grade cadastral area.
 */
export type LngLatPair = [number, number]; // [longitude, latitude]
const R = 6371008.8;
const rad = (value: number) => value * Math.PI / 180;

export function segmentLengthMeters(a: LngLatPair, b: LngLatPair): number {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function lineLengthMeters(points: LngLatPair[]): number {
  return points.slice(1).reduce((sum, p, index) =>
    sum + segmentLengthMeters(points[index], p), 0);
}
export function polygonAreaSqMeters(points: LngLatPair[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    let delta = rad(b[0] - a[0]);
    if (delta > Math.PI) delta -= 2 * Math.PI;
    if (delta < -Math.PI) delta += 2 * Math.PI;
    sum += delta * (2 + Math.sin(rad(a[1])) + Math.sin(rad(b[1])));
  }
  const area = Math.abs(sum * R * R / 2);
  return Math.min(area, 4 * Math.PI * R * R - area);
}
export function formatMeasure(value: number, mode: 'distance' | 'area'): string {
  if (mode === 'distance') {
    return value < 1000 ? `${value.toFixed(1)} m` : `${(value / 1000).toFixed(2)} km`;
  }
  return value < 10000 ? `${value.toFixed(0)} m²` : `${(value / 10000).toFixed(2)} ha`;
}
export function niceScale(metersPerPixel: number, desiredWidth = 100) {
  if (!Number.isFinite(metersPerPixel) || metersPerPixel <= 0) return { width: 100, label: '—' };
  const raw = metersPerPixel * desiredWidth;
  const order = 10 ** Math.floor(Math.log10(raw));
  const steps = [1, 2, 5, 10].map(value => value * order);
  const meters = steps.filter(value => value <= raw).at(-1) ?? order;
  return { width: Math.max(20, Math.round(meters / metersPerPixel)),
    label: meters >= 1000 ? `${meters / 1000} km` : `${meters} m` };
}
