"""Validate the actual river and observed building-status Shapefiles in data/.

This does NOT claim the point layer represents original building polygons or
a historical OSM inventory. Review the observed-status/source-geometry
relationship before publishing building-impact rates.
"""
from __future__ import annotations

from collections import Counter
from pathlib import Path
from typing import Any

import geopandas as gpd
import numpy as np
from shapely.geometry import Point, LineString

from .contracts import CRS, RAW, ROOT, InputError, sha256_file, nepal_bounds_check
from .reaches import prepare_reaches

DATA = ROOT / "data" / "building_and_river"
RIVER = DATA / "river_main_rasuwagadhi_galchhi.shp"
BUILDINGS = DATA / "observed_building_status.shp"

VALID_STATUSES = {"Standing", "Damaged", "Destroyed"}
VALID_SOURCE_GEOMS = {"Point", "LineString", "Polygon"}


def _source_hashes(stem: Path) -> dict[str, str]:
    required = [stem.with_suffix(ext) for ext in (".shp", ".shx", ".dbf", ".prj")]
    if not all(p.is_file() for p in required):
        missing = [str(p) for p in required if not p.is_file()]
        raise InputError(f"Missing Shapefile components: {missing}")
    return {p.name: sha256_file(p) for p in required}


def validate_repository_assets(folder: Path = DATA) -> dict[str, Any]:
    river_path = folder / RIVER.name
    buildings_path = folder / BUILDINGS.name
    river_hashes = _source_hashes(river_path)
    buildings_hashes = _source_hashes(buildings_path)

    river_frame = gpd.read_file(river_path)
    if river_frame.crs is None or river_frame.crs.to_epsg() != 32645:
        raise InputError("River centreline must have a declared EPSG:32645 source CRS")
    if len(river_frame) != 1 or river_frame.geometry.iloc[0].geom_type != "LineString":
        raise InputError("Expected one connected river centreline, not multipart or branched features")
    line = river_frame.geometry.iloc[0]
    if line.is_empty or not line.is_valid or not line.is_simple:
        raise InputError("River centerline is invalid or self-intersecting")
    if not (75_000 <= line.length <= 100_000):
        raise InputError("Unexpected length for Rasuwagadhi-to-Galchhi centreline")
    nepal_bounds_check(river_frame,"Rasuwagadhi–Galchhi centreline")

    endpoints = gpd.GeoSeries(
        [Point(line.coords[0]), Point(line.coords[-1])], crs=river_frame.crs
    ).to_crs(4326)
    upstream, downstream = endpoints.iloc[0], endpoints.iloc[1]
    if not (28.0 < upstream.y < 28.6 and 85.0 < upstream.x < 85.7
            and 27.5 < downstream.y < 28.1 and 84.7 < downstream.x < 85.3
            and upstream.y > downstream.y):
        raise InputError("River endpoints do not match expected Rasuwagadhi → Galchhi orientation")

    source = gpd.read_file(buildings_path)
    if source.crs is None or source.crs.to_epsg() != 4326:
        raise InputError("Observed building point source must declare EPSG:4326")
    if source.empty or set(source.geometry.geom_type) != {"Point"}:
        raise InputError("Provided observed-building Shapefile must contain Point geometries")
    if source.geometry.isna().any() or source.geometry.is_empty.any() or not source.geometry.is_valid.all():
        raise InputError("Observed building point geometries are missing or invalid")
    required = {"id", "status", "susceptibi", "suscepti_1", "suscepti_2", "source_geo"}
    missing = required.difference(source.columns)
    if missing:
        raise InputError(f"Observed building status fields missing: {sorted(missing)}")
    if source["id"].isna().any() or source["id"].astype(str).duplicated().any():
        raise InputError("Observed building point IDs must be present and unique")
    if not set(source.status.astype(str)).issubset(VALID_STATUSES):
        raise InputError("Unknown observed building status labels")
    if not set(source.source_geo.astype(str)).issubset(VALID_SOURCE_GEOMS):
        raise InputError("Unexpected original geometry type in source_geo")
    probability = source["suscepti_2"].astype(float)
    if not bool(np.isfinite(probability).all()) or not bool(probability.between(0,1).all()):
        raise InputError("Susceptibility score is not within the range 0–1")
    nepal_bounds_check(source,"Observed building status points")
    source_projected = source.to_crs(CRS)
    distance_m = source_projected.geometry.distance(line)
    by_status = dict(sorted(Counter(source.status.astype(str)).items()))
    by_original = dict(sorted(Counter(source.source_geo.astype(str)).items()))
    by_status_source = source.groupby(["status","source_geo"], observed=True).size()
    cross_tab = {
        status: {geom: int(by_status_source.get((status,geom),0)) for geom in sorted(VALID_SOURCE_GEOMS)}
        for status in sorted(VALID_STATUSES)
    }
    count_in_buffer = int((distance_m <= 1500).sum())
    warnings = [
        "All 11,564 provided geometries are points. source_geo describes an earlier geometry representation, not the current shape.",
        "The observed Standing/Damaged/Destroyed statuses are research labels; do not treat them as a dated pre-event building inventory or independent field-verified loss.",
        "The source_geo distribution differs sharply by status; perform label/provenance bias review before risk or performance claims.",
        "Without separate validated original polygon buildings, true building footprint-area intersection cannot be calculated.",
        "Reach-level impact rates also require independent UNOSAT analyzed-area coverage and documented source dates.",
    ]
    return {
        "source": "data/building_and_river",
        "status": "validated_source_geometry_only",
        "river": {
            "path": str(river_path.relative_to(ROOT)),
            "crs": str(river_frame.crs),
            "n_features":len(river_frame),
            "geometry_type": line.geom_type,
            "has_z": bool(line.has_z),
            "is_simple":bool(line.is_simple),
            "length_km":round(float(line.length)/1000,6),
            "vertices":len(line.coords),
            "direction":"upstream_to_downstream_by_endpoint_coordinates",
            "start_lonlat":[round(upstream.x,7),round(upstream.y,7)],
            "end_lonlat":[round(downstream.x,7),round(downstream.y,7)],
            "expected_reaches_5km": int(np.ceil(line.length/5000)),
            "sha256":river_hashes,
        },
        "buildings": {
            "path": str(buildings_path.relative_to(ROOT)),
            "crs":str(source.crs),
            "n_records":len(source),
            "geometry_type":"Point",
            "unique_ids":int(source.id.astype(str).nunique()),
            "status_counts":by_status,
            "original_geometry_counts":by_original,
            "status_by_original_geometry":cross_tab,
            "within_1500m_centerline":count_in_buffer,
            "outside_1500m_centerline":int(len(source)-count_in_buffer),
            "has_pre_event_snapshot_provenance":False,
            "polygon_area_measurements_available":False,
            "sha256":buildings_hashes,
        },
        "safe_for_reach_label_counts_after_review":True,
        "ready_for_coverage_aware_exposure_statistics":False,
        "warnings":warnings,
    }


def prepare_repository_reaches(*, folder: Path = DATA,
                               output_dir: Path = RAW, overwrite: bool = False) -> dict:
    report = validate_repository_assets(folder)
    start = report["river"]["start_lonlat"]
    result = prepare_reaches(
        folder / RIVER.name,
        start[0],start[1],
        output=output_dir / "reaches.geojson",
        overwrite=overwrite,
        reach_length_m=5000,
        corridor_m=1500,
        sample_step_m=500,
    )
    if result["reach_count"] != report["river"]["expected_reaches_5km"]:
        raise InputError("Generated reach count does not match source river chainage")
    result["source_inspection"] = {
        "river_sha256":report["river"]["sha256"],
        "building_point_count":report["buildings"]["n_records"],
        "building_points_are_not_footprints":True,
    }
    return result
