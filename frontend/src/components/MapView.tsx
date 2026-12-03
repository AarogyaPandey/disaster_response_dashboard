import { useEffect, useRef, useState, type CSSProperties } from 'react';
import maplibregl, { type GeoJSONSource, type Map as MapInstance } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Check, CloudSun, Compass, Crosshair, Layers3, Minus, Mountain, Navigation2, Plus, Ruler, RotateCcw, X } from 'lucide-react';
import { buildNepalWeatherFeatures, weatherLegend, type NepalWeather, type WeatherTab, type WeatherVariable, type WeatherView } from '../lib/nepal-weather';
import { useWorkspace, type SavedLayer } from '../context/WorkspaceContext';
import type { AdminRegion } from '../lib/admin';
import { formatMeasure, lineLengthMeters, niceScale, polygonAreaSqMeters,
  segmentLengthMeters, type LngLatPair } from '../lib/geometry';

export type Basemap = 'osm' | 'topographic' | 'positron' | 'liberty' | 'bright';
export type WeatherOverlay = {
  data: NepalWeather;
  mode: WeatherTab;
  variable: WeatherVariable;
  view: WeatherView;
  index: number;
  pointIds?: string[] | null;
};

const OSM_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: { osm: { type: 'raster', tileSize: 256, maxzoom: 19,
    tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>' } },
  layers: [{ id: 'osm-raster', type: 'raster', source: 'osm' }]
};
const TOPO_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: { topo: { type: 'raster', tileSize: 256, maxzoom: 16,
    tiles: ['https://tile.openmaps.fr/opentopomap/{z}/{x}/{y}.png'],
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, SRTM · © <a href="https://opentopomap.org/">OpenTopoMap</a> (CC BY-SA)' } },
  layers: [{ id: 'topo-raster', type: 'raster', source: 'topo' }]
};
const BASEMAPS: Record<Basemap, string | maplibregl.StyleSpecification> = {
  osm: OSM_STYLE, topographic: TOPO_STYLE,
  positron: 'https://tiles.openfreemap.org/styles/positron',
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
  bright: 'https://tiles.openfreemap.org/styles/bright'
};
const NIGHT_STYLE = 'https://tiles.openfreemap.org/styles/fiord';
const NEPAL: [[number, number], [number, number]] = [[79.95, 26.25], [88.46, 30.65]];
const SUFFIXES = ['fill', 'outline', 'lines', 'points'];
const sourceId = (id: string) => `fs-layer-${id}`;
const layerId = (id: string, suffix: string) => `${sourceId(id)}-${suffix}`;

function addLayer(map: MapInstance, layer: SavedLayer, dark: boolean) {
  const source = sourceId(layer.id);
  const existing = map.getSource(source) as GeoJSONSource | undefined;
  if (existing) existing.setData(layer.geojson);
  else map.addSource(source, { type: 'geojson', data: layer.geojson });
  const color = dark ? '#f0b777' : '#426ac0';
  if (!map.getLayer(layerId(layer.id, 'fill'))) map.addLayer({
    id: layerId(layer.id, 'fill'), type: 'fill', source,
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'fill-color': color, 'fill-opacity': dark ? .29 : .24 }
  });
  if (!map.getLayer(layerId(layer.id, 'outline'))) map.addLayer({
    id: layerId(layer.id, 'outline'), type: 'line', source,
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'line-color': color, 'line-width': 2.6 }
  });
  if (!map.getLayer(layerId(layer.id, 'lines'))) map.addLayer({
    id: layerId(layer.id, 'lines'), type: 'line', source,
    filter: ['==', ['geometry-type'], 'LineString'],
    paint: { 'line-color': color, 'line-width': 3 }
  });
  if (!map.getLayer(layerId(layer.id, 'points'))) map.addLayer({
    id: layerId(layer.id, 'points'), type: 'circle', source,
    filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': 6, 'circle-color': color,
      'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5 }
  });
}
function removeLayer(map: MapInstance, id: string) {
  for (const suffix of SUFFIXES) {
    const key = layerId(id, suffix);
    if (map.getLayer(key)) map.removeLayer(key);
  }
  if (map.getSource(sourceId(id))) map.removeSource(sourceId(id));
}

type MeasureMode = 'distance' | 'area';
type MeasureSnapshot = {
  mode: MeasureMode | null; points: LngLatPair[];
  hover: LngLatPair | null; drawing: boolean;
};
function makeMeasurementFeatures(snapshot: MeasureSnapshot): GeoJSON.FeatureCollection {
  const { points, mode, drawing, hover } = snapshot;
  const current = drawing && points.length && hover ? [...points, hover] : points;
  const features: GeoJSON.Feature[] = [];
  if (mode === 'area' && current.length >= 3) {
    features.push({ type: 'Feature', properties: {},
      geometry: { type: 'Polygon', coordinates: [[...current, current[0]]] } });
  }
  if (current.length >= 2) {
    features.push({ type: 'Feature', properties: {},
      geometry: { type: 'LineString', coordinates: mode === 'area' && current.length >= 3 ?
        [...current, current[0]] : current } });
  }
  for (const p of points) {
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } });
  }
  return { type: 'FeatureCollection', features };
}
type Props = {
  height?: number;
  fullBleed?: boolean;
  basemap?: Basemap;
  layers?: SavedLayer[];
  weatherOverlay?: WeatherOverlay | null;
  adminRegion?: AdminRegion | null;
  onOpenBasemaps?: () => void;
  onOpenWeather?: () => void;
  onMeasureStart?: () => void;
};

export default function MapView({
  height = 440, fullBleed = false, basemap = 'osm', layers = [], weatherOverlay = null,
  adminRegion = null,
  onOpenBasemaps, onOpenWeather, onMeasureStart
}: Props) {
  const { theme } = useWorkspace();
  const mount = useRef<HTMLDivElement>(null);
  const map = useRef<MapInstance | null>(null);
  const weatherRef = useRef<WeatherOverlay | null>(weatherOverlay);
  const regionRef = useRef<AdminRegion | null>(adminRegion);
  const readyRef = useRef(false);
  const regionSync = useRef<() => void>(() => {});
  const lastRegionKey = useRef<string | null>(null);
  const weatherSync = useRef<() => void>(() => {});
  const activeLayers = useRef(layers);
  const darkRef = useRef(theme === 'dark');
  const styleKey = useRef('light:osm');
  const syncedIds = useRef<string[]>([]);
  const syncRef = useRef<() => void>(() => {});
  const measureRef = useRef<MeasureSnapshot>({ mode: null, points: [], hover: null, drawing: false });
  const drawnRef = useRef<() => void>(() => {});
  const lastShown = useRef<string[]>([]);
  const initialFitDone = useRef(false);
  const pendingLayerBounds = useRef<maplibregl.LngLatBounds | null>(null);
  const [tilted, setTilted] = useState(false);
  const [bearing, setBearing] = useState(0);
  const [mapWarning, setMapWarning] = useState('');
  const [measureMode, setMeasureMode] = useState<MeasureMode | null>(null);
  const [points, setPoints] = useState<LngLatPair[]>([]);
  const [hover, setHover] = useState<LngLatPair | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [status, setStatus] = useState({ latitude: 28.06, longitude: 85.33, zoom: 9, mpp: 100 });
  const lastMouse = useRef(0);

  measureRef.current = { mode: measureMode, points, hover, drawing };
  activeLayers.current = layers;
  weatherRef.current = weatherOverlay;
  regionRef.current = adminRegion;
  darkRef.current = theme === 'dark';

  const sync = () => {
    const instance = map.current;
    if (!instance || !readyRef.current) return;
    const selected = activeLayers.current.filter(item => item.visible);
    const nextIds = selected.map(item => item.id);
    for (const id of syncedIds.current) if (!nextIds.includes(id)) removeLayer(instance, id);
    for (const layer of selected) addLayer(instance, layer, darkRef.current);
    syncedIds.current = nextIds;
  };
  syncRef.current = sync;

  const syncWeather = () => {
    const instance = map.current;
    if (!instance || !readyRef.current) return;
    const overlay = weatherRef.current;
    const ids = ['fs-npl-point-circles', 'fs-npl-point-labels', 'fs-npl-grid-fill'];
    if (!overlay) {
      ids.forEach(id => { if (instance.getLayer(id)) instance.removeLayer(id); });
      ['fs-npl-point-source', 'fs-npl-grid-source'].forEach(id => {
        if (instance.getSource(id)) instance.removeSource(id);
      });
      return;
    }
    const features = buildNepalWeatherFeatures(overlay.data, overlay.mode, overlay.variable, overlay.index);
    if (overlay.pointIds != null) {
      const allowed = new Set(overlay.pointIds);
      features.points.features = features.points.features.filter(feature =>
        allowed.has(String(feature.properties?.id ?? '')));
    }
    const ps = instance.getSource('fs-npl-point-source') as GeoJSONSource | undefined;
    const gs = instance.getSource('fs-npl-grid-source') as GeoJSONSource | undefined;
    if (ps) ps.setData(features.points);
    else instance.addSource('fs-npl-point-source', { type: 'geojson', data: features.points });
    if (gs) gs.setData(features.grid);
    else instance.addSource('fs-npl-grid-source', { type: 'geojson', data: features.grid });
    if (!instance.getLayer('fs-npl-grid-fill')) {
      instance.addLayer({
        id: 'fs-npl-grid-fill', type: 'fill', source: 'fs-npl-grid-source',
        paint: {
          'fill-color': ['get', 'color'],
          'fill-opacity': 0.73,
          'fill-antialias': true
        }
      });
    }
    if (!instance.getLayer('fs-npl-point-circles')) {
      instance.addLayer({
        id: 'fs-npl-point-circles', type: 'circle', source: 'fs-npl-point-source',
        paint: {
          'circle-color': ['get','color'], 'circle-radius': [
            'interpolate', ['linear'], ['zoom'], 5, 4, 8, 8, 12, 11
          ],
          'circle-stroke-color': '#fdfefe', 'circle-stroke-width': 1.5,
          'circle-opacity': 0.95
        }
      });
    }
    if (!instance.getLayer('fs-npl-point-labels')) {
      instance.addLayer({
        id: 'fs-npl-point-labels', type: 'symbol', source: 'fs-npl-point-source',
        minzoom: 6.5,
        layout: {
          'text-field': ['get','label'],
          'text-size': 11,
          'text-font': ['Noto Sans Regular'],
          'text-anchor': 'left',
          'text-offset': [0.85, 0],
          'text-allow-overlap': false
        },
        paint: {
          'text-color': darkRef.current ? '#f5f8ff' : '#1f3d56',
          'text-halo-color': darkRef.current ? '#24354b' : '#ffffff',
          'text-halo-width': 1.5
        }
      });
    }
    const isGrid = overlay.view === 'grid';
    instance.setLayoutProperty('fs-npl-grid-fill', 'visibility', isGrid ? 'visible' : 'none');
    instance.setLayoutProperty('fs-npl-point-circles', 'visibility', isGrid ? 'none' : 'visible');
    instance.setLayoutProperty('fs-npl-point-labels', 'visibility', isGrid ? 'none' : 'visible');
  };
  weatherSync.current = syncWeather;

  const syncRegion = () => {
    const instance = map.current;
    if (!instance || !readyRef.current) return;
    const active = regionRef.current;
    const sourceKey = 'fs-selected-admin';
    if (!active) {
      ['fs-admin-selected-outline', 'fs-admin-selected-fill'].forEach(id => {
        if (instance.getLayer(id)) instance.removeLayer(id);
      });
      if (instance.getSource(sourceKey)) instance.removeSource(sourceKey);
      return;
    }
    const existing = instance.getSource(sourceKey) as GeoJSONSource | undefined;
    if (existing) existing.setData(active.boundary);
    else instance.addSource(sourceKey, { type: 'geojson', data: active.boundary });
    const color = darkRef.current ? '#ffc57e' : '#325cb4';
    if (!instance.getLayer('fs-admin-selected-fill')) instance.addLayer({
      id: 'fs-admin-selected-fill', source: sourceKey, type: 'fill',
      paint: { 'fill-color': color, 'fill-opacity': 0.11 }
    });
    if (!instance.getLayer('fs-admin-selected-outline')) instance.addLayer({
      id: 'fs-admin-selected-outline', source: sourceKey, type: 'line',
      paint: { 'line-color': color, 'line-width': 3.5, 'line-opacity': 0.92 }
    });
  };
  regionSync.current = syncRegion;

  const draw = () => {
    const instance = map.current;
    if (!instance || !readyRef.current) return;
    const data = makeMeasurementFeatures(measureRef.current);
    const source = instance.getSource('fs-measure') as GeoJSONSource | undefined;
    if (source) { source.setData(data); return; }
    instance.addSource('fs-measure', { type: 'geojson', data });
    instance.addLayer({ id: 'fs-measure-area', type: 'fill', source: 'fs-measure',
      filter: ['==', ['geometry-type'], 'Polygon'], paint: {
        'fill-color': '#ea9560', 'fill-opacity': .22 } });
    instance.addLayer({ id: 'fs-measure-line', type: 'line', source: 'fs-measure',
      filter: ['==', ['geometry-type'], 'LineString'], paint: {
        'line-color': '#ee9354', 'line-width': 3, 'line-dasharray': [2, 1] } });
    instance.addLayer({ id: 'fs-measure-points', type: 'circle', source: 'fs-measure',
      filter: ['==', ['geometry-type'], 'Point'], paint: {
        'circle-radius': 5, 'circle-color': '#f7b275',
        'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5 } });
  };
  drawnRef.current = draw;

  useEffect(() => {
    if (!mount.current) return;
    const instance = new maplibregl.Map({
      container: mount.current, center: [84.30, 28.55], zoom: 6.5,
      pitch: 0, maxPitch: 60, renderWorldCopies: false,
      attributionControl: false, style: theme === 'dark' ? NIGHT_STYLE : BASEMAPS[basemap]
    });
    map.current = instance;
    styleKey.current = theme === 'dark' ? 'dark:fiord' : `light:${basemap}`;
    instance.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    function updatePosition() {
      const center = instance.getCenter();
      const canvas = instance.getCanvas();
      const centerX = canvas.clientWidth / 2;
      const centerY = canvas.clientHeight / 2;
      const one = instance.unproject([centerX - 50, centerY]);
      const two = instance.unproject([centerX + 50, centerY]);
      const mpp = segmentLengthMeters([one.lng, one.lat], [two.lng, two.lat]) / 100;
      setStatus(previous => ({ ...previous, zoom: instance.getZoom(), mpp,
        latitude: center.lat, longitude: center.lng }));
    }
    instance.on('load', updatePosition);
    instance.on('moveend', updatePosition);
    instance.on('rotate', () => setBearing(instance.getBearing()));
    instance.on('mousemove', event => {
      const now = performance.now();
      if (now - lastMouse.current < 85) return;
      lastMouse.current = now;
      setStatus(previous => ({ ...previous,
        latitude: event.lngLat.lat, longitude: event.lngLat.lng }));
      if (measureRef.current.mode && measureRef.current.drawing) {
        setHover([event.lngLat.lng, event.lngLat.lat]);
      }
    });
    instance.on('mouseout', updatePosition);
    instance.on('style.load', () => {
      readyRef.current = true;
      syncedIds.current = [];
      weatherSync.current();
      syncRef.current();
      regionSync.current();
      drawnRef.current();
      if (!initialFitDone.current) {
        initialFitDone.current = true;
        const width = instance.getCanvas().clientWidth;
        const region = regionRef.current;
        if (region) {
          const [xmin, ymin, xmax, ymax] = region.bbox;
          instance.fitBounds([[xmin, ymin], [xmax, ymax]], {
            padding: { top: 110, bottom: 100,
              left: Math.min(340, Math.round(width * .22)), right: 90 },
            maxZoom: 13.8, duration: 0
          });
        } else if (pendingLayerBounds.current && !pendingLayerBounds.current.isEmpty()) {
          instance.fitBounds(pendingLayerBounds.current, {
            padding: 85, maxZoom: 14, duration: 0
          });
        } else {
          instance.fitBounds(NEPAL, {
            padding: { top: 65, bottom: 85,
              left: Math.min(345, Math.round(width * .22)),
              right: Math.min(85, Math.round(width * .09)) },
            duration: 0
          });
        }
        pendingLayerBounds.current = null;
      }
    });
    instance.on('idle', () => {
      if (!readyRef.current) return;
      if (activeLayers.current.some(layer => layer.visible && !instance.getLayer(layerId(layer.id, 'outline')))) {
        syncRef.current();
      }
    });
    instance.on('error', event => {
      const msg = String(event.error?.message ?? '');
      if (/404|403|401|fetch|network/i.test(msg)) {
        setMapWarning('Map provider unavailable. Try another basemap.');
      }
    });
    instance.on('click', event => {
      if (measureRef.current.mode) {
        if (measureRef.current.drawing) {
          setPoints(previous => [...previous, [event.lngLat.lng, event.lngLat.lat]]);
        }
        return;
      }
      const weatherPick = weatherRef.current;
      if (weatherPick && weatherPick.view === 'point' && instance.getLayer('fs-npl-point-circles')) {
        const weatherFeature = instance.queryRenderedFeatures(event.point, { layers: ['fs-npl-point-circles'] })[0];
        if (weatherFeature) {
          const props = weatherFeature.properties || {};
          const root = document.createElement('div');
          root.className = 'fs-popup-content';
          const title = document.createElement('strong');
          title.textContent = 'Open-Meteo sample';
          const detail = document.createElement('span');
          detail.textContent = String(props.label ?? '—') + ' · ' + String(props.time ?? '');
          root.append(title, detail);
          new maplibregl.Popup({ maxWidth: '260px', closeOnClick: true })
            .setLngLat(event.lngLat).setDOMContent(root).addTo(instance);
          return;
        }
      }
      const selectable = activeLayers.current.filter(layer => layer.visible).flatMap(layer =>
        ['points', 'lines', 'fill'].map(suffix => layerId(layer.id, suffix)))
        .filter(id => !!instance.getLayer(id));
      if (!selectable.length) return;
      const feature = instance.queryRenderedFeatures(event.point, { layers: selectable })[0];
      if (!feature) return;
      const root = document.createElement('div');
      root.className = 'fs-popup-content';
      const heading = document.createElement('strong');
      heading.textContent = 'Feature details';
      const detail = document.createElement('span');
      detail.textContent = String(feature.properties?.name ?? feature.properties?.id ??
        feature.id ?? 'Selected feature').slice(0, 180);
      root.append(heading, detail);
      new maplibregl.Popup({ closeOnClick: true, maxWidth: '260px' })
        .setLngLat(event.lngLat).setDOMContent(root).addTo(instance);
    });
    const resize = new ResizeObserver(() => {
      instance.resize();
      updatePosition();
    });
    resize.observe(mount.current);
    return () => {
      resize.disconnect();
      map.current = null;
      instance.remove();
    };
  }, []);

  useEffect(() => {
    syncRef.current();
    const instance = map.current;
    if (!instance) return;
    const visible = layers.filter(item => item.visible);
    const newItems = visible.filter(item => !lastShown.current.includes(item.id));
    lastShown.current = visible.map(item => item.id);
    if (!newItems.length) return;
    const bounds = new maplibregl.LngLatBounds();
    const scan = (coordinates: unknown): void => {
      if (!Array.isArray(coordinates)) return;
      if (typeof coordinates[0] === 'number' && typeof coordinates[1] === 'number') {
        const [lng, lat] = coordinates;
        if (Number.isFinite(lng) && Number.isFinite(lat) &&
          lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90) bounds.extend([lng, lat]);
      } else coordinates.forEach(scan);
    };
    for (const layer of newItems) for (const feature of layer.geojson.features) {
      if (feature.geometry && 'coordinates' in feature.geometry) scan(feature.geometry.coordinates);
    }
    if (!bounds.isEmpty()) {
      if (!initialFitDone.current) pendingLayerBounds.current = bounds;
      else instance.fitBounds(bounds, { padding: 85, maxZoom: 14, duration: 450 });
    }
  }, [layers]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const key = theme === 'dark' ? 'dark:fiord' : `light:${basemap}`;
    if (key === styleKey.current) return;
    styleKey.current = key;
    readyRef.current = false;
    setMapWarning('');
    instance.setStyle(theme === 'dark' ? NIGHT_STYLE : BASEMAPS[basemap]);
  }, [theme, basemap]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    drawnRef.current();
    instance.getCanvas().style.cursor = measureMode && drawing ? 'crosshair' : '';
    if (measureMode && drawing) instance.doubleClickZoom.disable();
    else instance.doubleClickZoom.enable();
  }, [measureMode, points, hover, drawing]);

  useEffect(() => {
    weatherSync.current();
  }, [weatherOverlay]);


  useEffect(() => {
    regionSync.current();
    const instance = map.current;
    if (!instance) return;
    const key = adminRegion ? `${adminRegion.level}:${adminRegion.id}` : null;
    if (lastRegionKey.current === key) return;
    const hadRegion = lastRegionKey.current !== null;
    lastRegionKey.current = key;
    const bbox = adminRegion?.bbox;
    if (bbox && bbox.every(Number.isFinite)) {
      instance.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], {
        padding: { top: 110, bottom: 100,
          left: Math.min(340, Math.round(instance.getCanvas().clientWidth * .22)), right: 90 },
        maxZoom: 13.8, duration: 550
      });
    } else if (hadRegion) {
      instance.fitBounds(NEPAL, { padding: 85, duration: 520 });
    }
  }, [adminRegion]);

  const start = (mode: MeasureMode) => {
    setMeasureMode(mode); setPoints([]); setHover(null); setDrawing(true);
  };
  const closeMeasure = () => {
    setMeasureMode(null); setPoints([]); setHover(null); setDrawing(false);
  };
  const enough = measureMode === 'distance' ? points.length >= 2 : points.length >= 3;
  const visualPoints = drawing && hover && points.length ? [...points, hover] : points;
  const measureValue = measureMode === 'area'
    ? polygonAreaSqMeters(visualPoints) : lineLengthMeters(visualPoints);
  const scale = niceScale(status.mpp);

  return <div className={`map-shell fs-map-canvas-shell ${fullBleed ? 'map-shell--full' : ''}`}
    style={fullBleed ? undefined : { height } as CSSProperties}>
    <div ref={mount} className="map-canvas" aria-label="Interactive Bhotekoshi area map"/>
    <div className="fs-map-toolbar" role="group" aria-label="Map tools">
      {onOpenBasemaps && <button type="button" aria-label="Select basemap" title="Base layers"
        onClick={() => { closeMeasure(); onOpenBasemaps(); }}><Layers3 size={20}/></button>}
      {onOpenWeather && <button type="button" aria-label="Current weather" title="Monitor weather"
        onClick={() => { closeMeasure(); onOpenWeather(); }}><CloudSun size={19}/></button>}
      <button type="button" title="Measure" aria-label="Measure distance or area"
        aria-pressed={measureMode !== null}
        onClick={() => { if (measureMode) closeMeasure(); else { onMeasureStart?.(); start('distance'); } }}><Ruler size={19}/></button>
      <span className="fs-tool-divider"/>
      <button type="button" title="Zoom to study extent" aria-label="Zoom to study extent"
        onClick={() => {
          const instance = map.current;
          if (!instance) return;
          const width = instance.getCanvas().clientWidth;
          instance.fitBounds(NEPAL, { padding: {
            top: 65, bottom: 85, left: Math.min(345, Math.round(width * 0.22)),
            right: Math.min(85, Math.round(width * 0.09))
          }, duration: 500 });
        }}><Crosshair size={19}/></button>
      <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => map.current?.zoomIn()}><Plus size={19}/></button>
      <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => map.current?.zoomOut()}><Minus size={19}/></button>
      <span className="fs-tool-divider"/>
      <button type="button" title="North" aria-label="Reset north" onClick={() => map.current?.resetNorth()}><Compass size={19}/></button>
      <button type="button" title="Perspective" aria-label="Toggle perspective tilt" aria-pressed={tilted}
        onClick={() => {
          const next = !tilted;
          setTilted(next);
          map.current?.easeTo({ pitch: next ? 45 : 0, bearing: next ? -10 : 0, duration: 400 });
        }}><Mountain size={19}/></button>
    </div>
    {measureMode && <div className="fs-measure-panel" role="region" aria-label="Map measurement">
      <div className="fs-measure-title"><strong>Measure</strong>
        <button type="button" aria-label="Close measurement" onClick={closeMeasure}><X size={17}/></button>
      </div>
      <div className="fs-measure-modes">
        <button type="button" className={measureMode === 'distance' ? 'selected' : ''}
          aria-pressed={measureMode === 'distance'} onClick={() => start('distance')}>Distance</button>
        <button type="button" className={measureMode === 'area' ? 'selected' : ''}
          aria-pressed={measureMode === 'area'} onClick={() => start('area')}>Area</button>
      </div>
      <div className="fs-measure-result"><small>{measureMode === 'distance' ? 'Total length' : 'Surface area'}</small>
        <strong>{formatMeasure(measureValue, measureMode)}</strong></div>
      <div className="fs-measure-note">{drawing ? 'Click on the map to add points.' : 'Measurement complete.'}</div>
      <div className="fs-measure-actions">
        <button type="button" onClick={() => { setPoints(prev => prev.slice(0, -1)); setDrawing(true); }}>
          <RotateCcw size={14}/> Undo</button>
        <button type="button" onClick={() => start(measureMode)}>Clear</button>
        <button type="button" className="fs-measure-done" disabled={!enough || !drawing}
          onClick={() => { setDrawing(false); setHover(null); }}><Check size={14}/> Done</button>
      </div>
    </div>}
    <div className="fs-map-status" role="status">
      <span>Zoom extent <strong>{status.zoom.toFixed(1)}</strong></span>
      <i/>
      <span>Lat <strong>{status.latitude.toFixed(5)}°</strong></span>
      <i/>
      <span>Lon <strong>{status.longitude.toFixed(5)}°</strong></span>
      <i/>
      <span className="fs-status-scale"><span className="fs-scale-bar" style={{ width: scale.width + 'px' }}/><strong>{scale.label}</strong></span>
    </div>
    <button type="button" className="fs-north-indicator"
      onClick={() => map.current?.easeTo({ bearing: 0, duration: 350 })}
      title="North arrow — reset map bearing" aria-label="North arrow, reset bearing">
      <Navigation2 size={21} strokeWidth={2} style={{ transform: `rotate(${-bearing}deg)` }}/>
      <span>N</span>
    </button>
    {weatherOverlay && <div className="fs-national-weather-legend" aria-label="Weather map legend">
      <div className="fs-weather-legend-heading">
        <strong>{weatherOverlay.variable === 'temperature' ? 'Temperature' : 'Precipitation'}</strong>
        <span>{weatherOverlay.variable === 'temperature' ? '°F' : 'mm'}</span>
      </div>
      <div className="fs-weather-legend-colors">
        {weatherLegend(weatherOverlay.variable).map((entry, index) =>
          <div className="fs-weather-legend-entry" key={index}>
            <i style={{ background: entry.color }}/>
            <span>{entry.label}</span>
          </div>)}
      </div>
      <small>{weatherOverlay.view === 'grid' ? 'Interpolated display grid' : 'Sampled forecast points'} · Open-Meteo</small>
    </div>}
    {mapWarning && <span className="fs-map-tile-warning" role="status">{mapWarning}</span>}
  </div>;
}
