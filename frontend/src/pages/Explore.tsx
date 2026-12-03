import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle, BarChart3, Check, ChevronDown, CloudSun, FileUp,
  Layers3, MapPinned, PanelLeftClose, PanelLeftOpen, RefreshCw, SlidersHorizontal, X
} from 'lucide-react';
import MapView, { type Basemap } from '../components/MapView';
import { fmt, getJSON, type Layer, type Reach } from '../lib/api';

type PanelTab = 'layers' | 'insights';
type WeatherResponse = {
  time: string; temperature_2m: number | null; precipitation: number | null;
};

export default function Explore() {
  const [fileLayer, setFileLayer] = useState<GeoJSON.FeatureCollection | null>(null);
  const [layerName, setLayerName] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [layers, setLayers] = useState<Layer[]>([]);
  const [reaches, setReaches] = useState<Reach[]>([]);
  const [activeReach, setActiveReach] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [tab, setTab] = useState<PanelTab>('layers');
  const [basemap, setBasemap] = useState<Basemap>('light');
  const [weatherOpen, setWeatherOpen] = useState(false);
  const [weather, setWeather] = useState<WeatherResponse | null>(null);
  const [weatherStatus, setWeatherStatus] = useState('');
  const [apiError, setApiError] = useState(false);

  useEffect(() => {
    Promise.all([
      getJSON<{ layers: Layer[] }>('/layers'),
      getJSON<{ reaches: Reach[] }>('/reaches')
    ]).then(([layerResult, reachResult]) => {
      setLayers(layerResult.layers);
      setReaches(reachResult.reaches);
      setApiError(false);
    }).catch(() => setApiError(true));
  }, []);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setWeatherOpen(false);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);

  const selected = useMemo(
    () => reaches.find(reach => reach.reach_id === activeReach),
    [reaches, activeReach]
  );

  async function upload(file: File) {
    setMessage('');
    setLoading(true);
    try {
      if (file.size > 20_000_000) throw Error('Maximum file size is 20 MB.');
      let preview: GeoJSON.FeatureCollection;
      const extension = file.name.toLowerCase();
      if (extension.endsWith('.geojson') || extension.endsWith('.json')) {
        const json: unknown = JSON.parse(await file.text());
        if (!json || typeof json !== 'object' ||
            !('type' in json) || json.type !== 'FeatureCollection' ||
            !('features' in json) || !Array.isArray(json.features)) {
          throw Error('Expected a GeoJSON FeatureCollection in WGS 84 coordinates.');
        }
        if (json.features.length > 10000) throw Error('Browser preview supports at most 10,000 features.');
        preview = json as GeoJSON.FeatureCollection;
      } else if (extension.endsWith('.zip')) {
        const form = new FormData();
        form.append('file', file);
        const response = await fetch('/api/layers/import', { method: 'POST', body: form });
        const result = await response.json();
        if (!response.ok) throw Error(result.detail || 'Shapefile import failed.');
        preview = result.preview;
      } else throw Error('Use .geojson, .json, or a zipped shapefile (.zip).');
      setFileLayer(preview);
      setLayerName(file.name);
      setMessage('Layer loaded for preview only; it is not included in exposure statistics.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to import the file.');
    } finally {
      setLoading(false);
    }
  }

  async function fetchWeather() {
    setWeatherStatus('Loading current weather context…');
    setWeather(null);
    try {
      const data = await getJSON<WeatherResponse>('/weather/current?latitude=28.14&longitude=85.32');
      setWeather(data);
      setWeatherStatus('Model/API conditions for a representative coordinate; not a site observation.');
    } catch {
      setWeatherStatus('Weather unavailable. Check the Python API connection.');
    }
  }

  return <section className="geo-workspace" aria-label="FloodScope map workspace">
    <MapView fullBleed basemap={basemap} layerGeojson={fileLayer} selectedLayerName={layerName} />

    <div className="geo-workspace__header">
      <div className="geo-workspace__identity">
        {!drawerOpen && <button type="button" className="map-action map-action--expand"
          onClick={() => setDrawerOpen(true)} aria-label="Open map explorer controls">
          <PanelLeftOpen size={19} />
        </button>}
        <div className="geo-workspace__headline">
          <span className="geo-overline">EVENT INTELLIGENCE / NEPAL</span>
          <strong>Bhotekoshi–Trishuli <span>2026</span></strong>
        </div>
      </div>
      <div className="geo-workspace__actions">
        <div className="basemap-switch" role="group" aria-label="Basemap style">
          <button type="button" aria-pressed={basemap === 'light'}
            className={basemap === 'light' ? 'selected' : ''} onClick={() => setBasemap('light')}>Muted</button>
          <button type="button" aria-pressed={basemap === 'streets'}
            className={basemap === 'streets' ? 'selected' : ''} onClick={() => setBasemap('streets')}>Streets</button>
        </div>
        <button type="button" className={`map-action map-action--weather ${weatherOpen ? 'is-active' : ''}`}
          aria-label={weatherOpen ? 'Close weather context' : 'Open weather context'}
          aria-expanded={weatherOpen} onClick={() => setWeatherOpen(value => !value)}>
          <CloudSun size={17} /><span>Weather</span><ChevronDown size={13} />
        </button>
      </div>
    </div>

    {drawerOpen && <aside className="geo-drawer" aria-label="Map exploration controls">
      <div className="geo-drawer__top">
        <div><span className="geo-overline">WORKSPACE CONTROLS</span><h1>Explore the corridor</h1></div>
        <button type="button" className="map-icon-button" onClick={() => setDrawerOpen(false)}
          aria-label="Collapse map controls"><PanelLeftClose size={19} /></button>
      </div>
      <div className="geo-drawer__tabs" role="tablist" aria-label="Map information">
        <button id="tab-layers" role="tab" aria-selected={tab === 'layers'}
          aria-controls="geo-tab-content" className={tab === 'layers' ? 'active' : ''}
          onClick={() => setTab('layers')}><Layers3 size={16} /> Layers & filters</button>
        <button id="tab-insights" role="tab" aria-selected={tab === 'insights'}
          aria-controls="geo-tab-content" className={tab === 'insights' ? 'active' : ''}
          onClick={() => setTab('insights')}><BarChart3 size={16} /> Reach insights</button>
      </div>
      <div id="geo-tab-content" role="tabpanel"
        aria-labelledby={tab === 'layers' ? 'tab-layers' : 'tab-insights'} className="geo-drawer__content">
        {tab === 'layers' ? <>
          <div className="geo-drawer__section">
            <label className="geo-label" htmlFor="geo-event">EVENT</label>
            <select id="geo-event" value="2026-08-26" disabled>
              <option value="2026-08-26">Bhotekoshi–Trishuli · 2026-08-26</option>
            </select>
            <label className="geo-label" htmlFor="geo-reach">RIVER REACH</label>
            <select id="geo-reach" value={activeReach} onChange={event => {
              setActiveReach(event.target.value);
              if (event.target.value) setTab('insights');
            }}>
              <option value="">All available reaches</option>
              {reaches.map(reach => <option key={reach.reach_id} value={reach.reach_id}>{reach.reach_id}</option>)}
            </select>
            {reaches.length === 0 && <p className="geo-hint">No validated reaches loaded. R analysis outputs will populate this selector.</p>}
          </div>
          <div className="geo-drawer__section geo-drawer__section--divider">
            <div className="geo-section-title"><span>MAP LAYERS</span><SlidersHorizontal size={15} /></div>
            <div className="geo-layer-row">
              <div className="geo-layer-symbol geo-layer-symbol--base" />
              <div><strong>Context basemap</strong><small>Reference geography</small></div>
              <span className="geo-layer-state"><Check size={13} /> ON</span>
            </div>
            <div className="geo-layer-row">
              <div className="geo-layer-symbol geo-layer-symbol--upload" />
              <div><strong>{layerName || 'Your spatial overlay'}</strong>
                <small>{fileLayer ? `${fileLayer.features.length.toLocaleString()} features · Preview` : 'No local layer imported'}</small></div>
              {fileLayer && <button type="button" className="map-icon-button" aria-label="Remove imported layer"
                onClick={() => { setFileLayer(null); setLayerName(''); setMessage(''); }}><X size={16} /></button>}
            </div>
            <div className="geo-source-note"><AlertCircle size={15} />
              <span>Official impact and satellite-coverage layers are not yet processed. Map overlays must not be interpreted as verified damage.</span>
            </div>
          </div>
          <div className="geo-drawer__section geo-drawer__section--divider">
            <div className="geo-section-title"><span>IMPORT SPATIAL LAYER</span><FileUp size={16} /></div>
            <label className="geo-upload" htmlFor="geo-upload-input">
              <FileUp size={20} />
              <strong>{loading ? 'Importing…' : 'Choose a spatial file'}</strong>
              <small>GeoJSON / zipped shapefile · Max 20 MB</small>
              <input id="geo-upload-input" type="file" accept=".geojson,.json,.zip"
                disabled={loading} onChange={event => {
                  const file = event.currentTarget.files?.[0];
                  if (file) void upload(file);
                  event.currentTarget.value = '';
                }} />
            </label>
            {message && <p className="geo-feedback" role="status">{message}</p>}
          </div>
        </> : <div className="geo-drawer__section">
          <div className="geo-insights-heading"><MapPinned size={18} /><h2>{selected ? `Reach ${selected.reach_id}` : 'River-reach intelligence'}</h2></div>
          <p className="geo-hint">Statistics appear only after the coverage-aware R analysis has produced quality-checked records.</p>
          <div className="geo-readouts">
            <div><span>Observed affected area</span><strong>{selected ? fmt(selected.area_ha, 2) : '—'} <small>ha</small></strong></div>
            <div><span>Satellite analysis coverage</span><strong>{selected ? fmt(selected.coverage_pct, 1) : '—'} <small>%</small></strong></div>
            <div><span>Potentially exposed buildings</span><strong>{selected ? fmt(selected.buildings_exposed) : '—'}</strong></div>
            <div><span>Potentially exposed roads</span><strong>{selected ? fmt(selected.roads_exposed_km, 2) : '—'} <small>km</small></strong></div>
          </div>
          <p className="geo-hint">The map will highlight a selected reach after validated reach geometries are ingested. A table record alone does not identify its map polygon.</p>
          <button className="geo-text-link" type="button" onClick={() => setTab('layers')}>
            <Layers3 size={16} /> Back to layers and filters
          </button>
        </div>}
      </div>
      <div className="geo-drawer__foot">
        <span className={`geo-status-dot ${apiError ? 'warning' : ''}`} />
        {apiError ? 'Analysis API not connected' : `Research data · ${layers.length} registered layers`}
      </div>
    </aside>}

    {weatherOpen && <div className="geo-weather" role="region" aria-label="Current weather context">
      <div className="geo-weather__heading"><div><span className="geo-overline">EXTERNAL DATA / OPEN-METEO</span><h2>Weather context</h2></div>
        <button type="button" className="map-icon-button" onClick={() => setWeatherOpen(false)} aria-label="Close weather panel"><X size={17} /></button>
      </div>
      <p>Representative corridor coordinate (28.14°N, 85.32°E). Current conditions, not conditions from the 2026 flood.</p>
      {weather && <div className="geo-weather__values"><strong>{weather.temperature_2m == null ? '—' : `${weather.temperature_2m}°C`}</strong>
        <span>Precipitation: {weather.precipitation ?? '—'} mm</span>
        <small>Time: {weather.time}</small></div>}
      <button type="button" className="geo-weather__refresh" onClick={() => void fetchWeather()}
        disabled={weatherStatus.startsWith('Loading')}><RefreshCw size={15} /> Load current conditions</button>
      {weatherStatus && <p className="geo-feedback" role="status">{weatherStatus}</p>}
    </div>}

    <div className={`geo-workspace__footnote ${drawerOpen ? 'drawer-visible' : ''}`}>
      <span className="geo-footnote-dot" /> {layerName ? `USER LAYER PREVIEW · ${layerName}` : 'BASEMAP ONLY · NO VERIFIED FLOOD LAYER'}
      <span className="geo-footnote-divider" />
      <span>WGS 84</span>
      <span className="geo-footnote-divider" />
      <span>Observed impact ≠ confirmed damage</span>
    </div>
  </section>;
}
