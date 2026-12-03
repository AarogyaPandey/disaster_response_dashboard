import { useState } from 'react';
import { FileJson, Search, Trash2, Upload } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

const MAX_BYTES = 20 * 1024 * 1024;
const GEO_TYPES = new Set(['Point','MultiPoint','LineString','MultiLineString','Polygon','MultiPolygon','GeometryCollection']);

function validateGeoJSON(source: unknown): GeoJSON.FeatureCollection {
  if (!source || typeof source !== 'object' || !('type' in source) ||
    source.type !== 'FeatureCollection' || !('features' in source) ||
    !Array.isArray(source.features)) {
    throw new Error('Upload a valid GeoJSON FeatureCollection.');
  }
  if ('crs' in source) throw new Error('Use WGS 84 longitude/latitude (EPSG:4326) GeoJSON.');
  if (source.features.length > 10000) throw new Error('Maximum 10,000 features per layer.');

  const checkCoordinates = (coordinates: unknown): void => {
    if (!Array.isArray(coordinates)) throw new Error('Invalid coordinates.');
    if (typeof coordinates[0] === 'number' && typeof coordinates[1] === 'number') {
      if (!Number.isFinite(coordinates[0]) || !Number.isFinite(coordinates[1]) ||
        Math.abs(coordinates[0]) > 180 || Math.abs(coordinates[1]) > 90) {
        throw new Error('Coordinates must be WGS 84 [longitude, latitude].');
      }
    } else coordinates.forEach(checkCoordinates);
  };
  const checkGeometry = (geometry: GeoJSON.Geometry | null): void => {
    if (!geometry || !GEO_TYPES.has(geometry.type)) throw new Error('Unsupported geometry type.');
    if (geometry.type === 'GeometryCollection') geometry.geometries.forEach(checkGeometry);
    else checkCoordinates(geometry.coordinates);
  };
  const collection = source as GeoJSON.FeatureCollection;
  collection.features.forEach(feature => {
    if (feature.type !== 'Feature') throw new Error('Invalid GeoJSON feature.');
    checkGeometry(feature.geometry);
  });
  return collection;
}

export default function Data() {
  const { layers, loadingLayers, addLayer, removeLayer, setLayerVisible } = useWorkspace();
  const [search, setSearch] = useState('');
  const [importing, setImporting] = useState(false);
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
        collection = validateGeoJSON(JSON.parse(await file.text()) as unknown);
      } else if (/\.zip$/i.test(file.name)) {
        const form = new FormData();
        form.append('file', file);
        const response = await fetch('/api/layers/import', { method: 'POST', body: form });
        let parsed: { preview?: unknown; detail?: string };
        try { parsed = await response.json(); }
        catch { throw new Error('Unable to decode server response. Is FastAPI running?'); }
        if (!response.ok) throw new Error(parsed.detail || 'Shapefile import failed.');
        collection = validateGeoJSON(parsed.preview);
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
