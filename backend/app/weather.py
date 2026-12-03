"""Open-Meteo proxy for monitoring and a labelled hourly weather forecast.

Never treats forecast precipitation as a flood prediction or emergency alert.
Time values exposed to the UI are explicit ISO 8601 UTC timestamps.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from time import monotonic
from typing import Any
from .nepal_weather_grid import national_sampling

import httpx
from fastapi import APIRouter, HTTPException, Query

router = APIRouter(prefix="/api/weather", tags=["weather"])
LOCATIONS = {
    "corridor": (28.14, 85.32, "Bhotekoshi corridor"),
    "rasuwagadhi": (28.28, 85.37, "Rasuwagadhi area"),
    "syabrubesi": (28.16, 85.34, "Syabrubesi area"),
}
_FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
_cache: dict[str, tuple[float, Any]] = {}
_cache_lock = asyncio.Lock()
_TTL_SECONDS = 300


def _iso_utc(raw: str) -> str:
    """Open-Meteo is requested in UTC; it returns local-time strings without offsets."""
    try:
        value = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except (TypeError, ValueError) as exc:
        raise ValueError("Unexpected provider timestamp") from exc
    return value.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z") if value.tzinfo is None else value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _number(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _location(key: str) -> tuple[float, float, str]:
    location = LOCATIONS.get(key)
    if not location:
        raise HTTPException(status_code=422, detail="Unknown monitoring location")
    return location


async def _request(params: dict[str, Any]) -> Any:
    key = "&".join(f"{name}={params[name]}" for name in sorted(params))
    now = monotonic()
    cached = _cache.get(key)
    if cached and cached[0] > now:
        return cached[1]
    async with _cache_lock:
        now = monotonic()
        cached = _cache.get(key)
        if cached and cached[0] > now:
            return cached[1]
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                response = await client.get(_FORECAST_URL, params=params)
                response.raise_for_status()
                data = response.json()
            if not isinstance(data, (dict, list)):
                raise ValueError("Unexpected weather response")
        except (httpx.HTTPError, ValueError) as exc:
            raise HTTPException(status_code=503, detail="Weather provider temporarily unavailable") from exc
        _cache[key] = (monotonic() + _TTL_SECONDS, data)
        return data


def _base(location: str) -> dict[str, Any]:
    lat, lon, name = _location(location)
    return {
        "location_id": location, "location_name": name,
        "latitude": lat, "longitude": lon,
        "provider": "Open-Meteo", "timezone": "UTC",
        "disclaimer": "Model-derived weather context, not a flood warning or a hydrological forecast",
    }


@router.get("/monitor")
async def monitor(location: str = Query(default="corridor")) -> dict[str, Any]:
    base = _base(location)
    data = await _request({
        "latitude": base["latitude"], "longitude": base["longitude"],
        "current": "temperature_2m,precipitation,relative_humidity_2m,wind_speed_10m,weather_code",
        "timezone": "UTC",
    })
    current = data.get("current")
    if not isinstance(current, dict) or "time" not in current:
        raise HTTPException(status_code=503, detail="Incomplete current weather response")
    try:
        timestamp = _iso_utc(current["time"])
    except ValueError as exc:
        raise HTTPException(status_code=503, detail="Invalid provider timestamp") from exc
    return {
        **base, "mode": "monitor", "data_time": timestamp,
        "temperature_c": _number(current.get("temperature_2m")),
        "precipitation_mm": _number(current.get("precipitation")),
        "humidity_pct": _number(current.get("relative_humidity_2m")),
        "wind_speed_kmh": _number(current.get("wind_speed_10m")),
        "weather_code": current.get("weather_code"),
    }


@router.get("/forecast")
async def forecast(
    location: str = Query(default="corridor"),
    days: int = Query(default=3, ge=1, le=7),
) -> dict[str, Any]:
    base = _base(location)
    data = await _request({
        "latitude": base["latitude"], "longitude": base["longitude"],
        "hourly": "temperature_2m,precipitation,precipitation_probability,weather_code",
        "forecast_hours": days * 24, "timezone": "UTC",
    })
    hourly = data.get("hourly")
    keys = ("time", "temperature_2m", "precipitation", "precipitation_probability", "weather_code")
    if not isinstance(hourly, dict) or not all(isinstance(hourly.get(k), list) for k in keys):
        raise HTTPException(status_code=503, detail="Incomplete forecast response")
    rows = list(zip(*(hourly[k] for k in keys)))
    if any(len(hourly[k]) != len(hourly["time"]) for k in keys):
        raise HTTPException(status_code=503, detail="Forecast array lengths do not match")
    try:
        samples = [
            {
                "time": _iso_utc(t), "temperature_c": _number(temp),
                "precipitation_mm": _number(precip),
                "precipitation_probability_pct": _number(prob),
                "weather_code": code,
            }
            for t, temp, precip, prob, code in rows
        ]
    except ValueError as exc:
        raise HTTPException(status_code=503, detail="Invalid provider timestamp") from exc
    return {**base, "mode": "forecast", "hours": samples}


@router.get("/nepal")
async def national_weather(hours: int = Query(default=48, ge=12, le=72)) -> dict[str, Any]:
    """National point samples for current data and hourly time playback.

    The client interpolates the sparse samples onto generalized Nepal display
    cells. These are explicitly NOT native model raster grid cells.
    """
    sites, mask = national_sampling()
    params = {
        "latitude": ",".join(str(s["latitude"]) for s in sites),
        "longitude": ",".join(str(s["longitude"]) for s in sites),
        "current": "temperature_2m,precipitation,relative_humidity_2m,wind_speed_10m,weather_code",
        "hourly": "temperature_2m,precipitation,precipitation_probability,weather_code",
        "forecast_hours": hours,
        "timezone": "UTC",
    }
    records = await _request(params)
    if not isinstance(records, list) or len(records) != len(sites):
        raise HTTPException(503, detail="Weather provider returned an incomplete national batch")

    output = []
    reference_times: list[str] | None = None
    hourly_keys = ("time", "temperature_2m", "precipitation", "precipitation_probability", "weather_code")
    try:
        for site, record in zip(sites, records, strict=True):
            current = record["current"]
            hourly = record["hourly"]
            if not all(isinstance(hourly.get(key), list) and len(hourly[key]) == hours for key in hourly_keys):
                raise ValueError("Incomplete weather timeseries")
            timestamps = [_iso_utc(value) for value in hourly["time"]]
            if reference_times is None:
                reference_times = timestamps
            elif timestamps != reference_times:
                raise ValueError("Mismatched timestamps across sites")
            output.append({
                **site,
                "current": {
                    "time": _iso_utc(current["time"]),
                    "temperature_c": _number(current.get("temperature_2m")),
                    "precipitation_mm": _number(current.get("precipitation")),
                    "humidity_pct": _number(current.get("relative_humidity_2m")),
                    "wind_kmh": _number(current.get("wind_speed_10m")),
                    "weather_code": current.get("weather_code"),
                },
                "hourly": {
                    "temperature_c": [_number(x) for x in hourly["temperature_2m"]],
                    "precipitation_mm": [_number(x) for x in hourly["precipitation"]],
                    "precipitation_probability_pct": [_number(x) for x in hourly["precipitation_probability"]],
                    "weather_code": hourly["weather_code"],
                },
            })
    except (TypeError, KeyError, ValueError) as exc:
        raise HTTPException(503, detail="Invalid weather provider time-series response") from exc

    return {
        "provider": "Open-Meteo",
        "data_type": "model-derived national sample points",
        "timezone": "UTC",
        "timestamps": reference_times or [],
        "samples": output,
        "display_grid": mask,
        "display_grid_method": "IDW interpolation of model-derived point samples; not native weather-model grid",
        "mask_source": "Repository data/files Province boundaries (original user-provided dataset)",
    }
