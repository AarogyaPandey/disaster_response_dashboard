"""Shared preflight contracts and validated input helpers."""
from __future__ import annotations

from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path

import geopandas as gpd
from shapely.geometry import Polygon, MultiPolygon
from shapely.validation import explain_validity

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"
CRS = "EPSG:32645"
CONTRACTS = {
    "impact": ("impact.geojson", "polygon", ()),
    "coverage": ("coverage.geojson", "polygon", ()),
    "reaches": ("reaches.geojson", "polygon", ("reach_id",)),
    "buildings": ("buildings.geojson", "polygon", ("asset_id",)),
    "roads": ("roads.geojson", "line", ("asset_id",)),
}


class InputError(ValueError):
    """User-actionable problem with a real source dataset."""


def sha256_file(path: Path) -> str:
    digest = sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024*1024), b""):
            digest.update(block)
    return digest.hexdigest()


def verified_layer(path: Path, kind: str, fields: tuple[str, ...] = ()) -> gpd.GeoDataFrame:
    if not path.is_file():
        raise InputError(f"Missing required geospatial source: {path}")
    frame = gpd.read_file(path)
    if frame.empty:
        raise InputError(f"Empty geospatial layer: {path}")
    if frame.crs is None:
        raise InputError(f"Unknown CRS; do not assume WGS84 for: {path}")
    absent = set(fields) - set(frame.columns)
    if absent:
        raise InputError(f"{path.name}: missing required fields {sorted(absent)}")
    if frame.geometry.isna().any() or frame.geometry.is_empty.any() or not frame.geometry.is_valid.all():
        raise InputError(f"{path.name}: null, empty or invalid geometry; repair explicitly")
    if kind == "polygon":
        valid = {"Polygon", "MultiPolygon"}
    elif kind == "line":
        valid = {"LineString", "MultiLineString"}
    else:
        raise ValueError(f"Unsupported geometry contract: {kind}")
    found = {geom.geom_type for geom in frame.geometry}
    if not found.issubset(valid):
        raise InputError(f"{path.name}: geometry {sorted(found)} is not {kind}")
    for field in fields:
        if frame[field].isna().any() or frame[field].astype(str).str.strip().eq("").any():
            raise InputError(f"{path.name}: {field} has missing IDs")
        if frame[field].astype(str).duplicated().any():
            raise InputError(f"{path.name}: {field} must have unique IDs")
    return frame.to_crs(CRS)


def nepal_bounds_check(frame: gpd.GeoDataFrame, name: str) -> None:
    west, south, east, north = frame.to_crs(4326).total_bounds
    if not (79 < west < 90 and 79 < east < 90 and 25 < south < 32 and 25 < north < 32):
        raise InputError(f"{name}: bounds are outside Nepal; check source CRS ({west}, {south}, {east}, {north})")


def atomic_geojson(frame: gpd.GeoDataFrame, path: Path, overwrite: bool = False) -> None:
    if path.exists() and not overwrite:
        raise InputError(f"Refusing to overwrite {path}; use --force after reviewing provenance")
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".pending.geojson")
    try:
        frame.to_crs(4326).to_file(temp, driver="GeoJSON")
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def atomic_json(payload: dict, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".pending.json")
    try:
        temp.write_text(json.dumps(payload, indent=2, sort_keys=True)+"\n", encoding="utf-8")
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")
