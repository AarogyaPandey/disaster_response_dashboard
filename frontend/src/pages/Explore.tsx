import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, Check, ChevronLeft, ChevronRight, CloudRain,
  CloudSun, Database, Droplets, Layers3, MapPinned, RefreshCw, X } from 'lucide-react';
import MapView, { type Basemap } from '../components/MapView';
import { fmt, getJSON, type Reach } from '../lib/api';
import { useWorkspace } from '../context/WorkspaceContext';

type Weather = { time: string; temperature_2m: number | null; precipitation: number | null };
const BASEMAPS: { id: Basemap; label: string; detail: string }[] = [
  { id: 'osm', label: 'OpenStreetMap', detail: 'Standard' },
  { id: 'positron', label: 'Light', detail: 'Clean' },
  { id: 'liberty', label: 'Streets', detail: 'Detailed' }
];

export default function Explore() {
  const { theme, layers, setLayerVisible } = useWorkspace();
  const [basemap, setBasemap] = useState<Basemap>('osm');
  const [panelOpen, setPanelOpen] = useState(true);
  const [tab, setTab] = useState<'layers' | 'reach'>('layers');
  const [basemapOpen, setBasemapOpen] = useState(false);
  const [weatherOpen, setWeatherOpen] = useState(false);
  const [weather, setWeather] = useState<Weather | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState('');
  const [layerError, setLayerError] = useState('');
  const [reaches, setReaches] = useState<Reach[]>([]);
  const [reachId, setReachId] = useState('');

  const reach = useMemo(() => reaches.find(item => item.reach_id === reachId), [reaches, reachId]);

  useEffect(() => {
    getJSON<{ reaches: Reach[] }>('/reaches').then(result => setReaches(result.reaches)).catch(() => {});
  }, []);
  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') { setBasemapOpen(false); setWeatherOpen(false); }
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);

  async function loadWeather() {
    setWeatherError('');
    setWeatherLoading(true);
    try {
      const response = await getJSON<Weather>('/weather/current?latitude=28.14&longitude=85.32');
      setWeather(response);
    } catch {
      setWeatherError('Weather service unavailable.');
    } finally { setWeatherLoading(false); }
  }
  const fahrenheit = weather?.temperature_2m == null
    ? null : (weather.temperature_2m * 9 / 5 + 32);
  const precipitation = weather?.precipitation ?? null;
  const isRaining = precipitation !== null && precipitation > 0;
  useEffect(() => {
    if (weatherOpen && weather == null) void loadWeather();
  }, [weatherOpen]);

  const WeatherIcon = isRaining ? CloudRain : CloudSun;

  return <section className="fs-map-page fs-map-page--v4" aria-label="FloodScope map workspace">
    <MapView fullBleed basemap={basemap} layers={layers}
      onOpenBasemaps={() => { setBasemapOpen(open => !open); setWeatherOpen(false); }}
      onOpenWeather={() => { setWeatherOpen(open => !open); setBasemapOpen(false); }} />

    {panelOpen ? <aside className="fs-layer-panel fs-layer-panel--v4" aria-label="Map layers">
      <div className="fs-panel-header fs-panel-header--v4">
        <div><h1>Layers</h1><small>Map controls</small></div>
        <button type="button" className="fs-small-icon" aria-label="Collapse layer panel"
          onClick={() => setPanelOpen(false)}><ChevronLeft size={19}/></button>
      </div>
      <div className="fs-panel-tabs" role="tablist" aria-label="Map sections">
        <button id="fs-tab-layers" type="button" role="tab" aria-selected={tab === 'layers'}
          aria-controls="fs-panel-content" className={tab === 'layers' ? 'selected' : ''}
          onClick={() => setTab('layers')}><Layers3 size={16}/> Layers</button>
        <button id="fs-tab-reach" type="button" role="tab" aria-selected={tab === 'reach'}
          aria-controls="fs-panel-content" className={tab === 'reach' ? 'selected' : ''}
          onClick={() => setTab('reach')}><BarChart3 size={16}/> Reach</button>
      </div>
      <div className="fs-panel-body fs-panel-body--v4" id="fs-panel-content" role="tabpanel"
        aria-labelledby={tab === 'layers' ? 'fs-tab-layers' : 'fs-tab-reach'}>
        {tab === 'layers' ? <>
          <div className="fs-section-label">EVENT</div>
          <div className="fs-event-selector fs-event-selector--v4">
            <MapPinned size={17}/>
            <div><strong>Bhotekoshi–Trishuli</strong><span>2026-08-26</span></div>
          </div>
          <div className="fs-panel-section-line">
            <div className="fs-section-label">DATA LAYERS</div>
            <Link to="/data" aria-label="Manage data layers" title="Manage data layers"><Database size={16}/></Link>
          </div>
          {layers.length === 0 && <div className="fs-layers-empty">
            <Layers3 size={22}/>
            <span>No data layers</span>
            <Link to="/data">Open Data Library</Link>
          </div>}
          {layers.map(layer => <div className="fs-layer-item fs-layer-item--v4" key={layer.id}>
            <span className="fs-layer-swatch fs-layer-swatch--user"/>
            <div><strong title={layer.name}>{layer.name}</strong><small>{layer.features.toLocaleString()} features · Preview</small></div>
            <label className="fs-toggle" title={layer.visible ? 'Hide layer' : 'Show layer'}>
              <input type="checkbox" checked={layer.visible}
                aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
                onChange={event => {
                  setLayerError('');
                  void setLayerVisible(layer.id, event.target.checked)
                    .catch(() => setLayerError('Could not save visibility.'));
                }}/>
              <span/>
            </label>
          </div>)}
          {layerError && <p role="status" className="fs-panel-message">{layerError}</p>}
        </> : <>
          <div className="fs-section-label">RIVER REACH</div>
          <select className="fs-select" value={reachId} aria-label="River reach"
            onChange={event => setReachId(event.target.value)}>
            <option value="">All reaches</option>
            {reaches.map(item => <option key={item.reach_id} value={item.reach_id}>{item.reach_id}</option>)}
          </select>
          <div className="fs-reach-grid">
            <div><span>Affected area</span><strong>{reach ? fmt(reach.area_ha, 2) : '—'}</strong><small>ha</small></div>
            <div><span>Coverage</span><strong>{reach ? fmt(reach.coverage_pct, 1) : '—'}</strong><small>%</small></div>
            <div><span>Buildings</span><strong>{reach ? fmt(reach.buildings_exposed) : '—'}</strong></div>
            <div><span>Roads</span><strong>{reach ? fmt(reach.roads_exposed_km, 2) : '—'}</strong><small>km</small></div>
          </div>
          {reaches.length === 0 && <p className="fs-panel-message">No processed reaches.</p>}
        </>}
      </div>
    </aside> : <button type="button" className="fs-reopen fs-reopen--v4" aria-label="Open layer panel"
      onClick={() => setPanelOpen(true)}><ChevronRight size={19}/><Layers3 size={18}/></button>}

    {basemapOpen && <div className="fs-map-popover fs-map-popover--rail fs-basemap-popover"
      role="region" aria-label="Base layers">
      <div className="fs-popover-heading"><strong>Base layers</strong>
        <button type="button" aria-label="Close basemaps" onClick={() => setBasemapOpen(false)}><X size={17}/></button>
      </div>
      {theme === 'dark' && <div className="fs-map-night-note">Night style enabled</div>}
      {BASEMAPS.map(item => <button type="button" key={item.id}
        className={`fs-basemap-option ${basemap === item.id ? 'selected' : ''}`}
        aria-pressed={basemap === item.id}
        onClick={() => { setBasemap(item.id); setBasemapOpen(false); }}>
        <span className={`fs-basemap-thumbnail fs-basemap-thumbnail--${item.id}`} />
        <span className="fs-basemap-text"><strong>{item.label}</strong><small>{item.detail}</small></span>
        {basemap === item.id && <Check size={16} className="fs-basemap-check"/>}
      </button>)}
    </div>}

    {weatherOpen && <div className="fs-map-popover fs-map-popover--rail fs-weather-popover--v4"
      role="region" aria-label="Weather conditions">
      <div className="fs-popover-heading"><strong>Weather</strong>
        <button type="button" aria-label="Close weather" onClick={() => setWeatherOpen(false)}><X size={17}/></button>
      </div>
      <div className={`fs-weather-visual ${isRaining ? 'fs-weather-visual--wet' : ''}`}>
        <div className="fs-weather-glow"/>
        <WeatherIcon className="fs-weather-scene-icon" size={46} strokeWidth={1.45}/>
        <span>{fahrenheit == null ? '—°F' : `${Math.round(fahrenheit)}°F`}</span>
      </div>
      <div className="fs-weather-facts">
        <span>28.14° N, 85.32° E</span>
        <span><Droplets size={14}/> {precipitation == null ? '—' : precipitation} mm precipitation</span>
      </div>
      {weather && <small className="fs-weather-time">{weather.time} UTC · Open-Meteo</small>}
      <button type="button" className="fs-weather-load" disabled={weatherLoading}
        onClick={() => void loadWeather()}><RefreshCw size={15}/>{weatherLoading ? 'Loading…' : 'Refresh weather'}</button>
      {weatherError && <p className="fs-panel-message" role="status">{weatherError}</p>}
    </div>}
  </section>;
}
