"""Regression checks against the actual committed river and observed-status Shapefiles.

These are source-geometry QA tests, not an exposure or flood-damage estimate.
"""
import json

import geopandas as gpd
import pytest

from analysis.python.project_assets import (
    BUILDINGS, RIVER, validate_repository_assets, prepare_repository_reaches
)


def test_real_provided_source_geometry_and_attribute_distribution():
    audit = validate_repository_assets()
    river = audit["river"]
    buildings = audit["buildings"]
    assert river["n_features"] == 1
    assert river["is_simple"] is True
    assert river["geometry_type"] == "LineString"
    assert river["expected_reaches_5km"] == 17
    assert 81.4 < river["length_km"] < 81.6
    assert river["start_lonlat"][1] > river["end_lonlat"][1]
    assert buildings["n_records"] == 11564
    assert buildings["unique_ids"] == 11564
    assert buildings["geometry_type"] == "Point"
    assert buildings["status_counts"] == {"Damaged": 416, "Destroyed": 2818, "Standing": 8330}
    assert buildings["original_geometry_counts"] == {
        "LineString": 3167, "Point": 60, "Polygon": 8337
    }
    assert buildings["status_by_original_geometry"]["Standing"]["Polygon"] == 8330
    assert buildings["status_by_original_geometry"]["Destroyed"]["Point"] == 60
    assert 0 < buildings["within_1500m_centerline"] <= 11564
    assert buildings["polygon_area_measurements_available"] is False
    assert audit["ready_for_coverage_aware_exposure_statistics"] is False
    assert len(buildings["sha256"]) == 4


def test_actual_river_generates_17_draft_reaches_but_stays_unapproved(tmp_path):
    report = prepare_repository_reaches(output_dir=tmp_path)
    assert report["reach_count"] == 17
    assert 81 < report["channel_length_km"] < 82
    assert report["needs_manual_geometry_review"] is True
    reaches = gpd.read_file(tmp_path/"reaches.geojson")
    assert reaches.crs.to_epsg() == 4326
    assert reaches["reach_id"].tolist() == [f"R{i:03d}" for i in range(1,18)]
    assert reaches.geometry.is_valid.all()
    assert reaches["channel_km"].iloc[-1] == pytest.approx(1.509, abs=.005)
    assert all(reaches.geometry.iloc[i].intersection(reaches.geometry.iloc[j]).area < 1e-8
               for i in range(len(reaches)) for j in range(i+1,len(reaches)))
    qc = json.loads((tmp_path/"reach_generation_qc.json").read_text())
    assert qc["needs_manual_geometry_review"] is True
    assert qc.get("manual_review_approved") is not True
