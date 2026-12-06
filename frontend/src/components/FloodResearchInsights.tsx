import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ErrorBar,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchFloodDiagnostics, type FloodDiagnostics } from "../lib/flood";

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

  const modelMetrics = data.model_comparison.map(item => ({
    model: item.model,
    mean: item.metrics[metric]?.mean,
    std: item.metrics[metric]?.std,
  })).filter(item => item.mean != null && item.std != null);
  const classRows = data.susceptibility_classes.map(item => ({
    ...item,
    class_label: `${item.id} · ${item.label}`,
    mean_probability_pct: item.mean_probability * 100,
  }));
  const shapRows = [...data.shap.features].reverse().map(item => ({
    ...item,
    label: item.feature.replaceAll("_", " "),
  }));
  const range = metric === "brier" ? [0, 0.12] : [0, 1];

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
          </div>
          <div className="fs-research-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={modelMetrics} layout="vertical" margin={{ top: 8, right: 24, bottom: 8, left: 12 }}>
                <CartesianGrid horizontal={false} stroke="#849aa533" />
                <XAxis type="number" domain={range} tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="model" width={125} tick={{ fontSize: 11 }} />
                <Tooltip
                  contentStyle={{ color: "#173440" }}
                  formatter={(value) => [Number(value).toFixed(4), metricLabels[metric]]}
                />
                <Bar dataKey="mean" fill="#178481" radius={[0, 4, 4, 0]} maxBarSize={28}>
                  <ErrorBar dataKey="std" direction="x" width={7} stroke="#24456b" />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <small>{metric === "brier" ? "Lower is better." : "Higher is better."} Bars show the reported mean; whiskers show ±1 standard deviation.</small>
        </article>

        <article className="panel fs-research-card">
          <div className="fs-research-card-head">
            <div>
              <h3>No-downstream spatial folds</h3>
              <p>Held-out fold scores for the no-downstream sensitivity experiment.</p>
            </div>
          </div>
          <div className="fs-research-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.no_downstream_spatial_folds.map(item => ({ ...item, fold_label: `Fold ${item.fold + 1}` }))}
                margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                <CartesianGrid vertical={false} stroke="#849aa533" />
                <XAxis dataKey="fold_label" tick={{ fontSize: 10 }} />
                <YAxis domain={[0.8, 1]} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={{ color: "#173440" }}
                  formatter={(value, name) => [Number(value).toFixed(4), name === "pr_auc" ? "PR-AUC" : "ROC-AUC"]} />
                <Bar dataKey="pr_auc" name="PR-AUC" fill="#178481" radius={[4, 4, 0, 0]} />
                <Bar dataKey="roc_auc" name="ROC-AUC" fill="#557ac0" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <small>Separate sensitivity experiment; not the model-comparison table above.</small>
        </article>

        <article className="panel fs-research-card">
          <div className="fs-research-card-head">
            <div>
              <h3>Susceptibility-class validation</h3>
              <p>Cell-based observed impact and building footprints intersecting the mapped event.</p>
            </div>
          </div>
          <div className="fs-research-chart">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={classRows} margin={{ top: 8, right: 18, bottom: 8, left: 0 }}>
                <CartesianGrid vertical={false} stroke="#849aa533" />
                <XAxis dataKey="class_label" tick={{ fontSize: 10 }} />
                <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={{ color: "#173440" }}
                  formatter={(value, name) => [percent(Number(value)), name]}
                  labelFormatter={(label, payload) => {
                    const row = payload?.[0]?.payload as typeof classRows[number] | undefined;
                    return row ? `${label} · ${row.area_km2.toFixed(2)} km²` : label;
                  }} />
                <Line type="monotone" dataKey="mean_probability_pct" name="Mean modelled susceptibility"
                  stroke="#557ac0" strokeWidth={2} dot={{ r: 3 }} />
                <Line type="monotone" dataKey="observed_affected_pct" name="Observed affected cells"
                  stroke="#e28a45" strokeWidth={2} dot={{ r: 3 }} />
                <Line type="monotone" dataKey="building_flood_intersected_pct" name="Buildings intersecting mapped flood"
                  stroke="#178481" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <small>Cell and building samples have different denominators. Building overlap indicates potential exposure, not verified damage.</small>
        </article>

        <article className="panel fs-research-card">
          <div className="fs-research-card-head">
            <div>
              <h3>Terrain feature importance</h3>
              <p>{data.shap.label}</p>
            </div>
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
