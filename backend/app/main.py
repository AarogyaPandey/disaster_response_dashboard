"""FloodScope research API: no production exposure numbers without validated R output."""
from __future__ import annotations
from datetime import datetime, timezone
from pathlib import Path
from typing import Annotated
import io
import json
import os
import tempfile
import zipfile

import httpx
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from .weather import router as weather_router
from .upload_geojson import router as geojson_router
from .admin import router as admin_router
from .weather_frames import router as weather_frames_router
from .flood.routes import router as flood_router

BASE = Path(__file__).resolve().parents[2]
REACHES_PATH = Path(os.getenv("FLOODSCOPE_REACHES", BASE / "data" / "processed" / "reach_statistics.geojson"))
MAX_UPLOAD = 20 * 1024 * 1024
app = FastAPI(title="FloodScope Nepal API", version="0.1.0", description="Reproducible spatial analytics portal")
app.add_middleware(GZipMiddleware, minimum_size=1500)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"], allow_methods=["GET", "POST"], allow_headers=["*"])
app.include_router(weather_router)
app.include_router(geojson_router)
app.include_router(admin_router)
app.include_router(weather_frames_router)
app.include_router(flood_router)

@app.get("/api/health")
def health():
    return {"status": "ok", "service": "floodscope-api", "timestamp": datetime.now(timezone.utc).isoformat()}

@app.get("/api/events")
def events():
    return {"events": [{"id": "nepal-2026-bhotekoshi", "name": "Bhotekoshi–Trishuli flood", "date": "2026-08-26", "status": "historical", "country": "Nepal"}]}

@app.get("/api/layers")
def layers():
    return {"layers": [], "message": "Only processed and validated layers will be catalogued."}

@app.get("/api/reaches")
def reaches():
    if not REACHES_PATH.exists():
        return {"reaches": [], "status": "not_processed", "message": "Run the R statistical pipeline before exposing metrics."}
    try:
        import geopandas as gpd
        frame = gpd.read_file(REACHES_PATH)
        expected = ["reach_id", "area_ha", "coverage_pct", "buildings_exposed", "roads_exposed_km", "building_exposure_pct", "road_exposure_pct"]
        if not set(expected).issubset(frame.columns):
            raise ValueError("Reach schema incomplete")
        records = json.loads(frame[expected].to_json(orient="records"))
        return {"reaches": records, "status": "processed"}
    except (ValueError, OSError) as exc:
        raise HTTPException(status_code=422, detail=f"Invalid reach statistics: {exc}") from exc

@app.get("/api/weather/current")
async def weather_current(latitude: float = 28.14, longitude: float = 85.32):
    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
        raise HTTPException(422, detail="Invalid coordinates")
    params = {"latitude": latitude, "longitude": longitude, "current": "temperature_2m,precipitation", "timezone": "UTC"}
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            response = await client.get("https://api.open-meteo.com/v1/forecast", params=params)
            response.raise_for_status()
            current = response.json()["current"]
        return {"time": current["time"], "temperature_2m": current.get("temperature_2m"), "precipitation": current.get("precipitation"), "latitude": latitude, "longitude": longitude, "source": "Open-Meteo", "time_zone": "UTC", "interpretation": "model-derived contextual weather, not field observations"}
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        raise HTTPException(503, detail="Weather service temporarily unavailable") from exc

@app.get("/api/weather/historical")
async def weather_historical(latitude: float = 28.14, longitude: float = 85.32, start_date: str = "2026-08-20", end_date: str = "2026-08-28"):
    try:
        start, end = [datetime.strptime(t, "%Y-%m-%d").date() for t in (start_date, end_date)]
    except ValueError as exc:
        raise HTTPException(422, detail="Dates must be ISO YYYY-MM-DD") from exc
    if end < start or (end - start).days > 31:
        raise HTTPException(422, detail="Date range must be 0–31 days in chronological order")
    params={"latitude":latitude,"longitude":longitude,"start_date":start_date,"end_date":end_date,"hourly":"temperature_2m,precipitation","timezone":"UTC"}
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response=await client.get("https://archive-api.open-meteo.com/v1/archive",params=params)
            response.raise_for_status()
        return {"source":"Open-Meteo historical archive","unit_note":"Check hourly_units in the response","data":response.json(),"interpretation":"historical model/reanalysis context; not a causal attribution"}
    except httpx.HTTPError as exc:
        raise HTTPException(503, detail="Historical weather service unavailable") from exc

def safe_shapefile_preview(payload: bytes):
    """Only zipped shapefiles, no extraction to server file system outside a temp directory."""
    import geopandas as gpd
    try:
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            entries = archive.infolist()
            if len(entries) > 40 or sum(i.file_size for i in entries) > 100_000_000:
                raise HTTPException(413, detail="Archive is too large or contains too many files")
            if any(i.is_dir() is False and (i.filename.startswith('/') or '..' in Path(i.filename).parts) for i in entries):
                raise HTTPException(400, detail="Unsafe archive paths")
            # Disallow symlinks and other special files.
            if any(((i.external_attr >> 16) & 0o170000) == 0o120000 for i in entries):
                raise HTTPException(400, detail="Symlinks are not accepted")
            paths = [i.filename for i in entries if i.filename.lower().endswith('.shp')]
            if len(paths) != 1:
                raise HTTPException(422, detail="Provide exactly one shapefile inside the ZIP")
            with tempfile.TemporaryDirectory() as tmp:
                archive.extractall(tmp)
                gdf = gpd.read_file(Path(tmp) / paths[0])
                if gdf.crs is None:
                    raise HTTPException(422, detail="The shapefile requires a valid CRS (.prj)")
                if len(gdf) > 10000:
                    raise HTTPException(413, detail="Maximum 10,000 features per preview")
                if not gdf.geometry.notna().all() or not gdf.is_valid.all():
                    raise HTTPException(422, detail="Null or invalid geometry; repair before importing")
                feature_collection = json.loads(gdf.to_crs(4326).to_json())
                return {"preview": feature_collection, "feature_count": len(gdf), "source_crs": str(gdf.crs), "status":"unvalidated_preview"}
    except zipfile.BadZipFile as exc:
        raise HTTPException(422, detail="Invalid ZIP archive") from exc

@app.post("/api/layers/import")
async def preview_layer(file: Annotated[UploadFile, File(description="Zipped shapefile, maximum 20MB")]):
    if not (file.filename or '').lower().endswith('.zip'):
        raise HTTPException(415, detail="Only zipped shapefiles are handled by this endpoint")
    payload=await file.read(MAX_UPLOAD+1)
    if len(payload)>MAX_UPLOAD:
        raise HTTPException(413, detail="Maximum 20MB upload")
    return safe_shapefile_preview(payload)


@app.get("/api/exposure")
def exposure():
    """Keep missing observations as JSON null, including reaches outside coverage."""
    import geopandas as gpd
    summary = REACHES_PATH.with_name("corridor_summary.json")
    if not REACHES_PATH.is_file() or not summary.is_file():
        raise HTTPException(404, "Run analysis/R/01_exposure_analysis.R again to generate the map and statistics.")
    frame = gpd.read_file(REACHES_PATH).to_crs(4326).sort_values("reach_id")
    return {"summary": json.loads(summary.read_text(encoding="utf-8")),
            "map": json.loads(frame.to_json(drop_id=True, na="null"))}


@app.get("/api/exposure/layers/{name}")
def exposure_layer(name: str):
    from fastapi.responses import FileResponse
    import geopandas as gpd
    raw = BASE / "data" / "raw"
    out = REACHES_PATH.parent
    if name == "river":
        path = BASE / "data/building_and_river/river_main_rasuwagadhi_galchhi.shp"
        if not path.is_file():
            raise HTTPException(404, "Missing river centerline")
        return json.loads(gpd.read_file(path).to_crs(4326).to_json(drop_id=True))
    paths = {"coverage": raw / "coverage.geojson", "impact": raw / "impact.geojson",
             "roads": raw / "roads.geojson", "buildings": out / "building_exposure.geojson",
             "exposedRoads": out / "road_exposure.geojson"}
    if name not in paths or not paths[name].is_file():
        raise HTTPException(404, "Unknown or unavailable exposure layer")
    return FileResponse(paths[name], media_type="application/geo+json",
                        headers={"Cache-Control": "no-cache"})
