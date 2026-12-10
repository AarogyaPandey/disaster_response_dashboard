"""Nepal administrative geography from the user's repository shapefiles.

Boundaries come from data/files; IDs use the original source attributes.
Geometry is only loaded when needed and simplified for responsive map display.
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

import geopandas as gpd
from fastapi import APIRouter, HTTPException, Query
from shapely.geometry import box, mapping
from shapely.ops import unary_union

router = APIRouter(prefix="/api/admin", tags=["admin"])
BASE = Path(__file__).resolve().parents[2] / "data" / "files"
SOURCES = {
    "province": BASE / "Province" / "Final_Province_with_bbox.shp",
    "district": BASE / "District" / "Final_District_with_bbox.shp",
    "municipality": BASE / "Gapanapa" / "final_gapanapa_with_bbox.shp",
    "ward": BASE / "Ward" / "ward.shp",
}
KEYS = {
    "province": "ProvinceId",
    "district": "districtiD",
    "municipality": "munid",
    "ward": "OBJECTID",
}
AdminLevel = Literal["province", "district", "municipality", "ward"]


def _whole_id(value: object) -> int:
    return int(float(value))


@lru_cache(maxsize=1)
def admin_catalog() -> dict:
    attributes = {}
    for level, path in SOURCES.items():
        if not path.exists():
            raise RuntimeError(f"Missing administrative shapefile: {path}")
        attributes[level] = gpd.read_file(path, ignore_geometry=True)

    provinces = sorted((
        {"id": _whole_id(r.ProvinceId), "label": str(r.Name).strip()}
        for r in attributes["province"].itertuples(index=False)
    ), key=lambda x: x["id"])

    districts = sorted((
        {
            "id": _whole_id(r.districtiD),
            "province_id": _whole_id(r.ProvinceId),
            "label": str(r.Name).strip().title(),
        }
        for r in attributes["district"].itertuples(index=False)
    ), key=lambda x: x["label"])

    municipalities = sorted((
        {
            "id": _whole_id(r.munid),
            "province_id": _whole_id(r.STATE),
            "district_id": _whole_id(r.districid),
            "label": str(r.LU_Name).strip(),
            "type": str(r.TYPE_EN).strip(),
        }
        for r in attributes["municipality"].itertuples(index=False)
    ), key=lambda x: (x["label"], x["district_id"]))

    ward_records = []
    for r in attributes["ward"].itertuples(index=False):
        if r.new_ward_n is None:
            continue
        try:
            number = _whole_id(r.new_ward_n)
            ward_records.append({
                "id": _whole_id(r.OBJECTID),
                "province_id": _whole_id(r.state),
                "district_id": _whole_id(r.districtid),
                "municipality_id": _whole_id(r.munid),
                "number": number,
                "label": f"Ward {number}",
            })
        except (ValueError, TypeError):
            continue
    wards = sorted(ward_records, key=lambda x: (x["municipality_id"], x["number"]))
    return {"provinces": provinces, "districts": districts,
            "municipalities": municipalities, "wards": wards,
            "source": "Repository data/files source shapefiles", "crs": "EPSG:4326"}


@router.get("/hierarchy")
def hierarchy():
    try:
        return admin_catalog()
    except (OSError, RuntimeError, ValueError) as exc:
        raise HTTPException(503, "Administrative source files unavailable") from exc


@lru_cache(maxsize=4)
def _frame(level: AdminLevel) -> gpd.GeoDataFrame:
    path = SOURCES[level]
    frame = gpd.read_file(path)
    if frame.crs is None:
        raise ValueError(f"{level} shapefile has no coordinate reference system")
    if frame.crs.to_epsg() != 4326:
        frame = frame.to_crs(4326)
    return frame


@lru_cache(maxsize=1)
def nepal_shape():
    # Source-provided provinces replace the earlier generalized Natural Earth mask.
    shape = _frame("province").geometry.union_all()
    if shape.is_empty:
        raise ValueError("Empty Nepal province geometry")
    return shape


def _boundary_geometry(level: AdminLevel, area_id: int):
    frame = _frame(level)
    ids = frame[KEYS[level]].astype(float).astype(int)
    selection = frame.loc[ids == area_id]
    if selection.empty:
        raise HTTPException(404, f"Unknown {level} ID")
    shape = selection.geometry.union_all()
    if shape.is_empty:
        raise HTTPException(422, "Selected boundary is empty")
    return shape


@lru_cache(maxsize=128)
def _region_payload(level: AdminLevel, id: int):
    shape = _boundary_geometry(level, id)
    # Cacheable, small display output: original shape remains the analysis mask.
    tolerance = {"province": 0.002, "district": 0.0009,
                 "municipality": 0.0003, "ward": 0.00012}[level]
    simplified = shape.simplify(tolerance, preserve_topology=True)
    bounds = [round(x, 6) for x in shape.bounds]
    from .nepal_weather_grid import national_sampling

    _, source_grid = national_sampling()
    features = []
    from shapely.geometry import shape as read_geometry
    for feature in source_grid["features"]:
        raw = read_geometry(feature["geometry"])
        if not raw.intersects(shape):
            continue
        clipped = raw.intersection(shape)
        if clipped.is_empty or clipped.area < 0.000000005:
            continue
        features.append({
            "type": "Feature",
            "properties": feature["properties"],
            "geometry": mapping(clipped),
        })
    point_ids = []
    points, _ = national_sampling()
    from shapely.geometry import Point
    for pt in points:
        if shape.covers(Point(pt["longitude"], pt["latitude"])):
            point_ids.append(pt["id"])
    return {
        "level": level,
        "id": id,
        "bbox": bounds,
        "boundary": {"type": "FeatureCollection", "features": [
            {"type": "Feature", "properties": {"level": level, "id": id},
             "geometry": mapping(simplified)}
        ]},
        "grid": {"type": "FeatureCollection", "features": features},
        "point_ids": point_ids,
    }


@router.get("/region")
def region(level: AdminLevel, id: int = Query(ge=1)):
    """Cache region clipping by stable admin ID, independent of UI selection."""
    return _region_payload(level, id)


@router.get("/province-boundaries")
@lru_cache(maxsize=1)
def province_boundaries():
    """Faint national + province reference geometry sourced from committed shapefiles."""
    frame = _frame("province")
    provinces = []
    for row in frame.itertuples(index=False):
        geometry = row.geometry.simplify(.009, preserve_topology=True)
        provinces.append({
            "type": "Feature", "properties": {
                "id": _whole_id(row.ProvinceId), "name": str(row.Name)
            }, "geometry": mapping(geometry)
        })
    national = nepal_shape().simplify(.007, preserve_topology=True)
    return {
        "source": "data/files/Province/Final_Province_with_bbox.shp",
        "crs": "EPSG:4326",
        "provinces": {"type": "FeatureCollection", "features": provinces},
        "national": {"type": "FeatureCollection", "features": [
            {"type": "Feature", "properties": {"name": "Nepal"}, "geometry": mapping(national)}
        ]}
    }
