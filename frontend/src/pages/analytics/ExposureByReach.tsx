import { useState } from "react";
import { Link } from "react-router-dom";
import { Download } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ErrorBar,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import MapView from "../../components/MapView";
import ExposurePanel from "../../components/ExposurePanel";
import DownstreamTerrainPreview from "../../components/DownstreamTerrainPreview";
import ReachSourcesPanel from "../../components/ReachSourcesPanel";
import ReachWeatherPanel from "../../components/ReachWeatherPanel";
import { Notice, SectionHead } from "../../components/UI";
import { fmt } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import { indicators, ramp, value } from "../../lib/exposure";
import { useAnalytics } from "../Analytics";

export default function ExposureByReach() {
  const {
    rows,
    filteredRows,
    minimumCoverage,
    setMinimumCoverage,
    selectedReach,
    setSelectedReach,
    metric,
    setMetric,
  } = useAnalytics();
  const [map, setMap] = useState<import("maplibre-gl").Map>();
  const [showTerrain, setShowTerrain] = useState(false);
  const selected = rows.find((row) => row.reach_id === selectedReach);
  const [label, unit] = indicators[metric];
  const values = filteredRows
    .map((row) => row[metric])
    .filter((item): item is number => item != null && Number.isFinite(item));
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 0;
  const channelDistance = selected?.channel_km ?? 0;
  const chartRows = filteredRows.map((row) => {
    const interval = metric === "building_exposure_pct"
      ? [row.building_exposure_ci_lower_pct, row.building_exposure_ci_upper_pct]
      : metric === "road_asset_exposure_pct"
        ? [row.road_asset_exposure_ci_lower_pct, row.road_asset_exposure_ci_upper_pct]
        : [null, null];
    const estimate = row[metric];
    return {
      ...row,
      uncertainty: estimate == null || interval[0] == null || interval[1] == null
        ? [0, 0]
        : [Math.max(0, estimate - interval[0]), Math.max(0, interval[1] - estimate)],
    };
  });
  const intervalLabel = (lower: number | null, upper: number | null) =>
    lower == null || upper == null ? "Unavailable" : `${fmt(lower, 1)}% to ${fmt(upper, 1)}%`;

  const selectReach = (reachId: string) => {
    setSelectedReach(reachId);
  };

  return (
    <div className="analytics-tab-content">
      <section className="panel analytics-filter">
        <SectionHead
          title="Assessment coverage filter"
          subtitle="This descriptive filter updates the chart, table, and map; corridor totals and spatial tests remain unchanged."
        />
        <label htmlFor="analytics-coverage">
          Minimum coverage <strong>{minimumCoverage}%</strong>
        </label>
        <input
          id="analytics-coverage"
          type="range"
          min={0}
          max={100}
          step={5}
          value={minimumCoverage}
          onChange={(event) => setMinimumCoverage(Number(event.target.value))}
        />
        <p aria-live="polite">
          Showing {filteredRows.length} of {rows.length} reaches. CSV export
          retains all reaches.
        </p>
      </section>

      <section className="panel analytics-chart-card">
        <div className="analytics-chart-heading">
          <SectionHead
            title="Exposure by reach"
            subtitle="Select a bar to synchronize the map, details, terrain position, and table."
          />
          <button
            type="button"
            className="button secondary analytics-download-button"
            disabled={!chartRows.length}
            onClick={() => downloadCsv(
              `exposure_by_reach_${metric}.csv`,
              chartRows.map((row) => ({
                Reach: row.reach_id,
                Indicator: label,
                Value: row[metric],
                Unit: unit,
                "Assessment coverage (%)": row.coverage_pct,
                "95% confidence interval lower (%)": metric === "building_exposure_pct"
                  ? row.building_exposure_ci_lower_pct
                  : metric === "road_asset_exposure_pct"
                    ? row.road_asset_exposure_ci_lower_pct
                    : null,
                "95% confidence interval upper (%)": metric === "building_exposure_pct"
                  ? row.building_exposure_ci_upper_pct
                  : metric === "road_asset_exposure_pct"
                    ? row.road_asset_exposure_ci_upper_pct
                    : null,
              })),
            )}
          >
            <Download size={15} /> Download chart CSV
          </button>
        </div>
        <label className="analytics-select">
          Indicator
          <select
            value={metric}
            onChange={(event) => setMetric(event.target.value as keyof typeof indicators)}
          >
            {Object.entries(indicators).map(([key, [title, suffix]]) => (
              <option key={key} value={key}>{title} {suffix}</option>
            ))}
          </select>
        </label>
        {filteredRows.length ? (
          <div className="analytics-bar-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartRows} margin={{ top: 16, right: 18, bottom: 8, left: 8 }}>
                <CartesianGrid vertical={false} stroke="var(--fs-line)" />
                <XAxis dataKey="reach_id" tick={{ fontSize: 11 }} />
                <YAxis unit={unit === "%" ? "%" : ""} tick={{ fontSize: 11 }} />
                <Tooltip
                  formatter={(item) => [`${fmt(Number(item), 3)} ${unit}`, label]}
                  contentStyle={{ color: "var(--fs-ink)" }}
                />
                <Bar
                  dataKey={metric}
                  cursor="pointer"
                  radius={[4, 4, 0, 0]}
                  onClick={(entry) => {
                    if (entry?.reach_id) selectReach(entry.reach_id);
                  }}
                >
                  {(metric === "building_exposure_pct" || metric === "road_asset_exposure_pct") && (
                    <ErrorBar
                      dataKey="uncertainty"
                      direction="y"
                      width={5}
                      stroke="var(--fs-ink)"
                    />
                  )}
                  {filteredRows.map((row) => {
                    const value = row[metric];
                    const color = value == null || !Number.isFinite(value)
                      ? "#9ba9ad"
                      : max === min
                        ? ramp[2]
                        : ramp[Math.min(ramp.length - 1, Math.floor(((value - min) / (max - min)) * ramp.length))];
                    return (
                      <Cell
                        key={row.reach_id}
                        fill={color}
                        stroke={row.reach_id === selectedReach ? "var(--fs-ink)" : "none"}
                        strokeWidth={row.reach_id === selectedReach ? 2 : 0}
                      />
                    );
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : <p className="table-empty">No reaches meet this coverage threshold.</p>}
      </section>

      <div className="analytics-map-grid">
        <section className="panel analytics-map-card">
          <SectionHead
            title="Reach map"
            subtitle="Click a reach or choose one in the layer controls to inspect its mapped attributes."
          />
          <MapView height={450} basemap="satellite" onReady={setMap} />
        </section>
        <section className="panel analytics-map-controls">
          <SectionHead title="Map layers and reach details" />
          <ExposurePanel
            map={map}
            model={false}
            minCoverage={minimumCoverage}
            selectedReach={selectedReach}
            onSelectedReachChange={selectReach}
          />
        </section>
      </div>

      <section className="panel analytics-detail">
        <SectionHead title={selected ? `${selected.reach_id} · reach details` : "Reach details"} />
        {selected ? (
          <dl>
            <div><dt>Assessment coverage</dt><dd>{value(selected, "coverage_pct")}</dd></div>
            <div>
              <dt>Buildings exposed / assessed · 95% Wilson CI</dt>
              <dd>
                {fmt(selected.buildings_exposed)} / {fmt(selected.observed_buildings)} ·{" "}
                {value(selected, "building_exposure_pct")} ·{" "}
                {intervalLabel(selected.building_exposure_ci_lower_pct, selected.building_exposure_ci_upper_pct)}
              </dd>
            </div>
            <div>
              <dt>Road length exposed / assessed</dt>
              <dd>{fmt(selected.roads_exposed_km, 2)} / {fmt(selected.observed_road_km, 2)} km · {value(selected, "road_exposure_pct")}</dd>
            </div>
            <div>
              <dt>Road ways exposed / assessed · 95% Wilson CI</dt>
              <dd>
                {fmt(selected.road_assets_exposed)} / {fmt(selected.road_assets_assessed)} ·{" "}
                {value(selected, "road_asset_exposure_pct")} ·{" "}
                {intervalLabel(selected.road_asset_exposure_ci_lower_pct, selected.road_asset_exposure_ci_upper_pct)}
              </dd>
            </div>
            <div><dt>Mapped impact area · per river km</dt><dd>{value(selected, "area_ha")} · {value(selected, "impact_ha_per_channel_km")}</dd></div>
            <div><dt>Buildings exposed per river km</dt><dd>{value(selected, "buildings_exposed_per_channel_km")}</dd></div>
            <div><dt>Exposed road km per river km</dt><dd>{value(selected, "roads_exposed_km_per_channel_km")}</dd></div>
            <div>
              <dt>Elevation mean and range</dt>
              <dd>
                {fmt(selected.elevation_mean_m, 0)} m · {fmt(selected.elevation_min_m, 0)} to{" "}
                {fmt(selected.elevation_max_m, 0)} m
              </dd>
            </div>
            <div><dt>Mean slope</dt><dd>{fmt(selected.slope_mean_deg, 2)}°</dd></div>
            <div><dt>Mean valley width</dt><dd>{fmt(selected.valley_width_mean_m, 0)} m</dd></div>
            <div><dt>Mean channel gradient</dt><dd>{fmt(selected.channel_gradient_mean, 4)} ratio</dd></div>
            <div><dt>Local spatial pattern</dt><dd>{selected.cluster || "Unavailable"}</dd></div>
          </dl>
        ) : (
          <p>Select a reach in the chart, map, or table to see its metrics here.</p>
        )}
      </section>

      <section className="panel analytics-table-card">
        <SectionHead
          title={`Reach results · ${filteredRows.length} shown`}
          subtitle="A footprint crossing a reach boundary can appear in more than one row; corridor totals count unique footprints."
        />
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {["Reach", "Coverage", "Buildings", "Roads", "Impact", "Spatial pattern"].map((heading) => <th key={heading}>{heading}</th>)}
              </tr>
            </thead>
            <tbody>
              {filteredRows.length ? filteredRows.map((row) => (
                <tr key={row.reach_id} className={row.reach_id === selectedReach ? "is-selected" : ""}>
                  <td><button type="button" onClick={() => selectReach(row.reach_id)}>{row.reach_id}</button></td>
                    <td>{fmt(row.coverage_pct, 2)}%</td>
                    <td>
                      {fmt(row.buildings_exposed)} / {fmt(row.observed_buildings)}
                      <small>{value(row, "building_exposure_pct")} · CI {intervalLabel(row.building_exposure_ci_lower_pct, row.building_exposure_ci_upper_pct)}</small>
                      <small>{value(row, "buildings_exposed_per_channel_km")} per river km</small>
                    </td>
                    <td>
                      {fmt(row.roads_exposed_km, 2)} / {fmt(row.observed_road_km, 2)} km
                      <small>Length share {value(row, "road_exposure_pct")}</small>
                      <small>Way share {value(row, "road_asset_exposure_pct")} · CI {intervalLabel(row.road_asset_exposure_ci_lower_pct, row.road_asset_exposure_ci_upper_pct)}</small>
                      <small>{value(row, "roads_exposed_km_per_channel_km")} per river km</small>
                    </td>
                    <td>{value(row, "area_ha")} · {value(row, "impact_ha_per_channel_km")} per river km</td>
                    <td>{row.cluster || "Unavailable"}<small>I {value(row, "local_i")} · p {fmt(row.local_p, 3)} · q {value(row, "local_q")}</small></td>
                  </tr>
              )) : <tr><td colSpan={6} className="table-empty">No reaches meet this coverage threshold.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {selected ? (
        <>
          <ReachWeatherPanel reachId={selected.reach_id} />
          <ReachSourcesPanel reachId={selected.reach_id} />
        </>
      ) : (
        <Notice>Select a reach to load its historical weather context and source record.</Notice>
      )}

      <section className="panel analytics-terrain">
        <SectionHead
          title="Downstream terrain path"
          subtitle="Explore how elevation changes along the river. Play or drag the marker to move downstream; it stays synchronized with the map and elevation profile. This is terrain context, not simulated floodwater."
        />
        <button
          type="button"
          className="button secondary"
          aria-expanded={showTerrain}
          onClick={() => setShowTerrain((current) => !current)}
        >
          {showTerrain ? "Hide 3D terrain" : "Load 3D"}
        </button>
        {showTerrain && (
          <DownstreamTerrainPreview
            map={map}
            selectedDistanceKm={channelDistance}
          />
        )}
        {selected && (
          <p>Terrain marker follows {selected.reach_id} at approximately {fmt(channelDistance, 2)} km along the mapped channel.</p>
        )}
        <Link to={`/analytics/exposure${selectedReach ? `?reach=${encodeURIComponent(selectedReach)}` : ""}`}>
          Open selected reach in the exposure map →
        </Link>
      </section>

      <Notice>
        The filter does not rerun Global Moran’s I or adjusted local tests.
        Statistical results remain based on the full eligible reach set.
      </Notice>
    </div>
  );
}
