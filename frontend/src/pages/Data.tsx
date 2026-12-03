import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Database, ExternalLink, FileArchive, FileJson, FolderArchive,
  HardDriveDownload, Search, Trash2, Upload, FileSpreadsheet, Map as MapIcon } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

const SOURCES = [
  { name: 'UNOSAT impact mapping', url: 'https://doi.org/10.63253/1y26ihdq', type: 'Flood extent and observation coverage' },
  { name: 'OpenStreetMap / Geofabrik', url: 'https://download.geofabrik.de/asia/nepal.html', type: 'Buildings, roads and waterways' },
  { name: 'Copernicus EMSR927', url: 'https://rapidmapping.emergency.copernicus.eu/', type: 'Local damage grading' },
  { name: 'Open-Meteo', url: 'https://open-meteo.com/en/docs', type: 'Weather observations and model context' }
];
const MAX_FILE_SIZE = 20 * 1024 * 1024;

function assertGeoJSON(value: unknown): GeoJSON.FeatureCollection {
  if (!value || typeof value !== 'object' || !('type' in value) ||
    value.type !== 'FeatureCollection' || !('features' in value) ||
    !Array.isArray(value.features)) throw new Error('Expected a GeoJSON FeatureCollection.');
  if (value.features.length > 10000) throw new Error('Maximum 10,000 features per preview.');
  const validTypes = new Set(['Point','MultiPoint','LineString','MultiLineString','Polygon','MultiPolygon','GeometryCollection']);
  for (const feature of value.features) {
    if (!feature || feature.type !== 'Feature' || !feature.geometry ||
      !validTypes.has(feature.geometry.type)) throw new Error('Invalid GeoJSON feature geometry.');
  }
  return value as GeoJSON.FeatureCollection;
}

export default function Data() {
  const { layers, loadingLayers, addLayer, removeLayer, setLayerVisible } = useWorkspace();
  const [query, setQuery] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const filtered = layers.filter(layer => layer.name.toLowerCase().includes(query.trim().toLowerCase()));

  async function importFile(file: File) {
    setError('');
    setMessage('');
    setUploading(true);
    try {
      if (file.size > MAX_FILE_SIZE) throw new Error('Maximum size is 20 MB.');
      let geojson: GeoJSON.FeatureCollection;
      if (/\.(geojson|json)$/i.test(file.name)) {
        geojson = assertGeoJSON(JSON.parse(await file.text()) as unknown);
      } else if (/\.zip$/i.test(file.name)) {
        const form = new FormData();
        form.append('file', file);
        const response = await fetch('/api/layers/import', { method: 'POST', body: form });
        const result = await response.json();
        if (!response.ok) throw new Error(result.detail || 'Shapefile conversion failed.');
        geojson = assertGeoJSON(result.preview);
      } else {
        throw new Error('Upload GeoJSON or zipped shapefile.');
      }
      await addLayer({
        name: file.name,
        kind: /\.zip$/i.test(file.name) ? 'Shapefile (preview)' : 'GeoJSON',
        features: geojson.features.length,
        geojson
      });
      setMessage('Layer added. Toggle it on the map.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load file.');
    } finally { setUploading(false); }
  }

  async function remove(id: string) {
    try {
      setError('');
      await removeLayer(id);
    } catch { setError('Could not delete stored layer.'); }
  }

  return <div className="fs-data-page">
    <div className="fs-data-heading">
      <div><span className="fs-data-overline">DATA MANAGEMENT</span><h1>Data library</h1></div>
      <label className="fs-data-upload" htmlFor="fs-data-file">
        <Upload size={17}/>{uploading ? 'Importing…' : 'Upload data'}
        <input id="fs-data-file" type="file" accept=".geojson,.json,.zip" disabled={uploading}
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            if (file) void importFile(file);
            event.currentTarget.value = '';
          }}/>
      </label>
    </div>
    <section className="fs-data-section">
      <div className="fs-data-section-top">
        <div><h2>My layers <span>({layers.length})</span></h2><small>Browser-stored map previews</small></div>
        <div className="fs-data-actions">
          <div className="fs-data-search"><Search size={16}/><input aria-label="Search uploaded layers"
            placeholder="Search layers" value={query} onChange={event => setQuery(event.target.value)}/></div>
          <Link to="/" className="fs-data-maplink"><MapIcon size={16}/> View map</Link>
        </div>
      </div>
      <div className="fs-data-table-scroll">
        <table className="fs-data-table">
          <thead><tr><th>Layer name</th><th>Format</th><th>Features</th><th>Added (UTC)</th><th>Show on map</th><th aria-label="Action">Action</th></tr></thead>
          <tbody>
            {filtered.map(layer => <tr key={layer.id}>
              <td><span className="fs-data-filename"><FileJson size={17}/>{layer.name}</span></td>
              <td>{layer.kind}</td>
              <td>{layer.features.toLocaleString()}</td>
              <td>{layer.addedAt.slice(0, 16).replace('T', ' ')}</td>
              <td><label className="fs-toggle" title={layer.visible ? 'Hide on map' : 'Show on map'}>
                <input type="checkbox" checked={layer.visible}
                  aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name} on map`}
                  onChange={event => {
                    setError('');
                    void setLayerVisible(layer.id, event.target.checked).catch(() => setError('Could not save layer visibility.'));
                  }}/>
                <span/></label></td>
              <td><button type="button" className="fs-data-delete" aria-label={`Delete ${layer.name}`}
                onClick={() => void remove(layer.id)}><Trash2 size={16}/></button></td>
            </tr>)}
            {!filtered.length && <tr><td colSpan={6} className="fs-data-empty">
              {loadingLayers ? 'Loading saved layers…' : layers.length ? 'No matching layers' : 'No uploaded layers yet'}
            </td></tr>}
          </tbody>
        </table>
      </div>
      {(error || message) && <p className={error ? 'fs-data-feedback fs-data-feedback--error' : 'fs-data-feedback'} role="status">{error || message}</p>}
      <div className="fs-data-disclaimer">GeoJSON and zipped Shapefile · Up to 20 MB · Preview only</div>
    </section>
    <section className="fs-data-section fs-data-source-section">
      <div className="fs-data-section-top"><div><h2>Data sources</h2><small>External research datasets</small></div></div>
      <div className="fs-data-source-grid">
        {SOURCES.map((source, index) => {
          const Icon = [FileArchive, FolderArchive, HardDriveDownload, FileSpreadsheet][index];
          return <a key={source.name} href={source.url} target="_blank" rel="noreferrer" className="fs-data-source-card">
            <Icon size={19}/><span><strong>{source.name}</strong><small>{source.type}</small></span><ExternalLink size={15}/>
          </a>;
        })}
      </div>
    </section>
    <div className="fs-data-smallprint"><Database size={14}/> Saved layers stay in this browser (IndexedDB), not on GitHub or the server. They are not verified disaster-impact data.</div>
  </div>;
}
