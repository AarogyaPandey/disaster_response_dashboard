"""Prepared, labelled national/regional weather visualizations.

All interpolation and geographic masking happen in Python. The browser only
renders returned GeoJSON. Points in areas without a provider sample are labelled
as interpolated estimates, never weather-station observations.
"""
from __future__ import annotations

from functools import lru_cache
from math import cos, radians
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from shapely.geometry import shape

from .weather import national_weather
from .admin import AdminLevel, region as admin_region

router = APIRouter(prefix="/api/weather", tags=["weather"])
Mode = Literal["monitor", "forecast"]
Variable = Literal["temperature", "precipitation"]

# Saturated, altitude-readable cold-to-warm ramp; six perceptual stages.
TEMPERATURE_STOPS = [
    (15, "#365c9a"), (35, "#3e83b5"), (50, "#46a797"),
    (65, "#e2c55d"), (77, "#e28a45"), (93, "#c55256")
]
PRECIPITATION_STOPS = [
    (0, "#b9cad2"), (.5, "#9ed6d5"), (2, "#62b3cc"),
    (4, "#427bb6"), (8, "#31549c"), (18, "#563f86")
]


def _rgb(hex_color: str) -> tuple[int, int, int]:
    return tuple(int(hex_color[i:i+2], 16) for i in (1, 3, 5))


def _color(value: float | None, variable: Variable) -> str:
    if value is None:
        return "#a9bac5"
    stops = TEMPERATURE_STOPS if variable == "temperature" else PRECIPITATION_STOPS
    if value <= stops[0][0]:
        return stops[0][1]
    for i, (stop, color) in enumerate(stops[1:], 1):
        if value <= stop:
            low, base = stops[i-1]
            fraction = (value-low)/(stop-low)
            a, b = _rgb(base), _rgb(color)
            return "#" + "".join(f"{round(x*(1-fraction)+y*fraction):02x}" for x, y in zip(a, b))
    return stops[-1][1]


def _value(sample: dict, mode: Mode, variable: Variable, hour: int) -> float | None:
    if mode == "monitor":
        raw = sample["current"]["temperature_c" if variable == "temperature" else "precipitation_mm"]
    else:
        raw = sample["hourly"]["temperature_c" if variable == "temperature" else "precipitation_mm"][hour]
    if raw is None:
        return None
    return float(raw) * 9 / 5 + 32 if variable == "temperature" else float(raw)


def _interpolate(lon: float, lat: float, samples: list[tuple[float, float, float]]) -> float | None:
    if not samples:
        return None
    cosine = cos(radians(lat))
    ranked = sorted(
        (((x-lon)*cosine)**2+(y-lat)**2, value)
        for x,y,value in samples
    )[:6]
    if ranked[0][0] < 1e-12:
        return ranked[0][1]
    sums = [(1/max(dist, .0001), value) for dist, value in ranked]
    return sum(w*v for w,v in sums)/sum(w for w,_ in sums)


def build_frame(
    national: dict,
    mode: Mode,
    variable: Variable,
    hour: int,
    selected: dict | None = None
) -> dict:
    if mode == "forecast" and not (0 <= hour < len(national["timestamps"])):
        raise HTTPException(422, detail="Forecast hour out of range")
    timestamp = (
        national["timestamps"][hour] if mode == "forecast"
        else national["samples"][0]["current"]["time"]
    )
    region_ids = set(selected["point_ids"]) if selected else None
    raw = national["samples"]
    valid = []
    points = []
    for site in raw:
        value = _value(site, mode, variable, hour)
        if value is None:
            continue
        valid.append((site["longitude"], site["latitude"], value))
        if region_ids is not None and site["id"] not in region_ids:
            continue
        label = f"{round(value)}°F" if variable == "temperature" else f"{value:.1f} mm"
        points.append({
            "type": "Feature",
            "properties": {
                "id": site["id"], "value": value, "color": _color(value, variable),
                "label": label, "time": timestamp, "estimate": False,
            },
            "geometry": {"type": "Point", "coordinates": [site["longitude"], site["latitude"]]},
        })
    grid_input = selected["grid"] if selected else national["display_grid"]
    grid = []
    for feature in grid_input["features"]:
        # Cell centroid can fall outside narrow clipped municipalities: use a point
        # actually inside the clipped polygon, not the original coarse-grid centre.
        center = shape(feature["geometry"]).representative_point()
        value = _interpolate(center.x, center.y, valid)
        grid.append({
            "type": "Feature", "geometry": feature["geometry"],
            "properties": {"value": value, "color": _color(value, variable)},
        })

    # For wards smaller than model-sampling separation, display a clearly
    # labelled derived point at the true geometry interior. Not a false station.
    if selected is not None and not points:
        center = shape(selected["boundary"]["features"][0]["geometry"]).representative_point()
        value = _interpolate(center.x, center.y, valid)
        if value is not None:
            label = f"{round(value)}°F" if variable == "temperature" else f"{value:.1f} mm"
            points.append({
                "type": "Feature",
                "properties": {
                    "id": f"estimated-{selected['level']}-{selected['id']}",
                    "value": value, "label": label,
                    "color": _color(value, variable), "time": timestamp,
                    "estimate": True,
                },
                "geometry": {"type": "Point", "coordinates": [center.x, center.y]},
            })
    point_values = [f["properties"]["value"] for f in points if f["properties"]["value"] is not None]
    grid_values = [f["properties"]["value"] for f in grid if f["properties"]["value"] is not None]
    return {
        "provider": "Open-Meteo", "time": timestamp, "mode": mode,
        "variable": variable,
        "points": {"type": "FeatureCollection", "features": points},
        "grid": {"type": "FeatureCollection", "features": grid},
        "point_range": {"minimum": min(point_values, default=None),
                        "maximum": max(point_values, default=None)},
        "grid_range": {"minimum": min(grid_values, default=None),
                       "maximum": max(grid_values, default=None)},
        "sample_count": len(points), "cell_count": len(grid),
        "processing": "Python inverse-distance-weighted sample interpolation; not a native model raster",
    }


@router.get("/frame")
async def weather_frame(
    mode: Mode = "monitor",
    variable: Variable = "temperature",
    hour: int = Query(default=0, ge=0, le=47),
    level: AdminLevel | None = None,
    id: int | None = Query(default=None, ge=1),
):
    if (level is None) != (id is None):
        raise HTTPException(422, detail="Both region level and ID are required")
    national = await national_weather(hours=48)
    selected = admin_region(level, id) if level is not None and id is not None else None
    return build_frame(national, mode, variable, hour, selected)
