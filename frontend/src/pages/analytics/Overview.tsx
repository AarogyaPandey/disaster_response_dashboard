import { BarChart3, Building2, Map, Route } from "lucide-react";
import { Link } from "react-router-dom";
import { Metric, Notice, SectionHead } from "../../components/UI";
import { fmt } from "../../lib/api";
import { useAnalytics, useReachSummaries } from "../Analytics";

export default function Overview() {
  const { report, rows } = useAnalytics();
  const { summary } = report;
  const ranked = useReachSummaries(rows);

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
              label: "Most road length exposed",
              row: ranked.byRoads[0],
              value: (row: typeof ranked.byRoads[number]) =>
                `${fmt(row.roads_exposed_km, 2)} km`,
            },
          ].map(({ label, row, value }) => (
            <article key={label} className="analytics-ranking-card">
              <span>{label}</span>
              {row ? (
                <>
                  <strong>{row.reach_id}</strong>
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
      <Notice>
        A mapped overlap indicates potential exposure, not verified damage.
        Areas outside the UNOSAT assessed boundary are unknown, not unaffected.
        <Link to="/analytics/exposure"> Review reach-level results →</Link>
      </Notice>
    </div>
  );
}
