export type Layer = { id: string; name: string; feature_count: number; geometry_type: string; crs: string; status: string };
export type Reach = { reach_id: string; area_ha: number | null; coverage_pct: number | null; buildings_exposed: number | null; roads_exposed_km: number | null; building_exposure_pct: number | null; road_exposure_pct: number | null };
export async function getJSON<T>(path: string): Promise<T> { const res = await fetch(`/api${path}`); if (!res.ok) throw new Error(`API ${res.status}`); return res.json(); }
export function fmt(value: number | null | undefined, decimals=0) { return value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toLocaleString('en-US', { maximumFractionDigits: decimals }); }
