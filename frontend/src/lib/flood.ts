/** Typed, provenance-aware 2026 retrospective flood study API. */
export type FloodClass = {
  id: number;
  name: string;
  color: string;
  range: string;
  area_km2: number;
  n_cells: number;
};

export type FloodEvent = {
  id: string;
  date: string;
  title: string;
  subtitle: string;
  model: string;
  crs: string;
  resolution_m: number;
  domain: string;
  bbox: [number, number, number, number];
  model_metrics: {
    spatial_cv_pr_auc: number;
    spatial_cv_roc_auc: number;
    spatial_cv_brier: number;
    validation: string;
  };
  building_validation: {
    mapped_buildings_in_domain: number;
    polygon_buildings_used_for_overlap_validation: number;
    footprint_intersected_buildings: number;
  };
  classes: FloodClass[];
  layers: {
    susceptibility: { label: string; type: string; url_template: string };
    footprint: { label: string; type: string; url: string; source: string };
  };
  source: { repository: string; commit: string; root: string };
  method_note: string;
};

async function getJSON<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error(`Flood study request failed (${response.status})`);
  return response.json() as Promise<T>;
}

export const fetchFloodEvent = (signal?: AbortSignal) =>
  getJSON<FloodEvent>('/api/flood/event', signal);
export const fetchFloodFootprint = (signal?: AbortSignal) =>
  getJSON<GeoJSON.FeatureCollection>('/api/flood/footprint', signal);

export type FloodDisplay = {
  active: boolean;
  showModel: boolean;
  showFootprint: boolean;
  footprint: GeoJSON.FeatureCollection | null;
  bounds: [number, number, number, number] | null;
};
