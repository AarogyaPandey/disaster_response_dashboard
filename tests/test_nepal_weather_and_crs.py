"""Regression tests for Nepal national weather batch, CRS imports, and map contracts."""
import json

from fastapi.testclient import TestClient
from pyproj import Transformer

from backend.app.main import app
from backend.app import weather
from backend.app.nepal_weather_grid import national_sampling


def test_nepal_sampling_is_national_and_masked():
    samples, mask = national_sampling()
    assert 40 <= len(samples) <= 120
    assert len(mask["features"]) > 200
    assert min(item["longitude"] for item in samples) < 81.0
    assert max(item["longitude"] for item in samples) > 87.0
    assert min(item["latitude"] for item in samples) < 27.0
    assert max(item["latitude"] for item in samples) > 29.3


def test_nepal_batch_monitor_and_forecast(monkeypatch):
    samples, _ = national_sampling()

    async def mock_request(params):
        assert "latitude" in params and "," in params["latitude"]
        assert params["forecast_hours"] == 12
        result = []
        for _ in samples:
            result.append({
                "current": {
                    "time": "2026-12-03T00:00", "temperature_2m": 16,
                    "precipitation": 0.0, "relative_humidity_2m": 50,
                    "wind_speed_10m": 5, "weather_code": 1
                },
                "hourly": {
                    "time": [f"2026-12-03T{hour:02d}:00" for hour in range(12)],
                    "temperature_2m": [10 + hour for hour in range(12)],
                    "precipitation": [hour / 10 for hour in range(12)],
                    "precipitation_probability": [hour for hour in range(12)],
                    "weather_code": [3] * 12,
                }
            })
        return result

    monkeypatch.setattr(weather, "_request", mock_request)
    response = TestClient(app).get("/api/weather/nepal?hours=12")
    assert response.status_code == 200
    payload = response.json()
    assert len(payload["samples"]) == len(samples)
    assert len(payload["timestamps"]) == 12
    assert payload["timestamps"][0] == "2026-12-03T00:00:00Z"
    assert payload["samples"][0]["hourly"]["temperature_c"][11] == 21
    assert "not native" in payload["display_grid_method"].lower()


def test_geojson_with_wgs84_crs_metadata_imports():
    geo = {
        "type": "FeatureCollection",
        "crs": {"type": "name", "properties": {"name": "urn:ogc:def:crs:EPSG::4326"}},
        "features": [{
            "type": "Feature", "properties": {"name": "sample"},
            "geometry": {"type": "Point", "coordinates": [85.3, 27.7]}
        }]
    }
    response = TestClient(app).post("/api/layers/import-geojson",
        files={"file": ("sample.geojson", json.dumps(geo).encode(), "application/geo+json")},
        data={"source_crs": "auto"})
    assert response.status_code == 200
    assert response.json()["source_crs"] == "EPSG:4326"
    assert response.json()["preview"]["features"][0]["geometry"]["coordinates"] == [85.3, 27.7]


def test_utm_zone45_geojson_is_reprojected_with_selected_crs():
    forward = Transformer.from_crs("EPSG:4326", "EPSG:32645", always_xy=True)
    x, y = forward.transform(85.3, 27.7)
    geo = {
        "type": "FeatureCollection",
        "features": [{
            "type": "Feature", "properties": {},
            "geometry": {"type": "Point", "coordinates": [x, y]}
        }]
    }
    client = TestClient(app)
    files = {"file": ("projected.geojson", json.dumps(geo).encode(), "application/geo+json")}
    without_crs = client.post("/api/layers/import-geojson", files=files, data={"source_crs": "auto"})
    assert without_crs.status_code == 422
    response = client.post("/api/layers/import-geojson", files=files,
        data={"source_crs": "EPSG:32645"})
    assert response.status_code == 200
    coords = response.json()["preview"]["features"][0]["geometry"]["coordinates"]
    assert abs(coords[0] - 85.3) < 0.00001
    assert abs(coords[1] - 27.7) < 0.00001
