import { useEffect, useRef, useState } from "react";
import ml, {
  type Map as GL,
  type ExpressionSpecification as Expr,
} from "maplibre-gl";
import { Link } from "react-router-dom";
import {
  clusters,
  indicators,
  ramp,
  useReport,
  value,
  type Key,
} from "../lib/exposure";
const overlays = {
  reaches: "Reach shading",
  coverage: "UNOSAT coverage boundary",
  impact: "Observed impact",
  river: "Main river",
  roads: "Road network",
  exposedRoads: "Exposed road sections",
  buildings: "Building footprints",
};
const colors = {
  reaches: "#cf6750",
  coverage: "#8051bb",
  impact: "#e74671",
  river: "#087bc3",
  roads: "#60594f",
  exposedRoads: "#f88522",
  buildings: "#008780",
};
const credit =
  '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>';
const buildingColor: Expr = [
  "match",
  ["get", "exposure"],
  "Exposed",
  "#c62146",
  "Outside coverage",
  "#949aa7",
  "#008780",
];

function bounds(coords: unknown, b = new ml.LngLatBounds()): ml.LngLatBounds {
  if (Array.isArray(coords)) {
    if (typeof coords[0] === "number") b.extend([coords[0], coords[1]]);
    else coords.forEach((c) => bounds(c, b));
  }
  return b;
}
export default function ExposurePanel({
  map,
  model,
}: {
  map?: GL;
  model: boolean;
}) {
  const param = new URLSearchParams(location.search);
  const { data, error } = useReport();
  const [metric, setMetric] = useState<Key | "cluster">(
    param.has("clusters") ? "cluster" : "building_exposure_pct",
  );
  const [on, set] = useState({
    reaches: true,
    coverage: true,
    impact: true,
    river: true,
    roads: true,
    exposedRoads: true,
    buildings: true,
  });
  const [three, tilt] = useState(false),
    [terrain, relief] = useState(false),
    [warning, warn] = useState("");
  const [selected, select] = useState(param.get("reach") || "");
  const popup = useRef<ml.Popup | null>(null);
  const features = data?.map.features;
  const vals =
    metric === "cluster"
      ? []
      : (features || []).flatMap((f) => f.properties[metric] ?? []);
  const lo = Math.min(...vals),
    hi = Math.max(...vals);
  function focus(id: string, detail = false) {
    if (!map || !features) return;
    const fs = features.filter((f) => !id || f.properties.reach_id === id);
    if (!fs.length) return;
    const b = new ml.LngLatBounds();
    fs.forEach((f) => bounds(f.geometry.coordinates, b));
    const left = map.getCanvas().clientWidth > 760 ? 340 : 32;
    if (detail) {
      const { focus_lon, focus_lat } = fs[0].properties;
      const center =
        focus_lon != null && focus_lat != null
          ? ([focus_lon, focus_lat] as [number, number])
          : b.getCenter();
      map.easeTo({
        center,
        zoom: 16.4,
        pitch: 53,
        bearing: -24,
        offset: [left / 3, 0],
        duration: 850,
      });
    } else
      map.fitBounds(b, {
        padding: { left, right: 75, top: 80, bottom: 80 },
        maxZoom: 14,
        duration: 500,
      });
  }
  useEffect(() => {
    if (!map || !data) return;
    const ids: string[] = [];
    const add = (layer: ml.LayerSpecification) => {
      map.addLayer(layer);
      ids.push(layer.id);
    };
    const sources = Object.keys(overlays);
    for (const k of sources)
      map.addSource("ex-" + k, {
        type: "geojson",
        data: k === "reaches" ? data.map : "/api/exposure/layers/" + k,
        attribution: ["buildings", "roads", "exposedRoads"].includes(k)
          ? credit
          : ["impact", "coverage"].includes(k)
            ? "© UNITAR / UNOSAT"
            : "",
        tolerance: k === "buildings" ? 0.1 : 0.35,
      });
    add({
      id: "ex-reaches",
      source: "ex-reaches",
      type: "fill",
      paint: {
        "fill-opacity": [
          "interpolate",
          ["linear"],
          ["zoom"],
          9,
          0.68,
          13,
          0.28,
          16,
          0.09,
        ],
      },
    });
    add({
      id: "ex-outline",
      source: "ex-reaches",
      type: "line",
      paint: { "line-color": "#354657", "line-width": 1.2 },
    });
    add({
      id: "ex-selected",
      source: "ex-reaches",
      type: "line",
      paint: { "line-color": "#0c354b", "line-width": 4 },
    });
    add({
      id: "ex-impact",
      source: "ex-impact",
      type: "fill",
      paint: {
        "fill-color": colors.impact,
        "fill-opacity": 0.4,
        "fill-outline-color": "#9f1748",
      },
    });
    for (const k of ["coverage", "roads", "exposedRoads", "river"] as const)
      add({
        id: "ex-" + k,
        source: "ex-" + k,
        type: "line",
        minzoom: k === "roads" ? 11 : 0,
        paint: {
          "line-color": colors[k],
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            9,
            k === "roads" ? 0.6 : 1.6,
            16,
            k === "exposedRoads" ? 5 : k === "roads" ? 2.4 : 3,
          ],
          ...(k === "coverage" ? { "line-dasharray": [4, 2] } : {}),
        },
      });
    add({
      id: "ex-buildings",
      source: "ex-buildings",
      type: "fill",
      minzoom: 12,
      paint: { "fill-color": buildingColor, "fill-outline-color": "#263944" },
    });
    add({
      id: "ex-blocks",
      source: "ex-buildings",
      type: "fill-extrusion",
      minzoom: 12,
      paint: {
        "fill-extrusion-color": buildingColor,
        "fill-extrusion-height": 7,
        "fill-extrusion-opacity": 0.95,
      },
    });
    const fail = (e: { error: Error; sourceId?: string }) => {
      if (e.sourceId?.startsWith("ex-"))
        warn(
          "Could not load " +
            e.sourceId.slice(3) +
            ". Check the API or terrain connection.",
        );
    };
    map.on("error", fail);
    focus(selected);
    return () => {
      popup.current?.remove();
      if (!map.getContainer().contains(map.getCanvas())) return;
      map.off("error", fail);
      if (map.getTerrain()) map.setTerrain(null);
      if (map.getLayer("ex-shade")) map.removeLayer("ex-shade");
      if (map.getPitch() > 0) map.easeTo({ pitch: 0, bearing: 0, duration: 0 });
      ids.reverse().forEach((id) => {
        if (map.getLayer(id)) map.removeLayer(id);
      });
      sources.forEach((k) => {
        if (map.getSource("ex-" + k)) map.removeSource("ex-" + k);
      });
      if (map.getSource("ex-dem")) map.removeSource("ex-dem");
    };
  }, [map, data]);
  useEffect(() => {
    if (!map?.getLayer("ex-reaches")) return;
    const expr =
      metric === "cluster"
        ? ([
            "match",
            ["get", "cluster"],
            ...Object.entries(clusters).flat(),
            "#9096a2",
          ] as unknown as Expr)
        : [
            "case",
            ["!=", ["typeof", ["get", metric]], "number"],
            "#969eaa",
            hi > lo
              ? ([
                  "interpolate",
                  ["linear"],
                  ["get", metric],
                  ...ramp.flatMap((c, i) => [lo + (i * (hi - lo)) / 4, c]),
                ] as Expr)
              : ramp[2],
          ];
    map.setPaintProperty("ex-reaches", "fill-color", expr as unknown as Expr);
    map.setFilter("ex-selected", ["==", ["get", "reach_id"], selected]);
    for (const [k, v] of Object.entries({
      ...on,
      outline: on.reaches,
      selected: on.reaches,
      buildings: on.buildings && !three,
      blocks: on.buildings && three,
    }))
      map.setLayoutProperty("ex-" + k, "visibility", v ? "visible" : "none");
  }, [map, data, on, metric, selected, three, lo, hi]);
  useEffect(() => {
    if (!map || !data) return;
    if (terrain && !map.getSource("ex-dem"))
      map.addSource("ex-dem", {
        type: "raster-dem",
        tiles: [
          "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png",
        ],
        encoding: "terrarium",
        tileSize: 256,
        maxzoom: 15,
        attribution: "Terrain © Mapzen / AWS Open Data",
      });
    if (terrain && !map.getLayer("ex-shade"))
      map.addLayer(
        {
          id: "ex-shade",
          type: "hillshade",
          source: "ex-dem",
          paint: {
            "hillshade-exaggeration": 0.35,
            "hillshade-shadow-color": "#243a50",
          },
        },
        "ex-reaches",
      );
    if (map.getLayer("ex-shade"))
      map.setLayoutProperty(
        "ex-shade",
        "visibility",
        terrain ? "visible" : "none",
      );
    map.setTerrain(terrain ? { source: "ex-dem", exaggeration: 1 } : null);
  }, [map, data, terrain]);
  useEffect(() => {
    if (!map || !data || model) return;
    const click = (e: ml.MapMouseEvent) => {
      if (map.getCanvas().style.cursor === "crosshair") return;
      const hits = map.queryRenderedFeatures(e.point, {
        layers: [
          "ex-blocks",
          "ex-buildings",
          "ex-exposedRoads",
          "ex-roads",
          "ex-reaches",
        ],
      });
      const asset = hits.find((h) => h.properties.asset_id),
        id = hits.find((h) => h.properties.reach_id)?.properties.reach_id;
      const row = features?.find(
        (f) => f.properties.reach_id === id,
      )?.properties;
      if (!asset && !row) return;
      const el = document.createElement("div");
      el.className = "ex-popup";
      const line = (s: string) => {
        const d = document.createElement("div");
        d.textContent = s;
        el.append(d);
      };
      if (asset) {
        line(asset.properties.asset_id);
        line(asset.properties.exposure || asset.properties.highway);
        if (hits.some((h) => h.layer.id === "ex-exposedRoads"))
          line("Mapped impact overlap");
      }
      if (row) {
        select(id);
        line(id + " · " + (row.channel_km ?? "—") + " km");
        for (const k of Object.keys(indicators) as Key[])
          line(indicators[k][0] + "  " + value(row, k));
        line(row.cluster);
      }
      popup.current?.remove();
      popup.current = new ml.Popup({ maxWidth: "280px" })
        .setLngLat(e.lngLat)
        .setDOMContent(el)
        .addTo(map);
    };
    map.on("click", click);
    return () => {
      map.off("click", click);
      popup.current?.remove();
    };
  }, [map, data, model]);
  if (!data) return <p role="status">{error || "Loading river analysis…"}</p>;
  return (
    <section className="ex-panel">
      <small>26 AUG 2026 · OBSERVED IMPACT</small>
      <strong>Bhote Koshi–Trishuli</strong>
      <select
        aria-label="Map indicator"
        value={metric}
        onChange={(e) => setMetric(e.target.value as typeof metric)}
      >
        {Object.entries(indicators).map(([k, [label, u]]) => (
          <option key={k} value={k}>
            {label} {u}
          </option>
        ))}
        <option value="cluster">Local clusters · adjusted</option>
      </select>
      {metric === "cluster" ? (
        <div className="ex-key">
          {Object.entries(clusters).map(([k, c]) => (
            <span key={k}>
              <i style={{ background: c }} />
              {k}
            </span>
          ))}
        </div>
      ) : vals.length ? (
        <>
          <div className="ex-ramp" />
          <small>
            {lo.toFixed(2)} to {hi.toFixed(2)} · Gray = unavailable
          </small>
        </>
      ) : (
        <small>No estimates</small>
      )}
      <select
        aria-label="Zoom to reach"
        value={selected}
        onChange={(e) => {
          select(e.target.value);
          focus(e.target.value, three && !!e.target.value);
        }}
      >
        <option value="">Entire corridor</option>
        {features?.map((f) => (
          <option key={f.properties.reach_id}>{f.properties.reach_id}</option>
        ))}
      </select>
      {Object.entries(overlays).map(([name, label]) => {
        const k = name as keyof typeof on;
        return (
          <label key={k}>
            <i style={{ background: colors[k] }} />
            {label}
            <input
              type="checkbox"
              checked={on[k]}
              onChange={() => set({ ...on, [k]: !on[k] })}
            />
          </label>
        );
      })}
      <small>
        Buildings appear from zoom 12. Red indicates exposure, teal indicates no
        mapped overlap in coverage, and gray indicates unknown status.
      </small>
      <button
        disabled={!map}
        onClick={() => {
          select("");
          focus("");
        }}
      >
        Fit river corridor
      </button>
      <button
        disabled={!map}
        aria-pressed={three}
        onClick={() => {
          tilt(!three);
          set({ ...on, buildings: true });
          if (three) {
            relief(false);
            map?.easeTo({ pitch: 0, bearing: 0 });
          } else {
            select(selected || "R010");
            focus(selected || "R010", true);
          }
        }}
      >
        {three ? "Return to 2D" : "Explore 3D buildings"}
      </button>
      <label>
        Mountain terrain
        <input
          type="checkbox"
          checked={terrain}
          onChange={() => {
            relief(!terrain);
            map?.easeTo({ pitch: !terrain || three ? 50 : 0 });
          }}
        />
      </label>
      <small>
        Illustrative 7 m buildings. Terrain uses online elevation tiles. Try the
        satellite basemap. Statistics cover the full reach within satellite
        coverage, even when navigating by administrative area.
      </small>
      {warning && <small role="alert">{warning}</small>}
      <Link to="/analytics">Compare reaches and spatial patterns →</Link>
    </section>
  );
}
