"""Read-only catalog for the 2026 Bhotekoshi susceptibility and mapped footprint.

Values are loaded from committed, traceable Practical ML outputs. This module
intentionally never trains a model or fabricates exposure/reach statistics.
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path
import csv
import json

BASE = Path(__file__).resolve().parents[3] / "data" / "ml_2026"
SOURCE_REPO = "AarogyaPandey/bhotekoshi-2026-flash-flood-ml"
SOURCE_COMMIT = "d6a1f66bef1e885a2c210d888e12c47d879051c5"
EVENT_DATE = "2026-08-26"
EVENT_ID = "bhotekoshi-2026"

CLASS_COLORS: dict[int, dict[str, str]] = {
    1: {"name": "Very low", "color": "#4b94bd", "range": "[0.00, 0.20)"},
    2: {"name": "Low", "color": "#5eaa99", "range": "[0.20, 0.40)"},
    3: {"name": "Moderate", "color": "#ebc35e", "range": "[0.40, 0.60)"},
    4: {"name": "High", "color": "#dd8b4f", "range": "[0.60, 0.80)"},
    5: {"name": "Very high", "color": "#b65356", "range": "[0.80, 1.00]"},
}

PREDICTOR_DEFINITIONS: dict[str, dict] = {
    "elevation": {
        "label": "Elevation",
        "units": "m",
        "description": "Terrain elevation above sea level.",
        "file": "elevation.tif",
        "palette": ["#344c7c", "#4b8aa1", "#83ad82", "#d4b77a", "#f0e2c2"],
    },
    "hand": {
        "label": "HAND",
        "units": "m",
        "description": "Height above the nearest drainage.",
        "file": "hand.tif",
        "palette": ["#174a70", "#3286a0", "#74b9a2", "#d5dca0", "#fbebad"],
    },
    "slope_deg": {
        "label": "Slope",
        "units": "degrees",
        "description": "Terrain slope in degrees.",
        "file": "slope_deg.tif",
        "palette": ["#26734d", "#8ba94c", "#e7c55a", "#df824a", "#a83b3b"],
    },
    "twi": {
        "label": "Topographic wetness index",
        "units": "index",
        "description": "Terrain-based topographic wetness index.",
        "file": "twi.tif",
        "palette": ["#f1e4b7", "#b4d2b2", "#65a9b5", "#337a9a", "#24456b"],
    },
    "log_spi": {
        "label": "Log stream power index",
        "units": "log scale",
        "description": "Log-transformed stream power index (log SPI).",
        "file": "log_spi.tif",
        "palette": ["#fff1c5", "#fbc078", "#ef8257", "#c54450", "#792345"],
    },
    "dist_channel_m": {
        "label": "Distance to channel",
        "units": "m",
        "description": "Distance to the mapped main channel.",
        "file": "dist_channel_m.tif",
        "palette": ["#24456b", "#337a9a", "#65a9b5", "#b4d2b2", "#f1e4b7"],
    },
    "channel_gradient": {
        "label": "Channel gradient",
        "units": "ratio",
        "description": "Local channel gradient.",
        "file": "channel_gradient.tif",
        "palette": ["#f1e4b7", "#b4d2b2", "#65a9b5", "#337a9a", "#24456b"],
    },
    "valley_width_m": {
        "label": "Valley width",
        "units": "m",
        "description": "Estimated valley-bottom width.",
        "file": "valley_width_m.tif",
        "palette": ["#24456b", "#337a9a", "#65a9b5", "#b4d2b2", "#f1e4b7"],
    },
    "plan_curvature": {
        "label": "Plan curvature",
        "units": "curvature",
        "description": "Planform terrain curvature.",
        "file": "plan_curvature.tif",
        "palette": ["#395b9b", "#91add1", "#f4f3ed", "#e5a181", "#ad493e"],
    },
    "profile_curvature": {
        "label": "Profile curvature",
        "units": "curvature",
        "description": "Profile terrain curvature.",
        "file": "profile_curvature.tif",
        "palette": ["#395b9b", "#91add1", "#f4f3ed", "#e5a181", "#ad493e"],
    },
    "ndvi_pre_event": {
        "label": "Pre-event NDVI",
        "units": "index",
        "description": "Pre-event vegetation index.",
        "file": "ndvi_pre_event.tif",
        "palette": ["#8b4e36", "#d0a15e", "#d9d59a", "#8cba73", "#286447"],
    },
    "worldcover": {
        "label": "Land cover (2021)",
        "units": "class",
        "description": "ESA WorldCover land-cover class.",
        "file": "worldcover.tif",
        "categories": [
            {"value": 10, "label": "Tree cover", "color": "#26734d"},
            {"value": 20, "label": "Shrubland", "color": "#a5ba55"},
            {"value": 30, "label": "Grassland", "color": "#d2ce64"},
            {"value": 40, "label": "Cropland", "color": "#e6b84d"},
            {"value": 50, "label": "Built-up", "color": "#c6534f"},
            {"value": 60, "label": "Bare / sparse vegetation", "color": "#b9a18b"},
            {"value": 70, "label": "Snow and ice", "color": "#dce8ee"},
            {"value": 80, "label": "Permanent water", "color": "#397ea5"},
            {"value": 90, "label": "Herbaceous wetland", "color": "#6eb6a5"},
            {"value": 95, "label": "Mangroves", "color": "#39856a"},
            {"value": 100, "label": "Moss and lichen", "color": "#8fa866"},
        ],
    },
}


def _json(filename: str) -> dict:
    with (BASE / filename).open(encoding="utf-8") as file:
        return json.load(file)


def _csv(filename: str) -> list[dict]:
    with (BASE / filename).open(encoding="utf-8-sig", newline="") as file:
        return list(csv.DictReader(file))


def _metric(rows: list[dict], model: str, column: str) -> float:
    found = next((r for r in rows if r["Model"] == model), None)
    if not found or not found.get(column):
        raise ValueError(f"Missing {model}/{column} in publication performance table")
    return float(found[column])


def research_diagnostics() -> dict:
    """Load compact statistical summaries from the pinned research outputs."""
    model_rows = _csv("research/model_metric_summary.csv")
    models: dict[str, dict] = {}
    for row in model_rows:
        model = row["model"]
        metrics = models.setdefault(model, {})
        metrics[row["metric"]] = {
            "mean": float(row["mean"]),
            "std": float(row["std"]),
        }
    expected_models = {"Logistic regression", "Random Forest", "XGBoost"}
    if set(models) != expected_models:
        raise ValueError("Spatial model comparison table is incomplete")

    classes = _csv("susceptibility_class_summary.csv")
    building_exposure = _csv("research/building_exposure_by_susceptibility_class.csv")
    building_overlap = _csv("research/building_flood_intersection_by_susceptibility_class.csv")
    if not (len(classes) == len(building_exposure) == len(building_overlap) == 5):
        raise ValueError("Susceptibility validation tables require five classes")

    shap_rows = _csv("research/xgb_shap_importance_original.csv")
    if not any(row["original_feature"] == "downstream_km" for row in shap_rows):
        raise ValueError("Expected SHAP provenance feature is missing")

    folds = _csv("research/xgb_no_downstream_nested_cv_metrics.csv")
    if len(folds) != 5:
        raise ValueError("No-downstream spatial CV table requires five folds")

    return {
        "source": {
            "repository": SOURCE_REPO,
            "commit": SOURCE_COMMIT,
            "path": "updated_code_block/outputs",
        },
        "model_comparison": [
            {"model": model, "metrics": metrics}
            for model, metrics in models.items()
        ],
        "susceptibility_classes": [
            {
                "id": int(row["susceptibility_class"]),
                "label": row["susceptibility_label"],
                "area_km2": float(row["area_km2"]),
                "n_cells": int(row["n_cells"]),
                "mean_probability": float(row["mean_probability"]),
                "observed_affected_pct": float(row["observed_affected_pct"]),
                "building_count": int(building_exposure[index]["n_buildings"]),
                "building_class_pct": float(building_exposure[index]["building_pct"]),
                "building_mean_probability": float(
                    building_exposure[index]["mean_probability"]
                ),
                "overlap_sample_count": int(building_overlap[index]["n_buildings"]),
                "building_flood_intersected": int(
                    building_overlap[index]["n_flood_intersected"]
                ),
                "building_flood_intersected_pct": float(
                    building_overlap[index]["flood_intersected_pct"]
                ),
            }
            for index, row in enumerate(classes)
        ],
        "no_downstream_spatial_folds": [
            {
                "fold": int(row["fold"]),
                "precision": float(row["precision"]),
                "recall": float(row["recall"]),
                "pr_auc": float(row["pr_auc"]),
                "roc_auc": float(row["roc_auc"]),
                "f1": float(row["f1"]),
                "brier": float(row["brier"]),
                "n_test": int(row["n_test"]),
            }
            for row in folds
        ],
        "shap": {
            "label": "XGBoost SHAP · pre-ablation source output",
            "source_path": (
                "updated_code_block/outputs/final_model/"
                "xgb_shap_importance_original.csv"
            ),
            "caution": (
                "This SHAP artifact includes downstream_km, which the final "
                "susceptibility model excludes. It is not an explanation of "
                "the final no-downstream model."
            ),
            "features": [
                {
                    "feature": row["original_feature"],
                    "mean_abs_shap": float(row["mean_abs_shap"]),
                }
                for row in shap_rows
            ],
        },
    }


@lru_cache(maxsize=1)
def event_catalog() -> dict:
    meta = _json("final_model_metadata.json")
    performance = _csv("table_model_performance.csv")
    buildings = {r["metric"]: float(r["value"]) for r in _csv("building_validation_summary.csv")}
    area_rows = _csv("susceptibility_class_summary.csv")
    if meta["target"] != "event_affected" or meta["primary_model"] != "XGBoost":
        raise ValueError("Unexpected model metadata; verify source outputs")
    if len(area_rows) != 5 or not all(int(row["susceptibility_class"]) in CLASS_COLORS for row in area_rows):
        raise ValueError("Susceptibility class summary is invalid")
    return {
        "id": EVENT_ID,
        "date": EVENT_DATE,
        "title": "Bhotekoshi–Trishuli 2026",
        "subtitle": "Retrospective flood susceptibility and mapped impact",
        "status": "research_output",
        "model": meta["primary_model"],
        "resolution_m": 30,
        "crs": "EPSG:32645",
        "domain": "1.5 km river buffer and HAND ≤150 m; do not generalize outside the study corridor",
        "training_cells": int(meta["training_cells"]),
        "model_metrics": {
            "spatial_cv_pr_auc": _metric(performance, "XGBoost", "PR_AUC"),
            "spatial_cv_roc_auc": _metric(performance, "XGBoost", "ROC_AUC"),
            "spatial_cv_brier": _metric(performance, "XGBoost", "Brier"),
            "validation": "Spatial out-of-fold scores (not training-set performance)",
        },
        "building_validation": {
            "mapped_buildings_in_domain": int(buildings["mapped_buildings_inside_model_domain"]),
            "polygon_buildings_used_for_overlap_validation": int(buildings["polygon_buildings_used_for_overlap_validation"]),
            "footprint_intersected_buildings": int(buildings["flood_intersected_buildings"]),
        },
        "classes": [
            {
                "id": class_id, **CLASS_COLORS[class_id],
                "area_km2": float(area_rows[class_id-1]["area_km2"]),
                "n_cells": int(area_rows[class_id-1]["n_cells"]),
            }
            for class_id in range(1, 6)
        ],
        "layers": {
            "susceptibility": {
                "label": "Susceptibility · XGBoost",
                "type": "raster_xyz", "url_template": "/api/flood/tiles/{z}/{x}/{y}.png",
                "classification": "Modelled relative spatial susceptibility, not operational flood probability",
            },
            "footprint": {
                "label": "Mapped flood footprint",
                "type": "geojson", "url": "/api/flood/footprint",
                "source": "HOT historical flood extent from the user's ML research repository",
            },
        },
        "source": {
            "repository": SOURCE_REPO,
            "commit": SOURCE_COMMIT,
            "root": "updated_code_block",
            "model_path": "outputs/final_susceptibility/",
            "footprint_path": "data/raw/exposure/hot/hot_flood_npl_flood_extent.geojson",
        },
        "method_note": (
            "This is retrospective event susceptibility. Historical mapped intersections "
            "indicate potential exposure, not independently verified structural damage. "
            "The separate satellite analysis-coverage polygon and coverage-aware 5-km "
            "reach statistics from the course proposal have not yet been integrated."
        ),
    }
