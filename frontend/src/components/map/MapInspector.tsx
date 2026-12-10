import { X } from "lucide-react";
import type { MapIdentifySelection } from "../MapView";

const fieldLabels: Record<string, string> = {
  id: "Source record",
  status: "Source-coded status",
  source_geo: "Original geometry type",
  suscepti_1: "Source susceptibility class",
  label: "Modelled class",
  probability_band: "Model probability band",
  time: "Timestamp (UTC)",
  temperature_2m: "Temperature (°C)",
  precipitation: "Precipitation (mm)",
  latitude: "Latitude",
  longitude: "Longitude",
  name: "Name",
  highway: "Road class",
};

function display(value: unknown): string | null {
  if (typeof value === "string") return value || null;
  if (typeof value === "number") return Number.isFinite(value) ? value.toLocaleString("en-US") : null;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return null;
}

export default function MapInspector({
  selection,
  onClose,
}: {
  selection: MapIdentifySelection | null;
  onClose: () => void;
}) {
  if (!selection) return null;
  const properties = Object.entries(selection.properties)
    .filter(([key, value]) => key !== "suscepti_2" && key !== "geometry" && display(value))
    .slice(0, 8);
  const candidate = selection.layer === "Candidate review location";
  const [longitude, latitude] = selection.coordinates;
  const latitudeHemisphere = latitude < 0 ? "S" : "N";
  const longitudeHemisphere = longitude < 0 ? "W" : "E";

  return (
    <aside className="map-inspector" aria-label="Map feature inspector">
      <header>
        <div>
          <span>MAP INSPECTOR</span>
          <h2>{selection.layer}</h2>
        </div>
        <button type="button" aria-label="Close map inspector" onClick={onClose}>
          <X size={17} />
        </button>
      </header>
      <p className="map-inspector-coordinates">
        {Math.abs(latitude).toFixed(5)}° {latitudeHemisphere},{" "}
        {Math.abs(longitude).toFixed(5)}° {longitudeHemisphere}
      </p>
      {selection.error && <p className="map-inspector-error" role="alert">{selection.error}</p>}
      {properties.length > 0 && (
        <dl>
          {properties.map(([key, value]) => (
            <div key={key}>
              <dt>{fieldLabels[key] ?? key.replaceAll("_", " ")}</dt>
              <dd>{display(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      {candidate ? (
        <p className="map-inspector-caveat">
          Candidate review location from source-coded status data. This is not
          field-verified damage; source labels are associated with original
          geometry type and may be biased.
        </p>
      ) : selection.properties.message ? (
        <p>{String(selection.properties.message)}</p>
      ) : null}
    </aside>
  );
}
