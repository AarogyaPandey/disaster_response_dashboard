import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ErrorBar,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Download } from "lucide-react";
import {
  fetchFloodDiagnostics,
  modelMetricRows,
  type FloodDiagnostics,
} from "../lib/flood";
import { downloadCsv } from "../lib/csv";

const metricLabels: Record<string, string> = {
  precision: "Precision",
  recall: "Recall",
  f1: "F1 score",
  pr_auc: "PR-AUC",
  roc_auc: "ROC-AUC",
  brier: "Brier score",
};

const percent = (value: number) => `${value.toFixed(1)}%`;

export default function FloodResearchInsights() {
  const [data, setData] = useState<FloodDiagnostics | null>(null);
  const [error, setError] = useState("");
  const [metric, setMetric] = useState("pr_auc");

  useEffect(() => {
    const controller = new AbortController();
    fetchFloodDiagnostics(controller.signal)
      .then(setData)
      .catch(() => {
        if (!controller.signal.aborted) {
          setError("Flood model diagnostics are unavailable. Check the Python API.");
        }
      });
    return () => controller.abort();
  }, []);

  if (error) return <p className="fs-research-error" role="alert">{error}</p>;
  if (!data) return <p className="fs-research-loading" role="status">Loading flood-model diagnostics…</p>;

  const modelMetrics = modelMetricRows(data, metric);
  const classRows = data.susceptibility_classes.map(item => ({
    ...item,
    class_label: `${item.id} · ${item.label}`,
    mean_probability_pct: item.mean_probability * 100,
  }));
  const shapRows = [...data.shap.features].reverse().map(item => ({
    ...item,
    label: item.feature.replaceAll("_", " "),
  }));
  const metricValues = modelMetrics.flatMap((item) => [
    item.mean - item.std,
    item.mean + item.std,
  ]);
  const metricMinimum = metricValues.length ? Math.min(...metricValues) : 0;
  const metricMaximum = metricValues.length ? Math.max(...metricValues) : 1;
  const metricPadding = Math.max((metricMaximum - metricMinimum) * 0.12, 0.005);
  const metricDomain = [
    Math.max(0, metricMinimum - metricPadding),
    Math.min(metric === "brier" ? 0.12 : 1, metricMaximum + metricPadding),
  ];
  const foldRows = data.no_downstream_spatial_folds.map(item => ({
    ...item,
    fold_label: `Fold ${item.fold + 1}`,
  }));
  const foldDomain = (values: number[]) => {
    const min = Math.min(...values);
    const max = Math.max(...values);
    const padding = Math.max((max - min) * 0.15, 0.01);
    return [Math.max(0, min - padding), Math.min(1, max + padding)];
  };
  const prAucDomain = foldDomain(foldRows.map(item => item.pr_auc));
  const recallDomain = foldDomain(foldRows.map(item => item.recall));

  return (
    <section className="fs-research">
      <div className="fs-research-heading">
        <div>
          <span>RESEARCH VALIDATION · BHOTEKOSHI–TRISHULI</span>
          <h2>Model performance and terrain evidence</h2>
          <p>Source tables are pinned to {data.source.commit.slice(0, 7)} in {data.source.repository}.</p>
        </div>
      </div>
      <div className="fs-research-grid">
        <article className="panel fs-research-card">
          <div className="fs-research-card-head">
            <div>
              <h3>Spatial model comparison</h3>
              <p>Mean ± standard deviation from the published spatial-validation summary.</p>
            </div>
            <label>
              <span className="sr-only">Model metric</span>
              <select aria-label="Model metric" value={metric} onChange={event => setMetric(event.target.value)}>
                {Object.entries(metricLabels).map(([id, label]) =>
                  <option value={id} key={id}>{label}</option>)}
              </select>
            </label>
            <button
              type="button"
              className="button secondary analytics-download-button"
              disabled={!modelMetrics.length}
              onClick={() => downloadCsv(
                `spatial_model_comparison_${metric}.csv`,
                modelMetrics.map((row) => ({
                  Model: row.model,
                  Metric: metricLabels[metric],
                  Mean: row.mean,
                  "Standard deviation": row.std,
                })),
              )}
            >
              <Download size={15} /> Download chart CSV
            </button>
          </div>
          <div className="fs-research-chart">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart data={modelMetrics} margin={{ top: 8, right: 24, bottom: 8, left: 12 }}>
                <CartesianGrid stroke="#849aa533" />
                <XAxis type="number" dataKey="mean" domain={metricDomain} tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="model" width={125} tick={{ fontSize: 11 }} />
                <Tooltip
                  contentStyle={{ color: "#173440" }}
                  formatter={(value) => [Number(value).toFixed(4), metricLabels[metric]]}
                />
                <Scatter dataKey="mean" name="Mean" fill="#178481">
                  <ErrorBar dataKey="std" direction="x" width={7} stroke="#24456b" />
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>
          <small>{metric === "brier" ? "Lower is better." : "Higher is better."} Dots show the reported mean; whiskers show ±1 standard deviation. The axis is zoomed to the observed range.</small>
        </article>

        <article className="panel fs-research-card">
          <div className="fs-research-card-head">
            <div>
              <h3>No-downstream spatial folds</h3>
              <p>Held-out fold scores for the no-downstream sensitivity experiment.</p>
            </div>
          </div>
          <div className="fs-research-stability">
            {[
              { label: "PR-AUC", key: "pr_auc" as const, domain: prAucDomain },
              { label: "Recall", key: "recall" as const, domain: recallDomain },
            ].map(({ label, key, domain }) => (
              <div className="fs-research-stability-panel" key={key}>
              <div className="fs-research-stability-heading">
                <h4>{label}</h4>
                <button
                  type="button"
                  className="button secondary analytics-download-button"
                  aria-label={`Download ${label} chart data as CSV`}
                  disabled={!foldRows.length}
                  onClick={() => downloadCsv(
                    `no_downstream_${key}_by_fold.csv`,
                    foldRows.map((row) => ({
                      Fold: row.fold_label,
                      [label]: row[key],
                    })),
                  )}
                >
                  <Download size={15} /> CSV
                </button>
              </div>
                <div className="fs-research-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={foldRows} margin={{ top: 8, right: 12, bottom: 8, left: 0 }}>
                      <CartesianGrid vertical={false} stroke="#849aa533" />
                      <XAxis dataKey="fold_label" tick={{ fontSize: 9 }} />
                      <YAxis
                        domain={domain}
                        tick={{ fontSize: 9 }}
                        tickFormatter={(value) => Number(value).toFixed(2)}
                        width={48}
                      />
                      <Tooltip contentStyle={{ color: "#173440" }}
                        formatter={(value) => [Number(value).toFixed(4), label]} />
                      <Line dataKey={key} name={label} stroke="#178481" strokeWidth={2}
                        dot={{ r: 3 }} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            ))}
          </div>
          <small>Separate sensitivity experiment; not the model-comparison table above.</small>
        </article>

        <article className="panel fs-research-card">
          <div className="fs-research-card-head">
            <div>
              <h3>Susceptibility-class validation</h3>
              <p>Cell-based observed impact and building footprints intersecting the mapped event.</p>
            </div>
            <button
              type="button"
              className="button secondary analytics-download-button"
              disabled={!classRows.length}
              onClick={() => downloadCsv(
                "susceptibility_class_validation.csv",
                classRows.map((row) => ({
                  Class: row.class_label,
                  "Area (km²)": row.area_km2,
                  "Mean susceptibility (%)": row.mean_probability_pct,
                  "Observed affected cells (%)": row.observed_affected_pct,
                  "Buildings intersecting mapped flood (%)": row.building_flood_intersected_pct,
                  "Cell sample size": row.n_cells,
                  "Building validation sample size": row.overlap_sample_count,
                })),
              )}
            >
              <Download size={15} /> Download chart CSV
            </button>
          </div>
          <div className="fs-research-chart">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart data={classRows} margin={{ top: 8, right: 18, bottom: 8, left: 0 }}>
                <CartesianGrid vertical={false} stroke="#849aa533" />
                <XAxis type="number" dataKey="mean_probability_pct" domain={[0, 100]}
                  unit="%" name="Mean susceptibility" tick={{ fontSize: 10 }} />
                <YAxis type="number" domain={[0, 100]} unit="%" name="Observed share"
                  tick={{ fontSize: 10 }} />
                <Tooltip contentStyle={{ color: "#173440" }}
                  formatter={(value, name) => [percent(Number(value)), name]}
                  labelFormatter={(label, payload) => {
                    const row = payload?.[0]?.payload as typeof classRows[number] | undefined;
                    return row ? `${row.class_label} · ${row.area_km2.toFixed(2)} km²` : label;
                  }} />
                <Legend />
                <ReferenceLine
                  segment={[{ x: 0, y: 0 }, { x: 100, y: 100 }]}
                  stroke="#657987"
                  strokeDasharray="4 3"
                  name="Perfect agreement"
                />
                <Scatter dataKey="observed_affected_pct" name="Observed affected cells"
                  fill="#e28a45" />
                <Scatter dataKey="building_flood_intersected_pct" name="Buildings intersecting mapped flood"
                  fill="#178481" />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
          <small>Cell and building samples have different denominators. The building validation subset uses 8,337 footprints; corridor exposure uses 27,106 assessed buildings. Building overlap indicates potential exposure, not verified damage.</small>
        </article>

        <article className="panel fs-research-card">
          <div className="fs-research-card-head">
            <div>
              <h3>Terrain feature importance</h3>
              <p>{data.shap.label}</p>
            </div>
            <button
              type="button"
              className="button secondary analytics-download-button"
              disabled={!shapRows.length}
              onClick={() => downloadCsv(
                "terrain_feature_importance.csv",
                shapRows.map((row) => ({
                  Feature: row.label,
                  "Mean absolute SHAP": row.mean_abs_shap,
                })),
              )}
            >
              <Download size={15} /> Download chart CSV
            </button>
          </div>
          <div className="fs-research-chart fs-research-chart--tall">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={shapRows} layout="vertical" margin={{ top: 4, right: 18, bottom: 4, left: 12 }}>
                <CartesianGrid horizontal={false} stroke="#849aa533" />
                <XAxis type="number" tick={{ fontSize: 10 }} />
                <YAxis type="category" dataKey="label" width={122} tick={{ fontSize: 10 }} />
                <Tooltip contentStyle={{ color: "#173440" }}
                  formatter={(value) => [Number(value).toFixed(3), "Mean |SHAP|"]} />
                <Bar dataKey="mean_abs_shap" fill="#557ac0" radius={[0, 4, 4, 0]} maxBarSize={14} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="fs-research-caution">{data.shap.caution}</p>
        </article>
      </div>
    </section>
  );
}
