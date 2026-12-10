import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useSearchParams, useOutletContext } from "react-router-dom";
import { Printer, Download } from "lucide-react";
import { Notice, PageHeader } from "../components/UI";
import { fmt } from "../lib/api";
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
  const exportCsv = () => {
    const columns = Array.from(
      new Set(rows.flatMap((row) => Object.keys(row))),
    ).filter((column) => !column.startsWith("focus_"));
    const csv = [
      columns.join(","),
      ...rows.map((row) =>
        columns
          .map((column) => {
            const value = row[column as keyof Row];
            return value == null ? "" : JSON.stringify(value);
          })
          .join(","),
      ),
    ].join("\n");
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "reach_statistics.csv";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="analytics-workspace">
      <PageHeader
        eyebrow="BHOTE KOSHI–TRISHULI · 2026-08-26 UTC"
        title="Flood exposure along the river"
        subtitle="Explore mapped exposure, model validation, and spatial patterns. Exposure means mapped overlap, not confirmed damage."
        action={
          <div className="analytics-actions">
            <button type="button" className="button secondary" onClick={exportCsv}>
              <Download size={15} /> Export CSV
            </button>
            <a className="button secondary" href="/api/exposure/export/geojson" download>
              <Download size={15} /> Export GeoJSON
            </a>
            <a className="button secondary" href="/api/exposure/export/data_dictionary" download>
              <Download size={15} /> Data dictionary
            </a>
            <a className="button secondary" href="/api/exposure/export/provenance" download>
              <Download size={15} /> Provenance
            </a>
            <button
              type="button"
              className="button secondary"
              onClick={() => window.print()}
            >
              <Printer size={15} /> Print
            </button>
          </div>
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
