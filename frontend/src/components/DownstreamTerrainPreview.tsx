import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { Pause, Play, RotateCcw } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fmt } from "../lib/api";

type TerrainPoint = {
  distance_km: number;
  longitude: number;
  latitude: number;
  elevation_m: number | null;
};
type TerrainProfile = {
  source: string;
  direction: string;
  route_length_km: number;
  terrain_half_width_m: number;
  resolution_m: number;
  surface_coverage_pct: number;
  offsets_m: number[];
  surface_elevations_m: (number | null)[][];
  points: TerrainPoint[];
  interpretation: string;
};

function routeMarkerData(
  point: TerrainPoint | null,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: point
      ? [{
          type: "Feature",
          properties: { distance_km: point.distance_km },
          geometry: {
            type: "Point",
            coordinates: [point.longitude, point.latitude],
          },
        }]
      : [],
  };
}

const LONGITUDINAL_SCALE = 0.25;
const VALLEY_SCALE = 0.006;
const VERTICAL_SCALE = 3;
const VERTICAL_EXAGGERATION = VERTICAL_SCALE / LONGITUDINAL_SCALE;

function elevationY(elevation: number, minimum: number): number {
  return ((elevation - minimum) / 1000) * VERTICAL_SCALE;
}

export default function DownstreamTerrainPreview({
  map,
  selectedDistanceKm,
}: {
  map?: MapLibreMap;
  selectedDistanceKm?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const marker = useRef<THREE.Mesh | null>(null);
  const activePointRef = useRef<TerrainPoint | null>(null);
  const [profile, setProfile] = useState<TerrainProfile | null>(null);
  const [error, setError] = useState("");
  const [renderError, setRenderError] = useState("");
  const [loading, setLoading] = useState(true);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/exposure/river-profile", { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.detail || "River terrain profile unavailable.");
        setProfile(result as TerrainProfile);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : "River terrain profile unavailable.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const elevations = profile?.points
    .map((point) => point.elevation_m)
    .filter((height): height is number => height != null) ?? [];
  const minimumElevation = elevations.length ? Math.min(...elevations) : 0;
  const maximumElevation = elevations.length ? Math.max(...elevations) : 0;
  const activePoint = profile?.points[index];
  activePointRef.current = activePoint ?? null;

  useEffect(() => {
    if (!profile || selectedDistanceKm == null) return;
    let nearestIndex = 0;
    for (let pointIndex = 1; pointIndex < profile.points.length; pointIndex += 1) {
      if (
        Math.abs(profile.points[pointIndex].distance_km - selectedDistanceKm) <
        Math.abs(profile.points[nearestIndex].distance_km - selectedDistanceKm)
      ) nearestIndex = pointIndex;
    }
    setIndex(nearestIndex);
    setPlaying(false);
  }, [profile, selectedDistanceKm]);

  useEffect(() => {
    if (!map) return;
    const sourceId = "fs-analytics-downstream-position";
    const layerId = "fs-analytics-downstream-position-marker";
    const syncPosition = () => {
      if (!map.isStyleLoaded()) return;
      const data = routeMarkerData(activePointRef.current);
      const source = map.getSource(sourceId) as GeoJSONSource | undefined;
      if (source) source.setData(data);
      else map.addSource(sourceId, { type: "geojson", data });
      if (!map.getLayer(layerId)) {
        map.addLayer({
          id: layerId,
          type: "circle",
          source: sourceId,
          paint: {
            "circle-color": "#ffd166",
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 6, 14, 9],
            "circle-stroke-color": "#162b36",
            "circle-stroke-width": 2.5,
          },
        });
      }
    };
    syncPosition();
    map.on("style.load", syncPosition);
    return () => {
      map.off("style.load", syncPosition);
      if (map.getLayer(layerId)) map.removeLayer(layerId);
      if (map.getSource(sourceId)) map.removeSource(sourceId);
    };
  }, [map]);

  useEffect(() => {
    if (!map?.isStyleLoaded()) return;
    const source = map.getSource(
      "fs-analytics-downstream-position",
    ) as GeoJSONSource | undefined;
    source?.setData(routeMarkerData(activePoint ?? null));
  }, [map, activePoint]);

  useEffect(() => {
    if (!profile || !activePoint || !marker.current) return;
    if (activePoint.elevation_m == null) {
      marker.current.visible = false;
      return;
    }
    marker.current.visible = true;
    marker.current.position.set(
      activePoint.distance_km * LONGITUDINAL_SCALE,
      elevationY(activePoint.elevation_m, minimumElevation) + 0.12,
      0,
    );
  }, [profile, activePoint, minimumElevation]);

  useEffect(() => {
    if (!playing || !profile) return;
    const timer = window.setInterval(() => {
      setIndex((current) => Math.min(current + 1, profile.points.length - 1));
    }, 110);
    return () => window.clearInterval(timer);
  }, [playing, profile]);

  useEffect(() => {
    if (playing && profile && index >= profile.points.length - 1)
      setPlaying(false);
  }, [index, playing, profile]);

  useEffect(() => {
    if (!profile || !host.current || !elevations.length) return;
    const element = host.current;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#102c38");
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
      setRenderError("");
    } catch (cause) {
      setRenderError(
        cause instanceof Error
          ? `3D renderer unavailable: ${cause.message}`
          : "3D renderer unavailable in this browser.",
      );
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    element.replaceChildren(renderer.domElement);

    const rows = profile.surface_elevations_m.length;
    const columns = profile.offsets_m.length;
    const positions = new Float32Array(rows * columns * 3);
    const colors = new Float32Array(rows * columns * 3);
    const groundColor = new THREE.Color("#245c50");
    const ridgeColor = new THREE.Color("#d0b57b");
    const valid = profile.surface_elevations_m.flat().filter(
      (height): height is number => height != null,
    );
    const surfaceMin = Math.min(...valid);
    const surfaceMax = Math.max(...valid);
    profile.surface_elevations_m.forEach((row, rowIndex) => {
      row.forEach((height, columnIndex) => {
        const vertex = (rowIndex * columns + columnIndex) * 3;
        const distance =
          (profile.route_length_km * rowIndex) / Math.max(1, rows - 1);
        const offset = profile.offsets_m[columnIndex];
        const normalized = height == null
          ? 0
          : (height - surfaceMin) / Math.max(1, surfaceMax - surfaceMin);
        const color = groundColor.clone().lerp(ridgeColor, normalized);
        positions[vertex] = distance * LONGITUDINAL_SCALE;
        positions[vertex + 1] = height == null
          ? 0
          : ((height - minimumElevation) / 1000) * VERTICAL_SCALE;
        positions[vertex + 2] = offset * VALLEY_SCALE;
        colors[vertex] = color.r;
        colors[vertex + 1] = color.g;
        colors[vertex + 2] = color.b;
      });
    });

    const indices: number[] = [];
    for (let row = 0; row < rows - 1; row++) {
      for (let column = 0; column < columns - 1; column++) {
        const a = row * columns + column;
        const b = (row + 1) * columns + column;
        const c = row * columns + column + 1;
        const d = (row + 1) * columns + column + 1;
        if (
          profile.surface_elevations_m[row][column] == null ||
          profile.surface_elevations_m[row + 1][column] == null ||
          profile.surface_elevations_m[row][column + 1] == null ||
          profile.surface_elevations_m[row + 1][column + 1] == null
        )
          continue;
        indices.push(a, d, b, a, c, d);
      }
    }
    const terrainGeometry = new THREE.BufferGeometry();
    terrainGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(positions, 3),
    );
    terrainGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    terrainGeometry.setIndex(indices);
    terrainGeometry.computeVertexNormals();
    const terrain = new THREE.Mesh(
      terrainGeometry,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.94,
        metalness: 0,
        side: THREE.DoubleSide,
      }),
    );
    scene.add(terrain);

    const routePoints = profile.points.flatMap((point) =>
      point.elevation_m == null
        ? []
        : [
            new THREE.Vector3(
              point.distance_km * LONGITUDINAL_SCALE,
              elevationY(point.elevation_m, minimumElevation) + 0.08,
              0,
            ),
          ],
    );
    if (routePoints.length > 1) {
      const path = new THREE.CatmullRomCurve3(routePoints);
      const pathGeometry = new THREE.TubeGeometry(
        path,
        Math.max(120, routePoints.length * 2),
        0.075,
        7,
        false,
      );
      scene.add(
        new THREE.Mesh(
          pathGeometry,
          new THREE.MeshStandardMaterial({
            color: "#56e0ce",
            emissive: "#087c75",
            emissiveIntensity: 0.45,
            roughness: 0.38,
          }),
        ),
      );
    }

    const start = profile.points[0];
    const finish = profile.points[profile.points.length - 1];
    for (const [point, color] of [
      [start, "#f5d276"],
      [finish, "#ff8e63"],
    ] as const) {
      if (point.elevation_m == null) continue;
      const pin = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 12, 10),
        new THREE.MeshBasicMaterial({ color }),
      );
      pin.position.set(
        point.distance_km * LONGITUDINAL_SCALE,
        elevationY(point.elevation_m, minimumElevation) + 0.18,
        0,
      );
      scene.add(pin);
    }

    const markerMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 18, 14),
      new THREE.MeshStandardMaterial({
        color: "#ffd166",
        emissive: "#ff9b37",
        emissiveIntensity: 0.9,
        roughness: 0.28,
      }),
    );
    marker.current = markerMesh;
    const firstPoint = profile.points[0];
    if (firstPoint?.elevation_m != null)
      markerMesh.position.set(
        firstPoint.distance_km * LONGITUDINAL_SCALE,
        elevationY(firstPoint.elevation_m, minimumElevation) + 0.12,
        0,
      );
    scene.add(markerMesh);

    scene.add(new THREE.HemisphereLight("#e3f7ff", "#243d32", 2.1));
    const sun = new THREE.DirectionalLight("#fff1d2", 2.4);
    sun.position.set(-20, 35, 18);
    scene.add(sun);
    const grid = new THREE.GridHelper(
      Math.max(10, profile.route_length_km * LONGITUDINAL_SCALE),
      24,
      "#52727a",
      "#294854",
    );
    grid.position.set(
      (profile.route_length_km * LONGITUDINAL_SCALE) / 2,
      -0.08,
      0,
    );
    scene.add(grid);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 5;
    controls.maxDistance = 100;
    controls.maxPolarAngle = Math.PI * 0.49;
    const center = new THREE.Vector3(
      (profile.route_length_km * LONGITUDINAL_SCALE) / 2,
      elevationY(maximumElevation, minimumElevation) / 2,
      0,
    );
    controls.target.copy(center);
    camera.position.set(center.x + 8, center.y + 13, 30);
    camera.lookAt(center);

    const resize = () => {
      const { width, height } = element.getBoundingClientRect();
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    let frame = 0;
    const render = () => {
      controls.update();
      renderer.render(scene, camera);
      frame = window.requestAnimationFrame(render);
    };
    render();

    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material)
            ? object.material
            : [object.material];
          materials.forEach((material) => material.dispose());
        }
      });
      renderer.dispose();
      marker.current = null;
      element.replaceChildren();
    };
  }, [profile, elevations.length, minimumElevation, maximumElevation]);

  if (loading) return <p role="status">Sampling terrain along the river…</p>;
  if (error) return <p role="alert">{error}</p>;
  if (!profile || !activePoint) return <p role="alert">No terrain profile is available.</p>;

  return (
    <div className="ex-terrain-preview">
      <div className="ex-terrain-layout">
        <div className="ex-terrain-visual">
          <div
            ref={host}
            className="ex-terrain-canvas"
            role="img"
            aria-label="Interactive three-dimensional terrain strip with the mapped river centerline highlighted"
          />
          {renderError && <p role="alert">{renderError}</p>}
          <div className="ex-terrain-legend" aria-label="Terrain elevation color ramp">
            <span>Lower terrain</span>
            <i />
            <span>Higher terrain</span>
          </div>
          <p className="ex-terrain-caption">
            {profile.resolution_m} m DEM from {profile.source}; the terrain strip
            is {profile.terrain_half_width_m * 2} m wide. Vertical relief is
            exaggerated {VERTICAL_EXAGGERATION}×; valley width is not to scale.
            Drag to rotate and scroll to zoom.
          </p>
        </div>
        <aside className="ex-terrain-control-panel">
          <p className="ex-terrain-context">
            The marker follows the river centerline and moves on the map and
            elevation profile. It shows terrain elevation—not simulated water
            depth, speed, or flood flow.
          </p>
          <div className="ex-terrain-stats">
            <div>
              <span>DOWNSTREAM POSITION</span>
              <strong>{fmt(activePoint.distance_km, 1)} km</strong>
            </div>
            <div>
              <span>TERRAIN ELEVATION</span>
              <strong>
                {activePoint.elevation_m == null
                  ? "Unavailable"
                  : `${fmt(activePoint.elevation_m, 0)} m`}
              </strong>
            </div>
            <div>
              <span>ROUTE LENGTH</span>
              <strong>{fmt(profile.route_length_km, 2)} km</strong>
            </div>
          </div>
          <div className="ex-terrain-controls">
            <div className="ex-terrain-actions">
              <button
                className="button secondary"
                onClick={() => {
                  if (index >= profile.points.length - 1) setIndex(0);
                  setPlaying(!playing);
                }}
              >
                {playing ? <Pause size={15} /> : <Play size={15} />}
                {playing ? "Pause path" : "Play downstream path"}
              </button>
              <button
                className="button secondary"
                onClick={() => {
                  setPlaying(false);
                  setIndex(0);
                }}
                aria-label="Reset downstream position"
              >
                <RotateCcw size={15} />
                Reset
              </button>
            </div>
            <label htmlFor="terrain-position">
              Route position
              <input
                id="terrain-position"
                type="range"
                min="0"
                max={profile.points.length - 1}
                value={index}
                aria-label="Route position along the mapped river"
                aria-valuetext={`${fmt(activePoint.distance_km, 1)} km downstream; ${
                  activePoint.elevation_m == null
                    ? "elevation unavailable"
                    : `${fmt(activePoint.elevation_m, 0)} metres elevation`
                }`}
                onChange={(event) => {
                  setPlaying(false);
                  setIndex(Number(event.target.value));
                }}
              />
            </label>
          </div>
        </aside>
      </div>
      <div className="ex-terrain-profile-labels">
        <span>DEM elevation above sea level (m)</span>
        <span>Distance downstream (km) →</span>
      </div>
      <div className="ex-terrain-profile">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={profile.points}
            margin={{ top: 10, right: 12, bottom: 4, left: 3 }}
          >
            <CartesianGrid stroke="#849aa533" vertical={false} />
            <XAxis
              type="number"
              dataKey="distance_km"
              domain={[0, profile.route_length_km]}
              tick={{ fontSize: 10, fill: "currentColor" }}
              tickFormatter={(value: number) => `${value.toFixed(0)} km`}
            />
            <YAxis
              width={54}
              domain={["dataMin - 50", "dataMax + 50"]}
              tick={{ fontSize: 10, fill: "currentColor" }}
              tickFormatter={(value: number) => `${value.toFixed(0)} m`}
            />
            <Tooltip
              contentStyle={{ color: "#173440" }}
              labelFormatter={(value) => `${fmt(Number(value), 2)} km downstream`}
              formatter={(value) => [
                value == null ? "Unavailable" : `${fmt(Number(value), 1)} m`,
                "DEM elevation",
              ]}
            />
            <ReferenceLine
              x={activePoint.distance_km}
              stroke="#d39b2d"
              strokeDasharray="4 3"
            />
            <Line
              type="monotone"
              dataKey="elevation_m"
              name="DEM elevation"
              stroke="#167e7d"
              strokeWidth={2.5}
              dot={false}
              activeDot={{ r: 4 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="ex-terrain-endpoints">
        <span>Upstream · Rasuwagadhi · 0 km</span>
        <span>Downstream · Galchhi · {fmt(profile.route_length_km, 1)} km</span>
      </div>
      <p className="ex-terrain-disclaimer">
        {profile.interpretation} Terrain beside the channel is visual context;
        the mesh is not to geographic scale.
      </p>
    </div>
  );
}
