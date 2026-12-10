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

export type FloodPredictor = {
  id: string;
  label: string;
  units: string;
  description: string;
  min: number | null;
  max: number | null;
  palette: string[];
  categories: { value: number; label: string; color: string }[];
};

export type FloodDiagnostics = {
  source: { repository: string; commit: string; path: string };
  model_comparison: {
    model: string;
    metrics: Partial<Record<string, { mean: number; std: number }>>;
  }[];
  susceptibility_classes: {
    id: number;
    label: string;
    area_km2: number;
    n_cells: number;
    mean_probability: number;
    observed_affected_pct: number;
    building_count: number;
    building_class_pct: number;
    building_mean_probability: number;
    overlap_sample_count: number;
    building_flood_intersected: number;
    building_flood_intersected_pct: number;
  }[];
  no_downstream_spatial_folds: {
    fold: number;
    precision: number;
    recall: number;
    f1: number;
    pr_auc: number;
    roc_auc: number;
    brier: number;
    n_test: number;
  }[];
  shap: {
    label: string;
    source_path: string;
    caution: string;
    features: { feature: string; mean_abs_shap: number }[];
  };
};

export function modelMetricRows(
  diagnostics: FloodDiagnostics,
  metric: string,
): { model: string; mean: number; std: number }[] {
  return diagnostics.model_comparison.flatMap((item) => {
    const value = item.metrics[metric];
    return value && Number.isFinite(value.mean) && Number.isFinite(value.std)
      ? [{ model: item.model, mean: value.mean, std: value.std }]
      : [];
  });
}

async function getJSON<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error(`Flood study request failed (${response.status})`);
  return response.json() as Promise<T>;
}

export const fetchFloodEvent = (signal?: AbortSignal) =>
  getJSON<FloodEvent>('/api/flood/event', signal);
export const fetchFloodFootprint = (signal?: AbortSignal) =>
  getJSON<GeoJSON.FeatureCollection>('/api/flood/footprint', signal);
export const fetchFloodPredictors = (signal?: AbortSignal) =>
  getJSON<{ predictors: FloodPredictor[] }>('/api/flood/predictors', signal);
export const fetchFloodDiagnostics = (signal?: AbortSignal) =>
  getJSON<FloodDiagnostics>('/api/flood/diagnostics', signal);

export type FloodDisplay = {
  active: boolean;
  showModel: boolean;
  modelOpacity?: number;
  showFootprint: boolean;
  footprintOpacity?: number;
  predictorOpacity?: number;
  predictor: string | null;
  footprint: GeoJSON.FeatureCollection | null;
  bounds: [number, number, number, number] | null;
};
