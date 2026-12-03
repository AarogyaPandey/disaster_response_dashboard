"""Deterministic, non-overlapping river-reach corridor polygons.

Requires a QA-reviewed, connected upstream-to-downstream river centreline with
known CRS. Elevation/chainage CSVs alone are not sufficient source geometry.
"""
from __future__ import annotations

from math import ceil
from pathlib import Path

import geopandas as gpd
from shapely.geometry import LineString, MultiLineString, MultiPoint, Point
from shapely.ops import linemerge, voronoi_diagram

from .contracts import CRS, RAW, InputError, atomic_geojson, atomic_json, nepal_bounds_check, sha256_file, utc_now


def load_centerline(path: Path, upstream_longitude: float, upstream_latitude: float,
                    max_upstream_distance_m: float = 2000) -> LineString:
    if not path.exists():
        raise InputError(f"Missing georeferenced centreline: {path}")
    raw = gpd.read_file(path)
    if raw.crs is None or raw.empty or raw.geometry.isna().any():
        raise InputError("Centreline must have nonempty geometry and a source CRS")
    linework = raw.to_crs(CRS)
    parts = []
    for geom in linework.geometry:
        if geom.geom_type == "LineString":
            parts.append(geom)
        elif geom.geom_type == "MultiLineString":
            parts.extend(geom.geoms)
        else:
            raise InputError("Centreline must contain only line geometries")
    merged = linemerge(MultiLineString(parts)) if len(parts) > 1 else parts[0]
    if not isinstance(merged, LineString) or merged.is_empty or not merged.is_simple:
        raise InputError("Centreline must be one connected, unbranched, non-self-crossing LineString")
    if not 1000 < merged.length < 500000:
        raise InputError("Unexpected river centreline length; verify CRS and corridor")
    nepal_bounds_check(gpd.GeoDataFrame(geometry=[merged],crs=CRS), "Centreline")
    if not (79 < upstream_longitude < 90 and 25 < upstream_latitude < 32):
        raise InputError("Upstream start coordinates must be longitude, latitude in Nepal")
    upstream = gpd.GeoSeries([Point(upstream_longitude, upstream_latitude)],
                           crs="EPSG:4326").to_crs(CRS).iloc[0]
    first = Point(merged.coords[0])
    last = Point(merged.coords[-1])
    forward, reverse = upstream.distance(first), upstream.distance(last)
    if min(forward, reverse) > max_upstream_distance_m:
        raise InputError(
            f"Upstream reference is {min(forward, reverse):.0f} m from river endpoint; "
            "verify Rasuwagadhi start and projected geometry"
        )
    if abs(forward - reverse) < 200:
        raise InputError("Upstream endpoint ambiguous; supply a more accurate reference")
    if reverse < forward:
        merged = LineString(reversed(merged.coords))
    return merged


def reach_geometry(line: LineString, reach_length_m: float = 5000,
                   corridor_m: float = 1500, sample_step_m: float = 500) -> tuple[gpd.GeoDataFrame, dict]:
    """Voronoi partition from equally spaced chainage samples within reach intervals.

    For a strongly meandering or braided corridor, manual review of assigned
    Voronoi boundaries remains required; overlapping reach geometry is rejected.
    """
    if not 500 <= reach_length_m <= 20000:
        raise InputError("reach_length_m must be 500–20000")
    if not 100 <= corridor_m <= 5000:
        raise InputError("corridor_m must be 100–5000")
    if not 50 <= sample_step_m <= 1000:
        raise InputError("sample_step_m must be 50–1000")
    if line.is_empty or not line.is_simple:
        raise InputError("Centreline is empty or self-crossing")
    total = line.length
    n = ceil(total / reach_length_m)
    corridor = line.buffer(corridor_m, cap_style=2, join_style=2)
    if corridor.is_empty or not corridor.is_valid:
        raise InputError("Corridor buffer is invalid")
    points: list[Point] = []
    reach_assignment: list[int] = []
    chain_range: list[tuple[float,float]] = []
    for reach in range(n):
        low = reach * reach_length_m
        high = min((reach + 1)*reach_length_m, total)
        chain_range.append((low,high))
        count = max(1,ceil((high-low) / sample_step_m))
        for j in range(count):
            station = low + ((j+.5)/count)*(high-low)
            points.append(line.interpolate(station))
            reach_assignment.append(reach)
    # Envelope must enclose all of the buffered corridor, including both ends.
    cells = voronoi_diagram(MultiPoint(points), envelope=corridor.envelope.buffer(2500))
    grouped = [[] for _ in range(n)]
    for cell in cells.geoms:
        # Each Voronoi region contains precisely one generating centreline site.
        candidate = next((i for i,p in enumerate(points) if cell.covers(p)), None)
        if candidate is None:
            raise InputError("Unable to assign Voronoi region to centreline chainage")
        clipped = cell.intersection(corridor)
        if not clipped.is_empty and clipped.area > .1:
            grouped[reach_assignment[candidate]].append(clipped)
    from shapely.ops import unary_union
    geometries = [unary_union(pieces) for pieces in grouped]
    if any(g.is_empty or not g.is_valid for g in geometries):
        raise InputError("Empty or invalid reach polygons produced; inspect source centreline")
    combined = unary_union(geometries)
    gap = corridor.symmetric_difference(combined).area
    if gap > max(10, corridor.area * 1e-5):
        raise InputError(f"Reach polygons do not cover corridor (gap {gap:.2f} m2)")
    # Adjacent polygons may share boundaries, but positive-area overlaps are forbidden.
    for i, geom in enumerate(geometries):
        for other in geometries[i+1:]:
            if geom.intersection(other).area > 1:
                raise InputError("Overlapping reach polygons; source line needs topological review")
    payload = [
        {
            "reach_id":f"R{i+1:03d}",
            "chain_from_km":round(low/1000,3),
            "chain_to_km":round(high/1000,3),
            "channel_km":round((high-low)/1000,3),
            "corridor_m":corridor_m,
            "geometry":geometries[i]
        }
        for i,(low,high) in enumerate(chain_range)
    ]
    frame = gpd.GeoDataFrame(payload,crs=CRS)
    summary = {
        "reach_count":n,
        "channel_length_km":round(total/1000,3),
        "corridor_area_km2":round(corridor.area/1e6,4),
        "partition_gap_m2":round(gap,5),
        "method":"Chainage-sampled Voronoi partition, clipped to centerline corridor",
        "reach_length_m":reach_length_m,
        "corridor_m":corridor_m,
        "sample_step_m":sample_step_m,
        "needs_manual_geometry_review":True,
    }
    return frame, summary


def prepare_reaches(source_path: Path, longitude: float, latitude: float,
                    output: Path = RAW / "reaches.geojson", overwrite: bool = False,
                    reach_length_m: float = 5000, corridor_m: float = 1500,
                    sample_step_m: float = 500) -> dict:
    source = load_centerline(source_path, longitude, latitude)
    frame, qc = reach_geometry(source,reach_length_m,corridor_m,sample_step_m)
    qc.update({
        "source":str(source_path),
        "source_sha256":sha256_file(source_path),
        "upstream_reference_wgs84":[longitude,latitude],
        "generated_utc":utc_now(),
        "review_note":"Inspect river channel continuity, downstream orientation, every 5-km boundary, and tight meander intersections before analytical release."
    })
    atomic_geojson(frame,output,overwrite=overwrite)
    atomic_json(qc,output.parent/"reach_generation_qc.json")
    return qc
