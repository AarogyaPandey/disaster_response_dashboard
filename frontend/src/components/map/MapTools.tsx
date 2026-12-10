import {
  Check,
  CloudSun,
  Compass,
  Crosshair,
  Layers3,
  Minus,
  Mountain,
  Plus,
  RotateCcw,
  Ruler,
  X,
} from "lucide-react";
import type { Map as MapInstance } from "maplibre-gl";
import { formatMeasure, type LngLatPair } from "../../lib/geometry";

type MeasureMode = "distance" | "area";

export default function MapTools({
  map,
  onOpenBasemaps,
  onOpenWeather,
  onMeasureStart,
  measureMode,
  points,
  drawing,
  enough,
  measureValue,
  terrain3d,
  onToggleTerrain,
  startMeasure,
  closeMeasure,
  undoPoint,
  clearMeasure,
  finishMeasure,
}: {
  map?: MapInstance;
  onOpenBasemaps?: () => void;
  onOpenWeather?: () => void;
  onMeasureStart?: () => void;
  measureMode: MeasureMode | null;
  points: LngLatPair[];
  drawing: boolean;
  enough: boolean;
  measureValue: number;
  terrain3d: boolean;
  onToggleTerrain: () => void;
  startMeasure: (mode: MeasureMode) => void;
  closeMeasure: () => void;
  undoPoint: () => void;
  clearMeasure: () => void;
  finishMeasure: () => void;
}) {
  return (
    <>
      <div className="fs-map-toolbar" role="group" aria-label="Map tools">
        {onOpenBasemaps && (
          <button type="button" aria-label="Select basemap" title="Base layers"
            onClick={() => { closeMeasure(); onOpenBasemaps(); }}>
            <Layers3 size={20} />
          </button>
        )}
        {onOpenWeather && (
          <button type="button" aria-label="Current weather" title="Monitor weather"
            onClick={() => { closeMeasure(); onOpenWeather(); }}>
            <CloudSun size={19} />
          </button>
        )}
        <button type="button" title="Measure" aria-label="Measure distance or area"
          aria-pressed={measureMode !== null}
          onClick={() => {
            if (measureMode) closeMeasure();
            else { onMeasureStart?.(); startMeasure("distance"); }
          }}>
          <Ruler size={19} />
        </button>
        <span className="fs-tool-divider" />
        <button type="button" title="Zoom to study extent" aria-label="Zoom to study extent"
          onClick={() => {
            if (!map) return;
            const width = map.getCanvas().clientWidth;
            map.fitBounds([[79.95, 26.25], [88.46, 30.65]], {
              padding: {
                top: 65,
                bottom: 85,
                left: Math.min(345, Math.round(width * 0.22)),
                right: Math.min(85, Math.round(width * 0.09)),
              },
              duration: 500,
            });
          }}>
          <Crosshair size={19} />
        </button>
        <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => map?.zoomIn()}>
          <Plus size={19} />
        </button>
        <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => map?.zoomOut()}>
          <Minus size={19} />
        </button>
        <span className="fs-tool-divider" />
        <button type="button" title="North" aria-label="Reset north" onClick={() => map?.resetNorth()}>
          <Compass size={19} />
        </button>
        <button
          type="button"
          title={terrain3d ? "Return to 2D terrain" : "Enable 3D terrain"}
          aria-label={terrain3d ? "Return to 2D terrain" : "Enable 3D terrain"}
          aria-pressed={terrain3d}
          onClick={onToggleTerrain}
        >
          <Mountain size={19} />
        </button>
      </div>
      {measureMode && (
        <section className="fs-measure-panel" role="region" aria-label="Map measurement">
          <div className="fs-measure-title">
            <strong>Measure</strong>
            <button type="button" aria-label="Close measurement" onClick={closeMeasure}>
              <X size={17} />
            </button>
          </div>
          <div className="fs-measure-modes">
            <button type="button" className={measureMode === "distance" ? "selected" : ""}
              aria-pressed={measureMode === "distance"} onClick={() => startMeasure("distance")}>
              Distance
            </button>
            <button type="button" className={measureMode === "area" ? "selected" : ""}
              aria-pressed={measureMode === "area"} onClick={() => startMeasure("area")}>
              Area
            </button>
          </div>
          <div className="fs-measure-result">
            <small>{measureMode === "distance" ? "Total length" : "Surface area"}</small>
            <strong>{formatMeasure(measureValue, measureMode)}</strong>
          </div>
          <div className="fs-measure-note">
            {drawing ? `Click on the map to add points (${points.length} added).` : "Measurement complete."}
          </div>
          <div className="fs-measure-actions">
            <button type="button" onClick={undoPoint}><RotateCcw size={14} /> Undo</button>
            <button type="button" onClick={clearMeasure}>Clear</button>
            <button type="button" className="fs-measure-done" disabled={!enough || !drawing}
              onClick={finishMeasure}>
              <Check size={14} /> Done
            </button>
          </div>
        </section>
      )}
    </>
  );
}
