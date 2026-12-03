import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronLeft, ChevronRight, CloudSun, Database, Droplets,
  Layers3, Pause, Play, RefreshCw, X } from 'lucide-react';
import MapView, { type Basemap, type WeatherOverlay } from '../components/MapView';
import { useWorkspace } from '../context/WorkspaceContext';
import { buildNepalWeatherFeatures, fetchNepalWeather, siteValue, type NepalWeather,
  type WeatherVariable, type WeatherView, type WeatherTab } from '../lib/nepal-weather';
import { isoUtcLabel } from '../lib/weather';
import AdminFilters from '../components/AdminFilters';
import { EMPTY_ADMIN_SELECTION, getActiveRegion, getAdminHierarchy, updateAdminSelection,
  type AdminHierarchy, type AdminSelection, type AdminLevel, type AdminRegion } from '../lib/admin';

const BASEMAPS: { id: Basemap; label: string; description: string }[] = [
  { id: 'osm', label: 'OpenStreetMap', description: 'Standard' },
  { id: 'topographic', label: 'Topographic', description: 'Terrain contours' },
  { id: 'positron', label: 'Light canvas', description: 'Muted gray' },
  { id: 'liberty', label: 'Streets', description: 'Detailed roads' },
  { id: 'bright', label: 'Bright', description: 'High contrast' }
];

export default function Explore() {
  const { theme, layers, setLayerVisible } = useWorkspace();
  const [basemap, setBasemap] = useState<Basemap>('osm');
  const [basemapOpen, setBasemapOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [tab, setTab] = useState<WeatherTab | 'archive'>('monitor');
  const [view, setView] = useState<WeatherView>('point');
  const [variable, setVariable] = useState<WeatherVariable>('temperature');
  const [national, setNational] = useState<NepalWeather | null>(null);
  const [loading, setLoading] = useState(true);
  const [weatherError, setWeatherError] = useState('');
  const [visibilityError, setVisibilityError] = useState('');
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [reload, setReload] = useState(0);
  const [hierarchy, setHierarchy] = useState<AdminHierarchy | null>(null);
  const [filters, setFilters] = useState<AdminSelection>(EMPTY_ADMIN_SELECTION);
  const [region, setRegion] = useState<AdminRegion | null>(null);
  const [adminError, setAdminError] = useState('');
  const [adminLoading, setAdminLoading] = useState(false);
  const selected = useMemo(() => getActiveRegion(filters), [filters]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setWeatherError('');
    fetchNepalWeather(48).then(response => {
      if (!active) return;
      setNational(response);
      setIndex(0);
    }).catch(() => {
      if (active) setWeatherError('National weather unavailable. Start the FastAPI service.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload]);

  useEffect(() => {
    let alive = true;
    getAdminHierarchy().then(data => { if (alive) setHierarchy(data); })
      .catch(() => { if (alive) setAdminError('Administrative files unavailable.'); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!selected) {
      setRegion(null);
      setAdminLoading(false);
      setAdminError('');
      return;
    }
    const controller = new AbortController();
    setAdminLoading(true);
    setAdminError('');
    const query = new URLSearchParams({ level: selected.level, id: String(selected.id) });
    fetch(`/api/admin/region?${query.toString()}`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error(`Region request failed (${response.status})`);
        return await response.json() as AdminRegion;
      })
      .then(result => {
        if (!controller.signal.aborted) setRegion(result);
      }).catch(() => {
        if (!controller.signal.aborted) setAdminError('Unable to load selected boundary.');
      }).finally(() => {
        if (!controller.signal.aborted) setAdminLoading(false);
      });
    return () => controller.abort();
  }, [selected?.level, selected?.id]);

  function selectArea(level: AdminLevel, id: number | null) {
    setFilters(previous => updateAdminSelection(previous, level, id));
  }

  useEffect(() => {
    if (tab !== 'forecast' || !playing || !national?.timestamps.length) return;
    const timer = window.setInterval(() => {
      setIndex(value => (value + 1) % national.timestamps.length);
    }, 950);
    return () => window.clearInterval(timer);
  }, [tab, playing, national]);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setBasemapOpen(false);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);

  const overlay: WeatherOverlay | null = useMemo(() =>
    national && tab !== 'archive'
      ? { data: region ? { ...national, display_grid: region.grid } : national,
          mode: tab, variable, view, index, pointIds: region?.point_ids ?? null }
      : null, [national, tab, variable, view, index, region]);

  const values = useMemo(() => {
    if (!national || !overlay || tab === 'archive') return [];
    if (region && view === 'grid') {
      return buildNepalWeatherFeatures(overlay.data, tab, variable, index)
        .grid.features.map(feature => feature.properties?.value)
        .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
    }
    const allowed = region ? new Set(region.point_ids) : null;
    return national.samples.filter(site => !allowed || allowed.has(site.id))
      .map(site => siteValue(site, tab, variable, index))
      .filter((value): value is number => value !== null);
  }, [national, overlay, tab, variable, index, view, region]);

  const range = values.length ? {
    min: Math.min(...values),
    max: Math.max(...values)
  } : null;
  const unit = variable === 'temperature' ? '°F' : 'mm';

  return <section className="fs-map-page fs-map-page--v5 fs-map-page--national fs-map-page--v7" aria-label="Nepal weather and archive map">
    <MapView fullBleed basemap={basemap} layers={layers} weatherOverlay={overlay}
      adminRegion={region}
      onOpenBasemaps={() => setBasemapOpen(value => !value)}
      onOpenWeather={() => { setTab('monitor'); setPanelOpen(true); setBasemapOpen(false); }}
      onMeasureStart={() => setBasemapOpen(false)} />
    <AdminFilters hierarchy={hierarchy} selection={filters} onSelect={selectArea}
      busy={adminLoading} error={adminError}
      onExpandMobile={() => setPanelOpen(false)} />

    {panelOpen ? <aside className="fs-layer-panel fs-layer-panel--v5 fs-layer-panel--national" aria-label="National weather explorer">
      <div className="fs-panel-header fs-panel-header--v5 fs-national-panel-head">
        <h1>Layers</h1>
        <div className="fs-national-head-actions">
          <div className="fs-view-switch" role="group" aria-label="Weather display type">
            <button type="button" className={view === 'grid' ? 'active' : ''}
              aria-pressed={view === 'grid'} onClick={() => setView('grid')}>GRID</button>
            <button type="button" className={view === 'point' ? 'active' : ''}
              aria-pressed={view === 'point'} onClick={() => setView('point')}>POINT</button>
          </div>
          <button type="button" className="fs-small-icon" aria-label="Collapse panel"
            onClick={() => setPanelOpen(false)}><ChevronLeft size={18}/></button>
        </div>
      </div>
      <div className="fs-monitor-tabs" role="tablist" aria-label="Weather and archive modes">
        {(['monitor', 'forecast', 'archive'] as const).map(value =>
          <button key={value} type="button" role="tab" id={`tab-${value}`}
            aria-selected={tab === value} aria-controls="fs-national-tab"
            className={tab === value ? 'active' : ''}
            onClick={() => { setTab(value); setPlaying(false); setBasemapOpen(false); }}>
            {value.toUpperCase()}
          </button>)}
      </div>
      <div className="fs-panel-body fs-panel-body--v5 fs-national-panel-body"
        role="tabpanel" id="fs-national-tab" aria-labelledby={`tab-${tab}`}>
        {tab !== 'archive' && <>
          <div className="fs-national-control-row">
            <label htmlFor="fs-variable">INDICATOR</label>
            <select id="fs-variable" value={variable}
              onChange={event => setVariable(event.target.value as WeatherVariable)}>
              <option value="temperature">Temperature (°F)</option>
              <option value="precipitation">Precipitation (mm)</option>
            </select>
          </div>
          {loading && <div className="fs-compact-loading">Loading Nepal weather…</div>}
          {weatherError && <div role="status" className="fs-panel-message">
            {weatherError}
            <button className="fs-retry" type="button" onClick={() => setReload(n => n + 1)}>
              <RefreshCw size={14}/> Retry
            </button>
          </div>}
          {national && <div className="fs-national-summary">
            <div className="fs-national-summary-header">
              <CloudSun size={19}/>
              <strong>{region ? 'Selected area weather' : 'Nepal weather'}</strong>
              <span>{region && view === 'grid' ? `${region.grid.features.length} cells` :
                `${region ? region.point_ids.length : national.samples.length} samples`}</span>
            </div>
            <div className="fs-national-values">
              <div><span>Minimum</span><strong>{range ? range.min.toFixed(variable === 'temperature' ? 0 : 1) : '—'}<small>{unit}</small></strong></div>
              <div><span>Maximum</span><strong>{range ? range.max.toFixed(variable === 'temperature' ? 0 : 1) : '—'}<small>{unit}</small></strong></div>
            </div>
            <small className="fs-national-attribution">
              <Droplets size={12}/> Open-Meteo · Model samples
            </small>
          </div>}
          {tab === 'forecast' && national && national.timestamps.length > 0 && <div className="fs-national-forecast">
            <div className="fs-national-forecast-title">
              <strong>Hourly forecast</strong>
              <span>{index + 1} / {national.timestamps.length}</span>
            </div>
            <time dateTime={national.timestamps[index]}>{isoUtcLabel(national.timestamps[index])}</time>
            <input type="range" className="fs-time-slider" aria-label="Forecast hour"
              min={0} max={national.timestamps.length - 1} step={1} value={index}
              onChange={event => { setIndex(Number(event.target.value)); setPlaying(false); }}/>
            <div className="fs-forecast-transport">
              <button type="button" className="fs-play" aria-label={playing ? 'Pause forecast' : 'Play forecast'}
                onClick={() => setPlaying(current => !current)}>
                {playing ? <Pause size={15}/> : <Play size={15}/>}
                {playing ? 'Pause' : 'Play'}
              </button>
              <span>{view === 'grid' ? 'Grid' : 'Points'} · {variable === 'temperature' ? '°F' : 'mm'}</span>
            </div>
          </div>}
          <div className="fs-national-data-note">
            {region && view === 'point' && region.point_ids.length === 0
              ? 'No weather sample lies inside this area · Use Grid view'
              : view === 'grid' ? 'Interpolated grid · not a native model raster'
                : 'Click a weather point for sampled values'}
          </div>
        </>}
        {tab === 'archive' && <>
          <div className="fs-archive-title"><span>Saved datasets <strong>{layers.length}</strong></span>
            <Link to="/data" aria-label="Manage datasets" title="Data Library"><Database size={17}/></Link>
          </div>
          {layers.length === 0 && <div className="fs-archive-empty"><Layers3 size={23}/>
            <span>No uploaded layers</span><Link to="/data">Open Data Library</Link></div>}
          {layers.map(layer => <div className="fs-layer-item fs-layer-item--v4" key={layer.id}>
            <span className="fs-layer-swatch fs-layer-swatch--user"/>
            <div><strong title={layer.name}>{layer.name}</strong><small>{layer.features.toLocaleString()} features</small></div>
            <label className="fs-toggle" title={layer.visible ? 'Hide' : 'Show'}>
              <input type="checkbox" checked={layer.visible}
                aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
                onChange={event => {
                  setVisibilityError('');
                  void setLayerVisible(layer.id, event.target.checked)
                    .catch(() => setVisibilityError('Could not save layer visibility.'));
                }}/>
              <span/>
            </label>
          </div>)}
          {visibilityError && <p role="status" className="fs-panel-message">{visibilityError}</p>}
        </>}
      </div>
    </aside> : <button type="button" className="fs-reopen fs-reopen--v4" aria-label="Show layers"
      onClick={() => setPanelOpen(true)}><ChevronRight size={19}/><Layers3 size={18}/></button>}

    {basemapOpen && <div role="region" className="fs-map-popover fs-map-popover--rail fs-basemap-popover fs-basemap-popover--v5" aria-label="Base layers">
      <div className="fs-popover-heading"><strong>Base layers</strong>
        <button type="button" aria-label="Close basemaps" onClick={() => setBasemapOpen(false)}><X size={18}/></button></div>
      {theme === 'dark' && <div className="fs-basemap-mode-label">Night map styling enabled</div>}
      <div className="fs-basemap-options">
        {BASEMAPS.map(item => <button type="button" key={item.id}
          aria-pressed={basemap === item.id}
          className={`fs-basemap-option fs-basemap-card ${basemap === item.id ? 'selected' : ''}`}
          onClick={() => { setBasemap(item.id); setBasemapOpen(false); }}>
          <span className={`fs-basemap-thumbnail fs-basemap-thumbnail--${item.id}`}/>
          <span className="fs-basemap-text"><strong>{item.label}</strong><small>{item.description}</small></span>
          {basemap === item.id && <Check size={16}/>}
        </button>)}
      </div>
    </div>}
  </section>;
}
