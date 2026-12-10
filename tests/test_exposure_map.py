import json
from datetime import datetime, timezone
import geopandas as gpd
import numpy as np
import rasterio
from fastapi.testclient import TestClient
from rasterio.transform import from_origin
from shapely.geometry import LineString, Point, box
from backend.app import main


def test_exposure_requires_outputs_and_preserves_missing(tmp_path, monkeypatch):
    p = tmp_path / 'reach_statistics.geojson'
    monkeypatch.setattr(main, 'REACHES_PATH', p)
    client = TestClient(main.app)
    assert client.get('/api/exposure').status_code == 404
    p.write_text(json.dumps(dict(type='FeatureCollection',features=[
        dict(type='Feature',properties=dict(reach_id='R017',area_ha=None),
             geometry=dict(type='Polygon',coordinates=[[[85,28],[85.1,28],[85,28.1],[85,28]]]))])))
    p.with_name('corridor_summary.json').write_text('{"coverage_pct": 0}')
    payload = client.get('/api/exposure').json()
    assert payload['map']['features'][0]['properties']['area_ha'] is None
    assert client.get('/api/exposure/layers/unknown').status_code == 404


def test_observed_status_layer_returns_only_candidate_points_in_wgs84(tmp_path, monkeypatch):
    monkeypatch.setattr(main, 'BASE', tmp_path)
    path = tmp_path / 'data' / 'building_and_river' / 'observed_building_status.shp'
    path.parent.mkdir(parents=True)
    gpd.GeoDataFrame(
        {
            'id': ['node/1', 'way/2', 'node/3'],
            'status': ['Standing', 'Damaged', 'Destroyed'],
            'source_geo': ['Polygon', 'LineString', 'Point'],
            'suscepti_1': ['Low', 'High', 'Very high'],
        },
        geometry=[Point(85.1, 28.2), Point(85.2, 28.3), Point(85.3, 28.4)],
        crs='EPSG:4326',
    ).to_file(path)

    response = TestClient(main.app).get('/api/exposure/layers/observed-status')

    assert response.status_code == 200
    collection = response.json()
    assert collection['type'] == 'FeatureCollection'
    assert len(collection['features']) == 2
    assert {feature['properties']['status'] for feature in collection['features']} == {
        'Damaged', 'Destroyed'
    }
    assert all(feature['geometry']['type'] == 'Point' for feature in collection['features'])
    assert all(feature['properties']['source_geo'] for feature in collection['features'])


def test_river_profile_samples_dem_along_centerline_and_terrain_strip(tmp_path, monkeypatch):
    monkeypatch.setattr(main, 'BASE', tmp_path)
    river_path = tmp_path / 'data' / 'building_and_river' / 'river_main_rasuwagadhi_galchhi.shp'
    elevation_path = tmp_path / 'data' / 'ml_2026' / 'predictors' / 'elevation.tif'
    river_path.parent.mkdir(parents=True)
    elevation_path.parent.mkdir(parents=True)
    gpd.GeoDataFrame(
        {'name': ['test river']},
        geometry=[LineString([(500900, 999500), (500100, 999500)])],
        crs='EPSG:32645',
    ).to_file(river_path)
    elevation = np.tile(
        np.linspace(2000, 1000, 100, dtype=np.float32),
        (100, 1),
    )
    elevation[:10, :] = -9999
    with rasterio.open(
        elevation_path,
        'w',
        driver='GTiff',
        height=100,
        width=100,
        count=1,
        dtype='float32',
        crs='EPSG:32645',
        transform=from_origin(500000, 1000000, 30, 30),
        nodata=-9999,
    ) as dataset:
        dataset.write(elevation, 1)

    response = TestClient(main.app).get('/api/exposure/river-profile')

    assert response.status_code == 200
    profile = response.json()
    assert profile['route_length_km'] == 0.8
    assert profile['source'] == 'elevation.tif'
    assert profile['resolution_m'] == 30
    assert len(profile['points']) == 181
    assert len(profile['surface_elevations_m']) == 181
    assert all(len(row) == 41 for row in profile['surface_elevations_m'])
    assert profile['points'][0]['elevation_m'] is not None
    assert profile['points'][-1]['elevation_m'] is not None
    assert profile['points'][0]['longitude'] > profile['points'][-1]['longitude']
    assert 0 < profile['surface_coverage_pct'] < 100


def test_building_susceptibility_layer_samples_class_at_representative_point(
    tmp_path, monkeypatch
):
    base = tmp_path
    processed = base / 'data' / 'processed'
    raster_dir = base / 'data' / 'ml_2026'
    processed.mkdir(parents=True)
    raster_dir.mkdir(parents=True)
    monkeypatch.setattr(main, 'BASE', base)
    monkeypatch.setattr(main, 'REACHES_PATH', processed / 'reach_statistics.geojson')

    raster_path = raster_dir / 'susceptibility_class_2026_30m.tif'
    classes = np.array([[1, 2, 3, 4, 5, 255]], dtype=np.uint8)
    with rasterio.open(
        raster_path,
        'w',
        driver='GTiff',
        height=1,
        width=classes.shape[1],
        count=1,
        dtype='uint8',
        crs='EPSG:32645',
        transform=from_origin(300000, 3200000, 30, 30),
        nodata=255,
    ) as dataset:
        dataset.write(classes, 1)

    buildings = gpd.GeoDataFrame(
        {'asset_id': [f'building-{i}' for i in range(6)],
         'exposure': ['No mapped overlap'] * 6,
         'osm_time': [datetime(2024, 1, 2, 3, 4, tzinfo=timezone.utc)] * 5 + [None]},
        geometry=[
            box(300010 + 30 * i, 3199980, 300020 + 30 * i, 3199990)
            for i in range(6)
        ],
        crs='EPSG:32645',
    ).to_crs('EPSG:4326')
    buildings.to_file(processed / 'building_exposure.geojson', driver='GeoJSON')

    response = TestClient(main.app).get(
        '/api/exposure/layers/building-susceptibility'
    )

    assert response.status_code == 200, response.text[:300]
    features = response.json()['features']
    properties = [feature['properties'] for feature in features]
    assert [row['susceptibility_class'] for row in properties] == [
        1, 2, 3, 4, 5, None
    ]
    assert [row['susceptibility_label'] for row in properties] == [
        'Very low', 'Low', 'Moderate', 'High', 'Very high', None
    ]
    assert [row['susceptibility_color'] for row in properties[:5]] == [
        '#4b94bd', '#5eaa99', '#ebc35e', '#dd8b4f', '#b65356'
    ]
    assert properties[0]['osm_time'].startswith('2024-01-02T03:04:00')
    assert properties[-1]['osm_time'] is None
    assert all(row['exposure'] == 'No mapped overlap' for row in properties)


def test_reach_weather_uses_utc_window_and_deduplicates_cached_request(
    tmp_path, monkeypatch
):
    processed = tmp_path / 'processed'
    processed.mkdir()
    reaches_path = processed / 'reach_statistics.geojson'
    gpd.GeoDataFrame(
        {'reach_id': ['R001']},
        geometry=[box(85.1, 28.1, 85.2, 28.2)],
        crs='EPSG:4326',
    ).to_file(reaches_path, driver='GeoJSON')
    monkeypatch.setattr(main, 'REACHES_PATH', reaches_path)
    main._reach_weather_cache.clear()
    main._reach_weather_locks.clear()
    requests = []

    class FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {
                'hourly': {
                    'time': ['2026-08-26T00:00', '2026-08-26T01:00'],
                    'precipitation': [0.2, 0.4],
                    'temperature_2m': [19.0, 19.5],
                },
                'hourly_units': {
                    'time': 'iso8601',
                    'precipitation': 'mm',
                    'temperature_2m': '°C',
                },
            }

    class FakeClient:
        def __init__(self, timeout):
            self.timeout = timeout

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, traceback):
            return False

        async def get(self, url, params):
            requests.append((url, params))
            return FakeResponse()

    monkeypatch.setattr(main.httpx, 'AsyncClient', FakeClient)
    client = TestClient(main.app)
    first = client.get('/api/exposure/reaches/R001/weather')
    second = client.get('/api/exposure/reaches/R001/weather')

    assert first.status_code == second.status_code == 200
    result = first.json()
    assert result['event_date'] == '2026-08-26'
    assert result['time_zone'] == 'UTC'
    assert result['interpretation'].startswith('Context only')
    assert result['data']['hourly_units']['precipitation'] == 'mm'
    assert len(requests) == 1
    assert requests[0][1]['start_date'] == '2026-08-20'
    assert requests[0][1]['end_date'] == '2026-08-30'
    assert requests[0][1]['timezone'] == 'UTC'
    assert client.get('/api/exposure/reaches/R999/weather').status_code == 404


def test_exposure_downloads_serve_generated_csv_geojson_dictionary_and_provenance(
    tmp_path, monkeypatch
):
    processed = tmp_path / 'processed'
    processed.mkdir()
    reaches_path = processed / 'reach_statistics.geojson'
    reaches_path.write_text('{"type":"FeatureCollection","features":[]}', encoding='utf-8')
    (processed / 'reach_statistics.csv').write_text('reach_id\\nR001\\n', encoding='utf-8')
    (processed / 'data_dictionary.csv').write_text('column,unit\\nreach_id,id\\n', encoding='utf-8')
    (processed / 'provenance.json').write_text('{"sources":{}}', encoding='utf-8')
    monkeypatch.setattr(main, 'REACHES_PATH', reaches_path)
    client = TestClient(main.app)

    for kind in ('csv', 'geojson', 'data_dictionary', 'provenance'):
        response = client.get(f'/api/exposure/export/{kind}')
        assert response.status_code == 200
        assert 'attachment' in response.headers['content-disposition']
    assert client.get('/api/exposure/export/unknown').status_code == 404
    assert client.get('/api/exposure/provenance').json() == {'sources': {}}
