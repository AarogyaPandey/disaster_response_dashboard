import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3, ChevronDown, ChevronLeft, ChevronRight, Check,
  CloudSun, FileUp, Layers3, MapPinned, RefreshCw, X
} from 'lucide-react';
import MapView, { type Basemap } from '../components/MapView';
import { fmt, getJSON, type Reach } from '../lib/api';

type Weather = { time: string; temperature_2m: number | null; precipitation: number | null };

const maps: { id: Basemap; name: string; label: string }[] = [
  { id: 'positron', name: 'Light', label: 'Clean reference map' },
  { id: 'liberty', name: 'Streets', label: 'Detailed road map' },
  { id: 'osm', name: 'OpenStreetMap', label: 'Raster fallback' }
];

export default function Explore() {
  const [basemap, setBasemap] = useState<Basemap>('positron');
  const [basemapOpen, setBasemapOpen] = useState(false);
  const [weatherOpen, setWeatherOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [tab, setTab] = useState<'layers' | 'reach'>('layers');
  const [reaches, setReaches] = useState<Reach[]>([]);
  const [reachId, setReachId] = useState('');
  const [preview, setPreview] = useState<GeoJSON.FeatureCollection | null>(null);
  const [filename, setFilename] = useState('');
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState('');
  const [weather, setWeather] = useState<Weather | null>(null);
  const [weatherStatus, setWeatherStatus] = useState('');

  const currentReach = useMemo(
    () => reaches.find(reach => reach.reach_id === reachId),
    [reaches, reachId]
  );

  useEffect(() => {
    getJSON<{ reaches: Reach[] }>('/reaches')
      .then(result => setReaches(result.reaches))
      .catch(() => setReaches([]));
  }, []);

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setBasemapOpen(false);
        setWeatherOpen(false);
      }
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, []);

  async function importLayer(file: File) {
    setNotice('');
    setUploading(true);
    try {
      if (file.size > 20_000_000) throw new Error('Maximum file size: 20 MB.');
      let data: GeoJSON.FeatureCollection;
      if (/\.(geojson|json)$/i.test(file.name)) {
        const json: unknown = JSON.parse(await file.text());
        if (!json || typeof json !== 'object' ||
          !('type' in json) || json.type !== 'FeatureCollection' ||
          !('features' in json) || !Array.isArray(json.features)) {
          throw new Error('Expected a GeoJSON FeatureCollection.');
        }
        if (json.features.length > 10000) throw new Error('Preview limit: 10,000 features.');
        data = json as GeoJSON.FeatureCollection;
      } else if (/\.zip$/i.test(file.name)) {
        const form = new FormData();
        form.append('file', file);
        const response = await fetch('/api/layers/import', { method: 'POST', body: form });
        const result = await response.json();
        if (!response.ok) throw new Error(result.detail || 'Could not import shapefile.');
        data = result.preview;
      } else throw new Error('Supported: GeoJSON or zipped shapefile.');
      setPreview(data);
      setFilename(file.name);
      setNotice('Preview loaded. Not included in research statistics.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not load file.');
    } finally {
      setUploading(false);
    }
  }

  async function fetchWeather() {
    setWeatherStatus('Loading…');
    try {
      const result = await getJSON<Weather>('/weather/current?latitude=28.14&longitude=85.32');
      setWeather(result);
      setWeatherStatus('Model-derived current conditions.');
    } catch {
      setWeatherStatus('Weather API unavailable.');
    }
  }

  return <section className="fs-map-page" aria-label="Spatial map workspace">
    <MapView fullBleed layerGeojson={preview} selectedLayerName={filename}
      basemap={basemap} onBasemapFallback={() => setBasemap('osm')} />

    {panelOpen ? <aside className="fs-layer-panel" aria-label="Map layer controls">
      <div className="fs-panel-header">
        <div>
          <span className="fs-panel-eyebrow">MAP WORKSPACE</span>
          <h1>Layers &amp; filters</h1>
        </div>
        <button type="button" className="fs-small-icon" aria-label="Collapse layers panel"
          onClick={() => setPanelOpen(false)}><ChevronLeft size={19} /></button>
      </div>
      <div className="fs-panel-tabs" role="tablist" aria-label="Map control sections">
        <button id="fs-layers-tab" type="button" role="tab" aria-selected={tab === 'layers'}
          aria-controls="fs-panel-content" className={tab === 'layers' ? 'selected' : ''}
          onClick={() => setTab('layers')}><Layers3 size={15}/> Layers</button>
        <button id="fs-reach-tab" type="button" role="tab" aria-selected={tab === 'reach'}
          aria-controls="fs-panel-content" className={tab === 'reach' ? 'selected' : ''}
          onClick={() => setTab('reach')}><BarChart3 size={15}/> Reach analysis</button>
      </div>
      <div id="fs-panel-content" role="tabpanel"
        aria-labelledby={tab === 'layers' ? 'fs-layers-tab' : 'fs-reach-tab'} className="fs-panel-body">
        {tab === 'layers' ? <>
          <div className="fs-section-label">EVENT</div>
          <div className="fs-event-selector"><MapPinned size={17}/>
            <div><strong>Bhotekoshi–Trishuli</strong><span>2026-08-26 · Nepal</span></div>
            <ChevronDown size={15} aria-hidden="true" />
          </div>
          <div className="fs-section-label fs-section-label--spaced">RESEARCH LAYERS</div>
          <div className="fs-layer-item">
            <span className="fs-layer-swatch fs-layer-swatch--impact" />
            <div><strong>Observed impact</strong><small>Awaiting verified data</small></div>
            <span className="fs-layer-pending">—</span>
          </div>
          <div className="fs-layer-item">
            <span className="fs-layer-swatch fs-layer-swatch--coverage" />
            <div><strong>Satellite coverage</strong><small>Awaiting verified data</small></div>
            <span className="fs-layer-pending">—</span>
          </div>
          <div className="fs-section-label fs-section-label--spaced">YOUR DATA</div>
          <div className="fs-layer-item">
            <span className="fs-layer-swatch fs-layer-swatch--user" />
            <div><strong>{filename || 'Uploaded layer'}</strong><small>{preview ? `${preview.features.length.toLocaleString()} features · Preview` : 'No file selected'}</small></div>
            {preview && <button type="button" aria-label="Remove uploaded layer" className="fs-small-icon"
              onClick={() => { setPreview(null); setFilename(''); setNotice(''); }}><X size={16}/></button>}
          </div>
          <label className="fs-import-button" htmlFor="fs-upload"><FileUp size={17}/>
            {uploading ? 'Importing…' : 'Import GeoJSON / Shapefile'}
            <input id="fs-upload" type="file" accept=".geojson,.json,.zip" disabled={uploading}
              onChange={event => {
                const file = event.currentTarget.files?.[0];
                if (file) void importLayer(file);
                event.currentTarget.value = '';
              }} />
          </label>
          {notice && <p className="fs-panel-message" role="status">{notice}</p>}
        </> : <>
          <div className="fs-section-label">RIVER REACH</div>
          <select className="fs-select" aria-label="Select river reach" value={reachId}
            onChange={event => setReachId(event.target.value)}>
            <option value="">All reaches</option>
            {reaches.map(reach => <option value={reach.reach_id} key={reach.reach_id}>{reach.reach_id}</option>)}
          </select>
          <div className="fs-reach-grid">
            <div><span>Affected area</span><strong>{currentReach ? fmt(currentReach.area_ha, 2) : '—'}</strong><small>ha</small></div>
            <div><span>Coverage</span><strong>{currentReach ? fmt(currentReach.coverage_pct, 1) : '—'}</strong><small>%</small></div>
            <div><span>Buildings exposed</span><strong>{currentReach ? fmt(currentReach.buildings_exposed) : '—'}</strong><small>count</small></div>
            <div><span>Roads exposed</span><strong>{currentReach ? fmt(currentReach.roads_exposed_km, 2) : '—'}</strong><small>km</small></div>
          </div>
          {!reaches.length && <p className="fs-panel-message">Statistics not loaded.</p>}
        </>}
      </div>
      <div className="fs-panel-footer"><span className="fs-mini-dot"/> Research layers · Preview</div>
    </aside> : <button type="button" className="fs-reopen" aria-label="Open layers panel"
      title="Open layers" onClick={() => setPanelOpen(true)}><ChevronRight size={21}/><Layers3 size={18}/></button>}

    <div className="fs-map-top-right">
      <div className="fs-map-top-buttons">
        <button type="button" className={`fs-map-quick ${basemapOpen ? 'active' : ''}`}
          onClick={() => { setBasemapOpen(v => !v); setWeatherOpen(false); }}
          aria-expanded={basemapOpen} aria-label="Choose basemap"><Layers3 size={18}/> Basemap <ChevronDown size={15}/></button>
        <button type="button" className={`fs-map-quick ${weatherOpen ? 'active' : ''}`}
          onClick={() => { setWeatherOpen(v => !v); setBasemapOpen(false); }}
          aria-expanded={weatherOpen} aria-label="View weather"><CloudSun size={18}/> Weather</button>
      </div>

      {basemapOpen && <div className="fs-map-popover fs-basemap-picker" role="group" aria-label="Basemap options">
        <div className="fs-popover-heading"><strong>Base layers</strong>
          <button type="button" aria-label="Close basemap options" onClick={() => setBasemapOpen(false)}><X size={17}/></button>
        </div>
        {maps.map(map => <button type="button" key={map.id}
          className={`fs-basemap-option ${basemap === map.id ? 'selected' : ''}`}
          aria-pressed={basemap === map.id}
          onClick={() => { setBasemap(map.id); setBasemapOpen(false); }}>
          <span className={`fs-basemap-thumbnail fs-basemap-thumbnail--${map.id}`}/>
          <span className="fs-basemap-text"><strong>{map.name}</strong><small>{map.label}</small></span>
          {basemap === map.id && <Check size={17} className="fs-basemap-check"/>}
        </button>)}
      </div>}

      {weatherOpen && <div className="fs-map-popover fs-weather-popover" role="region" aria-label="Weather context">
        <div className="fs-popover-heading"><strong>Current weather</strong>
          <button type="button" aria-label="Close weather" onClick={() => setWeatherOpen(false)}><X size={17}/></button>
        </div>
        <div className="fs-weather-location">28.14°N, 85.32°E · Open-Meteo</div>
        {weather && <div className="fs-weather-data">
          <strong>{weather.temperature_2m == null ? '—' : `${weather.temperature_2m}°C`}</strong>
          <span>Precipitation: {weather.precipitation ?? '—'} mm</span>
          <small>{weather.time}</small>
        </div>}
        <button type="button" className="fs-weather-load"
          disabled={weatherStatus === 'Loading…'} onClick={() => void fetchWeather()}>
          <RefreshCw size={15} /> Load conditions
        </button>
        {weatherStatus && <p role="status" className="fs-panel-message">{weatherStatus}</p>}
      </div>}
    </div>

    <div className="fs-map-foot">
      <span className="fs-mini-dot"/><span>{filename ? `Imported preview · ${filename}` : 'Context basemap'}</span>
      <span className="fs-foot-divider"/> <span>WGS 84</span>
      <span className="fs-foot-divider"/> <span>26 Aug 2026</span>
    </div>
  </section>;
}
