"""Real-artifact tests for the 2026 retrospective flood study.

These check original georeferencing, transparent XYZ tiles, categorical
classification, traceable model metrics and separately mapped event outlines.
"""
from io import BytesIO
from math import floor

from fastapi.testclient import TestClient
from PIL import Image
import numpy as np
import rasterio
from rasterio.warp import transform

from backend.app.main import app
from backend.app.flood.catalog import (
    BASE,
    CLASS_COLORS,
    PREDICTOR_DEFINITIONS,
    event_catalog,
)
from backend.app.flood.tiles import (
    MERCATOR_MAX,
    PREDICTOR_DIR,
    RASTER,
    colorize,
    model_bounds,
)

client = TestClient(app)


def test_catalog_agrees_with_actual_publication_outputs():
    event = client.get("/api/flood/event")
    assert event.status_code == 200, event.text
    assert "etag" in event.headers
    assert "public" in event.headers["cache-control"]
    assert client.get(
        "/api/flood/event",
        headers={"If-None-Match": event.headers["etag"]},
    ).status_code == 304
    payload = event.json()
    assert payload["date"] == "2026-08-26"
    assert payload["model"] == "XGBoost"
    assert abs(payload["model_metrics"]["spatial_cv_pr_auc"] - .96315) < .00001
    assert payload["building_validation"]["mapped_buildings_in_domain"] == 11564
    assert payload["building_validation"]["footprint_intersected_buildings"] == 1384
    assert payload["training_cells"] == 95093
    assert len(payload["classes"]) == 5
    assert sum(value["n_cells"] for value in payload["classes"]) == 95093
    assert payload["source"]["commit"] == "d6a1f66bef1e885a2c210d888e12c47d879051c5"


def test_model_raster_original_grid_is_utm_and_has_five_classes():
    with rasterio.open(RASTER) as src:
        assert src.crs.to_epsg() == 32645
        assert src.res[0] == 30 and src.res[1] == 30
        assert src.count == 1
        values = src.read(1, masked=True).compressed()
    observed = {int(value) for value in np.unique(values)}
    assert observed.issubset({1,2,3,4,5})
    assert {1,2,3,4,5}.issubset(observed)
    west,south,east,north = model_bounds()
    assert 80 <= west < east < 90
    assert 25 <= south < north < 32


def test_tile_colorization_preserves_transparency_and_class_palette():
    image = colorize(np.array([[0,1,2],[3,4,5]],dtype=np.uint8))
    assert image.shape == (2,3,4)
    assert tuple(image[0,0]) == (0,0,0,0)
    assert image[1,2,3] == 218
    for value in range(1,6):
        assert tuple(image.reshape(-1,4)[value][:3]) == tuple(bytes.fromhex(CLASS_COLORS[value]["color"][1:]))


def test_real_30m_cell_query_and_png_tiles():
    with rasterio.open(RASTER) as src:
        values = src.read(1, masked=True)
        good = np.argwhere(np.isin(values.data, [1,2,3,4,5]) & ~np.ma.getmaskarray(values))
        assert len(good) > 0
        row,col = map(int,good[len(good)//2])
        native_x,native_y = src.xy(row,col)
        lon,lat = transform(src.crs,"EPSG:4326",[native_x],[native_y])
        web_x,web_y = transform(src.crs,"EPSG:3857",[native_x],[native_y])

    response = client.get("/api/flood/identify",params={"lon":lon[0],"lat":lat[0]})
    assert response.status_code == 200, response.text
    assert response.json()["within_model_domain"] is True
    assert response.json()["class"] in CLASS_COLORS

    z=12
    x=int(floor((web_x[0]+MERCATOR_MAX)/(2*MERCATOR_MAX)*2**z))
    y=int(floor((MERCATOR_MAX-web_y[0])/(2*MERCATOR_MAX)*2**z))
    tile=client.get(f"/api/flood/tiles/{z}/{x}/{y}.png")
    assert tile.status_code == 200, tile.text[:300] if tile.status_code != 200 else ""
    assert tile.headers["content-type"] == "image/png"
    assert "etag" in tile.headers
    assert "public" in tile.headers["cache-control"]
    img=np.array(Image.open(BytesIO(tile.content)).convert("RGBA"))
    assert img.shape == (256,256,4)
    assert np.any(img[:,:,3] > 0)
    assert client.get("/api/flood/tiles/3/12/0.png").status_code == 404


def test_historical_polygon_is_projected_to_wgs84():
    result=client.get("/api/flood/footprint")
    assert result.status_code == 200, result.text[:200]
    geo=result.json()
    assert geo["type"] == "FeatureCollection"
    assert geo["features"]
    from shapely.geometry import shape
    for feature in geo["features"]:
        west,south,east,north = shape(feature["geometry"]).bounds
        assert 80 < west < 90 and 80 < east < 90
        assert 25 < south < 32 and 25 < north < 32


def test_reach_statistics_are_not_fabricated():
    result=client.get("/api/flood/reach-analysis")
    assert result.status_code == 200
    payload = result.json()
    processed = BASE.parent / "processed" / "reach_statistics.geojson"
    if processed.is_file():
        assert payload["status"] == "processed"
        assert payload["reach_count"] == 17
        assert payload["summary"]["observed_buildings"] == 27106
    else:
        assert payload["status"] == "awaiting_coverage_aware_processing"
    assert "etag" in result.headers


def test_research_diagnostics_keep_source_provenance_and_shap_caveat():
    response = client.get("/api/flood/diagnostics")
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["source"]["commit"] == "d6a1f66bef1e885a2c210d888e12c47d879051c5"
    xgb = next(item for item in result["model_comparison"] if item["model"] == "XGBoost")
    assert abs(xgb["metrics"]["pr_auc"]["mean"] - 0.9631498245) < 1e-8
    folds = result["no_downstream_spatial_folds"]
    assert len(folds) == 5
    assert abs(folds[0]["recall"] - 0.7616421568627451) < 1e-12
    assert all(0 <= fold["recall"] <= 1 for fold in folds)
    assert len(result["susceptibility_classes"]) == 5
    assert result["susceptibility_classes"][-1]["building_flood_intersected_pct"] > 98
    assert "downstream_km" in result["shap"]["caution"]
    assert any(item["feature"] == "downstream_km" for item in result["shap"]["features"])


def test_predictor_catalog_and_real_raster_tile():
    catalog = client.get("/api/flood/predictors")
    assert catalog.status_code == 200, catalog.text
    predictors = catalog.json()["predictors"]
    assert {item["id"] for item in predictors} == set(PREDICTOR_DEFINITIONS)
    hand = next(item for item in predictors if item["id"] == "hand")
    assert hand["units"] == "m"
    assert hand["min"] < hand["max"]
    landcover = next(item for item in predictors if item["id"] == "worldcover")
    assert any(item["label"] == "Built-up" for item in landcover["categories"])

    with rasterio.open(PREDICTOR_DIR / PREDICTOR_DEFINITIONS["hand"]["file"]) as src:
        values = src.read(1, masked=True)
        valid = np.argwhere(~np.ma.getmaskarray(values) & np.isfinite(values.data))
        assert len(valid) > 0
        row, column = map(int, valid[len(valid) // 2])
        native_x, native_y = src.xy(row, column)
        web_x, web_y = transform(src.crs, "EPSG:3857", [native_x], [native_y])

    z = 12
    x = int(floor((web_x[0] + MERCATOR_MAX) / (2 * MERCATOR_MAX) * 2**z))
    y = int(floor((MERCATOR_MAX - web_y[0]) / (2 * MERCATOR_MAX) * 2**z))
    for name in PREDICTOR_DEFINITIONS:
        tile = client.get(f"/api/flood/predictors/{name}/tiles/{z}/{x}/{y}.png")
        assert tile.status_code == 200, tile.text[:300] if tile.status_code != 200 else ""
        image = np.array(Image.open(BytesIO(tile.content)).convert("RGBA"))
        assert image.shape == (256, 256, 4)
        if name == "hand":
            assert np.any(image[:, :, 3] > 0)
    assert client.get(f"/api/flood/predictors/not-a-layer/tiles/{z}/{x}/{y}.png").status_code == 404
