import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource, type Map as MapInstance } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { CloudSun, Compass, Crosshair, Layers3, Minus, Mountain, Plus } from 'lucide-react';
import { useWorkspace, type SavedLayer } from '../context/WorkspaceContext';

export type Basemap = 'osm' | 'positron' | 'liberty';
const OSM_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: { osm: { type: 'raster', tileSize: 256, maxzoom: 19,
    tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>' } },
  layers: [{ id: 'osm-raster', type: 'raster', source: 'osm' }]
};
const STYLE_URLS: Record<Basemap, string | maplibregl.StyleSpecification> = {
  osm: OSM_STYLE,
  positron: 'https://tiles.openfreemap.org/styles/positron',
  liberty: 'https://tiles.openfreemap.org/styles/liberty'
};
const DARK_STYLE = 'https://tiles.openfreemap.org/styles/dark';
const CORRIDOR: [[number, number], [number, number]] = [[84.98, 27.68], [85.74, 28.42]];
const IDS = ['fill', 'outline', 'lines', 'points'];
function srcId(id: string) { return 'local-' + id; }
function layerId(id: string, suffix: string) { return srcId(id) + '-' + suffix; }

function addOverlay(map: MapInstance, layer: SavedLayer) {
  const source = srcId(layer.id);
  const existing = map.getSource(source) as GeoJSONSource | undefined;
  if (existing) { existing.setData(layer.geojson); return; }
  map.addSource(source, { type: 'geojson', data: layer.geojson });
  map.addLayer({ id: layerId(layer.id, 'fill'), source, type: 'fill',
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'fill-color': '#4b74c5', 'fill-opacity': 0.20 } });
  map.addLayer({ id: layerId(layer.id, 'outline'), source, type: 'line',
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'line-color': '#4169b9', 'line-width': 2.4 } });
  map.addLayer({ id: layerId(layer.id, 'lines'), source, type: 'line',
    filter: ['==', ['geometry-type'], 'LineString'],
    paint: { 'line-color': '#4169b9', 'line-width': 3 } });
  map.addLayer({ id: layerId(layer.id, 'points'), source, type: 'circle',
    filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': 5.5, 'circle-color': '#4169b9',
      'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
}
function removeOverlay(map: MapInstance, id: string) {
  IDS.forEach(suffix => {
    const item = layerId(id, suffix);
    if (map.getLayer(item)) map.removeLayer(item);
  });
  if (map.getSource(srcId(id))) map.removeSource(srcId(id));
}

type Props = {
  height?: number;
  fullBleed?: boolean;
  basemap?: Basemap;
  layers?: SavedLayer[];
  onOpenBasemaps?: () => void;
  onOpenWeather?: () => void;
};
export default function MapView({
  height = 440, fullBleed = false, basemap = 'osm', layers = [],
  onOpenBasemaps, onOpenWeather
}: Props) {
  const { theme } = useWorkspace();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapInstance | null>(null);
  const layersRef = useRef(layers);
  const styleKeyRef = useRef('');
  const loadedIdsRef = useRef<string[]>([]);
  const syncRef = useRef<(() => void) | null>(null);
  const [tilted, setTilted] = useState(false);
  const [warning, setWarning] = useState(false);
  const [position, setPosition] = useState({ lat: 28.06, lng: 85.33, zoom: 9 });
  const lastStatusRef = useRef(0);
  const lastVisibleRef = useRef<string[]>([]);

  const sync = useCallback(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const desired = layersRef.current.filter(layer => layer.visible);
    const ids = desired.map(layer => layer.id);
    for (const id of loadedIdsRef.current) {
      if (!ids.includes(id)) removeOverlay(map, id);
    }
    for (const layer of desired) addOverlay(map, layer);
    loadedIdsRef.current = ids;
  }, []);

  useEffect(() => { syncRef.current = sync; }, [sync]);

  useEffect(() => {
    if (!mountRef.current) return;
    const map = new maplibregl.Map({
      container: mountRef.current, style: OSM_STYLE,
      center: [85.33, 28.06], zoom: 9, pitch: 0,
      maxPitch: 60, attributionControl: false, renderWorldCopies: false
    });
    mapRef.current = map;
    styleKeyRef.current = 'light:osm';
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 105 }), 'bottom-left');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    function updateStatus() {
      const center = map.getCenter();
      setPosition({ lat: center.lat, lng: center.lng, zoom: map.getZoom() });
    }
    map.on('moveend', updateStatus);
    map.on('mousemove', event => {
      const time = performance.now();
      if (time - lastStatusRef.current < 90) return;
      lastStatusRef.current = time;
      setPosition(value => ({ ...value, lat: event.lngLat.lat, lng: event.lngLat.lng }));
    });
    map.on('mouseout', updateStatus);
    map.on('style.load', () => {
      loadedIdsRef.current = [];
      syncRef.current?.();
    });
    map.on('error', event => {
      const message = String(event.error?.message || '');
      if (/failed|403|404|401|cors/i.test(message) && !map.isStyleLoaded()) {
        if (styleKeyRef.current !== 'light:osm') {
          styleKeyRef.current = 'light:osm';
          map.setStyle(OSM_STYLE);
        } else setWarning(true);
      } else if (/tile|fetch|403|404/i.test(message)) setWarning(true);
    });
    map.on('click', event => {
      const visible = layersRef.current.filter(layer => layer.visible);
      const selectable = visible.flatMap(layer =>
        ['points', 'lines', 'fill'].map(suffix => layerId(layer.id, suffix)))
        .filter(id => !!map.getLayer(id));
      if (!selectable.length) return;
      const selected = map.queryRenderedFeatures(event.point, { layers: selectable })[0];
      if (!selected) return;
      const root = document.createElement('div');
      root.className = 'fs-popup-content';
      const heading = document.createElement('strong');
      heading.textContent = 'Layer feature';
      const detail = document.createElement('span');
      detail.textContent = String(selected.properties?.name ?? selected.properties?.id ?? selected.id ?? 'Selected feature').slice(0, 160);
      root.append(heading, detail);
      new maplibregl.Popup({ maxWidth: '240px', closeOnClick: true })
        .setLngLat(event.lngLat).setDOMContent(root).addTo(map);
    });
    const resize = new ResizeObserver(() => map.resize());
    resize.observe(mountRef.current);
    return () => {
      resize.disconnect();
      syncRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    layersRef.current = layers;
    sync();
  }, [layers, sync]);

  useEffect(() => {
    const map = mapRef.current;
    const shown = layers.filter(layer => layer.visible);
    const justShown = shown.filter(layer => !lastVisibleRef.current.includes(layer.id));
    lastVisibleRef.current = shown.map(layer => layer.id);
    if (!map || justShown.length === 0) return;

    const bounds = new maplibregl.LngLatBounds();
    const scan = (coordinates: unknown): void => {
      if (!Array.isArray(coordinates)) return;
      if (typeof coordinates[0] === 'number' && typeof coordinates[1] === 'number') {
        const [lng, lat] = coordinates;
        if (Number.isFinite(lng) && Number.isFinite(lat) &&
          lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90) bounds.extend([lng, lat]);
      } else coordinates.forEach(scan);
    };
    for (const layer of justShown) {
      for (const feature of layer.geojson.features) {
        const geometry = feature.geometry;
        if (!geometry) continue;
        if ('coordinates' in geometry) scan(geometry.coordinates);
        else if ('geometries' in geometry) {
          geometry.geometries.forEach(part => {
            if ('coordinates' in part) scan(part.coordinates);
          });
        }
      }
    }
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, { padding: 85, maxZoom: 14, duration: 550 });
    }
  }, [layers]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const key = theme + ':' + (theme === 'dark' ? 'night' : basemap);
    if (styleKeyRef.current === key) return;
    styleKeyRef.current = key;
    setWarning(false);
    map.setStyle(theme === 'dark' ? DARK_STYLE : STYLE_URLS[basemap]);
  }, [basemap, theme]);

  const resetExtent = () => mapRef.current?.fitBounds(CORRIDOR, { padding: 48, duration: 450 });
  const toggleTilt = () => {
    setTilted(previous => {
      const next = !previous;
      mapRef.current?.easeTo({ pitch: next ? 48 : 0, bearing: next ? -13 : 0, duration: 450 });
      return next;
    });
  };

  return <div className={`map-shell fs-map-canvas-shell ${fullBleed ? 'map-shell--full' : ''}`}
    style={fullBleed ? undefined : { height }}>
    <div ref={mountRef} className="map-canvas" aria-label="Interactive map of Nepal" />
    <div className="fs-map-toolbar" role="group" aria-label="Map tools">
      {onOpenBasemaps && <button type="button" title="Basemaps" aria-label="Open basemap selection"
        onClick={onOpenBasemaps}><Layers3 size={19}/></button>}
      {onOpenWeather && <button type="button" title="Weather" aria-label="Open weather information"
        onClick={onOpenWeather}><CloudSun size={19}/></button>}
      {(onOpenBasemaps || onOpenWeather) && <span className="fs-tool-divider" />}
      <button type="button" title="Zoom to study area" aria-label="Zoom to full study extent"
        onClick={resetExtent}><Crosshair size={19}/></button>
      <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}><Plus size={19}/></button>
      <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}><Minus size={19}/></button>
      <span className="fs-tool-divider" />
      <button type="button" title="Reset north" aria-label="Reset north" onClick={() => mapRef.current?.resetNorth()}><Compass size={19}/></button>
      <button type="button" title="Perspective tilt" aria-label="Toggle perspective tilt" aria-pressed={tilted}
        onClick={toggleTilt}><Mountain size={19}/></button>
    </div>
    <div className="fs-map-status" role="status">
      <span>Lat <strong>{position.lat.toFixed(5)}°</strong></span>
      <i />
      <span>Lon <strong>{position.lng.toFixed(5)}°</strong></span>
      <i />
      <span>Zoom <strong>{position.zoom.toFixed(1)}</strong></span>
    </div>
    {warning && <div role="status" className="fs-map-tile-warning">Some map tiles are unavailable.</div>}
  </div>;
}
