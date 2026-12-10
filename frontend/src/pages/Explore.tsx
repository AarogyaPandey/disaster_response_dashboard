import ExposurePanel from '../components/ExposurePanel';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronLeft, ChevronRight, CloudSun, Database, Droplets, MapPin, Mountain,
  Layers3, Pause, Play, RefreshCw, X } from 'lucide-react';
import MapView, { type Basemap, type WeatherOverlay, type NationalBoundaries } from '../components/MapView';
import type { CandidateReviewPointProperties, MapIdentifySelection } from '../components/MapView';
import MapPanelRail, { type MapPanelSection } from '../components/map/MapPanelRail';
import MapInspector from '../components/map/MapInspector';
import RainfallTimeline from '../components/map/RainfallTimeline';
import { useWorkspace } from '../context/WorkspaceContext';
import { fetchNepalWeather, fetchWeatherFrame, type NepalWeather, type WeatherFrame,
  type WeatherVariable, type WeatherView, type WeatherTab } from '../lib/nepal-weather';
import { isoUtcLabel } from '../lib/weather';
import { fetchFloodEvent, fetchFloodFootprint, fetchFloodPredictors,
  type FloodEvent, type FloodDisplay, type FloodPredictor } from '../lib/flood';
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

function useDebouncedValue(value: number, delay = 80) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export default function Explore() {
  const { theme, layers, setLayerVisible } = useWorkspace();
  const [basemap, setBasemap] = useState<Basemap>('satellite');
  const [basemapOpen, setBasemapOpen] = useState(false);
  const [map,setMap]=useState<import("maplibre-gl").Map>();
  const [panelOpen, setPanelOpen] = useState(true);
  const [tab, setTab] = useState<WeatherTab | 'flood' | 'archive' | 'layers' | 'tools'>(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.has('flood')) return 'flood';
    if (query.has('monitor')) return 'monitor';
    if (query.has('forecast')) return 'forecast';
    if (query.has('archive')) return 'archive';
    return 'flood';
  });
  const [panelSection, setPanelSection] = useState<MapPanelSection>(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.has('monitor') || query.has('forecast') || query.has('archive')) return 'weather';
    if (query.has('layers')) return 'layers';
    if (query.has('tools')) return 'tools';
    return 'event';
  });
  const [view, setView] = useState<WeatherView>('point');
  const [variable, setVariable] = useState<WeatherVariable>('temperature');
  const [national, setNational] = useState<NepalWeather | null>(null);
  const [boundaries, setBoundaries] = useState<NationalBoundaries | null>(null);
  const [weatherFrame, setWeatherFrame] = useState<{key: string; value: WeatherFrame} | null>(null);
  const [floodEvent, setFloodEvent] = useState<FloodEvent | null>(null);
  const [floodFootprint, setFloodFootprint] = useState<GeoJSON.FeatureCollection | null>(null);
  const [floodError, setFloodError] = useState('');
  const [floodReload, setFloodReload] = useState(0);
  const [floodPredictors, setFloodPredictors] = useState<FloodPredictor[]>([]);
  const [selectedPredictor, setSelectedPredictor] = useState('');
  const [predictorError, setPredictorError] = useState('');
  const [predictorBusy, setPredictorBusy] = useState(false);
  const [predictorReload, setPredictorReload] = useState(0);
  const [floodBusy, setFloodBusy] = useState(false);
  const [showFloodModel, setShowFloodModel] = useState(true);
  const [showFloodFootprint, setShowFloodFootprint] = useState(true);
  const [floodModelOpacity, setFloodModelOpacity] = useState(76);
  const [floodFootprintOpacity, setFloodFootprintOpacity] = useState<number | null>(null);
  const [predictorOpacity, setPredictorOpacity] = useState(78);
  const [measureRequest, setMeasureRequest] = useState(0);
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
  const [candidateReviewPoints, setCandidateReviewPoints] = useState<GeoJSON.FeatureCollection<
    GeoJSON.Point,
    CandidateReviewPointProperties
  > | null>(null);
  const [showCandidateReviewPoints, setShowCandidateReviewPoints] = useState(false);
  const [candidatePointsError, setCandidatePointsError] = useState('');
  const [identifiedFeature, setIdentifiedFeature] = useState<MapIdentifySelection | null>(null);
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
    const controller = new AbortController();
    fetch('/api/exposure/layers/observed-status', { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error(`Status-point request failed (${response.status})`);
        return await response.json() as GeoJSON.FeatureCollection<
          GeoJSON.Point,
          CandidateReviewPointProperties
        >;
      })
      .then(data => {
        if (!controller.signal.aborted) setCandidateReviewPoints(data);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setCandidatePointsError(
            cause instanceof Error ? cause.message : 'Candidate review points are unavailable.',
          );
        }
      });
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
    if ((panelSection !== 'event' && panelSection !== 'layers') || (floodEvent && floodFootprint)) return;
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
  }, [panelSection, floodEvent, floodFootprint, floodReload]);

  useEffect(() => {
    if ((panelSection !== 'event' && panelSection !== 'layers') || floodPredictors.length) return;
    const controller = new AbortController();
    setPredictorBusy(true);
    setPredictorError('');
    fetchFloodPredictors(controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setFloodPredictors(result.predictors);
      })
      .catch(() => {
        if (!controller.signal.aborted) setPredictorError('Terrain predictor data unavailable. Check the Python API.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setPredictorBusy(false);
      });
    return () => controller.abort();
  }, [panelSection, floodPredictors.length, predictorReload]);

  function selectArea(level: AdminLevel, id: number | null) {
    setFilters(previous => updateAdminSelection(previous, level, id));
  }

  function selectPanel(section: MapPanelSection) {
    setPanelSection(section);
    setPanelOpen(true);
    setBasemapOpen(false);
    setPlaying(false);
    if (section === 'event') setTab('flood');
    else if (section === 'weather' && !(['monitor', 'forecast', 'archive'] as string[]).includes(tab))
      setTab('monitor');
    else if (section === 'layers') setTab('layers');
    else if (section === 'tools') setTab('tools');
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
    if (!national || tab === 'archive' || tab === 'flood' || tab === 'layers' || tab === 'tools') {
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

  const frame = weatherFrame?.key === frameKey && tab !== 'archive' && tab !== 'flood' && tab !== 'layers' && tab !== 'tools'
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
  const appliedModelOpacity = useDebouncedValue(floodModelOpacity) / 100;
  const footprintOpacity = floodFootprintOpacity ?? (showFloodModel ? 4 : 17);
  const appliedFootprintOpacity = useDebouncedValue(footprintOpacity) / 100;
  const appliedPredictorOpacity = useDebouncedValue(predictorOpacity) / 100;
  const floodDisplay: FloodDisplay | null = panelSection === 'event' || panelSection === 'layers' ? {
    active: true,
    showModel: !!floodEvent && showFloodModel,
    modelOpacity: appliedModelOpacity,
    showFootprint: !!floodFootprint && showFloodFootprint,
    footprintOpacity: appliedFootprintOpacity,
    predictorOpacity: appliedPredictorOpacity,
    predictor: selectedPredictor || null,
    footprint: floodFootprint,
    bounds: floodEvent?.bbox ?? null,
  } : null;
  const activePredictor = floodPredictors.find(item => item.id === selectedPredictor);


  return <section className="fs-map-page fs-map-page--workspace fs-map-page--national" aria-label="Nepal event and weather map">
    <MapView onReady={setMap} fullBleed basemap={basemap} layers={layers} weatherOverlay={overlay}
      nationalBoundaries={boundaries} adminRegion={region} floodDisplay={floodDisplay}
      candidateReviewPoints={candidateReviewPoints}
      showCandidateReviewPoints={showCandidateReviewPoints}
      onIdentify={setIdentifiedFeature}
      measureRequest={measureRequest}
      onOpenBasemaps={() => setBasemapOpen(value => !value)}
      onOpenWeather={() => { setTab('monitor'); selectPanel('weather'); }}
      onMeasureStart={() => setBasemapOpen(false)} />
    <MapInspector
      selection={identifiedFeature}
      onClose={() => setIdentifiedFeature(null)}
    />
    <AdminFilters hierarchy={hierarchy} selection={filters} onSelect={selectArea}
      busy={adminLoading} error={adminError}
      onExpandMobile={() => setPanelOpen(false)} />

    <aside style={{display:panelOpen?undefined:"none"}} className="fs-layer-panel fs-layer-panel--national" aria-label="Map workspace">
      <div className="map-panel-layout">
        <MapPanelRail active={panelSection} onSelect={selectPanel} />
        <div className="map-panel-content">
          <div className="fs-panel-header fs-national-panel-head">
            <h1>{panelSection === 'event' ? 'Event brief' : panelSection[0].toUpperCase() + panelSection.slice(1)}</h1>
            <div className="fs-national-head-actions">
              {panelSection === 'weather' && (tab === 'monitor' || tab === 'forecast') && <div className="fs-view-switch" role="group" aria-label="Weather display type">
            <button type="button" className={view === 'grid' ? 'active' : ''}
              aria-pressed={view === 'grid'} onClick={() => setView('grid')}>GRID</button>
            <button type="button" className={view === 'point' ? 'active' : ''}
              aria-pressed={view === 'point'} onClick={() => setView('point')}>POINT</button>
          </div>}
          <button type="button" className="fs-small-icon" aria-label="Collapse panel"
            onClick={() => setPanelOpen(false)}><ChevronLeft size={18}/></button>
        </div>
      </div>
      {panelSection === 'weather' && <nav className="map-weather-tabs" role="tablist" aria-label="Weather views">
        {(['monitor', 'forecast', 'archive'] as const).map(value =>
          <button key={value} type="button" role="tab" id={`weather-tab-${value}`}
            aria-selected={tab === value} aria-controls="map-panel-tab"
            className={tab === value ? 'is-active' : ''}
            onClick={() => { setTab(value); setPlaying(false); setBasemapOpen(false); }}>
            {value === 'archive' ? 'Rainfall archive' : value[0].toUpperCase() + value.slice(1)}
          </button>)}
      </nav>}
      <div
        className="fs-panel-body fs-national-panel-body"
        id="map-panel-tab"
        {...(panelSection === 'weather'
          ? { role: 'tabpanel' as const, 'aria-labelledby': `weather-tab-${tab}` }
          : {})}
      >
        {panelSection === 'weather' && (tab === 'monitor' || tab === 'forecast') && <>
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
        {panelSection === 'event' && <>
          {floodBusy && <div className="fs-national-frame-loading">Loading flood study…</div>}
          <div className="fs-flood-study">
            <section className="fs-flood-hero" aria-label="Flood study summary">
              <div className="fs-flood-hero-top">
                <span className="fs-flood-hero-kicker"><Mountain size={14}/> RETROSPECTIVE STUDY</span>
                <time dateTime={floodEvent?.date ?? '2026-08-26'}>
                  {floodEvent?.date ?? '2026-08-26'} UTC
                </time>
              </div>
              <h2>{floodEvent?.title ?? 'Bhotekoshi–Trishuli 2026'}</h2>
              <p>{floodEvent?.subtitle ?? 'Satellite-mapped flood extent and terrain susceptibility'}</p>
              <div className="fs-flood-hero-tags">
                <span><MapPin size={12}/> Bhotekoshi–Trishuli · Nepal</span>
                <span><Layers3 size={12}/> {floodEvent?.model ?? 'XGBoost'} · {floodEvent?.resolution_m ?? 30} m</span>
              </div>
            </section>
            {floodError && <p className="fs-panel-message fs-flood-error" role="alert">
              {floodError}{' '}
              <button type="button" onClick={() => setFloodReload(value => value + 1)}>
                Retry study layers
              </button>
            </p>}
            {floodEvent && <div className="fs-flood-stat-grid">
              <div>
                <span>SPATIAL CV · PR-AUC</span>
                <strong>{floodEvent.model_metrics.spatial_cv_pr_auc.toFixed(3)}</strong>
                <small>Held-out validation blocks</small>
              </div>
              <div>
                <span>FOOTPRINT OVERLAP</span>
                <strong>{floodEvent.building_validation.footprint_intersected_buildings.toLocaleString()}</strong>
                <small>Buildings in validation subset · not damage</small>
              </div>
            </div>}
            <Link to="/analytics" className="fs-flood-analytics-link">
              Explore model validation
            </Link>
            <button type="button" className="fs-flood-analytics-link"
              onClick={() => selectPanel('layers')}>
              Adjust map layers and candidate review points
            </button>
            {floodEvent && <>
              {showFloodModel && <>
                <div className="fs-flood-legend-title">Susceptibility class · 30 m</div>
                <div className="fs-flood-class-list">
                  {floodEvent.classes.map(item => <div key={item.id} className="fs-flood-class-row">
                    <span style={{backgroundColor:item.color}}/>
                    <strong>{item.name}</strong>
                    <small>{item.area_km2.toFixed(1)} km²</small>
                  </div>)}
                </div>
              </>}
              <p className="fs-flood-scope">
                {showFloodModel
                  ? 'Grid colors show modelled susceptibility; class areas cover the model domain. Blue outline marks the independent historical flood extent, not a live forecast.'
                  : 'Only the historical mapped flood extent is shown. Turn on ML susceptibility for 30 m class colors; not a live forecast.'}
              </p>
            </>}
          </div>
        </>}
        {panelSection === 'weather' && tab === 'archive' && <RainfallTimeline/>}
        {panelSection === 'layers' && <>
          <div className="fs-flood-section-label">Terrain and event context</div>
          {floodEvent && <div className="fs-flood-layers">
            <label className="fs-flood-layer-row">
              <span className="fs-flood-swatch fs-flood-swatch--model"/>
              <span><strong>ML susceptibility</strong><small>XGBoost · 30 m</small></span>
              <input type="checkbox" checked={showFloodModel}
                aria-label="Show model susceptibility"
                onChange={event => setShowFloodModel(event.target.checked)}/>
            </label>
            <label className="fs-flood-layer-row">
              <span className="fs-flood-swatch fs-flood-swatch--footprint"/>
              <span><strong>Mapped flood extent</strong><small>{floodEvent.layers.footprint.source}</small></span>
              <input type="checkbox" checked={showFloodFootprint}
                aria-label="Show mapped flood extent"
                onChange={event => setShowFloodFootprint(event.target.checked)}/>
            </label>
          </div>}
          <label className="map-opacity-control" htmlFor="flood-model-opacity">
            <span>Susceptibility opacity <strong>{floodModelOpacity}%</strong></span>
            <input
              id="flood-model-opacity"
              type="range"
              min={20}
              max={100}
              step={1}
              value={floodModelOpacity}
              disabled={!showFloodModel}
              onChange={event => setFloodModelOpacity(Number(event.target.value))}
            />
          </label>
          <label className="map-opacity-control" htmlFor="flood-footprint-opacity">
            <span>Mapped extent opacity <strong>{footprintOpacity}%</strong></span>
            <input
              id="flood-footprint-opacity"
              type="range"
              min={0}
              max={100}
              step={1}
              value={footprintOpacity}
              disabled={!showFloodFootprint}
              onChange={event => setFloodFootprintOpacity(Number(event.target.value))}
            />
          </label>
          <div className="fs-flood-predictor">
            <label htmlFor="flood-predictor">Terrain predictor map</label>
            <select id="flood-predictor" aria-label="Terrain predictor"
              value={selectedPredictor}
              disabled={!floodPredictors.length}
              onChange={event => setSelectedPredictor(event.target.value)}>
              <option value="">Off · study basemap</option>
              {floodPredictors.map(item =>
                <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
            {predictorBusy && <small role="status">Loading predictor catalog…</small>}
            {predictorError && <small className="fs-flood-predictor-error" role="alert">
              {predictorError}{' '}
              <button type="button" onClick={() => setPredictorReload(value => value + 1)}>
                Retry
              </button>
            </small>}
            {activePredictor && <>
              <label className="map-opacity-control" htmlFor="terrain-predictor-opacity">
                <span>Predictor opacity <strong>{predictorOpacity}%</strong></span>
                <input
                  id="terrain-predictor-opacity"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={predictorOpacity}
                  onChange={event => setPredictorOpacity(Number(event.target.value))}
                />
              </label>
              <small>{activePredictor.description}</small>
              {activePredictor.categories.length ? (
                <div className="fs-flood-category-legend">
                  {activePredictor.categories.map(item =>
                    <span key={item.value}>
                      <i style={{ backgroundColor: item.color }} />{item.label}
                    </span>)}
                </div>
              ) : (
                <div className="fs-flood-raster-legend">
                  <i style={{ background: `linear-gradient(90deg,${activePredictor.palette.join(',')})` }} />
                  <span>{activePredictor.min?.toLocaleString(undefined, { maximumFractionDigits: 2 })} {activePredictor.units}</span>
                  <span>{activePredictor.max?.toLocaleString(undefined, { maximumFractionDigits: 2 })} {activePredictor.units}</span>
                  <small>Display range · 2nd–98th percentile</small>
                </div>
              )}
              <small className="fs-flood-predictor-note">
                Predictor data are not a flood forecast. Turn off ML susceptibility to inspect this layer clearly.
              </small>
            </>}
          </div>
          <div className="fs-flood-section-label">Observed</div>
          <label className="map-candidate-toggle">
            <span>
              <strong>Candidate review points</strong>
              <small>Source-coded Damaged / Destroyed records only</small>
            </span>
            <input
              type="checkbox"
              checked={showCandidateReviewPoints}
              disabled={!candidateReviewPoints}
              aria-label="Show candidate review points"
              onChange={event => setShowCandidateReviewPoints(event.target.checked)}
            />
          </label>
          {candidatePointsError && <p className="map-panel-error" role="alert">{candidatePointsError}</p>}
          <p className="map-source-caveat">
            These are candidate locations, not field-verified damage. Source
            labels are associated with original geometry type and may be biased.
          </p>
          <div className="fs-flood-section-label">Exposure</div>
          <ExposurePanel map={map} model={showFloodModel} suppressPopup/>
          <div className="fs-flood-section-label">Context</div>
          <div className="fs-archive-title"><span>Uploaded layers <strong>{layers.length}</strong></span>
            <Link to="/data" aria-label="Manage datasets" title="Data Library"><Database size={17}/></Link>
          </div>
          {layers.length === 0 && <div className="fs-archive-empty"><Layers3 size={23}/>
            <span>No uploaded layers</span><Link to="/data">Open Data Library</Link></div>}
          {layers.map(layer => <div className="fs-layer-item" key={layer.id}>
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
        {panelSection === 'tools' && <div className="map-tools-guide">
          <h2>Map tools</h2>
          <p>Use the map toolbar to zoom, reset north, switch basemaps, measure distance or area, and toggle 3D terrain.</p>
          <button type="button" className="button secondary"
            onClick={() => { setBasemapOpen(true); setPanelOpen(false); }}>
            <Layers3 size={15}/> Choose a basemap
          </button>
          <button type="button" className="button secondary"
            onClick={() => setMeasureRequest(request => request + 1)}>
            Measure distance
          </button>
          <p>Measurements are drawn on the map in metres and square metres. They are visual measurements, not hydrological outputs.</p>
        </div>}
      </div>
      </div>
      </div>
    </aside> {!panelOpen && <button type="button" className="fs-reopen" aria-label="Show layers"
      onClick={() => setPanelOpen(true)}><ChevronRight size={19}/><Layers3 size={18}/></button>}

    {basemapOpen && <div role="region" className="fs-map-popover fs-map-popover--rail fs-basemap-popover" aria-label="Base layers">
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
