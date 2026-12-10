import csv
import io
import zipfile

import pytest
from fastapi.testclient import TestClient

from backend.app import glaciers
from backend.app.main import app


def _archive(rows):
    content = io.StringIO()
    writer = csv.DictWriter(
        content,
        fieldnames=[
            "start_dates",
            "end_dates",
            "glacier_area",
            "region",
            "combined_gt",
            "combined_gt_errors",
            "combined_mwe",
            "combined_mwe_errors",
        ],
    )
    writer.writeheader()
    writer.writerows(rows)
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as zipped:
        zipped.writestr(glaciers.RESULT_FILE, content.getvalue())
    return archive.getvalue()


def _annual_rows():
    rows = []
    for year in range(2000, 2023):
        rows.append(
            {
                "start_dates": year,
                "end_dates": year + 1,
                "glacier_area": 1000,
                "region": "south_asia_east",
                "combined_gt": -2,
                "combined_gt_errors": 0.5,
                "combined_mwe": -0.2,
                "combined_mwe_errors": 0.05,
            }
        )
    rows.append(
        {
            "start_dates": 2023,
            "end_dates": 2024,
            "glacier_area": 900,
            "region": "south_asia_east",
            "combined_gt": -50,
            "combined_gt_errors": 1,
            "combined_mwe": -5,
            "combined_mwe_errors": 0.1,
        }
    )
    return rows


def test_parser_sums_cumulative_mass_change_and_excludes_out_of_period_row():
    result = glaciers._parse_observations(_archive(_annual_rows()))

    assert len(result["observations"]) == 23
    assert result["observations"][-1]["end_year"] == 2023
    assert result["summary"]["cumulative_mass_change_gt"] == pytest.approx(-46)
    assert result["summary"]["latest_annual_mass_change_gt"] == -2
    assert result["summary"]["latest_glacier_area_km2"] == 1000


def test_endpoint_returns_clear_unavailable_status_for_invalid_archive(monkeypatch):
    monkeypatch.setattr(glaciers, "_download_glambie_data", lambda: b"not a zip")
    monkeypatch.setattr(glaciers, "_cache", None)

    response = TestClient(app).get("/api/glaciers/observations?refresh=true")

    assert response.status_code == 503
    assert response.json()["detail"] == "The WGMS glacier dataset could not be validated."
