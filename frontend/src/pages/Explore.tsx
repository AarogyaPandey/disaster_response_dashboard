import ExposurePanel from '../components/ExposurePanel';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronLeft, ChevronRight, CloudSun, Database, Droplets, Mountain,
  Layers3, Pause, Play, RefreshCw, X } from 'lucide-react';
import MapView, { type Basemap, type WeatherOverlay, type NationalBoundaries } from '../components/MapView';
import { useWorkspace } from '../context/WorkspaceContext';
import { fetchNepalWeather, fetchWeatherFrame, type NepalWeather, type WeatherFrame,
  type WeatherVariable, type WeatherView, type WeatherTab } from '../lib/nepal-weather';
import { isoUtcLabel } from '../lib/weather';
import { fetchFloodEvent, fetchFloodFootprint, type FloodEvent, type FloodDisplay } from '../lib/flood';
import AdminFilters from '../components/AdminFilters';
import { EMPTY_ADMIN_SELECTION, getActiveRegion, getAdminHierarchy, updateAdminSelection,
  type AdminHierarchy, type AdminSelection, type AdminLevel, type AdminRegion } from '../lib/admin';

const BASEMAPS: { id: Basemap; label: string; description: string }[] = [
  { id: 'osm', label: 'OpenStreetMap', description: 'Standard' },
  { id: 'topographic', label: 'Topographic', description: 'Terrain contours' },
  { id: 'positron', label: 'Light canvas', description: 'Muted gray' },
  { id: 'liberty', label: 'Streets', description: 'Detailed roads' },
  { id: 'bright', label: 'Bright', description: 'High contrast' },
  { id: 'satellite', label: 'Satellite', description: 'Esri World Imagery' }
];

export default function Explore() {
  const { theme, layers, setLayerVisible } = useWorkspace();
  const [basemap, setBasemap] = useState<Basemap>('osm');
  const [basemapOpen, setBasemapOpen] = useState(false);
  const [map,setMap]=useState<import("maplibre-gl").Map>();
  const [panelOpen, setPanelOpen] = useState(true);
  const [tab, setTab] = useState<WeatherTab | 'flood' | 'archive'>(new URLSearchParams(location.search).has('flood')?'flood':'monitor');
  const [view, setView] = useState<WeatherView>('point');
  const [variable, setVariable] = useState<WeatherVariable>('temperature');
  const [national, setNational] = useState<NepalWeather | null>(null);
  const [boundaries, setBoundaries] = useState<NationalBoundaries | null>(null);
  const [weatherFrame, setWeatherFrame] = useState<{key: string; value: WeatherFrame} | null>(null);
  const [floodEvent, setFloodEvent] = useState<FloodEvent | null>(null);
  const [floodFootprint, setFloodFootprint] = useState<GeoJSON.FeatureCollection | null>(null);
  const [floodError, setFloodError] = useState('');
  const [floodBusy, setFloodBusy] = useState(false);
  const [showFloodModel, setShowFloodModel] = useState(false);
  const [showFloodFootprint, setShowFloodFootprint] = useState(false);
  const [frameError, setFrameError] = useState('');
  const [frameBusy, setFrameBusy] = useState(false);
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
    const controller = new AbortController();
    fetch('/api/admin/province-boundaries', {signal:controller.signal})
      .then(response => {
        if (!response.ok) throw new Error('Boundary service unavailable');
        return response.json() as Promise<NationalBoundaries>;
      })
      .then(data => { if(!controller.signal.aborted) setBoundaries(data); })
      .catch(() => { /* Standalone map remains usable if boundary service fails */ });
    return () => controller.abort();
  }, []);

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

  useEffect(() => {
    if (tab !== 'flood' || (floodEvent && floodFootprint)) return;
    const controller = new AbortController();
    setFloodBusy(true);
    setFloodError('');
    Promise.all([
      fetchFloodEvent(controller.signal),
      fetchFloodFootprint(controller.signal)
    ]).then(([event, footprint]) => {
      if (controller.signal.aborted) return;
      setFloodEvent(event);
      setFloodFootprint(footprint);
    }).catch(() => {
      if (!controller.signal.aborted) setFloodError('Flood study data unavailable. Check the Python API.');
    }).finally(() => {
      if (!controller.signal.aborted) setFloodBusy(false);
    });
    return () => controller.abort();
  }, [tab, floodEvent, floodFootprint]);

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

  const frameMode: WeatherTab = tab === 'forecast' ? 'forecast' : 'monitor';
  const frameKey = [frameMode, variable, frameMode === 'forecast' ? index : 0,
    selected?.level ?? 'nepal', selected?.id ?? 'all'].join(':');

  useEffect(() => {
    if (!national || tab === 'archive' || tab === 'flood') {
      setFrameBusy(false);
      return;
    }
    const controller = new AbortController();
    setFrameError('');
    setFrameBusy(true);
    fetchWeatherFrame(frameMode, variable, index, selected, controller.signal)
      .then(value => {
        if (!controller.signal.aborted) setWeatherFrame({ key: frameKey, value });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFrameError('Weather layer unavailable. Retry to reload.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setFrameBusy(false);
      });
    return () => controller.abort();
  }, [national, tab, frameMode, variable, index, selected?.level, selected?.id, frameKey]);

  const frame = weatherFrame?.key === frameKey && tab !== 'archive' && tab !== 'flood'
    ? weatherFrame.value : null;
  const overlay: WeatherOverlay | null = frame
    ? { points: frame.points, grid: frame.grid, variable, view }
    : null;
  const activeRange = frame
    ? (view === 'grid' ? frame.grid_range : frame.point_range)
    : null;
  const range = activeRange?.minimum == null || activeRange.maximum == null ? null
    : { min: activeRange.minimum, max: activeRange.maximum };
  const unit = variable === 'temperature' ? '°F' : 'mm';
  const floodDisplay: FloodDisplay | null = floodEvent && floodFootprint ? {
    active: tab === 'flood',
    showModel: showFloodModel,
    showFootprint: showFloodFootprint,
    footprint: floodFootprint,
    bounds: floodEvent.bbox,
  } : null;


  return <section className="fs-map-page fs-map-page--v5 fs-map-page--national fs-map-page--v7 fs-map-page--v8 fs-map-page--v9" aria-label="Nepal weather and archive map">
    <MapView onReady={setMap} fullBleed basemap={basemap} layers={layers} weatherOverlay={overlay}
      nationalBoundaries={boundaries} adminRegion={region} floodDisplay={floodDisplay}
      onOpenBasemaps={() => setBasemapOpen(value => !value)}
      onOpenWeather={() => { setTab('monitor'); setPanelOpen(true); setBasemapOpen(false); }}
      onMeasureStart={() => setBasemapOpen(false)} />
    <AdminFilters hierarchy={hierarchy} selection={filters} onSelect={selectArea}
      busy={adminLoading} error={adminError}
      onExpandMobile={() => setPanelOpen(false)} />

    <aside style={{display:panelOpen?undefined:"none"}} className="fs-layer-panel fs-layer-panel--v5 fs-layer-panel--national" aria-label="National weather explorer">
      <div className="fs-panel-header fs-panel-header--v5 fs-national-panel-head">
        <h1>Layers</h1>
        <div className="fs-national-head-actions">
          {(tab === 'monitor' || tab === 'forecast') && <div className="fs-view-switch" role="group" aria-label="Weather display type">
            <button type="button" className={view === 'grid' ? 'active' : ''}
              aria-pressed={view === 'grid'} onClick={() => setView('grid')}>GRID</button>
            <button type="button" className={view === 'point' ? 'active' : ''}
              aria-pressed={view === 'point'} onClick={() => setView('point')}>POINT</button>
          </div>}
          <button type="button" className="fs-small-icon" aria-label="Collapse panel"
            onClick={() => setPanelOpen(false)}><ChevronLeft size={18}/></button>
        </div>
      </div>
      <div className="fs-monitor-tabs" role="tablist" aria-label="Weather and archive modes">
        {(['monitor', 'forecast', 'flood', 'archive'] as const).map(value =>
          <button key={value} type="button" role="tab" id={`tab-${value}`}
            aria-selected={tab === value} aria-controls="fs-national-tab"
            className={tab === value ? 'active' : ''}
            onClick={() => { setTab(value); setPlaying(false); setBasemapOpen(false); }}>
            {value.toUpperCase()}
          </button>)}
      </div>
      <div className="fs-panel-body fs-panel-body--v5 fs-national-panel-body"
        role="tabpanel" id="fs-national-tab" aria-labelledby={`tab-${tab}`}>
        {(tab === 'monitor' || tab === 'forecast') && <>
          <div className="fs-national-control-row">
            <label htmlFor="fs-variable">INDICATOR</label>
            <select id="fs-variable" value={variable}
              onChange={event => setVariable(event.target.value as WeatherVariable)}>
              <option value="temperature">Temperature (°F)</option>
              <option value="precipitation">Precipitation (mm)</option>
            </select>
          </div>
          {loading && <div className="fs-compact-loading">Loading Nepal weather…</div>}
          {frameBusy && !loading && <div className="fs-national-frame-loading">Updating weather map…</div>}
          {frameError && <p role="status" className="fs-panel-message">{frameError}</p>}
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
              <span>{frame ? (view === 'grid' ? `${frame.cell_count} cells` :
                `${frame.sample_count} points`) : '—'}</span>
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
            {view === 'grid' ? 'Python-interpolated weather grid · not a native model raster' :
              'Point values are model samples or labelled estimates'}
          </div>
        </>}
        {tab === 'flood' && <>
          <ExposurePanel map={map} model={showFloodModel}/>
          {floodBusy && <div className="fs-national-frame-loading">Loading flood study…</div>}
          {floodError && <p className="fs-panel-message" role="status">{floodError}</p>}
          {floodEvent && <div className="fs-flood-study">
            <div className="fs-flood-kicker"><Mountain size={15}/> HISTORICAL EVENT · 2026</div>
            <strong className="fs-flood-study-title">{floodEvent.title}</strong>
            <div className="fs-flood-layers">
              <label className="fs-flood-layer-row">
                <span className="fs-flood-swatch fs-flood-swatch--model"/>
                <span><strong>ML susceptibility</strong><small>XGBoost · 30 m</small></span>
                <input type="checkbox" checked={showFloodModel}
                  aria-label="Show model susceptibility"
                  onChange={event => setShowFloodModel(event.target.checked)}/>
              </label>
              <label className="fs-flood-layer-row">
                <span className="fs-flood-swatch fs-flood-swatch--footprint"/>
                <span><strong>Mapped flood extent</strong><small>Historical footprint · HOT</small></span>
                <input type="checkbox" checked={showFloodFootprint}
                  aria-label="Show mapped flood extent"
                  onChange={event => setShowFloodFootprint(event.target.checked)}/>
              </label>
            </div>
            <div className="fs-flood-metrics">
              <div><small>Spatial CV · PR-AUC</small>
                <strong>{floodEvent.model_metrics.spatial_cv_pr_auc.toFixed(3)}</strong>
              </div>
              <div><small>Footprint intersections</small>
                <strong>{floodEvent.building_validation.footprint_intersected_buildings.toLocaleString()}</strong>
                <em>buildings · validation subset</em>
              </div>
            </div>
            <div className="fs-flood-legend-title">Susceptibility class</div>
            <div className="fs-flood-class-list">
              {floodEvent.classes.map(item => <div key={item.id} className="fs-flood-class-row">
                <span style={{backgroundColor:item.color}}/>
                <strong>{item.name}</strong>
                <small>{item.area_km2.toFixed(1)} km²</small>
              </div>)}
            </div>
            <p className="fs-flood-scope">
              Study corridor only · historical susceptibility, not a live flood forecast.
              Enable susceptibility to inspect model cells. Disable it for exposure popups.
            </p>
          </div>}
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
    </aside> {!panelOpen && <button type="button" className="fs-reopen fs-reopen--v4" aria-label="Show layers"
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
