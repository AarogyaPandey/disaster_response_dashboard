import { Database, Layers3 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

function geometryCounts(geojson: GeoJSON.FeatureCollection): string {
  const counts: Record<string, number> = {};
  for (const feature of geojson.features) {
    const type = feature.geometry?.type || 'Unknown';
    counts[type] = (counts[type] ?? 0) + 1;
  }
  return Object.entries(counts).map(([type, count]) => `${type} ${count}`).join(' · ');
}
export default function ActiveLayerSummary() {
  const { layers } = useWorkspace();
  const active = layers.filter(layer => layer.visible);
  return <section className="panel fs-analysis-overlays">
    <div className="fs-analysis-overlays-head">
      <div><Layers3 size={19}/><h2>Map-linked datasets</h2></div>
      <span>{active.length} visible / {layers.length} saved</span>
    </div>
    {!active.length ? <div className="fs-analysis-overlays-empty">
      <Database size={18}/> No active datasets. Enable layers in Data Library or Map Archive.
    </div> : <div className="fs-analysis-overlays-list">
      {active.map(layer => <div key={layer.id} className="fs-analysis-overlay-row">
        <strong>{layer.name}</strong>
        <span>{layer.features.toLocaleString()} features</span>
        <small>{geometryCounts(layer.geojson)}</small>
      </div>)}
    </div>}
    <div className="fs-analysis-overlays-note">Browser previews are not part of validated R reach-exposure statistics.</div>
  </section>;
}
