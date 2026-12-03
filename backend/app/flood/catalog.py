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
