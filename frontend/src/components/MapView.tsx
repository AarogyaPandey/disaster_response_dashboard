import { useEffect, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource, type Map as MapInstance } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Compass, Crosshair, Minus, Mountain, Plus } from 'lucide-react';

export type Basemap = 'positron' | 'liberty' | 'osm';

const OPENFREE_POSITRON = 'https://tiles.openfreemap.org/styles/positron';
const OPENFREE_LIBERTY = 'https://tiles.openfreemap.org/styles/liberty';
const OSM_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap contributors</a>'
    }
  },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }]
};
const STYLES: Record<Basemap, string | maplibregl.StyleSpecification> = {
  positron: OPENFREE_POSITRON,
  liberty: OPENFREE_LIBERTY,
  osm: OSM_STYLE
};
const CORRIDOR: [[number, number], [number, number]] =
  [[84.98, 27.68], [85.74, 28.42]];

type Props = {
  height?: number;
  fullBleed?: boolean;
  basemap?: Basemap;
  layerGeojson?: GeoJSON.FeatureCollection | null;
  selectedLayerName?: string;
  onBasemapFallback?: () => void;
};

export default function MapView({
  height = 440,
  fullBleed = false,
  basemap = 'positron',
  layerGeojson = null,
  selectedLayerName,
  onBasemapFallback
}: Props) {
  const element = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapInstance | null>(null);
  const layerRef = useRef(layerGeojson);
  const overlayApplyRef = useRef<(() => void) | null>(null);
  const basemapRef = useRef<Basemap>(basemap);
  const fallbackRef = useRef(onBasemapFallback);
  const [tilted, setTilted] = useState(false);
  const [tileWarning, setTileWarning] = useState(false);

  useEffect(() => { fallbackRef.current = onBasemapFallback; }, [onBasemapFallback]);

  useEffect(() => {
    if (!element.current) return;

    const map = new maplibregl.Map({
      container: element.current,
      style: STYLES[basemapRef.current],
      center: [85.33, 28.06],
      zoom: 9,
      maxPitch: 60,
      pitch: 0,
      attributionControl: false,
      renderWorldCopies: false
    });
    mapRef.current = map;
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 112, unit: 'metric' }), 'bottom-left');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    const syncOverlay = () => {
      if (!map.isStyleLoaded()) return;
      const existing = map.getSource('import-preview') as GeoJSONSource | undefined;
      if (!layerRef.current) {
        ['import-point', 'import-line', 'import-outline', 'import-fill'].forEach(id => {
          if (map.getLayer(id)) map.removeLayer(id);
        });
        if (existing) map.removeSource('import-preview');
        return;
      }
      if (existing) {
        existing.setData(layerRef.current);
        return;
      }
      map.addSource('import-preview', { type: 'geojson', data: layerRef.current });
      map.addLayer({
        id: 'import-fill', type: 'fill', source: 'import-preview',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': '#476bbc', 'fill-opacity': 0.17 }
      });
      map.addLayer({
        id: 'import-outline', type: 'line', source: 'import-preview',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'line-color': '#305cb4', 'line-width': 2 }
      });
      map.addLayer({
        id: 'import-line', type: 'line', source: 'import-preview',
        filter: ['==', ['geometry-type'], 'LineString'],
        paint: { 'line-color': '#345eb9', 'line-width': 3 }
      });
      map.addLayer({
        id: 'import-point', type: 'circle', source: 'import-preview',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 6, 'circle-color': '#3c64b4',
          'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2
        }
      });
    };
    overlayApplyRef.current = syncOverlay;
    map.on('style.load', syncOverlay);

    map.on('error', event => {
      const message = String(event.error?.message ?? '');
      const failsStyle = /403|401|404|style|failed to fetch/i.test(message);
      if (failsStyle && basemapRef.current !== 'osm' && !map.isStyleLoaded()) {
        basemapRef.current = 'osm';
        map.setStyle(OSM_STYLE);
        fallbackRef.current?.();
      } else if (/tile|fetch|403|404/i.test(message)) {
        setTileWarning(true);
      }
    });

    map.on('click', event => {
      const visible = ['import-point', 'import-line', 'import-fill'].filter(id => map.getLayer(id));
      if (!visible.length) return;
      const feature = map.queryRenderedFeatures(event.point, { layers: visible })[0];
      if (!feature) return;
      const root = document.createElement('div');
      root.className = 'fs-popup-content';
      const title = document.createElement('strong');
      title.textContent = 'Imported feature';
      const detail = document.createElement('span');
      detail.textContent = String(feature.properties?.name ?? feature.properties?.id ?? feature.id ?? 'Feature').slice(0, 150);
      root.append(title, detail);
      new maplibregl.Popup({ maxWidth: '240px', closeOnClick: true })
        .setLngLat(event.lngLat).setDOMContent(root).addTo(map);
    });

    const observer = new ResizeObserver(() => map.resize());
    observer.observe(element.current);
    return () => {
      observer.disconnect();
      overlayApplyRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (map && basemapRef.current !== basemap) {
      basemapRef.current = basemap;
      setTileWarning(false);
      map.setStyle(STYLES[basemap]);
    }
  }, [basemap]);

  useEffect(() => {
    layerRef.current = layerGeojson;
    overlayApplyRef.current?.();
    const map = mapRef.current;
    if (!map || !layerGeojson) return;
    const bounds = new maplibregl.LngLatBounds();
    const includeCoords = (coords: unknown): void => {
      if (!Array.isArray(coords)) return;
      if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
        const [lon, lat] = coords;
        if (Number.isFinite(lon) && Number.isFinite(lat) &&
          lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90) {
          bounds.extend([lon, lat]);
        }
      } else coords.forEach(includeCoords);
    };
    layerGeojson.features.forEach(feature => {
      if (feature.geometry && 'coordinates' in feature.geometry) includeCoords(feature.geometry.coordinates);
    });
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, { padding: 75, maxZoom: 14, duration: 500 });
    }
  }, [layerGeojson]);

  function perspective() {
    const value = !tilted;
    setTilted(value);
    mapRef.current?.easeTo({ pitch: value ? 48 : 0, bearing: value ? -14 : 0, duration: 480 });
  }

  return <div className={`map-shell fs-map-canvas-shell ${fullBleed ? 'map-shell--full' : ''}`}
    style={fullBleed ? undefined : { height }}>
    <div className="map-canvas" ref={element} aria-label="Interactive map of the Nepal study corridor" />
    <div className="fs-map-toolbar" role="group" aria-label="Map navigation controls">
      <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => mapRef.current?.zoomIn()}><Plus size={19}/></button>
      <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => mapRef.current?.zoomOut()}><Minus size={19}/></button>
      <span className="fs-tool-divider" />
      <button type="button" aria-label="Reset map to study corridor" title="Study corridor" onClick={() => mapRef.current?.fitBounds(CORRIDOR, { padding: 55, duration: 550 })}><Crosshair size={18}/></button>
      <button type="button" aria-label="Reset north" title="Reset north" onClick={() => mapRef.current?.easeTo({ bearing: 0, duration: 400 })}><Compass size={18}/></button>
      <button type="button" aria-pressed={tilted} aria-label={tilted ? 'Return to overhead view' : 'Tilt map perspective'} title="Perspective tilt (not 3D terrain)" onClick={perspective}><Mountain size={18}/></button>
    </div>
    {!fullBleed && <span className="fs-map-preview-badge">{selectedLayerName ? `Preview: ${selectedLayerName}` : 'Basemap only'}</span>}
    {tileWarning && <span className="fs-map-tile-warning" role="status">Some map tiles could not load.</span>}
  </div>;
}
