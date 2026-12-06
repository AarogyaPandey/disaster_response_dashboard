# Research diagnostics data

These compact CSV snapshots are from `AarogyaPandey/bhotekoshi-2026-flash-flood-ml`
at commit `d6a1f66bef1e885a2c210d888e12c47d879051c5`. Values are retained from
the source tables; the nested-CV snapshot keeps only fold and reported metric
columns used by the dashboard.

| Local file | Source file |
| --- | --- |
| `model_metric_summary.csv` | `updated_code_block/outputs/final_model/validated_model_metric_summary.csv` |
| `xgb_no_downstream_nested_cv_metrics.csv` | `updated_code_block/outputs/robustness/xgb_no_downstream_nested_cv_metrics.csv` |
| `xgb_shap_importance_original.csv` | `updated_code_block/outputs/final_model/xgb_shap_importance_original.csv` |
| `building_exposure_by_susceptibility_class.csv` | `updated_code_block/outputs/exposure_validation/building_exposure_by_susceptibility_class.csv` |
| `building_flood_intersection_by_susceptibility_class.csv` | `updated_code_block/outputs/exposure_validation/building_flood_intersection_by_susceptibility_class.csv` |

Building overlap is potential exposure, not verified damage. The original
SHAP artifact includes `downstream_km`, which the final susceptibility model
excludes; it is surfaced only with that limitation clearly stated.
