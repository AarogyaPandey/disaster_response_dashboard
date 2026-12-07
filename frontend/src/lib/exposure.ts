import { useEffect, useState } from "react";
import { fmt, type Reach } from "./api";
import "../exposure.css";
export const indicators = {
  building_exposure_pct: ["Building exposure", "%"],
  road_exposure_pct: ["Road exposure", "%"],
  buildings_exposed: ["Exposed buildings", ""],
  roads_exposed_km: ["Exposed roads", "km"],
  area_ha: ["Mapped impact", "ha"],
  coverage_pct: ["Analysis coverage", "%"],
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
