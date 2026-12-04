"""GeoJSON preview import with explicit CRS detection and safe reprojection.

Supports legacy GeoJSON crs fields and user-selected CRS for projected files.
The API always emits RFC 7946-style WGS84 GeoJSON; does not persist uploads.
"""
from __future__ import annotations
from typing import Annotated
import io
import json
import re

import geopandas as gpd
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from shapely.geometry import shape
from shapely.validation import explain_validity

router = APIRouter(prefix="/api/layers", tags=["layers"])
MAX_SIZE = 20 * 1024 * 1024
EPSG_ALLOWED = {4326, 3857, 32644, 32645, 32646}
CRS84_NAMES = {"OGC:CRS84", "CRS84", "URN:OGC:DEF:CRS:OGC:1.3:CRS84"}


def source_epsg(metadata: object) -> int | None:
    if not isinstance(metadata, dict):
        return None
    props = metadata.get("properties")
    if not isinstance(props, dict):
        return None
    value = props.get("name")
    if not isinstance(value, str):
        return None
    if value.upper() in CRS84_NAMES:
        return 4326
    match = re.search(r"EPSG(?::|/|::)+(\d+)$", value, flags=re.IGNORECASE)
    return int(match.group(1)) if match else None


def geographic_coordinates(geojson: dict) -> bool:
    """Conservative range check only; never re-label projected x/y as geographic."""
    def visit(value: object) -> bool:
        if not isinstance(value, list):
            return False
        if len(value) >= 2 and all(isinstance(n, (int, float)) and not isinstance(n, bool) for n in value[:2]):
            return -180 <= value[0] <= 180 and -90 <= value[1] <= 90
        return bool(value) and all(visit(x) for x in value)
    def geom(g: dict) -> bool:
        if g["type"] == "GeometryCollection":
            return all(geom(i) for i in g["geometries"])
        return visit(g["coordinates"])
    return all(geom(f["geometry"]) for f in geojson["features"])


def normalized_preview(payload: bytes, selected_crs: str = "auto") -> dict:
    try:
        obj = json.loads(payload)
    except (ValueError, UnicodeDecodeError) as exc:
        raise HTTPException(422, "Invalid JSON file") from exc
    if not isinstance(obj, dict) or obj.get("type") != "FeatureCollection" or not isinstance(obj.get("features"), list):
        raise HTTPException(422, "Expected a GeoJSON FeatureCollection")
    features = obj["features"]
    if len(features) > 10000:
        raise HTTPException(413, "Maximum 10,000 features per preview")
    if not features:
        raise HTTPException(422, "The GeoJSON file has no features")
    if selected_crs != "auto":
        if not selected_crs.startswith("EPSG:"):
            raise HTTPException(422, "Select a supported source CRS")
        try:
            code = int(selected_crs.split(":")[1])
        except ValueError as exc:
            raise HTTPException(422, "Invalid EPSG code") from exc
    else:
        code = source_epsg(obj.get("crs"))
        if code is None and obj.get("crs") is None:
            if geographic_coordinates(obj):
                code = 4326
            else:
                raise HTTPException(422, "Projected coordinates detected. Select the correct source CRS.")
        elif code is None:
            raise HTTPException(422, "Unsupported GeoJSON CRS metadata. Select the correct source CRS.")
    if code not in EPSG_ALLOWED:
        raise HTTPException(422, "Supported CRS: EPSG:4326, 3857, 32644, 32645, 32646")
    try:
        geometries = []
        for feature in features:
            if not isinstance(feature, dict) or feature.get("type") != "Feature" or not isinstance(feature.get("geometry"), dict):
                raise HTTPException(422, "Invalid feature geometry")
            g = shape(feature["geometry"])
            if g.is_empty or not g.is_valid:
                raise HTTPException(422, f"Invalid feature geometry: {explain_validity(g)}")
            geometries.append(g)
        if code == 4326 and not geographic_coordinates(obj):
            raise HTTPException(422, "Coordinates do not match EPSG:4326; select the true source CRS")
        properties = [feature.get("properties") or {} for feature in features]
        frame = gpd.GeoDataFrame(properties, geometry=geometries, crs=f"EPSG:{code}")
        projected = frame.to_crs("EPSG:4326")
        output = json.loads(projected.to_json())
        output.pop("crs", None)
        return {
            "preview": output, "feature_count": len(output["features"]),
            "source_crs": f"EPSG:{code}", "target_crs": "EPSG:4326",
            "reprojected": code != 4326, "status": "unvalidated_preview",
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(422, "Unable to read or reproject feature geometries") from exc


@router.post("/import-geojson")
async def import_geojson(
    file: Annotated[UploadFile, File()],
    source_crs: Annotated[str, Form()] = "auto",
):
    if not (file.filename or "").lower().endswith((".geojson", ".json")):
        raise HTTPException(415, "Upload a .geojson or .json file")
    payload = await file.read(MAX_SIZE + 1)
    if len(payload) > MAX_SIZE:
        raise HTTPException(413, "Maximum upload size is 20 MB")
    return normalized_preview(payload, source_crs)
