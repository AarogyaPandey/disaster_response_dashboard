import json
from fastapi.testclient import TestClient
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
