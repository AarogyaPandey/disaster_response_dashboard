import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Notice, SectionHead } from "../../components/UI";
import { fmt } from "../../lib/api";
import { moranScatterData, type MoranScatterPoint } from "../../lib/exposure";
import { useAnalytics } from "../Analytics";

const clusterColors: Record<string, string> = {
  "High–high": "#b9514d",
  "Low–low": "#398674",
  "High–low": "#c1842d",
  "Low–high": "#5077a5",
};

function pointColor(point: MoranScatterPoint) {
  return point.localQ != null && point.localQ <= 0.05
    ? clusterColors[point.cluster] ?? "#667784"
    : "#9ba9ad";
}

export default function SpatialPattern() {
  const { report, rows } = useAnalytics();
  const global = report.summary.global;
  const scatterData = moranScatterData(rows);
  const localRows = [...rows]
    .filter((row) => row.local_i != null)
    .sort((a, b) => (a.reach_id < b.reach_id ? -1 : 1));
  const adjusted = localRows.filter((row) => row.local_q != null && row.local_q <= 0.05);
  const extent = Math.max(
    1,
    ...scatterData.flatMap((point) => [
      Math.abs(point.standardizedRate),
      Math.abs(point.spatialLag),
    ]),
  ) * 1.12;
  const localChartRows = rows.map((row) => ({ reach: row.reach_id, score: row.local_i, q: row.local_q, cluster: row.cluster }));
  const globalIsSignificant = global.p != null && global.p <= 0.05;
  const globalSummary = global.statistic == null
    ? "There are not enough eligible reaches to calculate a global pattern."
    : globalIsSignificant
      ? `${global.statistic > 0
        ? "Similar building-overlap rates tend to occur on neighboring reaches."
        : "Different building-overlap rates tend to occur on neighboring reaches."} The permutation test indicates this pattern is unlikely under random reassignment.`
      : `No clear overall clustering was detected (Moran’s I ${fmt(global.statistic, 3)}; p = ${fmt(global.p, 3)}).`;

  return (
    <div className="analytics-tab-content">
      <section className="analytics-spatial-intro">
        <SectionHead
          title="Do building exposure rates cluster along the river?"
          subtitle="Compare building exposure across consecutive river reaches."
        />
      </section>

      <section className="analytics-spatial-summary-grid" aria-label="Spatial pattern summary">
        <article className="analytics-spatial-summary-card">
          <span>Overall pattern</span>
          <strong>{globalIsSignificant ? "Pattern detected" : "No clear pattern"}</strong>
          <p>{globalSummary}</p>
        </article>
        <article className="analytics-spatial-summary-card">
          <span>Local clusters or outliers</span>
          <strong>{adjusted.length} of {localRows.length}</strong>
          <p>Reaches with an adjusted q-value of 0.05 or less.</p>
        </article>
        <article className="analytics-spatial-summary-card">
          <span>Reaches in global test</span>
          <strong>{fmt(global.n)}</strong>
          <p>Neighboring, assessed reaches included in the test.</p>
        </article>
      </section>

      <section className="panel analytics-spatial-card">
        <SectionHead
          title="Moran scatterplot"
          subtitle="Each dot is a reach. Its position compares its building-overlap rate with the average rate of its immediate neighbors."
        />
        {scatterData.length ? (
          <>
            <div
              className="analytics-moran-chart"
              role="img"
              aria-label="Moran scatterplot. The horizontal axis is each reach's standardized building exposure rate; the vertical axis is the average standardized rate of neighboring reaches. Gray dots are not statistically significant."
            >
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 16, right: 20, bottom: 28, left: 18 }}>
                  <CartesianGrid stroke="var(--fs-line)" />
                  <XAxis
                    type="number"
                    dataKey="standardizedRate"
                    domain={[-extent, extent]}
                    name="Reach rate"
                    tick={{ fontSize: 10 }}
                    tickFormatter={(value) => Number(value).toFixed(1)}
                    label={{ value: "Reach building-overlap rate (standardized)", position: "insideBottom", offset: -18, fontSize: 10 }}
                  />
                  <YAxis
                    type="number"
                    dataKey="spatialLag"
                    domain={[-extent, extent]}
                    name="Neighbor average"
                    tick={{ fontSize: 10 }}
                    tickFormatter={(value) => Number(value).toFixed(1)}
                    label={{ value: "Average neighbor rate", angle: -90, position: "insideLeft", fontSize: 10 }}
                  />
                  <ReferenceLine x={0} stroke="var(--fs-muted)" strokeDasharray="3 4" />
                  <ReferenceLine y={0} stroke="var(--fs-muted)" strokeDasharray="3 4" />
                  {global.statistic != null && (
                    <ReferenceLine
                      segment={[
                        { x: -extent, y: -extent * global.statistic },
                        { x: extent, y: extent * global.statistic },
                      ]}
                      stroke="#d39b2d"
                      strokeWidth={2}
                    />
                  )}
                  <Tooltip
                    contentStyle={{ color: "var(--fs-ink)" }}
                    labelFormatter={(_, payload) => {
                      const point = payload?.[0]?.payload as MoranScatterPoint | undefined;
                      return point
                        ? `${point.reach_id} · ${fmt(point.exposure_pct, 2)}% building exposure`
                        : "";
                    }}
                    formatter={(value, name) => [`${fmt(Number(value), 2)} SD`, name]}
                  />
                  <Scatter data={scatterData} dataKey="spatialLag" name="Neighbor average">
                    {scatterData.map((point) => (
                      <Cell key={point.reach_id} fill={pointColor(point)} />
                    ))}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>
            <div className="analytics-moran-legend" aria-label="Moran plot legend">
              <span><i className="is-not-significant" />Not statistically significant</span>
              <span><i className="is-high-high" />High–high cluster</span>
              <span><i className="is-low-low" />Low–low cluster</span>
              <span><i className="is-outlier" />High–low or low–high outlier</span>
              <span><i className="is-global-slope" />Overall Moran’s I slope</span>
            </div>
            <p className="analytics-moran-result">
              {adjusted.length
                ? `${adjusted.length} reach${adjusted.length === 1 ? "" : "es"} show a statistically significant local pattern after adjustment.`
                : `No local clusters or outliers were statistically significant after adjustment (${localRows.length} reaches tested).`}
            </p>
          </>
        ) : (
          <p>There are not enough connected reaches with valid building-overlap rates to draw the Moran scatterplot.</p>
        )}
      </section>

      <details className="analytics-spatial-explainer">
        <summary>How to read Moran’s I and the scatterplot</summary>
        <div className="analytics-spatial-explainer-grid">
          <p><strong>Global Moran’s I</strong> summarizes whether nearby reaches tend to have similar rates (positive), different rates (negative), or little overall relationship (near zero). The gold line’s slope equals the global statistic.</p>
          <p><strong>Local Moran’s I</strong> looks for individual clusters and outliers. High–high and low–low dots indicate similar neighboring rates; high–low and low–high dots indicate a reach that differs from its neighbors.</p>
          <p><strong>Significance</strong> is based on {fmt(global.permutations)} random reassignments globally. Local results use adjusted q-values to account for testing multiple reaches; only q ≤ 0.05 is highlighted.</p>
        </div>
      </details>

      <section className="panel analytics-spatial-card">
        <SectionHead title="Local Moran’s I by reach"
          subtitle="Positive bars indicate similarity with neighbors. Negative bars indicate contrast. Color marks reaches with adjusted q ≤ 0.05." />
        {localRows.length ? (
          <div className="local-moran-scroll">
            <div className="local-moran-chart">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={localChartRows} margin={{ top: 14, right: 12, bottom: 4, left: 4 }}>
                  <CartesianGrid vertical={false} stroke="var(--fs-line)" />
                  <XAxis dataKey="reach" interval={0} tick={{ fontSize: 11 }} />
                  <YAxis width={48} tick={{ fontSize: 11 }} />
                  <ReferenceLine y={0} stroke="var(--fs-muted)" />
                  <Tooltip labelFormatter={(reach) => `Reach ${reach}`}
                    formatter={(value, _, item) => [
                      `${fmt(Number(value), 3)} · adjusted q ${fmt(item.payload.q, 3)}`, "Local Moran’s I",
                    ]} />
                  <Bar dataKey="score" isAnimationActive={false} maxBarSize={32}>
                    {localChartRows.map((row) => (
                      <Cell key={row.reach} fill={row.q != null && row.q <= .05 ? clusterColors[row.cluster] ?? "#667784" : "#879da3"} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : <p>Local statistics are unavailable for these reaches.</p>}
        {localChartRows.some((row) => row.score == null) && <p>Reaches without a local estimate have no bar.</p>}
      </section>
      <section className="panel analytics-local-card">
        <SectionHead
          title="Reach-level statistics"
          subtitle="Open the table for the exact local statistic, raw p-value, adjusted q-value, and classification."
        />
        <details className="analytics-local-details">
          <summary>Show reach statistics · {localRows.length} reaches</summary>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Reach</th>
                  <th>Building overlap</th>
                  <th>Local Moran’s I</th>
                  <th>Raw p-value</th>
                  <th>Adjusted q-value</th>
                  <th>Pattern</th>
                </tr>
              </thead>
              <tbody>
                {localRows.map((row) => (
                  <tr key={row.reach_id}>
                    <td><Link to={`/analytics/exposure?reach=${encodeURIComponent(row.reach_id)}#reach-map`}>{row.reach_id}</Link></td>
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
        </details>
      </section>

      <Notice>Interpret these results as exploratory given the short river sequence and uneven coverage.</Notice>
    </div>
  );
}
