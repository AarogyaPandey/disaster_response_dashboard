import { lazy, Suspense, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BarChart3, Download, Map, Building2, Route, Mountain } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  Cell,
  ZAxis,
} from "recharts";
import { Metric, Notice, PageHeader, SectionHead } from "../components/UI";
import ActiveLayerSummary from "../components/ActiveLayerSummary";
import ExposurePanel from "../components/ExposurePanel";
import FloodResearchInsights from "../components/FloodResearchInsights";
import MapView from "../components/MapView";
import { fmt } from "../lib/api";
import { indicators, ramp, useReport, value, type Key } from "../lib/exposure";

const DownstreamTerrainPreview = lazy(
  () => import("../components/DownstreamTerrainPreview"),
);

export default function Analytics() {
  const deck = useRef<HTMLDialogElement>(null);
  const [slide, show] = useState(0);
  const { data, error } = useReport();
  const [key, choose] = useState<Key>("building_exposure_pct");
  const [minimumCoverage, setMinimumCoverage] = useState(0);
  const [showTerrainPreview, setShowTerrainPreview] = useState(false);
  const [analyticsMap, setAnalyticsMap] =
    useState<import("maplibre-gl").Map>();
  if (!data) return <>
    <FloodResearchInsights />
    <Notice>{error || "Loading reach statistics…"}</Notice>
  </>;
  const rows = data.map.features.map((f) => f.properties),
    filteredRows = rows.filter(
      (row) => (row.coverage_pct ?? 0) >= minimumCoverage,
    ),
    s = data.summary,
    g = s.global;
  const [label, unit] = indicators[key];
  const missing = filteredRows
    .filter((r) => r[key] == null)
    .map((r) => r.reach_id);
  const scatterRows = filteredRows.filter(
    (r) =>
      r.coverage_pct != null &&
      r.building_exposure_pct != null &&
      r.observed_buildings != null,
  );
  const metricValues = filteredRows
    .map((row) => row[key])
    .filter((value): value is number => value != null && Number.isFinite(value));
  const minValue = Math.min(...metricValues);
  const maxValue = Math.max(...metricValues);
  const metricColor = (value: number | null) => {
    if (value == null || !Number.isFinite(value)) return "#b9c3c6";
    if (maxValue === minValue) return ramp[2];
    const bucket = Math.min(
      ramp.length - 1,
      Math.floor(((value - minValue) / (maxValue - minValue)) * ramp.length),
    );
    return ramp[bucket];
  };
  function csv() {
    const cols = Array.from(
      new Set(rows.flatMap((r) => Object.keys(r))),
    ).filter((k) => !k.startsWith("focus_")) as (keyof (typeof rows)[number])[];
    const body = [
      cols.join(","),
      ...rows.map((r) =>
        cols.map((k) => (r[k] == null ? "" : JSON.stringify(r[k]))).join(","),
      ),
    ].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([body], { type: "text/csv;charset=utf-8" }),
    );
    a.download = "reach_statistics.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const peak = rows
    .filter((r) => r.buildings_exposed != null)
    .sort((a, b) => b.buildings_exposed! - a.buildings_exposed!)[0];
  const slides = [
    [
      "Observation domain",
      fmt(s.coverage_pct, 2) + "% of the corridor was assessed",
      s.covered_reaches +
        " of " +
        rows.length +
        " reaches intersect UNOSAT coverage. Areas outside coverage remain unknown.",
    ],
    [
      "Infrastructure exposure",
      fmt(s.exposed_buildings) + " unique building footprints",
      fmt(s.observed_buildings) +
        " footprints intersect the assessed area. " +
        fmt(s.exposed_road_km, 2) +
        " km of roads and tracks overlap mapped impact. These are potential exposures.",
    ],
    [
      "Downstream variation",
      peak
        ? peak.reach_id + " has the largest exposed building count"
        : "No building counts available",
      peak
        ? fmt(peak.buildings_exposed) +
          " of " +
          fmt(peak.observed_buildings) +
          " assessed footprints overlap mapped impact (" +
          value(peak, "building_exposure_pct") +
          "). Compare counts alongside percentages and coverage."
        : "Review coverage before comparing reaches.",
    ],
    [
      "Spatial dependence",
      "Global Moran’s I = " + fmt(g.statistic, 4),
      "Two-sided permutation p = " +
        fmt(g.p, 4) +
        " across " +
        g.n +
        " eligible reaches. " +
        rows.filter((r) => r.local_q != null && r.local_q <= 0.05).length +
        " local tests pass the 5% adjusted threshold. The short river sequence limits statistical power.",
    ],
    [
      "Interpretation",
      "Where should field checks begin?",
      "Use high exposure and incomplete coverage to identify places for follow-up. Check bridges, road access and building condition independently. The 3D terrain path marker shows route position only; water depth and velocity are not simulated.",
    ],
  ];
  return (
    <>
      <dialog
        ref={deck}
        className="ex-deck"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight")
            show(Math.min(slides.length - 1, slide + 1));
          if (e.key === "ArrowLeft") show(Math.max(0, slide - 1));
        }}
      >
        <small>
          BHOTE KOSHI–TRISHULI / 26 AUG 2026 · {slide + 1} OF {slides.length}
        </small>
        <h3>{slides[slide][0]}</h3>
        <h2>{slides[slide][1]}</h2>
        <p>{slides[slide][2]}</p>
        {slide === 2 && (
          <div className="ex-bars" aria-label="Exposed buildings by reach">
            {rows.map((r) => (
              <div
                key={r.reach_id}
                title={r.reach_id + " · " + fmt(r.buildings_exposed)}
              >
                <div
                  style={{
                    height:
                      (100 * (r.buildings_exposed || 0)) /
                        Math.max(1, peak?.buildings_exposed || 0) +
                      "px",
                  }}
                />
                {r.reach_id.slice(1)}
                {r.buildings_exposed == null ? "*" : ""}
              </div>
            ))}
          </div>
        )}
        {slide === 2 && <small>* Unavailable</small>}
        <footer>UNOSAT · © OpenStreetMap contributors · ODbL 1.0</footer>
        <button disabled={!slide} onClick={() => show(slide - 1)}>
          Previous
        </button>
        <button
          disabled={slide === slides.length - 1}
          onClick={() => show(slide + 1)}
        >
          Next
        </button>
        <button onClick={() => deck.current?.close()}>Close</button>
      </dialog>
      <FloodResearchInsights />
      <PageHeader
        eyebrow="BHOTE KOSHI–TRISHULI   /   26 AUG 2026"
        title="Flood exposure along the river"
        subtitle="Follow the corridor downstream from Rasuwagadhi to Galchhi. The 17 rows are sequential river reaches—not model folds—and 16 intersect assessed coverage. Exposure indicates mapped overlap, not verified damage."
        action={
          <>
            <button
              className="button secondary"
              onClick={() => {
                show(0);
                deck.current?.showModal();
              }}
            >
              Present results
            </button>{" "}
            <button className="button secondary" onClick={csv}>
              <Download size={16} /> Export CSV
            </button>
          </>
        }
      />
      <div className="metrics-grid analytics-metrics">
        <Metric
          label="Corridor coverage"
          value={fmt(s.coverage_pct, 2) + "%"}
          note={
            s.covered_reaches +
            " of " +
            rows.length +
            " reaches at least partly observed"
          }
          icon={<Map size={18} />}
        />
        <Metric
          label="Exposed buildings"
          value={fmt(s.exposed_buildings)}
          note={
            "Unique footprints among " + fmt(s.observed_buildings) + " assessed"
          }
          icon={<Building2 size={18} />}
        />
        <Metric
          label="Exposed road length"
          value={
            s.exposed_road_km == null ? "—" : fmt(s.exposed_road_km, 2) + " km"
          }
          note="Includes tracks and service roads"
          icon={<Route size={18} />}
        />
        <Metric
          label="Mapped impact"
          value={s.impact_ha == null ? "—" : fmt(s.impact_ha, 1) + " ha"}
          note="Within the assessed corridor"
          icon={<BarChart3 size={18} />}
        />
      </div>
      <section className="panel ex-card ex-coverage-filter">
        <SectionHead
          title="Filter the reach view by assessment coverage"
          subtitle="The filter updates the profile, scatter plot, results table, and map. Corridor totals and R-computed spatial tests remain unchanged."
        />
        <label className="ex-coverage-control" htmlFor="minimum-coverage">
          <span>
            Minimum coverage <strong>{minimumCoverage}%</strong>
          </span>
          <input
            id="minimum-coverage"
            type="range"
            min="0"
            max="100"
            step="5"
            value={minimumCoverage}
            onChange={(event) =>
              setMinimumCoverage(Number(event.target.value))
            }
          />
        </label>
        <p className="ex-filter-summary" aria-live="polite">
          Showing {filteredRows.length} of {rows.length} reaches. This is a
          descriptive subset only; Moran’s I and adjusted local tests are not
          recalculated by this filter. CSV export retains all reaches.
        </p>
      </section>
      <div className="ex-analytics-map-grid">
        <section className="panel ex-card ex-analytics-map">
          <SectionHead
            title="Reach exposure map"
            subtitle="Satellite context with the same coverage filter; select a reach to inspect mapped attributes."
          />
          <MapView
            height={470}
            basemap="satellite"
            onReady={setAnalyticsMap}
          />
        </section>
        <section className="panel ex-card ex-analytics-map-controls">
          <SectionHead
            title="Map layers and reach details"
            subtitle="Select an indicator, toggle infrastructure layers, or zoom to one of the visible reaches."
          />
          <ExposurePanel
            map={analyticsMap}
            model={false}
            minCoverage={minimumCoverage}
          />
        </section>
      </div>
      <section className="panel ex-card ex-terrain-card">
        <SectionHead
          title="3D downstream terrain path"
          subtitle="An amber route marker moves in sync across the map, terrain and elevation profile. It follows the mapped river centerline—not simulated water, flood depth, or velocity."
        />
        {showTerrainPreview ? (
          <>
            <button
              className="button secondary ex-terrain-close"
              onClick={() => setShowTerrainPreview(false)}
            >
              Close terrain preview
            </button>
            <Suspense fallback={<p role="status">Loading 3D terrain renderer…</p>}>
              <DownstreamTerrainPreview map={analyticsMap} />
            </Suspense>
          </>
        ) : (
          <div className="ex-terrain-launch">
            <p>
              Explore the sampled channel elevation from Rasuwagadhi toward
              Galchhi. Orbit and zoom the terrain, or play the downstream
              position marker alongside its elevation profile.
            </p>
            <button
              className="button secondary"
              onClick={() => setShowTerrainPreview(true)}
            >
              <Mountain size={16} />
              Load interactive 3D terrain
            </button>
          </div>
        )}
      </section>
      <section className="panel ex-card">
        <SectionHead
          title="Downstream profile · sequential reaches, not folds"
          subtitle="Select a bar or reach ID to open the map. Model validation uses five separate spatial cross-validation folds."
          link={{ label: "Open flood map", to: `/?flood=1&metric=${key}` }}
        />
        <select
          aria-label="Chart indicator"
          value={key}
          onChange={(e) => choose(e.target.value as Key)}
        >
          {Object.entries(indicators).map(([k, [l, u]]) => (
            <option key={k} value={k}>
              {l} {u}
            </option>
          ))}
        </select>
        <div className="ex-scroll">
          {filteredRows.length ? <div style={{ height: 290, minWidth: 610 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={filteredRows}
                margin={{ top: 18, right: 12, left: 0, bottom: 8 }}
              >
                <CartesianGrid vertical={false} stroke="#849aa533" />
                <XAxis
                  dataKey="reach_id"
                  interval={0}
                  tick={{ fontSize: 11, fill: "currentColor" }}
                />
                <YAxis
                  unit={unit === "%" ? "%" : ""}
                  tick={{ fontSize: 11, fill: "currentColor" }}
                />
                <Tooltip
                  contentStyle={{ color: "#173440" }}
                  formatter={(v) => [fmt(Number(v), 4) + " " + unit, label]}
                />
                <Bar
                  dataKey={key}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={46}
                  cursor="pointer"
                  onClick={(r) => {
                    location.href =
                      "/?flood=1&metric=" + key + "&reach=" + r.reach_id;
                  }}
                >
                  {filteredRows.map((r) => (
                    <Cell
                      key={r.reach_id}
                      fill={metricColor(r[key])}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div> : <p className="table-empty">No reaches meet this coverage threshold.</p>}
        </div>
        {missing.length > 0 && (
          <p>
            Unavailable for this indicator · {missing.join(", ")}. Blank values
            are excluded from comparisons.
          </p>
        )}
      </section>
      <section className="panel ex-card">
        <SectionHead
          title="Coverage and building exposure"
          subtitle="Each point is a reach; point size represents the assessed building count. Select a point to open its map popup."
        />
        {scatterRows.length ? (
          <div className="ex-scatter-chart">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 16, right: 24, bottom: 18, left: 8 }}>
                <CartesianGrid stroke="#849aa533" />
                <XAxis
                  type="number"
                  dataKey="coverage_pct"
                  name="Assessment coverage"
                  unit="%"
                  domain={[0, 100]}
                  tick={{ fontSize: 11, fill: "currentColor" }}
                />
                <YAxis
                  type="number"
                  dataKey="building_exposure_pct"
                  name="Building overlap"
                  unit="%"
                  domain={[0, 100]}
                  tick={{ fontSize: 11, fill: "currentColor" }}
                />
                <ZAxis
                  type="number"
                  dataKey="observed_buildings"
                  name="Assessed buildings"
                  range={[55, 330]}
                />
                <Tooltip
                  cursor={{ strokeDasharray: "3 3" }}
                  contentStyle={{ color: "#173440" }}
                  formatter={(v, name) => [
                    name === "Assessed buildings"
                      ? fmt(Number(v))
                      : fmt(Number(v), 2) + "%",
                    name,
                  ]}
                  labelFormatter={(_, payload) =>
                    payload?.[0]?.payload?.reach_id ?? "Reach"
                  }
                />
                <Scatter
                  name="Reach"
                  data={scatterRows}
                  fill="#167e7d"
                  stroke="#ffffff"
                  strokeWidth={1.5}
                  cursor="pointer"
                  onClick={(point) => {
                    if (point?.reach_id)
                      location.href = "/?flood=1&reach=" + point.reach_id;
                  }}
                />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="table-empty">
            No reaches with both coverage and building estimates meet this
            threshold.
          </p>
        )}
      </section>
      <section className="panel ex-card">
        <SectionHead
          title="Do neighbouring reaches have similar building exposure rates?"
          subtitle="Exploratory Global Moran’s I · consecutive river reaches"
        />
        {g.statistic == null ? (
          <p>Insufficient connected variation for a test.</p>
        ) : (
          <>
            <div className="ex-stats">
              {[
                ["Global I", fmt(g.statistic, 4)],
                ["Expected I", fmt(g.expected, 4)],
                ["Two-sided p", fmt(g.p, 4)],
                ["Eligible reaches", g.n],
              ].map(([k, v]) => (
                <div key={k}>
                  {k}
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
            <p>
              {(g.p ?? 1) <= 0.05
                ? "The observed pattern differs from random reassignment at the 5% level."
                : "The test found insufficient evidence of a departure from random reassignment at the 5% level."}{" "}
              Based on {fmt(g.permutations)} permutations. Missing reaches break
              the neighbour chain.
            </p>
          </>
        )}
        <p>
          Local results use exact conditional tests and Benjamini–Hochberg
          adjustment across eligible reaches. Only q ≤ 0.05 receives a cluster
          or outlier label. Small samples and uneven coverage limit
          interpretation.
        </p>
        <Link to="/?flood=1&clusters=1">View local patterns on the map →</Link>
      </section>
      <section className="panel table-panel">
        <SectionHead
          title={`Reach results · ${filteredRows.length} shown`}
          subtitle="A footprint crossing a boundary can appear in two rows. The corridor total counts it once. A dash means unavailable; the current view uses the coverage filter above."
        />
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Reach",
                  "Coverage %",
                  "Impact ha",
                  "Buildings exposed / assessed",
                  "Building %",
                  "Road km exposed / assessed",
                  "Road %",
                  "Local I",
                  "Local p",
                  "Adjusted q",
                  "Local pattern",
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredRows.length ? filteredRows.map((r) => (
                <tr key={r.reach_id}>
                  <td>
                    <Link to={"/?flood=1&reach=" + r.reach_id}>
                      {r.reach_id}
                    </Link>
                  </td>
                  <td>{fmt(r.coverage_pct, 2)}</td>
                  <td>{fmt(r.area_ha, 2)}</td>
                  <td>
                    {fmt(r.buildings_exposed)} / {fmt(r.observed_buildings)}
                  </td>
                  <td>{fmt(r.building_exposure_pct, 2)}</td>
                  <td>
                    {fmt(r.roads_exposed_km, 2)} / {fmt(r.observed_road_km, 2)}
                  </td>
                  <td>{fmt(r.road_exposure_pct, 2)}</td>
                  <td>{value(r, "local_i")}</td>
                  <td>{fmt(r.local_p, 4)}</td>
                  <td>{value(r, "local_q")}</td>
                  <td>{r.cluster}</td>
                </tr>
              )) : <tr><td className="table-empty" colSpan={11}>No reaches meet this coverage threshold.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      <ActiveLayerSummary />
      <Notice>
        UNOSAT satellite interpretation · 26–27 August 2026. Infrastructure ©
        OpenStreetMap contributors, ODbL 1.0 · 25 August 2026 Nepal snapshot.
      </Notice>
    </>
  );
}
