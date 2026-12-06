import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ArrowDownRight,
  Database,
  Droplets,
  ExternalLink,
  Mountain,
  RefreshCw,
  Snowflake,
  TrendingDown,
} from "lucide-react";
import { Metric, PageHeader } from "../components/UI";
import "./glaciers.css";

type Observation = {
  start_year: number;
  end_year: number;
  mass_change_gt: number;
  mass_uncertainty_gt: number;
  water_equivalent_mwe: number;
  water_uncertainty_mwe: number;
  glacier_area_km2: number;
  cumulative_mass_change_gt: number;
};

type GlacierData = {
  region: string;
  period_start_year: number;
  period_end_year: number;
  observations: Observation[];
  summary: {
    cumulative_mass_change_gt: number;
    annual_mean_mass_change_gt: number;
    latest_annual_mass_change_gt: number;
    latest_annual_mass_uncertainty_gt: number;
    latest_glacier_area_km2: number;
    first_glacier_area_km2: number;
  };
  source: {
    name: string;
    doi: string;
    url: string;
    period_note: string;
  };
  interpretation: string;
};

const format = (value: number, digits = 1) =>
  value.toLocaleString("en-US", { maximumFractionDigits: digits });

export default function Glaciers() {
  const [data, setData] = useState<GlacierData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [scenarioGt, setScenarioGt] = useState(0);
  const [releasePercent, setReleasePercent] = useState(20);
  const [routingPercent, setRoutingPercent] = useState(25);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetch(`/api/glaciers/observations${refresh ? "?refresh=true" : ""}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) {
          const body = await response.json().catch(() => null);
          throw new Error(body?.detail || `Glacier data request failed (${response.status}).`);
        }
        return response.json() as Promise<GlacierData>;
      })
      .then((result) => {
        setData(result);
        setScenarioGt(Math.abs(result.summary.latest_annual_mass_change_gt));
      })
      .catch((cause: unknown) => {
        if (cause instanceof Error && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Glacier data could not be loaded.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [refresh]);

  const chartData = useMemo(
    () =>
      data?.observations.map((observation) => ({
        ...observation,
        period: `${observation.start_year}–${observation.end_year}`,
      })) ?? [],
    [data],
  );
  const downstreamVolume =
    (scenarioGt * releasePercent * routingPercent) / 10_000;
  const latest = data?.observations[data.observations.length - 1];
  const areaChange = data
    ? ((data.summary.latest_glacier_area_km2 - data.summary.first_glacier_area_km2) /
        data.summary.first_glacier_area_km2) *
      100
    : null;

  return (
    <div className="glacier-page">
      <PageHeader
        eyebrow="CRYOSPHERE / 04"
        title="Glacier change & downstream scenarios"
        subtitle="Explore observed Himalayan-region glacier mass change, then adjust a transparent water-volume scenario. This research view is separate from the flood map."
        action={
          <button
            type="button"
            className="button secondary glacier-refresh"
            onClick={() => setRefresh((value) => value + 1)}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? "glacier-spin" : ""} />
            Refresh data
          </button>
        }
      />

      {loading && (
        <div className="glacier-state" role="status">
          <Snowflake size={20} />
          <span>Loading verified WGMS glacier observations…</span>
        </div>
      )}
      {!loading && error && (
        <div className="glacier-state glacier-state--error" role="alert">
          <AlertTriangle size={20} />
          <div>
            <strong>Glacier observations unavailable</strong>
            <p>{error}</p>
            <button type="button" className="subtle-button" onClick={() => setRefresh((value) => value + 1)}>
              Try again
            </button>
          </div>
        </div>
      )}

      {data && (
        <>
          <section className="glacier-source-strip" aria-label="Dataset provenance">
            <div className="glacier-source-icon"><Database size={18} /></div>
            <div>
              <strong>{data.source.name}</strong>
              <p>{data.source.period_note}</p>
            </div>
            <a href={data.source.url} target="_blank" rel="noreferrer">
              Dataset details <ExternalLink size={14} />
            </a>
          </section>

          <section className="metrics-grid glacier-metrics" aria-label="Glacier observations">
            <Metric
              label={`Cumulative mass change · ${data.region}`}
              value={`${format(data.summary.cumulative_mass_change_gt)} Gt`}
              note={`Annual consensus estimates, ${data.period_start_year}–${data.period_end_year}`}
              icon={<TrendingDown size={17} />}
            />
            <Metric
              label="Latest annual mass change"
              value={`${format(data.summary.latest_annual_mass_change_gt)} Gt`}
              note={`${latest?.start_year}–${latest?.end_year}; uncertainty ±${format(data.summary.latest_annual_mass_uncertainty_gt)} Gt`}
              icon={<Snowflake size={17} />}
            />
            <Metric
              label="Cumulative ice-volume equivalent"
              value={`${format(data.summary.cumulative_mass_change_gt / 0.9)} km³`}
              note="Derived from mass using fixed ice density of 900 kg/m³; not directly mapped volume"
              icon={<Mountain size={17} />}
            />
            <Metric
              label="Mean annual mass change"
              value={`${format(data.summary.annual_mean_mass_change_gt)} Gt/yr`}
              note="Regional mean across the displayed observation period"
              icon={<ArrowDownRight size={17} />}
            />
          </section>

          <section className="panel glacier-chart-panel">
            <div className="section-head">
              <div>
                <h2>Annual glacier mass balance</h2>
                <p>Consensus estimate for the GlaMBIE South Asia East region; negative values indicate mass loss.</p>
              </div>
              <span className="glacier-chart-unit">Gt per year</span>
            </div>
            <div className="glacier-chart">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <defs>
                    <linearGradient id="glacierMassFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#39a4a0" stopOpacity={0.28} />
                      <stop offset="100%" stopColor="#39a4a0" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#e9eff0" vertical={false} />
                  <XAxis dataKey="end_year" tickLine={false} axisLine={false} tick={{ fill: "#82949c", fontSize: 10 }} />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={48}
                    tick={{ fill: "#82949c", fontSize: 10 }}
                    label={{ value: "Gt", angle: -90, position: "insideLeft", fill: "#82949c", fontSize: 10 }}
                  />
                  <Tooltip
                    formatter={(value, name) => [
                      `${format(Number(value), 2)} Gt`,
                      name === "mass_change_gt" ? "Mass change" : String(name),
                    ]}
                    labelFormatter={(label) =>
                      chartData.find((row) => row.end_year === Number(label))?.period ??
                      String(label)
                    }
                    contentStyle={{ border: "1px solid #dfe8e9", borderRadius: 8, fontSize: 11 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="mass_change_gt"
                    name="mass_change_gt"
                    stroke="#278d8b"
                    strokeWidth={2.2}
                    fill="url(#glacierMassFill)"
                    activeDot={{ r: 4, fill: "#176d70" }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <p className="glacier-chart-note">
              Points are annual regional estimates; they are not individual glacier measurements. The published uncertainty is shown for the selected latest interval above. Reported glacier area declined from {format(data.summary.first_glacier_area_km2, 0)} km² to {format(data.summary.latest_glacier_area_km2, 0)} km² over the displayed period ({format(Math.abs(areaChange ?? 0), 1)}%).
            </p>
          </section>

          <section className="glacier-scenario-layout">
            <div className="panel glacier-controls">
              <div className="section-head">
                <div>
                  <span className="glacier-kicker"><Droplets size={14} /> ADJUSTABLE SCENARIO</span>
                  <h2>Change the assumptions</h2>
                  <p>These controls are hypothetical inputs, not observations or calibrated runoff coefficients.</p>
                </div>
              </div>
              <label className="glacier-control">
                <span>Assumed glacier mass change <strong>{format(scenarioGt, 1)} Gt</strong></span>
                <input
                  type="range"
                  min="0"
                  max="250"
                  step="0.1"
                  value={Math.min(scenarioGt, 250)}
                  onChange={(event) => setScenarioGt(Number(event.target.value))}
                  aria-label="Assumed glacier mass change in gigatonnes"
                />
                <span className="glacier-range-ends"><span>0 Gt</span><span>250 Gt</span></span>
                <span className="glacier-control-note">
                  Starts from the magnitude of the latest regional observation; this is not a Trishuli-catchment measurement.
                </span>
              </label>
              <label className="glacier-control">
                <span>Share released in one season <strong>{releasePercent}%</strong></span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  value={releasePercent}
                  onChange={(event) => setReleasePercent(Number(event.target.value))}
                  aria-label="Share of glacier mass released in one season"
                />
                <span className="glacier-range-ends"><span>0%</span><span>100%</span></span>
              </label>
              <label className="glacier-control">
                <span>Share routed to downstream reach <strong>{routingPercent}%</strong></span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  value={routingPercent}
                  onChange={(event) => setRoutingPercent(Number(event.target.value))}
                  aria-label="Share of seasonal water routed to the downstream reach"
                />
                <span className="glacier-range-ends"><span>0%</span><span>100%</span></span>
              </label>
            </div>

            <div className="glacier-scenario-result">
              <div className="glacier-result-top">
                <span><Droplets size={15} /> WATER-VOLUME SCENARIO</span>
                <span className="glacier-scenario-badge">Not a forecast</span>
              </div>
              <div className="glacier-result-value">{format(downstreamVolume, 3)} <small>km³</small></div>
              <p>Water-equivalent volume reaching the downstream reach under the selected assumptions.</p>
              <div className="glacier-equation">
                <span>{format(scenarioGt, 1)} Gt mass change</span>
                <span>× {releasePercent}% seasonal release</span>
                <span>× {routingPercent}% downstream routing</span>
              </div>
              <div className="glacier-result-footnote">
                <strong>What this means</strong>
                <p>More meltwater arriving in a shorter period could raise river flow. GlaMBIE is annual and regional; this calculation cannot estimate discharge, water level, flood extent, or downstream damage.</p>
              </div>
            </div>
          </section>

          <div className="glacier-caution">
            <AlertTriangle size={17} />
            <p>
              <strong>Interpret with care.</strong> 1 Gt of water mass equals 1 km³ of water equivalent. The displayed ice-volume equivalent assumes an ice density of 900 kg/m³. The selected seasonal-release and routing percentages are user assumptions. Real downstream effects depend on catchment-specific glacier outlines, melt timing, rainfall, lakes, river storage, and calibrated hydrological observations; glacier mass loss alone does not quantify flood risk.
            </p>
          </div>

          <footer className="glacier-citation">
            <span>Source: The GlaMBIE Team (2024), WGMS dataset, DOI {data.source.doi}.</span>
            <a href="https://doi.org/10.1038/s41586-024-08545-z" target="_blank" rel="noreferrer">
              Read the 2025 Nature study <ExternalLink size={13} />
            </a>
          </footer>
        </>
      )}
    </div>
  );
}
