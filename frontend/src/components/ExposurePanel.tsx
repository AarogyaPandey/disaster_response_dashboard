import ScrollSelect from "./ScrollSelect";
import { useEffect, useMemo, useRef, useState } from "react";
import ml, {
  type GeoJSONSource,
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
import { fetchFloodEvent, type FloodClass } from "../lib/flood";

type BuildingColorMode = "overlap" | "susceptibility";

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
  roads: "#ffe066",
  exposedRoads: "#ff6038",
  buildings: "#5da6b0",
};
const credit =
  '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>';
const buildingOverlapColor: Expr = [
  "match",
  ["get", "exposure"],
  "Exposed",
  "#e85f54",
  "No mapped overlap",
  "#5da6b0",
  "Outside coverage",
  "#e7b655",
  "#9ba9ad",
];
const buildingSusceptibilityColor: Expr = [
  "match",
  ["get", "susceptibility_class"],
  1,
  "#4b94bd",
  2,
  "#5eaa99",
  3,
  "#ebc35e",
  4,
  "#dd8b4f",
  5,
  "#b65356",
  "#87979f",
];
const ASSET_DETAIL_ZOOM = 10.5;

const assetFieldLabels: Record<string, string> = {
  asset_id: "OpenStreetMap ID",
  building: "Building tag",
  exposure: "Mapped-overlap status",
  highway: "Road class",
  bridge: "Bridge",
  tunnel: "Tunnel",
  surface: "Surface",
  name: "Name",
  osm_time: "OSM source timestamp",
  osm_version: "OSM record version",
  susceptibility_class: "Susceptibility class ID",
  susceptibility_label: "Modelled susceptibility class",
};

function popupValue(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value === "number")
    return Number.isFinite(value) ? value.toLocaleString("en-US") : null;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") return value;
  return null;
}

function fieldLabel(key: string): string {
  return assetFieldLabels[key] ??
    key.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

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
  minCoverage,
  selectedReach,
  onSelectedReachChange,
  suppressPopup = false,
}: {
  map?: GL;
  model: boolean;
  minCoverage?: number;
  selectedReach?: string;
  onSelectedReachChange?: (reachId: string) => void;
  suppressPopup?: boolean;
}) {
  const param = new URLSearchParams(location.search);
  const { data, error } = useReport();
  const requestedMetric = param.get("metric");
  const initialMetric: Key | "cluster" = param.has("clusters")
    ? "cluster"
    : requestedMetric && Object.prototype.hasOwnProperty.call(indicators, requestedMetric)
      ? requestedMetric as Key
      : "building_exposure_pct";
  const [metric, setMetric] = useState<Key | "cluster">(
    initialMetric,
  );
  const [buildingColorMode, setBuildingColorMode] =
    useState<BuildingColorMode>("susceptibility");
  const [susceptibilityClasses, setSusceptibilityClasses] =
    useState<FloodClass[]>([]);
  const [susceptibilityError, setSusceptibilityError] = useState("");
  const [styleRevision, setStyleRevision] = useState(0);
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
  const [internalSelected, setInternalSelected] = useState(param.get("reach") || "");
  const selected = selectedReach ?? internalSelected;
  const select = (reachId: string) => {
    if (selectedReach === undefined) setInternalSelected(reachId);
    onSelectedReachChange?.(reachId);
  };
  const popup = useRef<ml.Popup | null>(null);
  const selectedFeature = useRef<string | null>(null);
  const buildingSourceState = useRef<{
    map: GL | null;
    mode: BuildingColorMode;
  }>({ map: null, mode: "susceptibility" });
  useEffect(() => {
    const controller = new AbortController();
    fetchFloodEvent(controller.signal)
      .then((event) => setSusceptibilityClasses(event.classes))
      .catch(() => {
        if (!controller.signal.aborted)
          setSusceptibilityError("Model susceptibility classes are unavailable.");
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!map) return;
    const handleStyleLoad = () => setStyleRevision((revision) => revision + 1);
    map.on("style.load", handleStyleLoad);
    return () => {
      map.off("style.load", handleStyleLoad);
    };
  }, [map]);
  const visibleMap = useMemo(() => {
    if (!data) return undefined;
    const features = data.map.features.filter(
      (feature) =>
        minCoverage == null ||
        (feature.properties.coverage_pct ?? 0) >= minCoverage,
    );
    return features.length === data.map.features.length
      ? data.map
      : { ...data.map, features };
  }, [data, minCoverage]);
  const features = visibleMap?.features;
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
    const left = selectedReach === undefined && map.getCanvas().clientWidth > 760 ? 340 : 32;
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
      if (!map.getLayer(layer.id)) map.addLayer(layer);
      ids.push(layer.id);
    };
    const sources = Object.keys(overlays);
    for (const k of sources) {
      const sourceId = "ex-" + k;
      const sourceData = k === "reaches"
        ? visibleMap ?? data.map
        : k === "buildings" && buildingColorMode === "susceptibility"
          ? "/api/exposure/layers/building-susceptibility"
          : "/api/exposure/layers/" + k;
      const existing = map.getSource(sourceId) as GeoJSONSource | undefined;
      if (existing) existing.setData(sourceData);
      else
        map.addSource(sourceId, {
          type: "geojson",
          data: sourceData,
          attribution: ["buildings", "roads", "exposedRoads"].includes(k)
            ? credit
            : ["impact", "coverage"].includes(k)
              ? "© UNITAR / UNOSAT"
              : "",
          tolerance: k === "buildings" ? 0.1 : 0.35,
          ...(k === "reaches" ? { promoteId: "reach_id" } : {}),
        });
    }
    buildingSourceState.current = { map, mode: buildingColorMode };
    add({
      id: "ex-reaches",
      source: "ex-reaches",
      type: "fill",
      paint: {
        "fill-opacity": [
          "interpolate", ["linear"], ["zoom"],
          9, ["case", ["boolean", ["feature-state", "selected"], false], 0.82, 0.68],
          13, ["case", ["boolean", ["feature-state", "selected"], false], 0.82, 0.28],
          16, ["case", ["boolean", ["feature-state", "selected"], false], 0.82, 0.09],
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
    add({
      id: "ex-roads-casing",
      source: "ex-roads",
      type: "line",
      minzoom: 8.5,
      paint: {
        "line-color": "#101d2b",
        "line-width": ["interpolate", ["linear"], ["zoom"], 9, 2.5, 16, 5],
        "line-opacity": 0.95,
      },
    });
    add({
      id: "ex-exposedRoads-casing",
      source: "ex-exposedRoads",
      type: "line",
      paint: {
        "line-color": "#162b36",
        "line-width": ["interpolate", ["linear"], ["zoom"], 9, 3.2, 16, 6],
      },
    });
    for (const k of ["coverage", "roads", "exposedRoads", "river"] as const)
      add({
        id: "ex-" + k,
        source: "ex-" + k,
        type: "line",
        minzoom: k === "roads" ? 8.5 : 0,
        paint: {
          "line-color": colors[k],
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            9,
            k === "roads" ? 1.35 : k === "exposedRoads" ? 2.2 : 1.6,
            16,
            k === "exposedRoads" ? 5 : k === "roads" ? 3.2 : 3,
          ],
          ...(k === "coverage" ? { "line-dasharray": [4, 2] } : {}),
        },
      });
    add({
      id: "ex-buildings",
      source: "ex-buildings",
      type: "fill",
      minzoom: ASSET_DETAIL_ZOOM,
      paint: {
        "fill-color": buildingOverlapColor,
        "fill-opacity": 0.9,
        "fill-outline-color": "#718991",
      },
    });
    add({
      id: "ex-blocks",
      source: "ex-buildings",
      type: "fill-extrusion",
      minzoom: ASSET_DETAIL_ZOOM,
      paint: {
        "fill-extrusion-color": buildingOverlapColor,
        "fill-extrusion-height": 7,
        "fill-extrusion-opacity": 0.95,
        "fill-extrusion-vertical-gradient": false,
      },
    });
    add({
      id: "ex-building-casing",
      source: "ex-buildings",
      type: "line",
      minzoom: ASSET_DETAIL_ZOOM,
      paint: {
        "line-color": "#fffdf8",
        "line-width": ["interpolate", ["linear"], ["zoom"], 10.5, 1.5, 15, 2.1, 17, 2.5],
        "line-opacity": 0.92,
      },
    });
    add({
      id: "ex-building-outline",
      source: "ex-buildings",
      type: "line",
      minzoom: ASSET_DETAIL_ZOOM,
      paint: {
        "line-color": "#172b3d",
        "line-width": ["interpolate", ["linear"], ["zoom"], 10.5, 0.8, 15, 1.1, 17, 1.35],
        "line-opacity": 0.96,
      },
    });
    const fail = (e: { error: Error; sourceId?: string }) => {
      if (e.sourceId?.startsWith("ex-"))
        warn(
          "Could not load " +
            e.sourceId.slice(3) +
            ". Check the API or map tile connection.",
        );
    };
    map.on("error", fail);
    focus(selected);
    return () => {
      popup.current?.remove();
      if (!map.getContainer().contains(map.getCanvas())) return;
      map.off("error", fail);
      if (map.getLayer("ex-shade")) map.removeLayer("ex-shade");
      if (map.getPitch() > 0) map.easeTo({ pitch: 0, bearing: 0, duration: 0 });
      ids.reverse().forEach((id) => {
        if (map.getLayer(id)) map.removeLayer(id);
      });
      sources.forEach((k) => {
        if (map.getSource("ex-" + k)) map.removeSource("ex-" + k);
      });
      if (map.getSource("ex-relief")) map.removeSource("ex-relief");
    };
  }, [map, data, styleRevision]);
  useEffect(() => {
    if (!map || !data) return;
    const current = buildingSourceState.current;
    if (current.map === map && current.mode === buildingColorMode) return;
    const source = map.getSource("ex-buildings") as GeoJSONSource | undefined;
    if (!source) return;
    source.setData(
      buildingColorMode === "susceptibility"
        ? "/api/exposure/layers/building-susceptibility"
        : "/api/exposure/layers/buildings",
    );
    buildingSourceState.current = { map, mode: buildingColorMode };
  }, [map, data, buildingColorMode, styleRevision]);
  useEffect(() => {
    if (!map || !visibleMap) return;
    const source = map.getSource("ex-reaches") as GeoJSONSource | undefined;
    source?.setData(visibleMap);
    if (selectedFeature.current)
      map.removeFeatureState(
        { source: "ex-reaches", id: selectedFeature.current },
        "selected",
      );
    if (selected)
      map.setFeatureState(
        { source: "ex-reaches", id: selected },
        { selected: true },
      );
    selectedFeature.current = selected || null;
    if (selected && !visibleMap.features.some(
      (feature) => feature.properties.reach_id === selected,
    ))
      select("");
    else
      focus(selected, three && !!selected);
  }, [map, visibleMap, selected, three, styleRevision]);
  useEffect(() => {
    if (!map) return;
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
    if (map.getLayer("ex-reaches"))
      map.setPaintProperty("ex-reaches", "fill-color", expr as unknown as Expr);
    if (map.getLayer("ex-selected"))
      map.setFilter("ex-selected", ["==", ["get", "reach_id"], selected]);
    for (const [k, v] of Object.entries({
      ...on,
      outline: on.reaches,
      selected: on.reaches,
      buildings: on.buildings && !three,
      blocks: on.buildings && three,
    })) {
      const id = "ex-" + k;
      if (map.getLayer(id))
        map.setLayoutProperty(id, "visibility", v ? "visible" : "none");
    }
    for (const id of ["ex-building-casing", "ex-building-outline", "ex-roads-casing"])
      if (map.getLayer(id)) {
        const buildingStroke = id !== "ex-roads-casing";
        map.setLayoutProperty(
          id,
          "visibility",
          (buildingStroke ? on.buildings && !three : on.roads) ? "visible" : "none",
        );
      }
    if (map.getLayer("ex-exposedRoads-casing"))
      map.setLayoutProperty(
        "ex-exposedRoads-casing",
        "visibility",
        on.exposedRoads ? "visible" : "none",
      );
    const buildingColor = buildingColorMode === "susceptibility"
      ? buildingSusceptibilityColor
      : buildingOverlapColor;
    if (map.getLayer("ex-buildings"))
      map.setPaintProperty("ex-buildings", "fill-color", buildingColor);
    if (map.getLayer("ex-blocks"))
      map.setPaintProperty("ex-blocks", "fill-extrusion-color", buildingColor);
  }, [
    map,
    data,
    on,
    metric,
    selected,
    three,
    lo,
    hi,
    buildingColorMode,
    buildingSusceptibilityColor,
    styleRevision,
  ]);
  useEffect(() => {
    if (!map?.getLayer("ex-reaches") || !data) return;
    if (terrain && !map.getSource("ex-relief"))
      map.addSource("ex-relief", {
        type: "raster-dem",
        encoding: "terrarium",
        tiles: [
          "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png",
        ],
        tileSize: 256,
        maxzoom: 13,
        attribution: "Elevation tiles © Mapzen / AWS Open Data",
      });
    if (terrain && !map.getLayer("ex-shade"))
      map.addLayer(
        {
          id: "ex-shade",
          type: "hillshade",
          source: "ex-relief",
          paint: {
            "hillshade-exaggeration": 0.6,
            "hillshade-shadow-color": "#192935",
            "hillshade-highlight-color": "#fff7e1",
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
  }, [map, data, terrain, styleRevision]);
  useEffect(() => {
    if (!map || !data || model) return;
    const click = (e: ml.MapMouseEvent) => {
      if (map.getCanvas().style.cursor === "crosshair") return;
      const hits = map.queryRenderedFeatures(e.point, {
        layers: [
          "ex-blocks",
          "ex-buildings",
          "ex-building-casing",
          "ex-exposedRoads-casing",
          "ex-roads-casing",
          "ex-exposedRoads",
          "ex-roads",
          "ex-reaches",
        ],
      });
      const asset = hits.find((h) => h.properties?.asset_id),
        assetProperties = asset?.properties as Record<string, unknown> | undefined,
        id = hits.find((h) => h.properties?.reach_id)?.properties.reach_id;
      const row = features?.find(
        (f) => f.properties.reach_id === id,
      )?.properties;
      if (!asset && !row) return;
      const el = document.createElement("div");
      el.className = "ex-popup";
      const section = (title: string) => {
        const group = document.createElement("section");
        group.className = "ex-popup-section";
        const heading = document.createElement("strong");
        heading.className = "ex-popup-heading";
        heading.textContent = title;
        group.append(heading);
        el.append(group);
        return group;
      };
      if (asset) {
        const isBuilding = asset.layer.id === "ex-buildings" ||
          asset.layer.id === "ex-blocks" || asset.layer.id === "ex-building-casing" ||
          asset.layer.id === "ex-building-outline";
        const group = section(isBuilding ? "Building footprint" : "Road segment");
        const fields = document.createElement("dl");
        fields.className = "ex-popup-fields";
        const addField = (label: string, value: unknown) => {
          const text = popupValue(value);
          if (!text) return;
          const pair = document.createElement("div");
          const term = document.createElement("dt");
          const description = document.createElement("dd");
          term.textContent = label;
          description.textContent = text;
          pair.append(term, description);
          fields.append(pair);
        };
        const preferred = isBuilding
          ? [
              "asset_id",
              "building",
              "exposure",
              "susceptibility_label",
              "susceptibility_class",
              "osm_time",
              "osm_version",
            ]
          : ["asset_id", "highway", "surface", "bridge", "tunnel", "osm_time", "osm_version"];
        for (const key of preferred) {
          if (assetProperties && key in assetProperties)
            addField(fieldLabel(key), assetProperties[key]);
        }
        const remaining = Object.entries(assetProperties ?? {})
          .filter(([key, value]) => !preferred.includes(key) && popupValue(value))
          .slice(0, 4);
        for (const [key, value] of remaining) addField(fieldLabel(key), value);
        group.append(fields);
        if (asset.layer.id === "ex-exposedRoads") {
          const note = document.createElement("p");
          note.className = "ex-popup-note";
          note.textContent = "This road section intersects the mapped impact area; this does not confirm damage.";
          group.append(note);
        } else if (assetProperties?.exposure === "No mapped overlap") {
          const note = document.createElement("p");
          note.className = "ex-popup-note";
          note.textContent = "No overlap in the mapped assessment; this is not proof that the asset was unaffected.";
          group.append(note);
        }
        if (isBuilding && assetProperties &&
            "susceptibility_class" in assetProperties) {
          const note = document.createElement("p");
          note.className = "ex-popup-note";
          note.textContent = assetProperties.susceptibility_label
            ? "Modelled class is sampled from the 30 m raster at this footprint's representative point; it is not a building damage assessment."
            : "No class is available at this footprint's representative point (outside model domain or raster NoData).";
          group.append(note);
        }
      }
      if (row) {
        select(id);
        const group = section(`${id} · ${Number(row.channel_km).toFixed(2)} km reach`);
        const fields = document.createElement("dl");
        fields.className = "ex-popup-fields";
        const reachFields: [string, string][] = [
          ["Analysis coverage", value(row, "coverage_pct")],
          ["Mapped impact area", value(row, "area_ha")],
          ["Buildings exposed / assessed",
            `${popupValue(row.buildings_exposed) ?? "—"} / ${popupValue(row.observed_buildings) ?? "—"}`],
          ["Building overlap rate", value(row, "building_exposure_pct")],
          ["Road length exposed / assessed",
            `${value(row, "roads_exposed_km")} / ${popupValue(row.observed_road_km) ?? "—"} km`],
          ["Road overlap rate", value(row, "road_exposure_pct")],
          ["Local Moran’s I", value(row, "local_i")],
          ["Adjusted local q", value(row, "local_q")],
          ["Local pattern", row.cluster ?? "Unavailable"],
        ];
        for (const [label, text] of reachFields) {
          const pair = document.createElement("div");
          const term = document.createElement("dt");
          const description = document.createElement("dd");
          term.textContent = label;
          description.textContent = text;
          pair.append(term, description);
          fields.append(pair);
        }
        group.append(fields);
      }
      if (suppressPopup) return;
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
  }, [map, data, model, suppressPopup]);
  if (!data) return <p role="status">{error || "Loading river analysis…"}</p>;
  return (
    <section className="ex-panel">
      <small>2026-08-26 UTC · OBSERVED IMPACT</small>
      <strong>Bhote Koshi–Trishuli</strong>
      <ScrollSelect label="Map indicator" value={metric}
        options={[
          ...Object.entries(indicators).map(([value, [label, unit]]) => ({ value, label: `${label} ${unit}`.trim() })),
          { value: "cluster", label: "Local spatial pattern" },
        ]}
        onChange={(value) => setMetric(value as Key | "cluster")}
      />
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
      <label className="reach-scrubber">
        <span>River reach <strong>{selected || "Entire corridor"}</strong></span>
        <input type="range" min={0} max={features?.length ?? 0} step={1}
          aria-label="River reach from upstream to downstream"
          aria-valuetext={selected || "Entire corridor"}
          value={(features?.findIndex((feature) => feature.properties.reach_id === selected) ?? -1) + 1}
          onChange={(event) => select(features?.[Number(event.currentTarget.value) - 1]?.properties.reach_id ?? "")}
        />
        <small>Entire corridor → downstream</small>
      </label>
      {selected && (
        <Link to={selectedReach === undefined
          ? `/analytics/exposure?reach=${encodeURIComponent(selected)}#reach-map`
          : `/?layers=1&reach=${encodeURIComponent(selected)}`}>
          {selectedReach === undefined ? "View reach analysis" : "Open reach on the main map"} →
        </Link>
      )}
      <ScrollSelect label="Building colors" value={buildingColorMode}
        options={[
          { value: "overlap", label: "Mapped flood overlap" },
          { value: "susceptibility", label: "Model susceptibility · 30 m", disabled: !susceptibilityClasses.length },
        ]}
        onChange={(value) => setBuildingColorMode(value as BuildingColorMode)}
      />
      {susceptibilityError && (
        <small role="status">{susceptibilityError}</small>
      )}
      {buildingColorMode === "susceptibility" && on.buildings && (
        <div
          className="ex-susceptibility-legend"
          role="group"
          aria-label="Building susceptibility classes"
        >
          <small>
            Raster class at each footprint’s representative point; not a
            building condition score.
          </small>
          <div className="ex-susceptibility-legend-items">
            {susceptibilityClasses.map((item) => (
              <span key={item.id}>
                <i style={{ background: item.color }} />
                {item.name}
              </span>
            ))}
            <span>
              <i style={{ background: "#87979f" }} />
              No data / outside model
            </span>
          </div>
        </div>
      )}
      {Object.entries(overlays).map(([name, label]) => {
        const k = name as keyof typeof on;
        return (
          <label key={k}>
            <i
              style={{
                background:
                  k === "buildings" &&
                  buildingColorMode === "susceptibility" &&
                  susceptibilityClasses.length
                    ? `linear-gradient(90deg, ${susceptibilityClasses.map((item) => item.color).join(", ")})`
                    : colors[k],
              }}
            />
            {label}
            <input
              type="checkbox"
              checked={on[k]}
              onChange={(event) => {
                const checked = event.currentTarget.checked;
                set((previous) => ({ ...previous, [k]: checked }));
              }}
            />
          </label>
        );
      })}
      <small>
        Roads are visible at corridor scale. Zoom to a reach to inspect
        building footprints (zoom {ASSET_DETAIL_ZOOM}+).{" "}
        {buildingColorMode === "overlap"
          ? "Overlap colors show mapped-impact intersections, not verified damage."
          : "Colors show modelled susceptibility at the footprint point; gray means outside the model domain or no raster class."}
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
        Mountain hillshade (2D)
        <input
          type="checkbox"
          checked={terrain}
          onChange={(event) => {
            warn("");
            relief(event.currentTarget.checked);
          }}
        />
      </label>
      {warning && <small role="alert">{warning}</small>}
    </section>
  );
}
