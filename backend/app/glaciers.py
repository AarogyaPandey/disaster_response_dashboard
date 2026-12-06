"""WGMS GlaMBIE glacier mass-change observations and transparent scenarios."""
from __future__ import annotations

import csv
import io
import math
import time
import zipfile

import httpx
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import JSONResponse

router = APIRouter(prefix="/api/glaciers", tags=["glaciers"])

DATA_URL = (
    "https://wgms.ch/downloads/"
    "GlaMBIE_Data_DOI_10.5904_wgms-glambie-2024-07.zip"
)
RESULT_FILE = (
    "glambie_results_20240716/calendar_years/15_south_asia_east.csv"
)
DATASET_START = 2000
DATASET_END = 2023
MAX_ARCHIVE_BYTES = 10 * 1024 * 1024
CACHE_SECONDS = 3600
_cache: tuple[float, dict] | None = None


def _parse_observations(payload: bytes) -> dict:
    try:
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            info = archive.getinfo(RESULT_FILE)
            if info.file_size > 100_000:
                raise ValueError("GlaMBIE regional result file is unexpectedly large.")
            with archive.open(info) as stream:
                text = io.TextIOWrapper(stream, encoding="utf-8-sig", newline="")
                reader = csv.DictReader(text)
                required = {
                    "start_dates",
                    "end_dates",
                    "glacier_area",
                    "combined_gt",
                    "combined_gt_errors",
                    "combined_mwe",
                    "combined_mwe_errors",
                }
                if not required.issubset(reader.fieldnames or []):
                    raise ValueError("GlaMBIE regional result schema is incomplete.")

                observations = []
                cumulative_gt = 0.0
                for row in reader:
                    start_year = float(row["start_dates"])
                    end_year = float(row["end_dates"])
                    if start_year < DATASET_START or end_year > DATASET_END:
                        continue
                    if (
                        not all(math.isfinite(value) for value in (start_year, end_year))
                        or end_year <= start_year
                        or not start_year.is_integer()
                        or not end_year.is_integer()
                    ):
                        raise ValueError("GlaMBIE contains an invalid annual interval.")

                    mass_change = float(row["combined_gt"])
                    mass_uncertainty = float(row["combined_gt_errors"])
                    water_equivalent = float(row["combined_mwe"])
                    water_uncertainty = float(row["combined_mwe_errors"])
                    glacier_area = float(row["glacier_area"])
                    values = (
                        mass_change,
                        mass_uncertainty,
                        water_equivalent,
                        water_uncertainty,
                        glacier_area,
                    )
                    if not all(math.isfinite(value) for value in values):
                        raise ValueError("GlaMBIE contains a non-finite observation.")
                    if mass_uncertainty < 0 or water_uncertainty < 0 or glacier_area <= 0:
                        raise ValueError("GlaMBIE contains an invalid uncertainty or area.")

                    cumulative_gt += mass_change
                    observations.append(
                        {
                            "start_year": int(start_year),
                            "end_year": int(end_year),
                            "mass_change_gt": mass_change,
                            "mass_uncertainty_gt": mass_uncertainty,
                            "water_equivalent_mwe": water_equivalent,
                            "water_uncertainty_mwe": water_uncertainty,
                            "glacier_area_km2": glacier_area,
                            "cumulative_mass_change_gt": cumulative_gt,
                        }
                    )
    except (KeyError, zipfile.BadZipFile, UnicodeDecodeError, csv.Error) as exc:
        raise ValueError("The WGMS archive does not contain readable GlaMBIE data.") from exc

    if not observations:
        raise ValueError("GlaMBIE South Asia East observations are unavailable.")
    expected_years = list(range(DATASET_START, DATASET_END))
    if [row["start_year"] for row in observations] != expected_years:
        raise ValueError("GlaMBIE South Asia East annual coverage is incomplete.")

    return {
        "region": "South Asia East",
        "period_start_year": DATASET_START,
        "period_end_year": DATASET_END,
        "observations": observations,
        "summary": {
            "cumulative_mass_change_gt": cumulative_gt,
            "annual_mean_mass_change_gt": cumulative_gt / len(observations),
            "latest_annual_mass_change_gt": observations[-1]["mass_change_gt"],
            "latest_annual_mass_uncertainty_gt": observations[-1][
                "mass_uncertainty_gt"
            ],
            "latest_glacier_area_km2": observations[-1]["glacier_area_km2"],
            "first_glacier_area_km2": observations[0]["glacier_area_km2"],
        },
        "source": {
            "name": "World Glacier Monitoring Service (WGMS), GlaMBIE Dataset 1.0.0",
            "doi": "10.5904/wgms-glambie-2024-07",
            "url": "https://wgms.ch/data_glambie/",
            "download_url": DATA_URL,
            "period_note": (
                "Annual regional estimates for 2000–2023. South Asia East is a "
                "regional observation, not a Nepal catchment-specific measurement."
            ),
        },
        "interpretation": (
            "Mass balance is not seasonal runoff. The scenario converts a user-set "
            "mass change to water-equivalent volume and applies user-set release "
            "and routing fractions; it does not estimate river discharge, water "
            "level, flood extent, or exposed people and assets."
        ),
    }


def _download_glambie_data() -> bytes:
    try:
        with httpx.Client(timeout=20.0, follow_redirects=True) as client:
            with client.stream("GET", DATA_URL) as response:
                response.raise_for_status()
                chunks = []
                total_bytes = 0
                for chunk in response.iter_bytes():
                    total_bytes += len(chunk)
                    if total_bytes > MAX_ARCHIVE_BYTES:
                        raise HTTPException(
                            status_code=503,
                            detail="The WGMS archive exceeds its size limit.",
                        )
                    chunks.append(chunk)
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=503,
            detail="The WGMS glacier dataset is temporarily unavailable.",
        ) from exc
    return b"".join(chunks)


@router.get("/observations")
def glacier_observations(refresh: bool = Query(default=False)):
    global _cache
    now = time.monotonic()
    if not refresh and _cache is not None and now - _cache[0] < CACHE_SECONDS:
        return _cache[1]

    try:
        data = _parse_observations(_download_glambie_data())
    except ValueError as exc:
        raise HTTPException(
            status_code=503,
            detail="The WGMS glacier dataset could not be validated.",
        ) from exc
    _cache = (now, data)
    return JSONResponse(
        content=data,
        headers={"Cache-Control": "public, max-age=3600"},
    )
