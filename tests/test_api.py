from fastapi.testclient import TestClient
from backend.app.main import app

def test_health():
    r=TestClient(app).get('/api/health')
    assert r.status_code==200
    assert r.json()['status']=='ok'

def test_missing_reach_output_is_not_synthetic(monkeypatch,tmp_path):
    import backend.app.main as mod
    monkeypatch.setattr(mod,'REACHES_PATH',tmp_path/'missing.geojson')
    data=TestClient(app).get('/api/reaches').json()
    assert data['reaches']==[]
    assert data['status']=='not_processed'

def test_reject_nonzip():
    r=TestClient(app).post('/api/layers/import',files={'file':('foo.txt',b'hello','text/plain')})
    assert r.status_code==415

def test_invalid_historical_date():
    r=TestClient(app).get('/api/weather/historical?start_date=08-20-2026')
    assert r.status_code==422
