import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BarChart3, Download, Map, Building2, Route } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Cell,
} from "recharts";
import { Metric, Notice, PageHeader, SectionHead } from "../components/UI";
import ActiveLayerSummary from "../components/ActiveLayerSummary";
import { fmt } from "../lib/api";
import { indicators, useReport, value, type Key } from "../lib/exposure";

export default function Analytics() {
  const deck = useRef<HTMLDialogElement>(null);
  const [slide, show] = useState(0);
  const { data, error } = useReport();
  const [key, choose] = useState<Key>("building_exposure_pct");
  if (!data) return <Notice>{error || "Loading reach statistics…"}</Notice>;
  const rows = data.map.features.map((f) => f.properties),
    s = data.summary,
    g = s.global;
  const [label, unit] = indicators[key];
  const missing = rows.filter((r) => r[key] == null).map((r) => r.reach_id);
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
      "Use high exposure and incomplete coverage to identify places for follow-up. Check bridges, road access and building condition independently. The 3D view uses illustrative heights.",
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
      <PageHeader
        eyebrow="BHOTE KOSHI–TRISHULI   /   26 AUG 2026"
        title="Flood exposure along the river"
        subtitle="Follow the corridor downstream from Rasuwagadhi to Galchhi. Exposure indicates overlap with satellite-mapped impact. Damage requires separate verification."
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
      <section className="panel ex-card">
        <SectionHead
          title="Downstream profile"
          subtitle="Select a bar or reach ID to open the map. The final reach is shorter than 5 km."
          link={{ label: "Open flood map", to: "/?flood=1" }}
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
          <div style={{ height: 290, minWidth: 610 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={rows}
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
                    location.href = "/?flood=1&reach=" + r.reach_id;
                  }}
                >
                  {rows.map((r) => (
                    <Cell
                      key={r.reach_id}
                      fill={(r[key] ?? 0) < 0 ? "#c97745" : "#178481"}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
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
          title="Reach results"
          subtitle="A footprint crossing a boundary can appear in two rows. The corridor total counts it once. A dash means unavailable."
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
              {rows.map((r) => (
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
              ))}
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
