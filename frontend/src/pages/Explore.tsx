import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, Check, ChevronLeft, ChevronRight, CloudSun, Database,
  Droplets, Layers3, MapPin, Pause, Play, RefreshCw, Wind, X } from 'lucide-react';
import MapView, { type Basemap, type WeatherPoint } from '../components/MapView';
import { useWorkspace } from '../context/WorkspaceContext';
import { fmt, getJSON, type Reach } from '../lib/api';
import { WEATHER_POINTS, getForecastWeather, getMonitorWeather, toFahrenheit,
  isoUtcLabel, weatherLabel, type ForecastWeather, type MonitorWeather } from '../lib/weather';

type Tab = 'monitor' | 'forecast' | 'archive';
const BASEMAPS: { id: Basemap; label: string; description: string; category: string }[] = [
  { id: 'osm', label: 'OpenStreetMap', description: 'Reference streets', category: 'osm' },
  { id: 'topographic', label: 'Topographic', description: 'Terrain contours', category: 'topographic' },
  { id: 'positron', label: 'Light canvas', description: 'Muted gray', category: 'positron' },
  { id: 'liberty', label: 'Streets', description: 'Detailed roads', category: 'liberty' },
  { id: 'bright', label: 'Bright', description: 'High contrast', category: 'bright' }
];

export default function Explore() {
  const { layers, theme, setLayerVisible } = useWorkspace();
  const [basemap, setBasemap] = useState<Basemap>('osm');
  const [basemapOpen, setBasemapOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [tab, setTab] = useState<Tab>('monitor');
  const [location, setLocation] = useState('corridor');
  const [monitor, setMonitor] = useState<MonitorWeather | null>(null);
  const [forecast, setForecast] = useState<ForecastWeather | null>(null);
  const [forecastIndex, setForecastIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [monitorBusy, setMonitorBusy] = useState(false);
  const [forecastBusy, setForecastBusy] = useState(false);
  const [monitorError, setMonitorError] = useState('');
  const [forecastError, setForecastError] = useState('');
  const [layerError, setLayerError] = useState('');
  const [reaches, setReaches] = useState<Reach[]>([]);
  const [reachId, setReachId] = useState('');

  const reach = useMemo(() => reaches.find(item => item.reach_id === reachId), [reaches, reachId]);

  useEffect(() => {
    getJSON<{ reaches: Reach[] }>('/reaches').then(result => setReaches(result.reaches)).catch(() => {});
  }, []);

  useEffect(() => {
    if (tab !== 'monitor') return;
    let active = true;
    setMonitorBusy(true);
    setMonitorError('');
    setMonitor(null);
    getMonitorWeather(location).then(data => {
      if (active) setMonitor(data);
    }).catch(() => {
      if (active) setMonitorError('Current weather unavailable. Check the API.');
    }).finally(() => { if (active) setMonitorBusy(false); });
    return () => { active = false; };
  }, [location, tab]);

  useEffect(() => {
    if (tab !== 'forecast') return;
    let active = true;
    setForecastBusy(true);
    setForecastError('');
    setForecast(null);
    setForecastIndex(0);
    setPlaying(false);
    getForecastWeather(location, 3).then(data => {
      if (active) setForecast(data);
    }).catch(() => {
      if (active) setForecastError('Forecast unavailable. Check the API.');
    }).finally(() => { if (active) setForecastBusy(false); });
    return () => { active = false; };
  }, [location, tab]);

  useEffect(() => {
    if (!playing || tab !== 'forecast' || !forecast?.hours.length) return;
    const interval = window.setInterval(() => {
      setForecastIndex(previous => (previous + 1) % forecast.hours.length);
    }, 850);
    return () => window.clearInterval(interval);
  }, [playing, tab, forecast]);

  useEffect(() => {
    function onEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setBasemapOpen(false);
    }
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, []);

  async function refreshMonitor() {
    setMonitorBusy(true);
    setMonitorError('');
    try { setMonitor(await getMonitorWeather(location)); }
    catch { setMonitorError('Current weather unavailable.'); }
    finally { setMonitorBusy(false); }
  }

  const hour = forecast?.hours[forecastIndex] ?? null;
  const weatherPoint: WeatherPoint | null = tab === 'forecast' && forecast && hour
    ? { latitude: forecast.latitude, longitude: forecast.longitude,
      temperatureF: toFahrenheit(hour.temperature_c),
      precipitationPct: hour.precipitation_probability_pct,
      label: 'Forecast' }
    : tab === 'monitor' && monitor
      ? { latitude: monitor.latitude, longitude: monitor.longitude,
        temperatureF: toFahrenheit(monitor.temperature_c),
        precipitationPct: null, label: 'Current' }
      : null;

  return <section className="fs-map-page fs-map-page--v5" aria-label="FloodScope map explorer">
    <MapView fullBleed layers={layers} basemap={basemap} weatherPoint={weatherPoint}
      onOpenBasemaps={() => setBasemapOpen(value => !value)}
      onOpenWeather={() => { setTab('monitor'); setPanelOpen(true); setBasemapOpen(false); }} />

    {panelOpen ? <aside className="fs-layer-panel fs-layer-panel--v5" aria-label="Monitoring and map layers">
      <div className="fs-panel-header fs-panel-header--v5">
        <div><h1>Layers</h1></div>
        <button type="button" className="fs-small-icon" aria-label="Collapse panel"
          onClick={() => setPanelOpen(false)}><ChevronLeft size={19}/></button>
      </div>
      <div className="fs-monitor-tabs" role="tablist" aria-label="Map modes">
        {(['monitor', 'forecast', 'archive'] as const).map(mode => (
          <button type="button" key={mode} role="tab" id={`tab-${mode}`}
            aria-selected={tab === mode} aria-controls="fs-map-tab-panel"
            className={tab === mode ? 'active' : ''}
            onClick={() => { setTab(mode); setBasemapOpen(false); setPlaying(false); }}>
            {mode === 'monitor' ? 'MONITOR' : mode === 'forecast' ? 'FORECAST' : 'ARCHIVE'}
          </button>
        ))}
      </div>
      <div className="fs-panel-body fs-panel-body--v5" id="fs-map-tab-panel" role="tabpanel"
        aria-labelledby={`tab-${tab}`}>
        {tab !== 'archive' && <>
          <label className="fs-compact-label" htmlFor="fs-weather-location">LOCATION</label>
          <div className="fs-location-wrap"><MapPin size={15}/>
            <select id="fs-weather-location" value={location} onChange={event => setLocation(event.target.value)}>
              {WEATHER_POINTS.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select>
          </div>
        </>}
        {tab === 'monitor' && <>
          <div className="fs-monitor-topline">
            <span>Current conditions</span>
            <button type="button" title="Refresh current weather" aria-label="Refresh weather"
              onClick={() => void refreshMonitor()} disabled={monitorBusy}><RefreshCw size={16}/></button>
          </div>
          {monitorBusy && <div className="fs-compact-loading">Loading weather…</div>}
          {monitorError && <p className="fs-panel-message" role="status">{monitorError}</p>}
          {monitor && <div className="fs-monitor-weather">
            <div className="fs-monitor-main">
              <CloudSun size={27} strokeWidth={1.5}/>
              <div><strong>{toFahrenheit(monitor.temperature_c)}</strong>
                <small>{weatherLabel(monitor.weather_code)}</small></div>
            </div>
            <div className="fs-monitor-stats">
              <div><Droplets size={15}/><span>Rain</span><strong>{monitor.precipitation_mm ?? '—'} mm</strong></div>
              <div><Wind size={15}/><span>Wind</span><strong>{monitor.wind_speed_kmh ?? '—'} km/h</strong></div>
              <div><span>RH</span><span>Humidity</span><strong>{monitor.humidity_pct ?? '—'}%</strong></div>
            </div>
            <time className="fs-api-time" dateTime={monitor.data_time}>{isoUtcLabel(monitor.data_time)}</time>
          </div>}
          <div className="fs-data-hint">Open-Meteo · model-derived</div>
        </>}
        {tab === 'forecast' && <>
          <div className="fs-monitor-topline"><span>Hourly forecast</span><span className="fs-capsule">3 DAYS</span></div>
          {forecastBusy && <div className="fs-compact-loading">Loading forecast…</div>}
          {forecastError && <p className="fs-panel-message" role="status">{forecastError}</p>}
          {forecast && hour && <div className="fs-forecast-content">
            <div className="fs-forecast-summary">
              <div><CloudSun size={26}/><strong>{toFahrenheit(hour.temperature_c)}</strong></div>
              <span>{weatherLabel(hour.weather_code)}</span>
            </div>
            <div className="fs-forecast-rain"><Droplets size={15}/> Rain probability
              <strong>{hour.precipitation_probability_pct ?? '—'}%</strong></div>
            <div className="fs-forecast-rain"><Droplets size={15}/> Precipitation
              <strong>{hour.precipitation_mm ?? '—'} mm</strong></div>
            <time className="fs-forecast-date" dateTime={hour.time}>{isoUtcLabel(hour.time)}</time>
            <input className="fs-time-slider" aria-label="Forecast hour" type="range" min={0}
              max={Math.max(0, forecast.hours.length - 1)} step={1} value={forecastIndex}
              onChange={event => { setPlaying(false); setForecastIndex(Number(event.target.value)); }}/>
            <div className="fs-forecast-transport">
              <button type="button" className="fs-play" onClick={() => setPlaying(value => !value)}
                aria-label={playing ? 'Pause forecast' : 'Play forecast'}>
                {playing ? <Pause size={16}/> : <Play size={16}/>}
                {playing ? 'Pause' : 'Play'}
              </button>
              <span>{forecastIndex + 1} / {forecast.hours.length}</span>
            </div>
            <div className="fs-data-hint">Point forecast · not a flood prediction</div>
          </div>}
        </>}
        {tab === 'archive' && <>
          <div className="fs-archive-title">
            <span>Saved layers <strong>{layers.length}</strong></span>
            <Link to="/data" title="Open Data Library" aria-label="Manage saved datasets"><Database size={17}/></Link>
          </div>
          {!layers.length && <div className="fs-archive-empty">
            <Layers3 size={23}/>
            <span>No archived layers</span>
            <Link to="/data">Open Data Library</Link>
          </div>}
          {layers.map(layer => <div className="fs-layer-item fs-layer-item--v4" key={layer.id}>
            <span className="fs-layer-swatch fs-layer-swatch--user"/>
            <div><strong title={layer.name}>{layer.name}</strong><small>{layer.features.toLocaleString()} features</small></div>
            <label className="fs-toggle" title={layer.visible ? 'Hide layer' : 'Show layer'}>
              <input type="checkbox" checked={layer.visible}
                aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
                onChange={event => {
                  setLayerError('');
                  void setLayerVisible(layer.id, event.target.checked)
                    .catch(() => setLayerError('Unable to save layer selection.'));
                }}/>
              <span/>
            </label>
          </div>)}
          {layerError && <p role="status" className="fs-panel-message">{layerError}</p>}
        </>}
      </div>
    </aside> : <button type="button" className="fs-reopen fs-reopen--v4" aria-label="Show map controls"
      onClick={() => setPanelOpen(true)}><ChevronRight size={19}/><Layers3 size={18}/></button>}

    {basemapOpen && <div role="region" className="fs-map-popover fs-map-popover--rail fs-basemap-popover fs-basemap-popover--v5"
      aria-label="Basemap choices">
      <div className="fs-popover-heading"><strong>Base layers</strong>
        <button type="button" aria-label="Close basemap panel" onClick={() => setBasemapOpen(false)}><X size={18}/></button>
      </div>
      {theme === 'dark' && <div className="fs-basemap-mode-label">Night mode uses muted Fiord cartography</div>}
      <div className="fs-basemap-options">
        {BASEMAPS.map(style => <button type="button" key={style.id} aria-pressed={basemap === style.id}
          className={`fs-basemap-option fs-basemap-card ${basemap === style.id ? 'selected' : ''}`}
          onClick={() => { setBasemap(style.id); setBasemapOpen(false); }}>
          <span className={`fs-basemap-thumbnail fs-basemap-thumbnail--${style.category}`}/>
          <span className="fs-basemap-text"><strong>{style.label}</strong><small>{style.description}</small></span>
          {basemap === style.id && <Check size={17} className="fs-basemap-check"/>}
        </button>)}
      </div>
    </div>}
  </section>;
}
