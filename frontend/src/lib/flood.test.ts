import { describe, expect, it } from "vitest";
import { modelMetricRows, type FloodDiagnostics } from "./flood";

describe("flood diagnostic transforms", () => {
  it("keeps finite reported model metrics and excludes missing values", () => {
    const diagnostics = {
      source: { repository: "repo", commit: "abc", path: "metrics.csv" },
      model_comparison: [
        { model: "XGBoost", metrics: { pr_auc: { mean: 0.91, std: 0.02 } } },
        { model: "Missing", metrics: {} },
        { model: "Invalid", metrics: { pr_auc: { mean: Number.NaN, std: 0.1 } } },
      ],
      susceptibility_classes: [],
      no_downstream_spatial_folds: [],
      shap: { label: "SHAP", source_path: "shap.csv", caution: "Caveat", features: [] },
    } satisfies FloodDiagnostics;

    expect(modelMetricRows(diagnostics, "pr_auc")).toEqual([
      { model: "XGBoost", mean: 0.91, std: 0.02 },
    ]);
    expect(modelMetricRows(diagnostics, "recall")).toEqual([]);
  });
});
