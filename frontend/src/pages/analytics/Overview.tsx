import { useEffect, useState } from "react";
import { BarChart3, Building2, Download, Map, Route } from "lucide-react";
import { Link } from "react-router-dom";
import { fetchFloodEvent } from "../../lib/flood";
import { Metric, Notice, SectionHead } from "../../components/UI";
import { fmt } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import { coverageSensitivity } from "../../lib/exposure";
import { useAnalytics, useReachSummaries } from "../Analytics";

export default function Overview() {
  const { report, rows } = useAnalytics();
  const { summary } = report;
  const ranked = useReachSummaries(rows);
  const [spatialCvPrAuc, setSpatialCvPrAuc] = useState<number | null>(null);
  const [modelError, setModelError] = useState("");
  const sensitivity = coverageSensitivity(rows);
  const buildingCounts = rows
    .map((row) => row.buildings_exposed)
    .filter((value): value is number => value != null && Number.isFinite(value))
    .sort((a, b) => a - b);
  const medianBuildings = buildingCounts.length
    ? buildingCounts[Math.floor((buildingCounts.length - 1) / 2)]
    : null;
  const highRoadLowBuilding = medianBuildings == null
    ? undefined
    : rows
      .filter((row) =>
        row.buildings_exposed != null &&
        row.buildings_exposed <= medianBuildings &&
        row.roads_exposed_km != null
      )
      .sort((a, b) => (b.roads_exposed_km ?? 0) - (a.roads_exposed_km ?? 0))[0];

  useEffect(() => {
    const controller = new AbortController();
    fetchFloodEvent(controller.signal)
      .then((event) => setSpatialCvPrAuc(event.model_metrics.spatial_cv_pr_auc))
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setModelError(
            cause instanceof Error
              ? cause.message
              : "Spatial validation metric is unavailable.",
          );
        }
      });
    return () => controller.abort();
  }, []);

  return (
    <div className="analytics-tab-content">
      <div className="analytics-metrics">
        <Metric
          label="Corridor coverage"
          value={`${fmt(summary.coverage_pct, 2)}%`}
          note={`${summary.covered_reaches} of ${rows.length} reaches intersect assessed coverage`}
          icon={<Map size={17} />}
        />
        <Metric
          label="Exposed buildings"
          value={fmt(summary.exposed_buildings)}
          note={`${fmt(summary.observed_buildings)} assessed footprints`}
          icon={<Building2 size={17} />}
        />
        <Metric
          label="Exposed road length"
          value={summary.exposed_road_km == null ? "—" : `${fmt(summary.exposed_road_km, 2)} km`}
          note="Roads and tracks overlapping mapped impact"
          icon={<Route size={17} />}
        />
        <Metric
          label="Mapped impact"
          value={summary.impact_ha == null ? "—" : `${fmt(summary.impact_ha, 2)} ha`}
          note="Within the assessed corridor"
          icon={<BarChart3 size={17} />}
        />
      </div>

      <section className="analytics-rankings">
        <SectionHead
          title="Reach signals"
          subtitle="Counts, percentages, and assessed coverage answer different questions; compare them together."
        />
        <div className="analytics-ranking-grid">
          {[
            {
              label: "Most exposed buildings",
              row: ranked.byBuildings[0],
              value: (row: typeof ranked.byBuildings[number]) =>
                `${fmt(row.buildings_exposed)} footprints`,
            },
            {
              label: "Highest building overlap rate",
              row: ranked.byRate[0],
              value: (row: typeof ranked.byRate[number]) =>
                `${fmt(row.building_exposure_pct, 2)}%`,
            },
            {
              label: "High road exposure, fewer buildings",
              row: highRoadLowBuilding,
              value: (row: typeof ranked.byRoads[number]) =>
                `${fmt(row.roads_exposed_km, 2)} km roads · ${fmt(row.buildings_exposed)} buildings`,
            },
          ].map(({ label, row, value }) => (
            <article key={label} className="analytics-ranking-card">
              <span>{label}</span>
              {row ? (
                <>
                  <Link to={`/analytics/exposure?reach=${encodeURIComponent(row.reach_id)}`}>
                    {row.reach_id}
                  </Link>
                  <p>{value(row)}</p>
                  <small>
                    {fmt(row.coverage_pct, 2)}% assessed ·{" "}
                    {fmt(row.buildings_exposed)} exposed /{" "}
                    {fmt(row.observed_buildings)} assessed buildings
                  </small>
                </>
              ) : (
                <p>No source value available.</p>
              )}
            </article>
          ))}
        </div>
      </section>
      <section className="panel analytics-sensitivity">
        <div className="analytics-chart-heading">
          <SectionHead
            title="Does the top reach change when we require better coverage?"
            subtitle="This compares which reach ranks highest when we include only reaches with at least 50%, 75%, or 90% of their area assessed."
          />
          <button
            type="button"
            className="button secondary analytics-download-button"
            onClick={() => downloadCsv(
              "coverage_sensitivity.csv",
              sensitivity.map((item) => ({
                "Minimum assessment coverage (%)": item.threshold,
                "Reaches included": item.reachCount,
                "Top reach by building exposure rate": item.topByShare ?? "Unavailable",
                "Top reach by exposed building count": item.topByCount ?? "Unavailable",
                "Exposure-rate rank agreement vs 50%": item.shareAgreement,
                "Building-count rank agreement vs 50%": item.countAgreement,
              })),
            )}
          >
            <Download size={15} /> Download table CSV
          </button>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Minimum area assessed</th>
                <th>Reaches included</th>
                <th>Highest building exposure rate</th>
                <th>Most exposed buildings</th>
                <th>Ranking compared with 50% coverage</th>
              </tr>
            </thead>
            <tbody>
              {sensitivity.map((item) => {
                const topByShare = rows.find((row) => row.reach_id === item.topByShare);
                const topByCount = rows.find((row) => row.reach_id === item.topByCount);
                const agreement = (value: number | null) =>
                  value == null
                    ? "Not comparable"
                    : value === 1
                      ? "Same order (1.00)"
                      : `Rank match: ${fmt(value, 2)}`;
                return (
                  <tr key={item.threshold}>
                    <td>{item.threshold}%</td>
                    <td>{item.reachCount}</td>
                    <td>
                      {topByShare
                        ? `${topByShare.reach_id} · ${fmt(topByShare.building_exposure_pct, 2)}% of assessed buildings`
                        : "Unavailable"}
                      {item.shareTopChanged && <small className="analytics-sensitivity-change">Top reach changed</small>}
                    </td>
                    <td>
                      {topByCount
                        ? `${topByCount.reach_id} · ${fmt(topByCount.buildings_exposed)} buildings`
                        : "Unavailable"}
                      {item.countTopChanged && <small className="analytics-sensitivity-change">Top reach changed</small>}
                    </td>
                    <td>
                      <span>Exposure rate: {agreement(item.shareAgreement)}</span>
                      <span>Building count: {agreement(item.countAgreement)}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="analytics-sensitivity-note">
          Building exposure rate is the percentage of assessed building footprints that overlap mapped impact; building count is the number of overlapping footprints. Rank match compares reaches shared with the 50% group: 1.00 means the same ranking, 0 means no rank relationship, and -1.00 means the reverse ranking. “Not comparable” means too few shared reaches or no rank variation.
        </p>
      </section>
      <section className="analytics-supporting-metric" aria-label="Supporting model metric">
        <span>Supporting metric · spatial cross-validation PR-AUC</span>
        <strong>{spatialCvPrAuc == null ? "Unavailable" : fmt(spatialCvPrAuc, 3)}</strong>
        {modelError && <p role="alert">{modelError}</p>}
      </section>
      <Notice>
        A mapped overlap indicates potential exposure, not verified damage.
        Areas outside the UNOSAT assessed boundary are unknown, not unaffected.
        <Link to="/analytics/exposure"> Review reach-level results →</Link>
      </Notice>
    </div>
  );
}
