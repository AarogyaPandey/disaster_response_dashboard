"""Tests of Python weather processing and regional display contracts.

The Open-Meteo network is mocked; the real committed shapefiles are used by
other backend tests and by the administrative region integration test below.
"""
from fastapi.testclient import TestClient
from shapely.geometry import Point, shape

from backend.app.main import app
from backend.app import weather_frames
from backend.app.admin import admin_catalog
from backend.app.weather_frames import build_frame


def source_fixture():
    times = [f"2026-12-03T{index:02d}:00:00Z" for index in range(2)]
    return {
        "timestamps": times,
        "samples": [
            {
                "id": "sample-west", "longitude": 80.5, "latitude": 28.0,
                "current": {"time": times[0], "temperature_c": 10, "precipitation_mm": 0},
                "hourly": {"temperature_c": [10, 12], "precipitation_mm": [0.2, 1.7]},
            },
            {
                "id": "sample-east", "longitude": 87.5, "latitude": 27.0,
                "current": {"time": times[0], "temperature_c": 20, "precipitation_mm": 1},
                "hourly": {"temperature_c": [20, 23], "precipitation_mm": [1, 4]},
            },
        ],
        "display_grid": {"type": "FeatureCollection", "features": [
            {
                "type": "Feature",
                "properties": {},
                "geometry": {"type": "Polygon", "coordinates": [[
                    [79, 26], [89,26], [89,31], [79,31], [79,26]
                ]]},
            }
        ]},
    }


def test_frames_are_time_dependent_and_fahrenheit():
    sample = source_fixture()
    before = build_frame(sample, "forecast", "temperature", 0)
    after = build_frame(sample, "forecast", "temperature", 1)
    assert before["points"]["features"][0]["properties"]["label"] == "50°F"
    assert after["points"]["features"][0]["properties"]["label"] == "54°F"
    assert before["time"] != after["time"]
    assert before["grid"]["features"][0]["properties"]["value"] != after["grid"]["features"][0]["properties"]["value"]


def test_fully_masked_small_ward_gets_clearly_labelled_estimate():
    source = source_fixture()
    polygon = {"type": "Polygon", "coordinates": [[
        [85.2, 27.7], [85.22, 27.7], [85.22, 27.72],
        [85.2, 27.72], [85.2, 27.7]
    ]]}
    selected = {
        "level": "ward", "id": 1, "point_ids": [],
        "boundary": {"type": "FeatureCollection", "features": [
            {"type": "Feature", "properties": {}, "geometry": polygon}
        ]},
        "grid": {"type": "FeatureCollection", "features": [
            {"type": "Feature", "geometry": polygon, "properties": {}}
        ]}
    }
    frame = build_frame(source, "monitor", "temperature", 0, selected)
    assert frame["sample_count"] == 1
    point = frame["points"]["features"][0]
    assert point["properties"]["estimate"] is True
    assert shape(selected["boundary"]["features"][0]["geometry"]).covers(Point(*point["geometry"]["coordinates"]))
    assert frame["cell_count"] == 1
    assert frame["grid_range"]["maximum"] is not None


def test_frame_api_filters_and_masks_province(monkeypatch):
    async def fake_national(hours=48):
        return source_fixture()

    monkeypatch.setattr(weather_frames, "national_weather", fake_national)
    province = admin_catalog()["provinces"][0]
    response = TestClient(app).get(
        f"/api/weather/frame?mode=monitor&variable=temperature&hour=0&level=province&id={province['id']}"
    )
    assert response.status_code == 200, response.text[:500]
    body = response.json()
    assert body["provider"] == "Open-Meteo"
    assert body["cell_count"] >= 1
    assert body["point_range"]["maximum"] is not None


def test_province_boundaries_use_committed_data():
    response = TestClient(app).get("/api/admin/province-boundaries")
    assert response.status_code == 200
    result = response.json()
    assert len(result["provinces"]["features"]) == 7
    assert result["national"]["features"][0]["geometry"]["type"] in ("Polygon", "MultiPolygon")


def test_invalid_frame_hour_and_filter_rejected():
    client = TestClient(app)
    assert client.get("/api/weather/frame?hour=99").status_code == 422
    assert client.get("/api/weather/frame?level=ward").status_code == 422
