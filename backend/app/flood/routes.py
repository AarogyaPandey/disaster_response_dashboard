"""Historical flood-study API separate from live weather services."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path
import json

from fastapi import APIRouter, HTTPException, Query
import rasterio
from rasterio.warp import transform
from fastapi.responses import Response
import geopandas as gpd
from shapely.geometry import mapping

from .catalog import (
    BASE,
    CLASS_COLORS,
    PREDICTOR_DEFINITIONS,
    event_catalog,
    research_diagnostics,
)
from .tiles import (
    RASTER,
    model_bounds,
    predictor_catalog,
    render_predictor_tile,
    render_tile,
)

router = APIRouter(prefix="/api/flood", tags=["flood-study"])


@router.get("/event")
def event():
    try:
        return {**event_catalog(), "bbox": model_bounds()}
    except (OSError, ValueError, KeyError, RuntimeError) as exc:
        raise HTTPException(503, "Validated 2026 flood study artifacts unavailable") from exc


@router.get("/diagnostics")
def diagnostics():
    try:
        return research_diagnostics()
    except (OSError, ValueError, KeyError) as exc:
        raise HTTPException(503, "Validated research summaries unavailable") from exc


@router.get("/predictors")
def predictors():
    try:
        return {"predictors": predictor_catalog()}
    except (OSError, ValueError, KeyError, RuntimeError) as exc:
        raise HTTPException(503, "Terrain predictor rasters unavailable") from exc


@router.get("/predictors/{name}/tiles/{z}/{x}/{y}.png")
def predictor_tiles(name: str, z: int, x: int, y: int):
    if name not in PREDICTOR_DEFINITIONS:
        raise HTTPException(404, "Unknown terrain predictor")
    if not (0 <= z <= 19 and 0 <= x < 2**z and 0 <= y < 2**z):
        raise HTTPException(404, "Unknown XYZ tile")
    try:
        content = render_predictor_tile(name, z, x, y)
    except (OSError, ValueError, RuntimeError) as exc:
        raise HTTPException(503, "Terrain predictor tile unavailable") from exc
    return Response(
        content=content,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=3600"},
    )


@lru_cache(maxsize=1)
def _footprint():
    filename = BASE / "hot_flood_npl_flood_extent.geojson"
    with filename.open(encoding="utf-8") as handle:
        raw = json.load(handle)
    if raw.get("type") != "FeatureCollection":
        raise ValueError("Flood extent file is not a FeatureCollection")
    source_crs = raw.get("crs",{}).get("properties",{}).get("name", "")
    if source_crs.upper() != "EPSG:32645":
        raise ValueError("Expected original HOT extent coordinates in EPSG:32645")
    frame = gpd.GeoDataFrame.from_features(raw["features"], crs="EPSG:32645")
    if frame.empty or frame.geometry.isna().any() or frame.geometry.is_empty.any():
        raise ValueError("Flood extent geometry missing")
    # Simplify in metres in its original projected CRS, then transform into WGS84.
    frame["geometry"] = frame.geometry.simplify(5, preserve_topology=True)
    frame = frame.to_crs("EPSG:4326")
    features = [
        {"type":"Feature","properties":{"source":"HOT mapped flood extent","event":"2026-08-26"},
         "geometry":mapping(geometry)}
        for geometry in frame.geometry
    ]
    return {"type":"FeatureCollection","features":features}


@router.get("/footprint")
def footprint():
    try:
        return _footprint()
    except (OSError, ValueError, KeyError) as exc:
        raise HTTPException(503,"Historical mapped footprint unavailable") from exc


@router.get("/tiles/{z}/{x}/{y}.png")
def tiles(z: int, x: int, y: int):
    if not (0 <= z <= 19 and 0 <= x < 2**z and 0 <= y < 2**z):
        raise HTTPException(404, "Unknown XYZ tile")
    try:
        content = render_tile(z,x,y)
    except (OSError, ValueError, RuntimeError) as exc:
        raise HTTPException(503,"Susceptibility tile service unavailable") from exc
    return Response(content=content, media_type="image/png",
        headers={"Cache-Control":"public, max-age=3600"})


@router.get("/reach-analysis")
def reach_analysis_status():
    return {
        "status": "awaiting_coverage_aware_processing",
        "scope": "Approximately 5 km river reaches in the satellite-observed footprint coverage",
        "requirements": [
            "separate UNOSAT analyzed-area polygon",
            "pre-event OSM roads and building inventory",
            "fixed reach segmentation and coverage-normalized exposure calculations"
        ],
        "note": "No reach-level area, road length or damage counts are inferred from the ML raster."
    }


@router.get("/identify")
def identify(lon: float = Query(ge=-180, le=180),
             lat: float = Query(ge=-90, le=90)):
    """Read the actual 30 m categorical model grid at a clicked WGS84 location."""
    try:
        with rasterio.open(RASTER) as src:
            native_x, native_y = transform("EPSG:4326",src.crs,[lon],[lat])
            row, column = src.index(native_x[0],native_y[0])
            if not (0 <= row < src.height and 0 <= column < src.width):
                return {"within_model_domain":False,"class":None}
            masked = next(src.sample([(native_x[0],native_y[0])],masked=True))
            if masked.mask[0]:
                return {"within_model_domain":False,"class":None}
            class_id = int(masked[0])
            if class_id not in CLASS_COLORS:
                return {"within_model_domain":False,"class":None}
            return {
                "within_model_domain":True,"class":class_id,
                "label":CLASS_COLORS[class_id]["name"],
                "probability_band":CLASS_COLORS[class_id]["range"],
                "resolution_m":30,
                "note":"Retrospective modelled susceptibility; not a flood warning",
            }
    except (OSError, ValueError, RuntimeError) as exc:
        raise HTTPException(503,"Susceptibility identify unavailable") from exc
