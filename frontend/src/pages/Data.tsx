import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, BookOpen, FileJson, Search, Trash2, Upload } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

const MAX_BYTES = 20 * 1024 * 1024;
const GEO_TYPES = new Set(['Point','MultiPoint','LineString','MultiLineString','Polygon','MultiPolygon','GeometryCollection']);

type UploadSource = 'auto' | 'EPSG:4326' | 'EPSG:3857' | 'EPSG:32644' | 'EPSG:32645' | 'EPSG:32646';
function geographicGeoJSON(source: unknown, selected: UploadSource): GeoJSON.FeatureCollection | null {
  if (!source || typeof source !== 'object' || !('type' in source) ||
    source.type !== 'FeatureCollection' || !('features' in source) ||
    !Array.isArray(source.features)) throw new Error('Invalid GeoJSON FeatureCollection.');
  if (source.features.length > 10000) throw new Error('Maximum 10,000 features.');
  const metadata = 'crs' in source ? source.crs : null;
  const name = metadata && typeof metadata === 'object' && 'properties' in metadata &&
    metadata.properties && typeof metadata.properties === 'object' &&
    'name' in metadata.properties ? String(metadata.properties.name).toUpperCase() : '';
  const geoMeta = !name || name.includes('4326') || name.includes('CRS84');
  if (selected !== 'auto' && selected !== 'EPSG:4326') return null;
  if (selected === 'auto' && !geoMeta) return null;
  const coordsValid = (value: unknown): boolean => {
    if (!Array.isArray(value)) return false;
    if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
      return Number.isFinite(value[0]) && Number.isFinite(value[1]) &&
        Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90;
    }
    return value.length > 0 && value.every(coordsValid);
  };
  const geometriesValid = (geo: GeoJSON.Geometry | null): boolean => {
    if (!geo || !GEO_TYPES.has(geo.type)) return false;
    if (geo.type === 'GeometryCollection') return geo.geometries.every(geometriesValid);
    return coordsValid(geo.coordinates);
  };
  const cast = source as GeoJSON.FeatureCollection;
  if (!cast.features.every(feature => feature?.type === 'Feature' && geometriesValid(feature.geometry))) {
    return null;
  }
  return { type: 'FeatureCollection', features: cast.features };
}

export default function Data() {
  const { layers, loadingLayers, addLayer, removeLayer, setLayerVisible } = useWorkspace();
  const [search, setSearch] = useState('');
  const [importing, setImporting] = useState(false);
  const [sourceCRS, setSourceCRS] = useState<UploadSource>('auto');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pendingDeletion, setPendingDeletion] = useState<string | null>(null);
  const filtered = layers.filter(layer => layer.name.toLowerCase().includes(search.toLowerCase().trim()));

  async function ingest(file: File) {
    setMessage(''); setError(''); setImporting(true);
    try {
      if (file.size > MAX_BYTES) throw new Error('Maximum file size is 20 MB.');
      let collection: GeoJSON.FeatureCollection;
      if (/\.(geojson|json)$/i.test(file.name)) {
        const raw = JSON.parse(await file.text()) as unknown;
        const direct = geographicGeoJSON(raw, sourceCRS);
        if (direct) collection = direct;
        else {
          const form = new FormData();
          form.append('file', file);
          form.append('source_crs', sourceCRS);
          let response: Response;
          try { response = await fetch('/api/layers/import-geojson', { method: 'POST', body: form }); }
          catch { throw new Error('Projected GeoJSON requires the Python API (port 8000) for reprojection.'); }
          const parsed = await response.json();
          if (!response.ok) throw new Error(parsed.detail || 'GeoJSON reprojection failed.');
          collection = parsed.preview as GeoJSON.FeatureCollection;
        }
      } else if (/\.zip$/i.test(file.name)) {
        const form = new FormData();
        form.append('file', file);
        const response = await fetch('/api/layers/import', { method: 'POST', body: form });
        let parsed: { preview?: unknown; detail?: string };
        try { parsed = await response.json(); }
        catch { throw new Error('Unable to decode server response. Is FastAPI running?'); }
        if (!response.ok) throw new Error(parsed.detail || 'Shapefile import failed.');
        const normalized = geographicGeoJSON(parsed.preview, 'EPSG:4326');
        if (!normalized) throw new Error('Server returned invalid WGS 84 geometry.');
        collection = normalized;
      } else throw new Error('Supported formats: .geojson, .json, or zipped shapefile.');
      await addLayer({
        name: file.name, features: collection.features.length,
        kind: /\.zip$/i.test(file.name) ? 'Shapefile' : 'GeoJSON', geojson: collection
      });
      setMessage('Layer added to the Archive and Map.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Import failed.');
    } finally { setImporting(false); }
  }

  return <div className="fs-data-page fs-data-page--v5">
    <div className="fs-data-heading fs-data-heading--v5">
      <h1>Data library</h1>
      <div className="fs-data-upload-actions">
        <Link to="/methods" className="button secondary">
          <BookOpen size={16}/> Methods &amp; limitations <ArrowUpRight size={14}/>
        </Link>
        <label className="fs-crs-field" htmlFor="fs-upload-crs">Source CRS
          <select id="fs-upload-crs" value={sourceCRS}
            onChange={event => setSourceCRS(event.target.value as UploadSource)}>
            <option value="auto">Auto detect</option>
            <option value="EPSG:4326">WGS 84 · EPSG:4326</option>
            <option value="EPSG:3857">Web Mercator · EPSG:3857</option>
            <option value="EPSG:32644">UTM 44N · EPSG:32644</option>
            <option value="EPSG:32645">UTM 45N · EPSG:32645</option>
            <option value="EPSG:32646">UTM 46N · EPSG:32646</option>
          </select>
        </label>
      <label htmlFor="fs-upload-file" className="fs-data-upload">
        <Upload size={17}/>{importing ? 'Uploading…' : 'Upload data'}
        <input id="fs-upload-file" type="file" accept=".geojson,.json,.zip" disabled={importing}
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            if (file) void ingest(file);
            event.currentTarget.value = '';
          }}/>
      </label>
      </div>
    </div>
    <section className="fs-data-section fs-data-section--v5">
      <div className="fs-data-section-top">
        <div><h2>Uploaded datasets <span>({layers.length})</span></h2></div>
        <div className="fs-data-search">
          <Search size={16}/>
          <input aria-label="Search datasets" placeholder="Search datasets" value={search}
            onChange={event => setSearch(event.target.value)}/>
        </div>
      </div>
      <div className="fs-data-table-scroll">
        <table className="fs-data-table">
          <thead><tr><th>File name</th><th>Format</th><th>Features</th><th>Uploaded (UTC)</th><th>Map / Archive</th><th>Action</th></tr></thead>
          <tbody>
            {filtered.map(layer => <tr key={layer.id}>
              <td><span className="fs-data-filename"><FileJson size={17}/>{layer.name}</span></td>
              <td>{layer.kind}</td>
              <td>{layer.features.toLocaleString()}</td>
              <td><time dateTime={layer.addedAt}>{layer.addedAt.slice(0, 16).replace('T', ' ')} UTC</time></td>
              <td><label className="fs-toggle" title={layer.visible ? 'Hide on Map' : 'Show on Map'}>
                <input type="checkbox" checked={layer.visible}
                  aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name} on the map`}
                  onChange={event => {
                    setError('');
                    void setLayerVisible(layer.id, event.target.checked)
                      .catch(() => setError('Could not update map visibility.'));
                  }}/>
                <span/></label></td>
              <td>{pendingDeletion === layer.id ? <span className="fs-delete-confirm">
                <button type="button" onClick={() => {
                  void removeLayer(layer.id).then(() => setPendingDeletion(null))
                    .catch(() => setError('Could not remove dataset.'));
                }}>Delete</button>
                <button type="button" onClick={() => setPendingDeletion(null)}>Cancel</button>
              </span> : <button type="button" className="fs-data-delete"
                aria-label={`Delete ${layer.name}`} title="Delete layer"
                onClick={() => setPendingDeletion(layer.id)}><Trash2 size={16}/></button>}</td>
            </tr>)}
            {!filtered.length && <tr><td className="fs-data-empty" colSpan={6}>
              {loadingLayers ? 'Loading datasets…' :
                layers.length ? 'No matching datasets' : 'No uploaded datasets'}
            </td></tr>}
          </tbody>
        </table>
      </div>
      {(error || message) && <p className={error ? 'fs-data-feedback fs-data-feedback--error' : 'fs-data-feedback'}
        role="status">{error || message}</p>}
      <div className="fs-data-disclaimer">GeoJSON / zipped Shapefile · 20 MB maximum · Browser-local preview only</div>
    </section>
  </div>;
}
