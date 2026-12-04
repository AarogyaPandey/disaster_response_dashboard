"""Controlled geometry and official-source preparation regression tests.

Synthetic square geometries are unit-test fixtures only, never real event data.
"""
from pathlib import Path
import json
import zipfile

import geopandas as gpd
from shapely.geometry import LineString, Polygon, box

from analysis.python.contracts import InputError, verified_layer
from analysis.python.preflight import audit_sources
from analysis.python.reaches import load_centerline, reach_geometry, prepare_reaches
from analysis.python.unosat import prepare_unosat


def frame(geom, crs="EPSG:32645", **columns):
    return gpd.GeoDataFrame({**columns, "geometry":[geom]},crs=crs)


def shp_archive(tmp_path: Path, name: str, geometry: Polygon) -> Path:
    folder=tmp_path / name
    folder.mkdir()
    target=folder / f"{name}.shp"
    frame(geometry).to_file(target,driver="ESRI Shapefile")
    archive=tmp_path / f"{name}.zip"
    with zipfile.ZipFile(archive,"w") as z:
        for file in folder.iterdir():
            z.write(file,arcname=file.name)
    return archive


def test_official_input_converter_keeps_extent_and_coverage_distinct(tmp_path):
    coverage=shp_archive(tmp_path,"coverage",box(330000,3100000,331000,3101000))
    impact=shp_archive(tmp_path,"impact",box(330300,3100300,330700,3100700))
    output=tmp_path / "sources"
    result=prepare_unosat(impact,coverage,output_dir=output)
    assert 0.15 < result["area_check"]["impact_km2"] < .17
    assert result["area_check"]["coverage_km2"] == 1.0
    assert result["input_zip_sha256"]["impact"] != result["input_zip_sha256"]["coverage"]
    assert (output/"impact.geojson").is_file()
    assert (output/"coverage.geojson").is_file()
    assert (output/"unosat_2026_source_manifest.json").is_file()
    assert gpd.read_file(output/"coverage.geojson").crs.to_epsg() == 4326
    try:
        prepare_unosat(impact,coverage,output_dir=output)
    except InputError as exc:
        assert "--force" in str(exc).lower()
    else:
        raise AssertionError("UNOSAT converter overwrote existing outputs without approval")


def test_upstream_direction_and_length_without_coordinates_in_csv(tmp_path):
    line=LineString([(342000,3100000),(330000,3100000)])
    source=tmp_path/"river.geojson"
    frame(line).to_crs(4326).to_file(source,driver="GeoJSON")
    reference=gpd.GeoSeries([box(330000,3100000,330001,3100001).centroid],
                            crs=32645).to_crs(4326).iloc[0]
    oriented=load_centerline(source,reference.x,reference.y)
    assert abs(oriented.coords[0][0]-330000) < .001
    assert abs(oriented.coords[0][1]-3100000) < .001
    assert round(oriented.length)==12000
    result,qa=reach_geometry(oriented,reach_length_m=5000,corridor_m=1500,
                             sample_step_m=500)
    assert list(result.reach_id)==["R001","R002","R003"]
    assert list(result.channel_km)==[5.0,5.0,2.0]
    assert qa["needs_manual_geometry_review"] is True
    assert qa["partition_gap_m2"] < 10
    assert result.geometry.is_valid.all()
    assert all(g.area>0 for g in result.geometry)
    assert all(result.geometry.iloc[i].intersection(result.geometry.iloc[j]).area <= 1
               for i in range(len(result)) for j in range(i+1,len(result)))


def test_reach_export_and_provenance(tmp_path):
    p=tmp_path/"river.geojson"
    frame(LineString([(330000,3100000),(341000,3100000)])).to_crs(4326).to_file(p,driver="GeoJSON")
    point=gpd.GeoSeries([box(330000,3100000,330001,3100001).centroid],
                        crs=32645).to_crs(4326).iloc[0]
    report=prepare_reaches(p,point.x,point.y,output=tmp_path/"reaches.geojson")
    assert report["reach_count"]==3
    assert (tmp_path/"reaches.geojson").is_file()
    assert json.loads((tmp_path/"reach_generation_qc.json").read_text())["needs_manual_geometry_review"]
    assert gpd.read_file(tmp_path/"reaches.geojson").crs.to_epsg()==4326


def test_preflight_requires_source_manifest_and_manual_review(tmp_path):
    area=box(330000,3100000,332000,3102000)
    frames={
        "impact":frame(box(330100,3100100,331000,3101000)),
        "coverage":frame(area),
        "reaches":frame(area,reach_id=["R001"]),
        "buildings":frame(box(330500,3100400,330550,3100450),asset_id=["building-1"]),
        "roads":frame(LineString([(330000,3100800),(332000,3100800)]),asset_id=["road-1"]),
    }
    for name, gdf in frames.items():
        gdf.to_crs(4326).to_file(tmp_path/f"{name}.geojson",driver="GeoJSON")
    unready=audit_sources(tmp_path)
    assert unready["ready_for_exposure_statistics"] is False
    assert "osm_source_manifest.json" in unready["missing"]
    assert "reach_generation_qc.json" in unready["missing"]

    (tmp_path/"unosat_2026_source_manifest.json").write_text(
        json.dumps({"input_zip_sha256":{"impact":"a"*64,"coverage":"b"*64}}))
    (tmp_path/"osm_source_manifest.json").write_text(json.dumps({
        "snapshot_utc":"2026-06-01T23:52:00Z",
        "source_url":"https://download.geofabrik.de/asia/nepal-260601.osm.pbf",
        "license":"ODbL-1.0"
    }))
    (tmp_path/"reach_generation_qc.json").write_text(json.dumps({
        "needs_manual_geometry_review":True,"manual_review_approved":False
    }))
    review=audit_sources(tmp_path)
    assert review["ready_for_exposure_statistics"] is False
    assert any("manual" in issue.lower() for issue in review["issues"])
    (tmp_path/"reach_generation_qc.json").write_text(json.dumps({
        "needs_manual_geometry_review":True,"manual_review_approved":True
    }))
    ready=audit_sources(tmp_path)
    assert ready["ready_for_exposure_statistics"] is True, ready
    (tmp_path/"osm_source_manifest.json").write_text(json.dumps({
        "snapshot_utc":"2026-10-01T00:00:00Z",
        "source_url":"https://example.org/post-event.osm.pbf",
        "license":"ODbL-1.0"
    }))
    invalid=audit_sources(tmp_path)
    assert not invalid["ready_for_exposure_statistics"]
    assert any("after the flood" in issue for issue in invalid["issues"])


def test_missing_source_status_never_generates_fake_statistics(tmp_path):
    result=audit_sources(tmp_path)
    assert result["ready_for_exposure_statistics"] is False
    assert set(result["missing"]) >= {"impact","coverage","reaches","buildings","roads"}
    assert not list(tmp_path.glob("*.csv"))
