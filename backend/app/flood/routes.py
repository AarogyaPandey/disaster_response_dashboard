"""Historical flood-study API separate from live weather services."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path
import json
import hashlib

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.encoders import jsonable_encoder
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

def _cached_response(content: bytes, media_type: str, request: Request) -> Response:
    etag = f'"{hashlib.sha256(content).hexdigest()}"'
    headers = {"Cache-Control": "public, max-age=3600, must-revalidate", "ETag": etag}
    requested_tags = {
        tag.strip() for tag in request.headers.get("if-none-match", "").split(",")
    }
    if "*" in requested_tags or etag in requested_tags:
        return Response(status_code=304, headers=headers)
    return Response(content=content, media_type=media_type, headers=headers)


def _cached_json(payload: dict, request: Request) -> Response:
    content = json.dumps(
        jsonable_encoder(payload),
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")
    return _cached_response(content, "application/json", request)


@router.get("/event")
def event(request: Request):
    try:
        return _cached_json({**event_catalog(), "bbox": model_bounds()}, request)
    except (OSError, ValueError, KeyError, RuntimeError) as exc:
        raise HTTPException(503, "Validated 2026 flood study artifacts unavailable") from exc


@router.get("/diagnostics")
def diagnostics(request: Request):
    try:
        return _cached_json(research_diagnostics(), request)
    except (OSError, ValueError, KeyError) as exc:
        raise HTTPException(503, "Validated research summaries unavailable") from exc


@router.get("/predictors")
def predictors(request: Request):
    try:
        return _cached_json({"predictors": predictor_catalog()}, request)
    except (OSError, ValueError, KeyError, RuntimeError) as exc:
        raise HTTPException(503, "Terrain predictor rasters unavailable") from exc


@router.get("/predictors/{name}/tiles/{z}/{x}/{y}.png")
def predictor_tiles(name: str, z: int, x: int, y: int, request: Request):
    if name not in PREDICTOR_DEFINITIONS:
        raise HTTPException(404, "Unknown terrain predictor")
    if not (0 <= z <= 19 and 0 <= x < 2**z and 0 <= y < 2**z):
        raise HTTPException(404, "Unknown XYZ tile")
    try:
        content = render_predictor_tile(name, z, x, y)
    except (OSError, ValueError, RuntimeError) as exc:
        raise HTTPException(503, "Terrain predictor tile unavailable") from exc
    return _cached_response(content, "image/png", request)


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
def footprint(request: Request):
    try:
        return _cached_json(_footprint(), request)
    except (OSError, ValueError, KeyError) as exc:
        raise HTTPException(503,"Historical mapped footprint unavailable") from exc


@router.get("/tiles/{z}/{x}/{y}.png")
def tiles(z: int, x: int, y: int, request: Request):
    if not (0 <= z <= 19 and 0 <= x < 2**z and 0 <= y < 2**z):
        raise HTTPException(404, "Unknown XYZ tile")
    try:
        content = render_tile(z,x,y)
    except (OSError, ValueError, RuntimeError) as exc:
        raise HTTPException(503,"Susceptibility tile service unavailable") from exc
    return _cached_response(content, "image/png", request)


@router.get("/reach-analysis")
def reach_analysis_status(request: Request):
    processed = BASE.parent / "processed"
    reaches_path = processed / "reach_statistics.geojson"
    summary_path = processed / "corridor_summary.json"
    if reaches_path.is_file() and summary_path.is_file():
        try:
            import geopandas as gpd

            reaches = gpd.read_file(reaches_path)
            summary = json.loads(summary_path.read_text(encoding="utf-8"))
            return _cached_json(
                {
                    "status": "processed",
                    "scope": "Reviewed river reaches intersected with observed satellite coverage",
                    "reach_count": len(reaches),
                    "summary": summary,
                    "source": "analysis/R/01_exposure_analysis.R",
                    "note": "Potential exposure from spatial intersection, not verified damage.",
                },
                request,
            )
        except (OSError, ValueError) as exc:
            raise HTTPException(503, "Validated reach-analysis outputs are unreadable.") from exc
    return _cached_json(
        {
            "status": "awaiting_coverage_aware_processing",
            "scope": "Approximately 5 km river reaches in the satellite-observed footprint coverage",
            "requirements": [
                "separate UNOSAT analyzed-area polygon",
                "pre-event OSM roads and building inventory",
                "fixed reach segmentation and coverage-normalized exposure calculations",
            ],
            "note": "No reach-level values are inferred from the ML raster.",
        },
        request,
    )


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
