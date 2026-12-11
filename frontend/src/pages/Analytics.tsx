import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useSearchParams, useOutletContext } from "react-router-dom";
import { Printer, Download } from "lucide-react";
import { Notice, PageHeader } from "../components/UI";
import { fmt } from "../lib/api";
import { downloadCsv } from "../lib/csv";
import { useReport, type Key, type Report, type Row } from "../lib/exposure";
import type { AnalyticsContext } from "./analytics/types";

const tabs = [
  { to: "overview", label: "Overview" },
  { to: "exposure", label: "Exposure by reach" },
  { to: "validation", label: "Model validation" },
  { to: "spatial-pattern", label: "Spatial pattern" },
];

export default function Analytics() {
  const { data, error } = useReport();
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.toString();
  const [minimumCoverage, setMinimumCoverage] = useState(0);
  const [selectedReach, setSelectedReach] = useState(
    () => new URLSearchParams(search).get("reach") ?? "",
  );
  const [metric, setMetric] = useState<Key>("building_exposure_pct");

  useEffect(() => {
    setSelectedReach(new URLSearchParams(search).get("reach") ?? "");
  }, [search]);

  const updateSelectedReach = (reachId: string) => {
    setSelectedReach(reachId);
    const next = new URLSearchParams(searchParams);
    if (reachId) next.set("reach", reachId);
    else next.delete("reach");
    setSearchParams(next, { replace: true });
  };

  if (!data) return <Notice>{error || "Loading reach statistics…"}</Notice>;

  const rows = data.map.features.map((feature) => feature.properties);
  const filteredRows = rows.filter(
    (row) => (row.coverage_pct ?? 0) >= minimumCoverage,
  );
  const context: AnalyticsContext = {
    report: data,
    rows,
    filteredRows,
    minimumCoverage,
    setMinimumCoverage,
    selectedReach,
    setSelectedReach: updateSelectedReach,
    metric,
    setMetric,
  };
  const summary = data.summary;
  const allDataColumns = Array.from(
    new Set(rows.flatMap((row) => Object.keys(row))),
  ).filter((column) => !column.startsWith("focus_"));

  return (
    <div className="analytics-workspace">
      <PageHeader
        eyebrow="BHOTE KOSHI–TRISHULI · 2026-08-26 UTC"
        title="Flood exposure along the river"
        subtitle="Explore mapped exposure, model validation, and spatial patterns. Exposure means mapped overlap, not confirmed damage."
        action={
          <button
            type="button"
            className="button secondary"
            onClick={() => window.print()}
          >
            <Printer size={15} /> Print
          </button>
        }
      />
      <section className="analytics-command" aria-label="Analytics controls">
        <div>
          <span className="analytics-status-dot" />
          <strong>Historical study</strong>
          <span>Source-backed reach analysis</span>
        </div>
        <div className="analytics-command-metrics">
          <span>{fmt(summary.covered_reaches)} of {rows.length} reaches assessed</span>
          <span>{fmt(summary.coverage_pct, 2)}% corridor coverage</span>
        </div>
      </section>
      <nav className="analytics-tabs" aria-label="Analytics sections">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            className={({ isActive }) =>
              `analytics-tab${isActive ? " is-active" : ""}`
            }
          >
            {tab.label}
          </NavLink>
        ))}
      </nav>
      <Outlet context={context} />
      <footer className="analytics-source-note">
        UNOSAT satellite interpretation · 2026-08-26 to 2026-08-27 UTC.
        Infrastructure © OpenStreetMap contributors, ODbL 1.0 · 2026-08-25 UTC Nepal snapshot.
      </footer>
      <details className="analytics-full-downloads">
        <summary>Full-corridor data downloads</summary>
        <p>These exports cover the full study corridor, not just the chart currently displayed.</p>
        <div className="analytics-actions">
          <button
            type="button"
            className="button secondary"
            onClick={() => downloadCsv("reach_statistics.csv", rows, allDataColumns)}
          >
            <Download size={15} /> All reach statistics CSV
          </button>
          <a className="button secondary" href="/api/exposure/export/geojson" download>
            <Download size={15} /> Full GeoJSON
          </a>
          <a className="button secondary" href="/api/exposure/export/data_dictionary" download>
            <Download size={15} /> Data dictionary
          </a>
          <a className="button secondary" href="/api/exposure/export/provenance" download>
            <Download size={15} /> Provenance
          </a>
        </div>
      </details>
    </div>
  );
}

export function useAnalytics(): AnalyticsContext {
  return useOutletContext<AnalyticsContext>();
}

export function useReachSummaries(rows: Row[]) {
  return useMemo(() => {
    const byBuildings = [...rows]
      .filter((row) => row.buildings_exposed != null)
      .sort((a, b) => (b.buildings_exposed ?? 0) - (a.buildings_exposed ?? 0));
    const byRate = [...rows]
      .filter((row) => row.building_exposure_pct != null)
      .sort(
        (a, b) =>
          (b.building_exposure_pct ?? 0) - (a.building_exposure_pct ?? 0),
      );
    const byRoads = [...rows]
      .filter((row) => row.roads_exposed_km != null)
      .sort((a, b) => (b.roads_exposed_km ?? 0) - (a.roads_exposed_km ?? 0));
    return { byBuildings, byRate, byRoads };
  }, [rows]);
}

export type { AnalyticsContext, Key, Report, Row };
