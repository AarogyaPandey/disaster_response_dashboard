"""Administrative hierarchy and boundary regressions against repository shapefiles."""
from fastapi.testclient import TestClient
from shapely.geometry import shape, Point

from backend.app.main import app
from backend.app.admin import admin_catalog, nepal_shape
from backend.app.nepal_weather_grid import national_sampling


def test_admin_source_attribute_hierarchy():
    data = admin_catalog()
    assert len(data["provinces"]) == 7
    assert len(data["districts"]) == 77
    assert len(data["municipalities"]) > 700
    assert len(data["wards"]) > 6000

    province_ids = {a["id"] for a in data["provinces"]}
    district_ids = {a["id"] for a in data["districts"]}
    muni_ids = {a["id"] for a in data["municipalities"]}
    assert all(row["province_id"] in province_ids for row in data["districts"])
    assert all(row["district_id"] in district_ids for row in data["municipalities"])
    assert all(row["province_id"] in province_ids for row in data["municipalities"])
    assert all(row["municipality_id"] in muni_ids for row in data["wards"])
    assert all(row["district_id"] in district_ids for row in data["wards"])


def test_national_weather_mask_uses_repo_province_shape():
    site_list, display = national_sampling()
    union = nepal_shape()
    assert not union.is_empty
    assert len(site_list) > 30
    assert all(union.covers(Point(site["longitude"], site["latitude"])) for site in site_list)
    assert display["type"] == "FeatureCollection"
    assert all(union.covers(shape(feature["geometry"]).representative_point())
               for feature in display["features"])


def test_boundary_geometry_and_clipped_grid():
    client = TestClient(app)
    data = admin_catalog()
    province_id = data["provinces"][0]["id"]
    result = client.get(f"/api/admin/region?level=province&id={province_id}")
    assert result.status_code == 200, result.text[:800]
    payload = result.json()
    assert payload["bbox"][0] < payload["bbox"][2]
    assert payload["boundary"]["features"][0]["geometry"]["type"] in ("Polygon", "MultiPolygon")
    assert len(payload["grid"]["features"]) > 0
    selected_shape = shape(payload["boundary"]["features"][0]["geometry"])
    assert all(selected_shape.buffer(0.003).intersects(shape(cell["geometry"]))
               for cell in payload["grid"]["features"])


def test_ward_boundary_is_selectable_independently():
    ward = admin_catalog()["wards"][0]
    response = TestClient(app).get(f"/api/admin/region?level=ward&id={ward['id']}")
    assert response.status_code == 200, response.text[:800]
    assert response.json()["id"] == ward["id"]


def test_invalid_level_and_id_rejected():
    client = TestClient(app)
    assert client.get("/api/admin/region?level=country&id=1").status_code == 422
    assert client.get("/api/admin/region?level=district&id=99999999").status_code == 404
