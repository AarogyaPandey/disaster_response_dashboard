from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app import weather


def test_monitor_schema_and_utc(monkeypatch):
    async def example(_params):
        return {"current": {
            "time": "2026-12-03T09:30",
            "temperature_2m": 4.5,
            "precipitation": 0.2,
            "relative_humidity_2m": 82,
            "wind_speed_10m": 12.4,
            "weather_code": 3,
        }}
    monkeypatch.setattr(weather, "_request", example)
    response = TestClient(app).get("/api/weather/monitor?location=corridor")
    assert response.status_code == 200
    data = response.json()
    assert data["temperature_c"] == 4.5
    assert data["data_time"] == "2026-12-03T09:30:00Z"
    assert data["timezone"] == "UTC"
    assert data["location_name"] == "Bhotekoshi corridor"


def test_forecast_hourly_arrays_and_time(monkeypatch):
    requested = {}
    async def example(params):
        requested.update(params)
        return {"hourly": {
            "time": ["2026-12-03T10:00", "2026-12-03T11:00"],
            "temperature_2m": [4.5, 5.5],
            "precipitation": [0.0, 2.1],
            "precipitation_probability": [10, 75],
            "weather_code": [2, 61],
        }}
    monkeypatch.setattr(weather, "_request", example)
    response = TestClient(app).get("/api/weather/forecast?location=corridor&days=3")
    assert response.status_code == 200
    samples = response.json()["hours"]
    assert len(samples) == 2
    assert samples[0]["time"] == "2026-12-03T10:00:00Z"
    assert samples[1]["precipitation_probability_pct"] == 75
    assert samples[1]["precipitation_mm"] == 2.1
    assert requested["forecast_hours"] == 72


def test_forecast_invalid_location_and_days():
    client = TestClient(app)
    assert client.get("/api/weather/forecast?location=unknown").status_code == 422
    assert client.get("/api/weather/forecast?days=8").status_code == 422


def test_forecast_rejects_mismatched_arrays(monkeypatch):
    async def example(_params):
        return {"hourly": {
            "time": ["2026-12-03T10:00", "2026-12-03T11:00"],
            "temperature_2m": [4.5],
            "precipitation": [0.0, 2.1],
            "precipitation_probability": [10, 75],
            "weather_code": [2, 61],
        }}
    monkeypatch.setattr(weather, "_request", example)
    result = TestClient(app).get("/api/weather/forecast?days=1")
    assert result.status_code == 503
