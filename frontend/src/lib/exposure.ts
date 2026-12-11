import { useEffect, useState } from "react";
import { fmt, type Reach } from "./api";
import "../exposure.css";
export const indicators = {
  building_exposure_pct: ["Building exposure", "%"],
  road_exposure_pct: ["Road exposure", "%"],
  road_asset_exposure_pct: ["Road-way exposure", "%"],
  buildings_exposed: ["Exposed buildings", ""],
  roads_exposed_km: ["Exposed roads", "km"],
  area_ha: ["Mapped impact", "ha"],
  coverage_pct: ["Analysis coverage", "%"],
  buildings_exposed_per_channel_km: ["Buildings per river km", ""],
  impact_ha_per_channel_km: ["Impact per river km", "ha/km"],
  roads_exposed_km_per_channel_km: ["Exposed road per river km", "km/km"],
  local_i: ["Local Moran’s I", ""],
  local_q: ["Adjusted local p", ""],
} as const;
export type Key = keyof typeof indicators;
export type Row = Reach & {
  local_i: number | null;
  local_q: number | null;
  local_p: number | null;
  cluster: string;
  channel_km: number;
  observed_buildings: number | null;
  observed_road_km: number | null;
  road_assets_assessed: number | null;
  road_assets_exposed: number | null;
  road_asset_exposure_pct: number | null;
  building_exposure_ci_lower_pct: number | null;
  building_exposure_ci_upper_pct: number | null;
  road_asset_exposure_ci_lower_pct: number | null;
  road_asset_exposure_ci_upper_pct: number | null;
  buildings_exposed_per_channel_km: number | null;
  impact_ha_per_channel_km: number | null;
  roads_exposed_km_per_channel_km: number | null;
  elevation_mean_m: number | null;
  elevation_min_m: number | null;
  elevation_max_m: number | null;
  slope_mean_deg: number | null;
  valley_width_mean_m: number | null;
  channel_gradient_mean: number | null;
  neighbours: number;
  focus_lon: number | null;
  focus_lat: number | null;
};
export type Report = {
  map: GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, Row>;
  summary: {
    coverage_pct: number;
    covered_reaches: number;
    observed_buildings: number;
    exposed_buildings: number | null;
    exposed_road_km: number | null;
    impact_ha: number | null;
    global: {
      statistic: number | null;
      p: number | null;
      n: number;
      expected: number | null;
      permutations: number;
    };
  };
};

export type ReachWeather = {
  reach_id: string;
  start_date: string;
  end_date: string;
  event_date: string;
  source: string;
  time_zone: string;
  interpretation: string;
  data: {
    hourly_units: {
      time: string;
      precipitation: string;
      temperature_2m: string;
    };
    hourly: {
      time: string[];
      precipitation: (number | null)[];
      temperature_2m: (number | null)[];
    };
  };
};

export async function fetchReachWeather(
  reachId: string,
  signal: AbortSignal,
): Promise<ReachWeather> {
  const response = await fetch(
    `/api/exposure/reaches/${encodeURIComponent(reachId)}/weather`,
    { signal },
  );
  const payload = await response.json() as ReachWeather & { detail?: string };
  if (!response.ok) {
    throw new Error(payload.detail || `Reach weather request failed (${response.status}).`);
  }
  return payload;
}

export function useReport() {
  const [data, set] = useState<Report>(),
    [error, fail] = useState("");
  useEffect(() => {
    const c = new AbortController();
    fetch("/api/exposure", { signal: c.signal, cache: "no-store" })
      .then(async (r) => {
        const v = await r.json();
        if (!r.ok) throw Error(v.detail || "Exposure API unavailable");
        set(v);
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message);
      });
    return () => c.abort();
  }, []);
  return { data, error };
}

export type CoverageSensitivity = {
  threshold: number;
  reachCount: number;
  topByShare: string | null;
  topByCount: string | null;
  shareAgreement: number | null;
  countAgreement: number | null;
  shareTopChanged: boolean;
  countTopChanged: boolean;
};

export type MoranScatterPoint = {
  reach_id: string;
  exposure_pct: number;
  standardizedRate: number;
  spatialLag: number;
  localI: number | null;
  localQ: number | null;
  cluster: string;
};

type MoranReach = Pick<
  Row,
  "reach_id" | "building_exposure_pct" | "local_i" | "local_q" | "cluster"
>;

export function moranScatterData(rows: readonly MoranReach[]): MoranScatterPoint[] {
  const valid = rows.flatMap((row) => {
    const match = /^R(\d+)$/.exec(row.reach_id);
    return match && row.building_exposure_pct != null &&
      Number.isFinite(row.building_exposure_pct)
      ? [{
          row,
          index: Number(match[1]),
          rate: row.building_exposure_pct,
        }]
      : [];
  });
  const byIndex = new Map(valid.map((item) => [item.index, item]));
  const connected = valid.filter((item) =>
    byIndex.has(item.index - 1) || byIndex.has(item.index + 1),
  );
  if (connected.length < 5) return [];

  const mean = connected.reduce((sum, item) => sum + item.rate, 0) / connected.length;
  const scale = Math.sqrt(
    connected.reduce((sum, item) => sum + (item.rate - mean) ** 2, 0) /
      connected.length,
  );
  if (!scale) return [];

  const standardized = new Map(
    connected.map((item) => [item.index, (item.rate - mean) / scale]),
  );
  return connected.map((item) => {
    const neighbors = [standardized.get(item.index - 1), standardized.get(item.index + 1)]
      .filter((value): value is number => value != null);
    const standardizedRate = standardized.get(item.index)!;
    return {
      reach_id: item.row.reach_id,
      exposure_pct: item.rate,
      standardizedRate,
      spatialLag: neighbors.reduce((sum, value) => sum + value, 0) / neighbors.length,
      localI: item.row.local_i,
      localQ: item.row.local_q,
      cluster: item.row.cluster,
    };
  });
}

type RankedReach = Pick<
  Row,
  "reach_id" | "coverage_pct" | "building_exposure_pct" | "buildings_exposed"
>;

function rankValues(rows: RankedReach[], key: "building_exposure_pct" | "buildings_exposed") {
  const sorted = rows
    .filter((row) => row[key] != null && Number.isFinite(row[key]))
    .sort((a, b) => (a[key] as number) - (b[key] as number));
  const ranks = new Map<string, number>();
  for (let start = 0; start < sorted.length;) {
    let end = start + 1;
    while (end < sorted.length && sorted[end][key] === sorted[start][key]) end += 1;
    const averageRank = (start + 1 + end) / 2;
    for (let index = start; index < end; index += 1) {
      ranks.set(sorted[index].reach_id, averageRank);
    }
    start = end;
  }
  return ranks;
}

function rankAgreement(
  baseline: RankedReach[],
  comparison: RankedReach[],
  key: "building_exposure_pct" | "buildings_exposed",
): number | null {
  const comparisonIds = new Set(comparison.map((row) => row.reach_id));
  const comparisonById = new Map(comparison.map((row) => [row.reach_id, row]));
  const common = baseline.filter((row) =>
    comparisonIds.has(row.reach_id) &&
    row[key] != null &&
    comparisonById.get(row.reach_id)?.[key] != null
  );
  if (common.length < 2) return null;
  const left = rankValues(common, key);
  const right = rankValues(common.flatMap((row) => {
    const match = comparisonById.get(row.reach_id);
    return match ? [match] : [];
  }), key);
  const leftValues = common.map((row) => left.get(row.reach_id)!);
  const rightValues = common.map((row) => right.get(row.reach_id)!);
  const leftMean = leftValues.reduce((sum, value) => sum + value, 0) / common.length;
  const rightMean = rightValues.reduce((sum, value) => sum + value, 0) / common.length;
  const numerator = leftValues.reduce(
    (sum, value, index) => sum + (value - leftMean) * (rightValues[index] - rightMean),
    0,
  );
  const leftVariance = leftValues.reduce((sum, value) => sum + (value - leftMean) ** 2, 0);
  const rightVariance = rightValues.reduce((sum, value) => sum + (value - rightMean) ** 2, 0);
  if (!leftVariance || !rightVariance) return null;
  return Math.round((numerator / Math.sqrt(leftVariance * rightVariance)) * 100) / 100;
}

export function coverageSensitivity(rows: RankedReach[]): CoverageSensitivity[] {
  const thresholds = [50, 75, 90];
  const eligibleAt = (threshold: number) =>
    rows.filter((row) => (row.coverage_pct ?? 0) >= threshold);
  const baseline = eligibleAt(thresholds[0]);
  const top = (values: RankedReach[], key: "building_exposure_pct" | "buildings_exposed") =>
    [...values]
      .filter((row) => row[key] != null && Number.isFinite(row[key]))
      .sort((a, b) => (b[key] as number) - (a[key] as number))[0]?.reach_id ?? null;
  const baselineShare = top(baseline, "building_exposure_pct");
  const baselineCount = top(baseline, "buildings_exposed");

  return thresholds.map((threshold) => {
    const eligible = eligibleAt(threshold);
    const topByShare = top(eligible, "building_exposure_pct");
    const topByCount = top(eligible, "buildings_exposed");
    return {
      threshold,
      reachCount: eligible.length,
      topByShare,
      topByCount,
      shareAgreement: threshold === thresholds[0]
        ? 1
        : rankAgreement(baseline, eligible, "building_exposure_pct"),
      countAgreement: threshold === thresholds[0]
        ? 1
        : rankAgreement(baseline, eligible, "buildings_exposed"),
      shareTopChanged: topByShare !== baselineShare,
      countTopChanged: topByCount !== baselineCount,
    };
  });
}

export function wilsonInterval(successes: number, total: number): { lower: number; upper: number } | null {
  if (!Number.isInteger(successes) || !Number.isInteger(total) || successes < 0 || successes > total) {
    throw new RangeError("Wilson interval requires valid integer counts.");
  }
  if (total === 0) return null;

  const z = 1.959963984540054;
  const p = successes / total;
  const zSquared = z * z;
  const denominator = 1 + zSquared / total;
  const center = (p + zSquared / (2 * total)) / denominator;
  const halfWidth = z * Math.sqrt(p * (1 - p) / total + zSquared / (4 * total * total)) / denominator;
  return {
    lower: Math.max(0, center - halfWidth) * 100,
    upper: Math.min(1, center + halfWidth) * 100,
  };
}
export const value = (r: Row, k: Key) =>
  r[k] == null
    ? "—"
    : (
        fmt(r[k], k.startsWith("local") ? 4 : 2) +
        " " +
        indicators[k][1]
      ).trim();
export const clusters: Record<string, string> = {
  "High–high": "#bc2943",
  "Low–low": "#2063ad",
  "High–low": "#ef9259",
  "Low–high": "#70c5de",
  "Not significant": "#c7cdd2",
  Unavailable: "#777987",
};
export const ramp = ["#fff1c5", "#fbc078", "#ef8257", "#c54450", "#792345"];
