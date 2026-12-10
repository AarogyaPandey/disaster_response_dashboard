"""Acquire and validate separate official UNOSAT impact and analysis coverage.

Do not use the map frame (AOI) in place of the independently assessed
satellite observation footprint.
"""
from __future__ import annotations

from pathlib import Path
from tempfile import TemporaryDirectory
import zipfile

import geopandas as gpd
import httpx

from .contracts import RAW, InputError, atomic_geojson, atomic_json, nepal_bounds_check, sha256_file, utc_now

SOURCE = "UNOSAT (2026), Satellite-detected mudflow and rockflow, Rasuwa & Nuwakot"
DOI = "https://doi.org/10.63253/1y26ihdq"
URLS = {
    "impact": "https://ihp-wins.unesco.org/dataset/054c3516-e2b8-49a4-a256-1de4b7431ec6/resource/9f9498b2-4b48-4e83-8c8c-b227d5938a08/download/floodextent_20260826_nepal.zip",
    "coverage": "https://ihp-wins.unesco.org/dataset/054c3516-e2b8-49a4-a256-1de4b7431ec6/resource/11195e74-c0cb-4c18-b2c4-190eea71059c/download/unosat_analysis_extent_20260826_20260827.zip",
}
LIMIT_BYTES = 50 * 1024 * 1024


def download_zip(url: str, destination: Path, overwrite: bool = False) -> None:
    if destination.exists() and not overwrite:
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    temp = destination.with_suffix(".partial")
    try:
        with httpx.Client(timeout=httpx.Timeout(60.0, connect=15.0), follow_redirects=True) as client:
            with client.stream("GET", url) as response:
                response.raise_for_status()
                size = 0
                with temp.open("wb") as output:
                    for block in response.iter_bytes(chunk_size=65536):
                        size += len(block)
                        if size > LIMIT_BYTES:
                            raise InputError(f"UNOSAT download exceeds {LIMIT_BYTES//1048576} MiB")
                        output.write(block)
        if not zipfile.is_zipfile(temp):
            raise InputError("The official resource returned a non-ZIP body; use the manual file download")
        temp.replace(destination)
    except (httpx.HTTPError, OSError) as exc:
        raise InputError(
            f"Official download failed: {exc}. Download the two ZIP archives from {DOI} "
            "in your browser and provide their paths to the CLI."
        ) from exc
    finally:
        temp.unlink(missing_ok=True)


def read_shapefile_zip(path: Path) -> gpd.GeoDataFrame:
    if not path.exists() or not zipfile.is_zipfile(path):
        raise InputError(f"Invalid/missing UNOSAT ZIP: {path}")
    with TemporaryDirectory(prefix="floodscope_unosat_") as directory:
        folder = Path(directory)
        with zipfile.ZipFile(path) as z:
            entries = z.infolist()
            if len(entries) > 200 or sum(i.file_size for i in entries) > LIMIT_BYTES:
                raise InputError("ZIP has excessive files or uncompressed size")
            for entry in entries:
                relative = Path(entry.filename.replace("\\", "/"))
                if (relative.is_absolute() or ".." in relative.parts or
                        ((entry.external_attr >> 16) & 0o170000) == 0o120000):
                    raise InputError("Unsafe ZIP archive path or symbolic link")
            shp = [i.filename for i in entries if i.filename.lower().endswith(".shp")]
            if len(shp) != 1:
                raise InputError(f"Expect one source shapefile in ZIP; found {len(shp)}")
            base = Path(shp[0]).with_suffix("")
            for ext in (".shp", ".shx", ".dbf", ".prj"):
                if not any(Path(i.filename).with_suffix("") == base and
                           i.filename.lower().endswith(ext) for i in entries):
                    raise InputError(f"Missing shapefile companion {ext}: {path}")
            z.extractall(folder)
        frame = gpd.read_file(folder / shp[0])
    if frame.empty or frame.crs is None:
        raise InputError(f"Empty or unknown-CRS UNOSAT source: {path}")
    if frame.geometry.isna().any() or frame.geometry.is_empty.any() or not frame.geometry.is_valid.all():
        raise InputError(f"Invalid polygon geometry in UNOSAT archive: {path}")
    if not {g.geom_type for g in frame.geometry}.issubset({"Polygon", "MultiPolygon"}):
        raise InputError(f"Expected polygon geometry in {path.name}")
    result = frame.to_crs("EPSG:32645")
    result.attrs["original_crs"] = frame.crs.to_string()
    nepal_bounds_check(result, path.name)
    return result


def prepare_unosat(impact_zip: Path, coverage_zip: Path, *, overwrite: bool = False,
                   output_dir: Path = RAW) -> dict:
    if impact_zip.resolve() == coverage_zip.resolve():
        raise InputError("Impact and analysis-coverage ZIPs must be different files")
    destinations = {name: output_dir / f"{name}.geojson" for name in ("impact", "coverage")}
    if not overwrite and any(path.exists() for path in destinations.values()):
        raise InputError("Existing impact/coverage GeoJSON found; rerun with --force only after checking sources")
    frames = {
        "impact": read_shapefile_zip(impact_zip),
        "coverage": read_shapefile_zip(coverage_zip),
    }
    impact_union = frames["impact"].geometry.union_all()
    coverage_union = frames["coverage"].geometry.union_all()
    if not impact_union.intersects(coverage_union):
        raise InputError("Observed extent does not intersect UNOSAT analysis coverage")
    areas = {
        "impact_km2": float(impact_union.area/1e6),
        "coverage_km2": float(coverage_union.area/1e6),
        "impact_outside_coverage_km2":
            float(impact_union.difference(coverage_union).area/1e6),
    }
    if not (0.05 < areas["impact_km2"] < 1000 and
            0.1 < areas["coverage_km2"] < 10000):
        raise InputError(f"Unexpected UNOSAT source areas; inspect CRS/geometry: {areas}")

    meta = {
        "event_date": "2026-08-26",
        "observation_dates": ["2026-08-26", "2026-08-27"],
        "source": SOURCE,
        "citation": DOI,
        "downloaded_from": URLS,
        "processed_utc": utc_now(),
        "input_zip_sha256": {
            "impact": sha256_file(impact_zip),
            "coverage": sha256_file(coverage_zip),
        },
        "input_features": {name: len(frame) for name,frame in frames.items()},
        "source_crs": {name: frame.attrs.get("original_crs") for name,frame in frames.items()},
        "area_check": areas,
        "qa_note": (
            "Impact and analyzed-area extent are separate preliminary satellite interpretation. "
            "Map frame/AOI is NOT acceptable as coverage. The impact geometry is not silently "
            "expanded to include unobserved areas. Review any impact outside coverage."
        ),
    }
    for name, frame in frames.items():
        atomic_geojson(frame, destinations[name], overwrite=overwrite)
    atomic_json(meta, output_dir / "unosat_2026_source_manifest.json")
    return meta
