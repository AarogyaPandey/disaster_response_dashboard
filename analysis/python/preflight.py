"""Preflight for the original coverage-aware R analysis, with no fake outputs."""
from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path

import geopandas as gpd

from .contracts import CONTRACTS, RAW, InputError, nepal_bounds_check, verified_layer


def _utc(value: str) -> datetime:
    try:
        parsed = datetime.fromisoformat(value.replace("Z","+00:00"))
    except (AttributeError, ValueError) as exc:
        raise InputError("OSM snapshot time must be ISO 8601 with UTC offset") from exc
    if parsed.tzinfo is None:
        raise InputError("OSM snapshot timestamp requires an explicit UTC offset")
    return parsed.astimezone(timezone.utc)


def audit_sources(root: Path = RAW) -> dict:
    inputs = {}
    missing = []
    issues = []
    frames = {}
    for name, (filename, kind, fields) in CONTRACTS.items():
        path = root / filename
        present = path.is_file()
        inputs[name] = {"path":str(path), "exists":present}
        if not present:
            missing.append(name)
            continue
        try:
            frame = verified_layer(path,kind,fields)
            nepal_bounds_check(frame, name)
            frames[name] = frame
            inputs[name].update({
                "features":len(frame),
                "source_crs":"read and transformed to EPSG:32645",
                "geometry":kind,
            })
        except (OSError,ValueError,InputError) as exc:
            issues.append(f"{name}: {exc}")

    if "coverage" in frames and "impact" in frames:
        observed = frames["coverage"].geometry.union_all()
        impact = frames["impact"].geometry.union_all()
        if observed.intersection(impact).area <= 0:
            issues.append("Impact and actual satellite coverage do not overlap")
        outside = impact.difference(observed).area
        inputs["impact"]["outside_coverage_km2"] = round(outside/1e6,4)
        if outside > 1000:
            issues.append("Impact extends beyond analysed coverage by >1000 m²; inspect source definitions")
    if "reaches" in frames and "coverage" in frames:
        coverage = frames["coverage"].geometry.union_all()
        reaches = frames["reaches"]
        if not reaches.geometry.intersects(coverage).any():
            issues.append("No reach intersects UNOSAT analysed coverage")
        if any(geom.area <= 0 for geom in reaches.geometry):
            issues.append("Reach polygon with nonpositive area")
        for i in range(len(reaches)):
            for j in range(i+1,len(reaches)):
                if reaches.geometry.iloc[i].intersection(reaches.geometry.iloc[j]).area > 1:
                    issues.append("Reach polygons overlap in area; do not count exposure yet")
                    break

    if "buildings" in frames and "reaches" in frames:
        roi = frames["reaches"].geometry.union_all()
        if not frames["buildings"].geometry.intersects(roi).any():
            issues.append("No building feature intersects the river analysis corridor")
    if "roads" in frames and "reaches" in frames:
        roi = frames["reaches"].geometry.union_all()
        if not frames["roads"].geometry.intersects(roi).any():
            issues.append("No road feature intersects the river analysis corridor")

    manifest = root / "osm_source_manifest.json"
    if not manifest.is_file():
        missing.append("osm_source_manifest.json")
    else:
        try:
            meta = json.loads(manifest.read_text(encoding="utf-8"))
            date = _utc(meta["snapshot_utc"])
            if date >= datetime(2026,8,26,tzinfo=timezone.utc):
                issues.append("OSM snapshot timestamp is on/after the flood; use a pre-event source")
            if not meta.get("source_url") or not meta.get("license"):
                issues.append("OSM manifest requires source_url and license")
            inputs["osm_snapshot"] = {
                "snapshot_utc":date.isoformat(),
                "source_url":meta.get("source_url"),
                "license":meta.get("license"),
            }
        except (OSError,KeyError,ValueError,TypeError) as exc:
            issues.append(f"OSM manifest invalid: {exc}")

    source = root / "unosat_2026_source_manifest.json"
    if not source.is_file():
        missing.append("unosat_2026_source_manifest.json")
    else:
        try:
            meta = json.loads(source.read_text(encoding="utf-8"))
            if set(meta.get("input_zip_sha256",{})) != {"impact","coverage"}:
                raise InputError("missing independent impact and coverage SHA-256")
            inputs["unosat"] = {
                "citation":meta.get("citation"),
                "input_zip_sha256":meta["input_zip_sha256"],
                "area_check":meta.get("area_check"),
            }
        except (ValueError,OSError,KeyError) as exc:
            issues.append(f"UNOSAT manifest invalid: {exc}")

    # Validated centreline reaches are needed to interpret 5-km comparisons.
    reach_qc = root / "reach_generation_qc.json"
    if not reach_qc.is_file():
        missing.append("reach_generation_qc.json")
    else:
        try:
            qc = json.loads(reach_qc.read_text(encoding="utf-8"))
            if qc.get("needs_manual_geometry_review",True) and not qc.get("manual_review_approved",False):
                issues.append("Reach segmentation has not been approved after visual/manual GIS review")
        except (OSError,ValueError) as exc:
            issues.append(f"Reach QC metadata unreadable: {exc}")

    return {
        "ready_for_exposure_statistics":not missing and not issues,
        "missing":missing,
        "issues":issues,
        "inputs":inputs,
        "interpretation":(
            "Ready status only validates supplied files and provenance; it is not "
            "confirmation of satellite-detected damage or completeness."
        )
    }
