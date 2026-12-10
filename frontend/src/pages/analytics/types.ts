import type { Key, Report, Row } from "../../lib/exposure";

export type AnalyticsContext = {
  report: Report;
  rows: Row[];
  filteredRows: Row[];
  minimumCoverage: number;
  setMinimumCoverage: (value: number) => void;
  selectedReach: string;
  setSelectedReach: (value: string) => void;
  metric: Key;
  setMetric: (value: Key) => void;
};
