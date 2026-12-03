import { useEffect, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource, type Map as MapInstance } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Compass, LocateFixed, Mountain } from 'lucide-react';

export type Basemap = 'light' | 'streets';

const basemaps: Record<Basemap, maplibregl.StyleSpecification> = {
  light: {
    version: 8,
    sources: { carto: { type: 'raster', tiles: [
      'https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',
      'https://b.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png'
    ], tileSize: 256, attribution: '© OpenStreetMap contributors · © CARTO' } },
    layers: [{ id: 'carto', type: 'raster', source: 'carto' }]
  },
  streets: {
    version: 8,
    sources: { carto: { type: 'raster', tiles: [
      'https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
      'https://b.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png'
    ], tileSize: 256, attribution: '© OpenStreetMap contributors · © CARTO' } },
    layers: [{ id: 'carto', type: 'raster', source: 'carto' }]
  }
};

const corridorBounds: [[number, number], [number, number]] = [[84.98, 27.68], [85.74, 28.42]];
type Props = {
  height?: number;
  fullBleed?: boolean;
  basemap?: Basemap;
  layerGeojson?: GeoJSON.FeatureCollection | null;
  selectedLayerName?: string;
};

export default function MapView({
  height = 440, fullBleed = false, basemap = 'light',
  layerGeojson = null, selectedLayerName
}: Props) {
  const element = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapInstance | null>(null);
  const applyRef = useRef<(() => void) | null>(null);
  const layerRef = useRef<GeoJSON.FeatureCollection | null>(layerGeojson);
  const basemapRef = useRef<Basemap>('light');
  const [tilted, setTilted] = useState(false);
  const [tileError, setTileError] = useState(false);

  useEffect(() => {
    if (!element.current) return;
    const map = new maplibregl.Map({
      container: element.current,
      style: basemaps.light,
      center: [85.32, 28.08],
      zoom: 9,
      maxPitch: 60,
      pitch: 0,
      attributionControl: false
    });
    mapRef.current = map;
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }), 'bottom-left');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    const applyLayer = () => {
      if (!map.isStyleLoaded()) return;
      const source = map.getSource('user-overlay') as GeoJSONSource | undefined;
      if (!layerRef.current) {
        for (const id of ['user-points', 'user-lines', 'user-outline', 'user-fill']) {
          if (map.getLayer(id)) map.removeLayer(id);
        }
        if (source) map.removeSource('user-overlay');
        return;
      }
      if (source) { source.setData(layerRef.current); return; }
      map.addSource('user-overlay', { type: 'geojson', data: layerRef.current });
      map.addLayer({
        id: 'user-fill', type: 'fill', source: 'user-overlay',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': '#c77e4d', 'fill-opacity': 0.24 }
      });
      map.addLayer({
        id: 'user-outline', type: 'line', source: 'user-overlay',
        paint: { 'line-color': '#ab5a35', 'line-width': 2.2, 'line-opacity': 0.95 }
      });
      map.addLayer({
        id: 'user-lines', type: 'line', source: 'user-overlay',
        filter: ['==', ['geometry-type'], 'LineString'],
        paint: { 'line-color': '#aa562f', 'line-width': 3 }
      });
      map.addLayer({
        id: 'user-points', type: 'circle', source: 'user-overlay',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 6, 'circle-color': '#b9633b',
          'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2
        }
      });
    };
    applyRef.current = applyLayer;
    map.on('style.load', applyLayer);
    map.on('error', e => {
      // A failed optional tile does not invalidate locally imported user data.
      if (/tile|network|fetch/i.test(String(e.error?.message || ''))) setTileError(true);
    });
    map.on('click', event => {
      const ids = ['user-points', 'user-lines', 'user-fill'].filter(id => !!map.getLayer(id));
      if (!ids.length) return;
      const feature = map.queryRenderedFeatures(event.point, { layers: ids })[0];
      if (!feature) return;
      const box = document.createElement('div');
      box.className = 'safe-map-popup';
      const heading = document.createElement('strong');
      heading.textContent = 'Imported layer · preview';
      const description = document.createElement('span');
      const label = feature.properties?.name ?? feature.properties?.id ?? feature.id ?? 'Selected feature';
      description.textContent = String(label).slice(0, 180);
      box.append(heading, description);
      new maplibregl.Popup({ maxWidth: '260px', closeButton: true, closeOnClick: true })
        .setLngLat(event.lngLat).setDOMContent(box).addTo(map);
    });
    const resizeObserver = new ResizeObserver(() => map.resize());
    resizeObserver.observe(element.current);
    return () => {
      resizeObserver.disconnect();
      applyRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (map && basemapRef.current !== basemap) {
      basemapRef.current = basemap;
      setTileError(false);
      map.setStyle(basemaps[basemap]);
    }
  }, [basemap]);

  useEffect(() => {
    layerRef.current = layerGeojson;
    applyRef.current?.();
    if (!layerGeojson || !mapRef.current) return;
    const bounds = new maplibregl.LngLatBounds();
    const scan = (coords: unknown): void => {
      if (!Array.isArray(coords)) return;
      if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
        const [lng, lat] = coords;
        if (Number.isFinite(lng) && Number.isFinite(lat) &&
            lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90) {
          bounds.extend([lng, lat]);
        }
      } else coords.forEach(scan);
    };
    layerGeojson.features.forEach(feature => {
      if (feature.geometry && 'coordinates' in feature.geometry) scan(feature.geometry.coordinates);
    });
    if (!bounds.isEmpty()) {
      mapRef.current.fitBounds(bounds, {
        padding: { top: 100, bottom: 100, left: fullBleed ? 80 : 55, right: 80 },
        maxZoom: 14, duration: 650
      });
    }
  }, [layerGeojson, fullBleed]);

  function resetView() {
    mapRef.current?.fitBounds(corridorBounds, { padding: 44, duration: 600 });
  }
  function togglePerspective() {
    const next = !tilted;
    setTilted(next);
    mapRef.current?.easeTo({ pitch: next ? 48 : 0, bearing: next ? -16 : 0, duration: 550 });
  }

  return <div className={`map-shell ${fullBleed ? 'map-shell--full' : ''}`}
    style={fullBleed ? undefined : { height }}>
    <div ref={element} className="map-canvas" aria-label="Interactive MapLibre map of the Nepal flood study region" />
    <div className="map-tools" role="group" aria-label="Map controls">
      <button type="button" onClick={resetView} title="Return to study-region extent" aria-label="Reset study-region extent"><LocateFixed size={18} /></button>
      <button type="button" onClick={togglePerspective} aria-pressed={tilted}
        title="Perspective tilt only; not elevation or flood-depth modelling"
        aria-label={tilted ? 'Return to overhead map' : 'Tilt map perspective'}><Mountain size={18} /></button>
      <button type="button" onClick={() => mapRef.current?.easeTo({ bearing: 0, duration: 400 })}
        title="Rotate map to north" aria-label="Reset map bearing to north"><Compass size={18} /></button>
    </div>
    {!fullBleed && <div className="map-badge">
      <span className="live-dot" /> {selectedLayerName ? `PREVIEW · ${selectedLayerName}` : 'BASEMAP ONLY · NO VERIFIED IMPACT DATA'}
    </div>}
    {tileError && <div className="map-offline" role="status">Some basemap tiles could not load. Locally imported layers are unaffected.</div>}
  </div>;
}
