import { Link } from "react-router-dom";
import { Notice, SectionHead } from "../../components/UI";
import { fmt } from "../../lib/api";
import { useAnalytics } from "../Analytics";

export default function SpatialPattern() {
  const { report, rows } = useAnalytics();
  const global = report.summary.global;
  const localRows = [...rows]
    .filter((row) => row.local_i != null)
    .sort((a, b) => (a.local_q ?? Infinity) - (b.local_q ?? Infinity));
  const adjusted = localRows.filter((row) => row.local_q != null && row.local_q <= 0.05);

  return (
    <div className="analytics-tab-content">
      <section className="panel analytics-spatial-card">
        <SectionHead
          title="Global spatial autocorrelation"
          subtitle="Exploratory Global Moran’s I on building-overlap rates for consecutive river reaches."
        />
        {global.statistic == null ? (
          <p>There are not enough eligible reaches to calculate the statistic.</p>
        ) : (
          <>
            <div className="analytics-spatial-metrics">
              <div><span>Moran’s I</span><strong>{fmt(global.statistic, 5)}</strong></div>
              <div><span>Expected I</span><strong>{fmt(global.expected, 5)}</strong></div>
              <div><span>Permutation p</span><strong>{fmt(global.p, 4)}</strong></div>
              <div><span>Eligible reaches</span><strong>{global.n}</strong></div>
              <div><span>Permutations</span><strong>{fmt(global.permutations)}</strong></div>
            </div>
            <div className="analytics-spatial-verdict">
              <strong>Plain-language verdict</strong>
              <p>
              {(global.p ?? 1) <= 0.05
                ? "The test suggests a departure from random reassignment at the 5% level."
                : "The test found insufficient evidence of a departure from random reassignment at the 5% level."}
              {" "}Missing reaches break the neighbour chain; the short sequence limits statistical power.
              </p>
            </div>
          </>
        )}
      </section>
      <section className="panel analytics-local-card">
        <SectionHead
          title="Local reach patterns"
          subtitle="Local labels use adjusted q-values; only q ≤ 0.05 is classified as a cluster or outlier."
        />
        <details className="analytics-local-details">
          <summary>Show local results · {localRows.length} reaches</summary>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Reach</th><th>Building overlap</th><th>Local I</th><th>Local p</th><th>Adjusted q</th><th>Pattern</th></tr></thead>
              <tbody>
                {localRows.map((row) => (
                  <tr key={row.reach_id}>
                    <td><Link to={`/analytics/exposure?reach=${row.reach_id}`}>{row.reach_id}</Link></td>
                    <td>{fmt(row.building_exposure_pct, 2)}%</td>
                    <td>{fmt(row.local_i, 4)}</td>
                    <td>{fmt(row.local_p, 4)}</td>
                    <td>{fmt(row.local_q, 4)}</td>
                    <td>{row.cluster || "Unavailable"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>{adjusted.length} local result{adjusted.length === 1 ? "" : "s"} meet q ≤ 0.05 across the reported reach set.</p>
        </details>
      </section>
      <Notice>
        The short river sequence, uneven coverage, and missing reaches limit
        inference. A non-significant result is not proof of no spatial pattern.
        <Link to="/analytics/exposure"> View the reach map →</Link>
      </Notice>
    </div>
  );
}
