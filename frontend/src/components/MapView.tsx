import { useEffect, useRef, useState, type CSSProperties } from 'react';
import maplibregl, {
  type GeoJSONSource,
  type Map as MapInstance,
  type VisibilitySpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Navigation2 } from 'lucide-react';
import MapTools from './map/MapTools';
import useCandidateReviewLayer from './map/useCandidateReviewLayer';
import { weatherLegend, type WeatherVariable, type WeatherView } from '../lib/nepal-weather';
import { useWorkspace, type SavedLayer } from '../context/WorkspaceContext';
import type { AdminRegion } from '../lib/admin';
import type { FloodDisplay } from '../lib/flood';
import { lineLengthMeters, niceScale, polygonAreaSqMeters,
  segmentLengthMeters, type LngLatPair } from '../lib/geometry';

export type Basemap = 'osm' | 'topographic' | 'positron' | 'liberty' | 'bright' | 'satellite';
export type WeatherOverlay = {
  points: GeoJSON.FeatureCollection;
  grid: GeoJSON.FeatureCollection;
  view: WeatherView;
  variable: WeatherVariable;
};
export type NationalBoundaries = {
  provinces: GeoJSON.FeatureCollection;
  national: GeoJSON.FeatureCollection;
};
export type CandidateReviewPointProperties = {
  id?: string;
  status: "Damaged" | "Destroyed";
  source_geo?: string;
  suscepti_1?: string;
  [key: string]: unknown;
};
export type MapIdentifySelection = {
  layer: string;
  coordinates: [number, number];
  properties: Record<string, unknown>;
  error?: string;
};
type RasterConfig = { url: string; attribution: string; maxzoom: number };
const OSM_CREDIT = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
const ESRI_CREDIT = 'Tiles © <a href="https://www.esri.com/">Esri</a> and its data providers';
const RASTERS: Record<Basemap, RasterConfig> = {
  osm: { url:'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution:OSM_CREDIT, maxzoom:19 },
  topographic: { url:'https://tile.openmaps.fr/opentopomap/{z}/{x}/{y}.png',
    attribution:OSM_CREDIT + ' · © OpenTopoMap (CC BY-SA)', maxzoom:16 },
  positron: { url:'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution:ESRI_CREDIT, maxzoom:19 },
  liberty: { url:'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution:ESRI_CREDIT, maxzoom:19 },
  bright: { url:'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution:ESRI_CREDIT, maxzoom:19 },
  satellite: { url:'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution:'Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community', maxzoom:19 },
};
const NIGHT_STYLE = 'https://tiles.openfreemap.org/styles/fiord';
const TERRAIN_DEM_SOURCE = 'fs-terrain-dem-source';
const BASE_SOURCE = (id: string) => `fs-base-source-${id}`;
const BASE_LAYER = (id: string) => `fs-base-layer-${id}`;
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
  onReady?: (map: MapInstance) => void;
  height?: number;
  fullBleed?: boolean;
  basemap?: Basemap;
  layers?: SavedLayer[];
  weatherOverlay?: WeatherOverlay | null;
  nationalBoundaries?: NationalBoundaries | null;
  adminRegion?: AdminRegion | null;
  floodDisplay?: FloodDisplay | null;
  candidateReviewPoints?: GeoJSON.FeatureCollection<
    GeoJSON.Point,
    CandidateReviewPointProperties
  > | null;
  showCandidateReviewPoints?: boolean;
  onIdentify?: (selection: MapIdentifySelection) => void;
  onOpenBasemaps?: () => void;
  onOpenWeather?: () => void;
  onMeasureStart?: () => void;
  measureRequest?: number;
};

export default function MapView({
  onReady, height = 440, fullBleed = false, basemap = 'osm', layers = [], weatherOverlay = null,
  adminRegion = null, nationalBoundaries = null, floodDisplay = null,
  candidateReviewPoints = null, showCandidateReviewPoints = false, onIdentify,
  onOpenBasemaps, onOpenWeather, onMeasureStart, measureRequest = 0
}: Props) {
  const { theme } = useWorkspace();
  const mount = useRef<HTMLDivElement>(null);
  const map = useRef<MapInstance | null>(null);
  const weatherRef = useRef<WeatherOverlay | null>(weatherOverlay);
  const floodRef = useRef<FloodDisplay | null>(floodDisplay);
  const identifyRef = useRef(onIdentify);
  const predictorRef = useRef<string | null>(null);
  const floodSync = useRef<() => void>(() => {});
  const wasFloodActive = useRef(false);
  const lastFloodBounds = useRef<string | null>(null);
  const regionRef = useRef<AdminRegion | null>(adminRegion);
  const nationalRef = useRef<NationalBoundaries | null>(nationalBoundaries);
  const baseRef = useRef({ theme, basemap });
  const baseSyncRef = useRef<() => void>(() => {});
  const terrainEnabledRef = useRef(false);
  const terrainSyncRef = useRef<() => void>(() => {});
  const nationalSyncRef = useRef<() => void>(() => {});
  const nativeStyleLayers = useRef<Array<{
    id: string;
    originalVisibility: VisibilitySpecification;
  }>>([]);
  const readyRef = useRef(false);
  const regionSync = useRef<() => void>(() => {});
  const lastRegionKey = useRef<string | null>(null);
  const weatherSync = useRef<() => void>(() => {});
  const activeLayers = useRef(layers);
  const darkRef = useRef(theme === 'dark');
  const syncedIds = useRef<string[]>([]);
  const syncRef = useRef<() => void>(() => {});
  const measureRef = useRef<MeasureSnapshot>({ mode: null, points: [], hover: null, drawing: false });
  const drawnRef = useRef<() => void>(() => {});
  const lastShown = useRef<string[]>([]);
  const initialFitDone = useRef(false);
  const pendingLayerBounds = useRef<maplibregl.LngLatBounds | null>(null);
  const [terrain3d, setTerrain3d] = useState(false);
  const [bearing, setBearing] = useState(0);
  const [mapWarning, setMapWarning] = useState('');
  const [measureMode, setMeasureMode] = useState<MeasureMode | null>(null);
  const [points, setPoints] = useState<LngLatPair[]>([]);
  const [hover, setHover] = useState<LngLatPair | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [status, setStatus] = useState({ latitude: 28.06, longitude: 85.33, zoom: 9, mpp: 100 });
  const [mapInstance, setMapInstance] = useState<MapInstance>();
  const lastMouse = useRef(0);
  const lastMeasureRequest = useRef(0);

  measureRef.current = { mode: measureMode, points, hover, drawing };
  activeLayers.current = layers;
  weatherRef.current = weatherOverlay;
  floodRef.current = floodDisplay;
  identifyRef.current = onIdentify;
  regionRef.current = adminRegion;
  nationalRef.current = nationalBoundaries;
  baseRef.current = { theme, basemap };
  darkRef.current = theme === 'dark';
  useCandidateReviewLayer(mapInstance, candidateReviewPoints, showCandidateReviewPoints);

  /** A fixed MapLibre style keeps weather, uploads and boundaries mounted. */
  const syncBase = () => {
    const instance = map.current;
    if (!instance || !readyRef.current) return;
    if (!nativeStyleLayers.current.length) {
      nativeStyleLayers.current = instance.getStyle().layers
        .filter(layer => !layer.id.startsWith('fs-'))
        .map(layer => ({ id: layer.id, originalVisibility: layer.layout?.visibility ?? 'visible' }));
    }
    for (const [id, config] of Object.entries(RASTERS)) {
      if (!instance.getSource(BASE_SOURCE(id))) {
        instance.addSource(BASE_SOURCE(id), { type:'raster', tileSize:256,
          tiles:[config.url], maxzoom: config.maxzoom, attribution:config.attribution });
      }
      if (!instance.getLayer(BASE_LAYER(id))) {
        instance.addLayer({ id:BASE_LAYER(id), type:'raster', source:BASE_SOURCE(id),
          layout:{visibility:'none'} });
      }
    }
    const current = baseRef.current;
    const night = current.theme === 'dark' && current.basemap !== 'satellite';
    for (const entry of nativeStyleLayers.current) {
      if (instance.getLayer(entry.id)) {
        instance.setLayoutProperty(entry.id,'visibility',night ? entry.originalVisibility : 'none');
      }
    }
    for (const id of Object.keys(RASTERS)) {
      instance.setLayoutProperty(BASE_LAYER(id),'visibility',
        !night && id === current.basemap ? 'visible' : 'none');
    }
  };
  baseSyncRef.current = syncBase;

  const syncTerrain = () => {
    const instance = map.current;
    if (!instance || !readyRef.current) return;
    if (!terrainEnabledRef.current) {
      instance.setTerrain(null);
      return;
    }
    if (!instance.getSource(TERRAIN_DEM_SOURCE)) {
      instance.addSource(TERRAIN_DEM_SOURCE, {
        type: 'raster-dem',
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 15,
        encoding: 'terrarium',
        attribution: 'Elevation data © AWS Terrain Tiles'
      });
    }
    instance.setTerrain({ source: TERRAIN_DEM_SOURCE, exaggeration: 1.2 });
  };
  terrainSyncRef.current = syncTerrain;

  const syncNational = () => {
    const instance = map.current;
    const data = nationalRef.current;
    if (!instance || !readyRef.current || !data) return;
    const provinces = instance.getSource('fs-provinces') as GeoJSONSource | undefined;
    const outline = instance.getSource('fs-nepal-outline') as GeoJSONSource | undefined;
    if (provinces) provinces.setData(data.provinces);
    else instance.addSource('fs-provinces',{type:'geojson',data:data.provinces});
    if (outline) outline.setData(data.national);
    else instance.addSource('fs-nepal-outline',{type:'geojson',data:data.national});
    if (!instance.getLayer('fs-province-lines')) {
      instance.addLayer({id:'fs-province-lines',type:'line',source:'fs-provinces',
        paint:{'line-color':'#667383','line-width':.9,'line-opacity':.55}});
    }
    if (!instance.getLayer('fs-national-line')) {
      instance.addLayer({id:'fs-national-line',type:'line',source:'fs-nepal-outline',
        paint:{'line-color':'#4a5d73','line-width':1.9,'line-opacity':.78}});
    }
  };
  nationalSyncRef.current = syncNational;

  const sync = () => {
    const instance = map.current;
    if (!instance || !readyRef.current) return;
    const selected = activeLayers.current.filter(item => item.visible);
    const nextIds = selected.map(item => item.id);
    for (const id of syncedIds.current) if (!nextIds.includes(id)) removeLayer(instance, id);
    for (const layer of selected) {
      addLayer(instance, layer, darkRef.current);
      const color = darkRef.current ? '#f0b777' : '#426ac0';
      const fill = layerId(layer.id,'fill');
      if (instance.getLayer(fill)) instance.setPaintProperty(fill,'fill-color',color);
      for (const suffix of ['outline','lines']) {
        const id = layerId(layer.id,suffix);
        if (instance.getLayer(id)) instance.setPaintProperty(id,'line-color',color);
      }
      const point = layerId(layer.id,'points');
      if (instance.getLayer(point)) instance.setPaintProperty(point,'circle-color',color);
    }
    syncedIds.current = nextIds;
  };
  syncRef.current = sync;

  const syncFlood = () => {
    const instance = map.current;
    if (!instance || !readyRef.current) return;
    const layer = floodRef.current;
    const predictorSource = 'fs-flood-predictor-source';
    const predictorRaster = 'fs-flood-predictor';
    const source = 'fs-flood-classes-source';
    const raster = 'fs-flood-classes';
    const extentSource = 'fs-historical-footprint-source';
    const extentFill = 'fs-historical-footprint-fill';
    const extentLine = 'fs-historical-footprint-line';
    const predictorId = layer?.predictor ?? null;
    const showModel = Boolean(layer?.active && layer.showModel);
    const footprintOpacity = layer?.footprintOpacity ?? (showModel ? .035 : .17);
    if (predictorRef.current !== predictorId) {
      if (instance.getLayer(predictorRaster)) instance.removeLayer(predictorRaster);
      if (instance.getSource(predictorSource)) instance.removeSource(predictorSource);
      predictorRef.current = predictorId;
    }
    if (predictorId && !instance.getSource(predictorSource)) {
      instance.addSource(predictorSource, {
        type: 'raster',
        tiles: [`/api/flood/predictors/${predictorId}/tiles/{z}/{x}/{y}.png`],
        tileSize: 256,
        maxzoom: 19,
        attribution: 'Bhotekoshi–Trishuli research · terrain predictors'
      });
    }
    if (predictorId && !instance.getLayer(predictorRaster)) {
      const before = instance.getLayer(raster) ? raster :
        instance.getLayer('fs-province-lines') ? 'fs-province-lines' : undefined;
      instance.addLayer({
        id: predictorRaster, type: 'raster', source: predictorSource,
        paint: {
          'raster-opacity': layer?.predictorOpacity ?? .78,
          'raster-resampling': 'nearest',
        }
      }, before);
    }
    if (instance.getLayer(predictorRaster)) {
      instance.setLayoutProperty(predictorRaster, 'visibility',
        layer?.active && predictorId ? 'visible' : 'none');
      instance.setPaintProperty(
        predictorRaster,
        'raster-opacity',
        layer?.predictorOpacity ?? .78,
      );
    }
    if (showModel) {
      if (!instance.getSource(source)) instance.addSource(source, {
        type: 'raster', tiles: ['/api/flood/tiles/{z}/{x}/{y}.png'],
        tileSize: 256, maxzoom: 19,
        attribution: '2026 Bhotekoshi–Trishuli research · XGBoost; not a flood forecast'
      });
      if (!instance.getLayer(raster)) {
        const before = instance.getLayer('fs-province-lines') ? 'fs-province-lines' : undefined;
        instance.addLayer({ id: raster, type: 'raster', source,
          paint: { 'raster-opacity': .96, 'raster-resampling': 'nearest' } }, before);
      }
    }
    if (instance.getLayer(raster)) {
      instance.setLayoutProperty(raster, 'visibility',
        showModel ? 'visible' : 'none');
      instance.setPaintProperty(
        raster,
        'raster-opacity',
        layer?.modelOpacity ?? .96,
      );
    }
    if (layer?.active && layer.footprint) {
      const existing = instance.getSource(extentSource) as GeoJSONSource | undefined;
      if (existing) existing.setData(layer.footprint);
      else instance.addSource(extentSource,{type:'geojson',data:layer.footprint});
      if (!instance.getLayer(extentFill)) instance.addLayer({
        id:extentFill,type:'fill',source:extentSource,
        paint:{'fill-color':'#167cbb','fill-opacity':footprintOpacity}
      });
      if (!instance.getLayer(extentLine)) instance.addLayer({
        id:extentLine,type:'line',source:extentSource,
        paint:{'line-color':'#116998','line-width':2.3,'line-opacity':.95}
      });
    }
    if (instance.getLayer(extentFill)) {
      instance.setPaintProperty(extentFill,'fill-opacity',footprintOpacity);
    }
    for (const id of [extentFill, extentLine]) {
      if (instance.getLayer(id)) instance.setLayoutProperty(id,'visibility',
        layer?.active && layer.showFootprint && !!layer.footprint ? 'visible' : 'none');
    }
  };
  floodSync.current = syncFlood;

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
    const features = { points: overlay.points, grid: overlay.grid };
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
          'fill-opacity': 0.89,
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
    instance.setPaintProperty('fs-npl-grid-fill','fill-opacity',darkRef.current ? .84 : .89);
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
      attributionControl: false, style: NIGHT_STYLE
    });
    map.current = instance;
    // Development-only browser diagnostics for real MapLibre regression tests.
    if ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
      (window as unknown as { __floodscopeMap?: MapInstance }).__floodscopeMap = instance;
    }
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
    // Keep local research layers usable if the optional night style is unavailable.
    const fallback = window.setTimeout(() => {
      if (!readyRef.current) {
        instance.setStyle({version:8,sources:{},layers:[{id:'fallback-background',type:'background',paint:{'background-color':'#253544'}}]});
        setMapWarning('Night style unavailable. Local study layers remain available.');
      }
    }, 5500);
    instance.on('style.load', () => {
      window.clearTimeout(fallback);
      onReady?.(instance);
      readyRef.current = true;
      setMapInstance(instance);
      syncedIds.current = [];
      baseSyncRef.current();
      terrainSyncRef.current();
      nationalSyncRef.current();
      weatherSync.current();
      syncRef.current();
      floodSync.current();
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
      const sourceId = Reflect.get(event, 'sourceId');
      const errorUrl = Reflect.get(event.error, 'url');
      if (sourceId === TERRAIN_DEM_SOURCE) {
        setMapWarning('3D elevation tiles unavailable. Check your connection; other map layers remain available.');
        return;
      }
      if (sourceId === 'fs-flood-predictor-source' ||
          (typeof errorUrl === 'string' && errorUrl.includes('/api/flood/predictors/')) ||
          msg.includes('/api/flood/predictors/')) {
        setMapWarning('Terrain predictor tiles unavailable. Check the Python API and raster files.');
        return;
      }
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
      if (instance.getLayer("fs-candidate-review-points")) {
        const point = instance.queryRenderedFeatures(event.point, {
          layers: ["fs-candidate-review-points"],
        })[0];
        if (point) {
          identifyRef.current?.({
            layer: "Candidate review location",
            coordinates: [event.lngLat.lng, event.lngLat.lat],
            properties: point.properties ?? {},
          });
          return;
        }
      }
      const interactive = ['ex-buildings','ex-blocks','ex-roads','ex-exposedRoads','ex-reaches'].filter(id=>instance.getLayer(id));
      const selectedAsset = interactive.length
        ? instance.queryRenderedFeatures(event.point, { layers: interactive })[0]
        : undefined;
      if (selectedAsset && identifyRef.current) {
        identifyRef.current({
          layer: selectedAsset.layer.id,
          coordinates: [event.lngLat.lng, event.lngLat.lat],
          properties: selectedAsset.properties ?? {},
        });
        return;
      }
      if(selectedAsset && !floodRef.current?.showModel) return;
      const study = floodRef.current;
      if (study?.active && study.showModel && instance.getLayer('fs-flood-classes')) {
        const {lng,lat} = event.lngLat;
        void fetch(`/api/flood/identify?lon=${lng.toFixed(7)}&lat=${lat.toFixed(7)}`)
          .then(async response => {
            if (!response.ok) throw new Error(`Flood identify failed (${response.status})`);
            return await response.json() as {
            within_model_domain: boolean; label?: string; probability_band?: string;
            };
          })
          .then(result => {
            if (!floodRef.current?.active) return;
            if (identifyRef.current) {
              identifyRef.current({
                layer: "Flood susceptibility",
                coordinates: [lng, lat],
                properties: result.within_model_domain
                  ? { label: result.label, probability_band: result.probability_band }
                  : { message: "No model estimate is available at this location." },
              });
              return;
            }
            if (!result.within_model_domain) return;
            const root=document.createElement('div');
            root.className='fs-popup-content';
            const title=document.createElement('strong');
            title.textContent='2026 flood susceptibility';
            const detail=document.createElement('span');
            detail.textContent=`${result.label ?? 'Unknown'} · modeled category`;
            const note=document.createElement('span');
            note.textContent=`Class range ${result.probability_band ?? '—'} · 30 m grid`;
            root.append(title,detail,note);
            new maplibregl.Popup({maxWidth:'265px',closeOnClick:true})
              .setLngLat([lng,lat]).setDOMContent(root).addTo(instance);
          }).catch((cause: unknown) => {
            if (identifyRef.current) identifyRef.current({
              layer: "Flood susceptibility",
              coordinates: [lng, lat],
              properties: {},
              error: cause instanceof Error ? cause.message : "Flood identify failed.",
            });
          });
        return;
      }
      const weatherPick = weatherRef.current;
      if (weatherPick && weatherPick.view === 'point' && instance.getLayer('fs-npl-point-circles')) {
        const weatherFeature = instance.queryRenderedFeatures(event.point, { layers: ['fs-npl-point-circles'] })[0];
        if (weatherFeature) {
          const props = weatherFeature.properties || {};
          if (identifyRef.current) {
            identifyRef.current({
              layer: props.estimate ? "Interpolated weather estimate" : "Open-Meteo sample",
              coordinates: [event.lngLat.lng, event.lngLat.lat],
              properties: props,
            });
            return;
          }
          const root = document.createElement('div');
          root.className = 'fs-popup-content';
          const title = document.createElement('strong');
          title.textContent = weatherFeature.properties?.estimate ? 'Interpolated estimate' : 'Open-Meteo sample';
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
      if (identifyRef.current) {
        identifyRef.current({
          layer: feature.layer.id,
          coordinates: [event.lngLat.lng, event.lngLat.lat],
          properties: feature.properties ?? {},
        });
        return;
      }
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
      window.clearTimeout(fallback);
      resize.disconnect();
      map.current = null;
      if ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
        delete (window as unknown as { __floodscopeMap?: MapInstance }).__floodscopeMap;
      }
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
    baseSyncRef.current();
    syncRef.current(); // update user-layer colors without removing its data
    weatherSync.current();
    floodSync.current();
  }, [theme, basemap]);

  useEffect(() => {
    nationalSyncRef.current();
  }, [nationalBoundaries]);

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
    floodSync.current();
    const instance = map.current;
    const active = !!floodDisplay?.active;
    const boundsKey = floodDisplay?.bounds?.join(',') ?? null;
    if (!instance || !readyRef.current) return;
    if (active && boundsKey && boundsKey !== lastFloodBounds.current &&
        floodDisplay?.bounds && !adminRegion && !instance.getLayer('ex-reaches')) {
      const [west,south,east,north] = floodDisplay.bounds;
      instance.fitBounds([[west,south],[east,north]], {
        padding: {left:Math.min(365,Math.round(instance.getCanvas().clientWidth*.24)),
          right:100,top:100,bottom:120},
        maxZoom:11.2,duration:600
      });
    } else if (!active && wasFloodActive.current && !adminRegion) {
      instance.fitBounds(NEPAL,{padding:80,duration:500});
    }
    wasFloodActive.current=active;
    lastFloodBounds.current=active ? boundsKey : null;
  }, [floodDisplay, adminRegion]);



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
  const toggleTerrain = () => {
    const next = !terrain3d;
    terrainEnabledRef.current = next;
    setTerrain3d(next);
    terrainSyncRef.current();
    map.current?.easeTo({
      pitch: next ? 53 : 0,
      bearing: next ? -12 : 0,
      duration: 500,
    });
  };
  useEffect(() => {
    if (!measureRequest || measureRequest === lastMeasureRequest.current) return;
    lastMeasureRequest.current = measureRequest;
    start('distance');
  }, [measureRequest]);
  const enough = measureMode === 'distance' ? points.length >= 2 : points.length >= 3;
  const visualPoints = drawing && hover && points.length ? [...points, hover] : points;
  const measureValue = measureMode === 'area'
    ? polygonAreaSqMeters(visualPoints) : lineLengthMeters(visualPoints);
  const scale = niceScale(status.mpp);

  return <div className={`map-shell fs-map-canvas-shell ${fullBleed ? 'map-shell--full' : ''}`}
    style={fullBleed ? undefined : { height } as CSSProperties}>
    <div ref={mount} className="map-canvas" aria-label="Interactive Nepal weather and geographic map"/>
    <MapTools
      map={mapInstance}
      onOpenBasemaps={onOpenBasemaps}
      onOpenWeather={onOpenWeather}
      onMeasureStart={onMeasureStart}
      measureMode={measureMode}
      points={points}
      drawing={drawing}
      enough={enough}
      measureValue={measureValue}
      terrain3d={terrain3d}
      onToggleTerrain={toggleTerrain}
      startMeasure={start}
      closeMeasure={closeMeasure}
      undoPoint={() => { setPoints(previous => previous.slice(0, -1)); setDrawing(true); }}
      clearMeasure={() => measureMode && start(measureMode)}
      finishMeasure={() => { setDrawing(false); setHover(null); }}
    />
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
