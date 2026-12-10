"""FloodScope research API: no production exposure numbers without validated R output."""
from __future__ import annotations
import asyncio
from datetime import datetime, timedelta, timezone
from functools import lru_cache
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
from .flood.catalog import CLASS_COLORS
from .flood.routes import router as flood_router
from .glaciers import router as glaciers_router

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
app.include_router(glaciers_router)

_REACH_WEATHER_TTL = timedelta(hours=24)
_reach_weather_cache: dict[
    tuple[float, float, str, str], tuple[datetime, dict]
] = {}
_reach_weather_locks: dict[tuple[float, float, str, str], asyncio.Lock] = {}
_reach_weather_locks_guard = asyncio.Lock()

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

@app.get("/api/exposure/export/{kind}")
def exposure_export(kind: str):
    from fastapi.responses import FileResponse

    exports = {
        "csv": (REACHES_PATH.with_name("reach_statistics.csv"), "text/csv"),
        "geojson": (REACHES_PATH, "application/geo+json"),
        "data_dictionary": (
            REACHES_PATH.with_name("data_dictionary.csv"),
            "text/csv",
        ),
        "provenance": (
            REACHES_PATH.with_name("provenance.json"),
            "application/json",
        ),
    }
    if kind not in exports:
        raise HTTPException(404, "Unknown exposure export")
    path, media_type = exports[kind]
    if not path.is_file():
        raise HTTPException(404, f"Exposure export unavailable: {path.name}")
    return FileResponse(
        path,
        media_type=media_type,
        filename=path.name,
        headers={"Cache-Control": "no-cache"},
    )

@app.get("/api/exposure/provenance")
def exposure_provenance():
    path = REACHES_PATH.with_name("provenance.json")
    if not path.is_file():
        raise HTTPException(404, "Run the R analysis to generate provenance.")
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise HTTPException(503, "Exposure provenance is unreadable.") from exc

@app.get("/api/exposure/reaches/{reach_id}/weather")
async def reach_historical_weather(reach_id: str):
    if not REACHES_PATH.is_file():
        raise HTTPException(404, "Reviewed reach geometry is unavailable.")
    try:
        import geopandas as gpd

        reaches_frame = gpd.read_file(REACHES_PATH)
        if reaches_frame.crs is None or "reach_id" not in reaches_frame:
            raise ValueError("Reach file requires a CRS and reach_id column.")
        selected = reaches_frame.loc[reaches_frame["reach_id"] == reach_id]
        if selected.empty:
            raise HTTPException(404, f"Unknown reach: {reach_id}")
        point = selected.to_crs(4326).geometry.iloc[0].representative_point()
        latitude = round(float(point.y), 6)
        longitude = round(float(point.x), 6)
    except HTTPException:
        raise
    except (OSError, ValueError) as exc:
        raise HTTPException(503, "Reviewed reach geometry could not be read.") from exc

    start_date = "2026-08-20"
    end_date = "2026-08-30"
    key = (latitude, longitude, start_date, end_date)
    async with _reach_weather_locks_guard:
        request_lock = _reach_weather_locks.setdefault(key, asyncio.Lock())

    async with request_lock:
        cached = _reach_weather_cache.get(key)
        now = datetime.now(timezone.utc)
        if cached and now - cached[0] < _REACH_WEATHER_TTL:
            return cached[1]

        params = {
            "latitude": latitude,
            "longitude": longitude,
            "start_date": start_date,
            "end_date": end_date,
            "hourly": "precipitation,temperature_2m",
            "timezone": "UTC",
        }
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                response = await client.get(
                    "https://archive-api.open-meteo.com/v1/archive",
                    params=params,
                )
                response.raise_for_status()
                weather_data = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise HTTPException(
                503, "Historical weather context is temporarily unavailable."
            ) from exc
        if not isinstance(weather_data, dict) or not isinstance(
            weather_data.get("hourly"), dict
        ):
            raise HTTPException(502, "Historical weather response has no hourly data.")

        result = {
            "reach_id": reach_id,
            "location": {"latitude": latitude, "longitude": longitude},
            "start_date": start_date,
            "end_date": end_date,
            "event_date": "2026-08-26",
            "source": "Open-Meteo historical archive",
            "time_zone": "UTC",
            "interpretation": "Context only; not causal attribution or a warning.",
            "data": weather_data,
        }
        _reach_weather_cache[key] = (now, result)
        if len(_reach_weather_cache) > 64:
            oldest_key = min(
                _reach_weather_cache,
                key=lambda cache_key: _reach_weather_cache[cache_key][0],
            )
            _reach_weather_cache.pop(oldest_key, None)
            _reach_weather_locks.pop(oldest_key, None)
        return result


@lru_cache(maxsize=1)
def _building_susceptibility_layer(
    polygon_path: str,
    polygon_mtime_ns: int,
    raster_path: str,
    raster_mtime_ns: int,
) -> dict:
    import geopandas as gpd
    import numpy as np
    import pandas as pd
    import rasterio
    from rasterio.warp import transform

    polygon_file = Path(polygon_path)
    class_raster = Path(raster_path)
    if (
        polygon_file.stat().st_mtime_ns != polygon_mtime_ns
        or class_raster.stat().st_mtime_ns != raster_mtime_ns
    ):
        raise RuntimeError("Building or susceptibility data changed during loading.")

    frame = gpd.read_file(polygon_file)
    if frame.crs is None or frame.empty or frame.geometry.isna().any() or frame.geometry.is_empty.any():
        raise ValueError("Building footprints require non-empty geometries and a valid CRS.")

    representative_points = frame.geometry.representative_point()
    with rasterio.open(class_raster) as raster:
        if raster.crs is None or raster.count != 1:
            raise ValueError("Susceptibility raster requires one georeferenced band.")
        xs, ys = transform(
            frame.crs,
            raster.crs,
            representative_points.x.tolist(),
            representative_points.y.tolist(),
        )
        class_ids: list[int | None] = []
        for sample in raster.sample(zip(xs, ys), masked=True):
            value = sample[0]
            class_id = None
            if not np.ma.is_masked(value):
                candidate = int(value)
                if float(value) == candidate and candidate in CLASS_COLORS:
                    class_id = candidate
            class_ids.append(class_id)

    frame["susceptibility_class"] = class_ids
    frame["susceptibility_label"] = [
        CLASS_COLORS[class_id]["name"] if class_id is not None else None
        for class_id in class_ids
    ]
    frame["susceptibility_color"] = [
        CLASS_COLORS[class_id]["color"] if class_id is not None else None
        for class_id in class_ids
    ]
    for column in frame.select_dtypes(include=["datetime", "datetimetz"]).columns:
        frame[column] = frame[column].map(
            lambda value: value.isoformat() if pd.notna(value) else None
        )
    return json.loads(frame.to_json(drop_id=True, na="null"))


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
    if name == "observed-status":
        path = BASE / "data" / "building_and_river" / "observed_building_status.shp"
        if not path.is_file():
            raise HTTPException(404, "Observed building-status points are unavailable")
        frame = gpd.read_file(path)
        required = {"id", "status", "source_geo", "suscepti_1"}
        if frame.crs is None or not required.issubset(frame.columns):
            raise HTTPException(422, "Observed status points have an incomplete schema or CRS")
        if frame.empty or not frame.geometry.geom_type.eq("Point").all():
            raise HTTPException(422, "Observed status records must be point geometries")
        candidates = frame.loc[frame["status"].isin(["Damaged", "Destroyed"])].to_crs(4326)
        return JSONResponse(
            content=json.loads(candidates.to_json(drop_id=True)),
            headers={"Cache-Control": "no-cache"},
        )
    paths = {"coverage": raw / "coverage.geojson", "impact": raw / "impact.geojson",
             "roads": raw / "roads.geojson", "buildings": out / "building_exposure.geojson",
             "exposedRoads": out / "road_exposure.geojson"}
    if name == "building-susceptibility":
        path = paths["buildings"]
        if not path.is_file():
            raise HTTPException(404, "Building footprints are unavailable")
        raster_path = BASE / "data" / "ml_2026" / "susceptibility_class_2026_30m.tif"
        if not raster_path.is_file():
            raise HTTPException(503, "The 30 m susceptibility raster is unavailable")
        try:
            return _building_susceptibility_layer(
                str(path), path.stat().st_mtime_ns,
                str(raster_path), raster_path.stat().st_mtime_ns,
            )
        except (OSError, ValueError, RuntimeError) as exc:
            raise HTTPException(503, "Building susceptibility classes unavailable") from exc
    if name not in paths or not paths[name].is_file():
        raise HTTPException(404, "Unknown or unavailable exposure layer")
    return FileResponse(paths[name], media_type="application/geo+json",
                        headers={"Cache-Control": "no-cache"})


@app.get("/api/exposure/river-profile")
def river_profile():
    import geopandas as gpd
    import numpy as np
    import rasterio
    from rasterio.warp import transform

    river_path = BASE / "data" / "building_and_river" / "river_main_rasuwagadhi_galchhi.shp"
    elevation_path = BASE / "data" / "ml_2026" / "predictors" / "elevation.tif"
    if not river_path.is_file() or not elevation_path.is_file():
        raise HTTPException(404, "River centerline or elevation raster is unavailable.")

    river = gpd.read_file(river_path)
    if river.empty or river.crs is None:
        raise HTTPException(422, "River centerline must contain geometry with a valid CRS.")

    with rasterio.open(elevation_path) as dem:
        if dem.crs is None:
            raise HTTPException(422, "Elevation raster has no CRS.")
        if not dem.crs.is_projected or dem.crs.linear_units != "metre":
            raise HTTPException(422, "Elevation raster must use a projected metre CRS.")
        resolution_m = round(max(abs(dem.res[0]), abs(dem.res[1])), 1)
        geometry = river.to_crs(dem.crs).geometry.dropna()
        if geometry.empty or geometry.iloc[0].geom_type != "LineString":
            raise HTTPException(422, "River centerline must be a non-empty LineString.")
        line = geometry.iloc[0]
        if line.length <= 0:
            raise HTTPException(422, "River centerline has no measurable length.")

        station_count = 181
        offsets = np.linspace(-250.0, 250.0, 41)
        distances = np.linspace(0.0, line.length, station_count)
        sample_coordinates: list[tuple[float, float]] = []
        station_coordinates: list[tuple[float, float]] = []
        for distance in distances:
            station = line.interpolate(float(distance))
            before = line.interpolate(max(0.0, float(distance) - 15.0))
            after = line.interpolate(min(line.length, float(distance) + 15.0))
            dx, dy = after.x - before.x, after.y - before.y
            tangent_length = float(np.hypot(dx, dy))
            if tangent_length == 0:
                raise HTTPException(422, "River centerline contains an unmeasurable segment.")
            normal_x, normal_y = -dy / tangent_length, dx / tangent_length
            row = [
                (station.x + normal_x * float(offset), station.y + normal_y * float(offset))
                for offset in offsets
            ]
            sample_coordinates.extend(row)
            station_coordinates.append(row[len(offsets) // 2])

        def elevation(value):
            raw = value[0]
            if np.ma.is_masked(raw) or not np.isfinite(float(raw)):
                return None
            return round(float(raw), 1)

        sampled = [elevation(sample) for sample in dem.sample(sample_coordinates, masked=True)]
        surface = [
            sampled[index * len(offsets):(index + 1) * len(offsets)]
            for index in range(station_count)
        ]
        centerline_elevations = [row[len(offsets) // 2] for row in surface]
        if not any(value is not None for value in centerline_elevations):
            raise HTTPException(422, "Elevation raster has no valid samples along the river.")

        longitudes, latitudes = transform(
            dem.crs,
            "EPSG:4326",
            [point[0] for point in station_coordinates],
            [point[1] for point in station_coordinates],
        )

    valid_cells = sum(value is not None for row in surface for value in row)
    total_cells = station_count * len(offsets)
    return {
        "source": "elevation.tif",
        "direction": "Rasuwagadhi to Galchhi, following the digitized river centerline",
        "route_length_km": round(line.length / 1000.0, 3),
        "terrain_half_width_m": 250,
        "resolution_m": resolution_m,
        "surface_coverage_pct": round(valid_cells / total_cells * 100.0, 1),
        "offsets_m": [round(float(offset), 1) for offset in offsets],
        "surface_elevations_m": surface,
        "points": [
            {
                "distance_km": round(float(distance) / 1000.0, 3),
                "longitude": round(float(longitude), 6),
                "latitude": round(float(latitude), 6),
                "elevation_m": elevation,
            }
            for distance, longitude, latitude, elevation in zip(
                distances, longitudes, latitudes, centerline_elevations
            )
        ],
        "interpretation": (
            "Terrain elevation sampled from the DEM along and beside the mapped channel. "
            "The animated marker is a route-position cue, not simulated water, flood depth, "
            "or flow velocity."
        ),
    }
