import { useEffect } from "react";
import type { GeoJSONSource, Map as MapInstance } from "maplibre-gl";
import type { CandidateReviewPointProperties } from "../MapView";

const SOURCE_ID = "fs-candidate-review-source";
const LAYER_ID = "fs-candidate-review-points";

export default function useCandidateReviewLayer(
  map: MapInstance | undefined,
  points: GeoJSON.FeatureCollection<
    GeoJSON.Point,
    CandidateReviewPointProperties
  > | null,
  visible: boolean,
) {
  useEffect(() => {
    if (!map) return;
    const sync = () => {
      if (!points) {
        if (map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
        if (map.getSource(SOURCE_ID)) map.removeSource(SOURCE_ID);
        return;
      }
      const source = map.getSource(SOURCE_ID) as GeoJSONSource | undefined;
      if (source) source.setData(points);
      else map.addSource(SOURCE_ID, { type: "geojson", data: points });
      if (!map.getLayer(LAYER_ID)) map.addLayer({
        id: LAYER_ID,
        type: "circle",
        source: SOURCE_ID,
        paint: {
          "circle-color": [
            "match", ["get", "status"],
            "Destroyed", "#a93645",
            "Damaged", "#d18b32",
            "#7d858b",
          ],
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 3.5, 14, 7],
          "circle-stroke-color": "#fffdf8",
          "circle-stroke-width": 1.5,
        },
      });
      map.setLayoutProperty(LAYER_ID, "visibility", visible ? "visible" : "none");
    };

    sync();
    map.on("style.load", sync);
    return () => {
      map.off("style.load", sync);
      if (map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
      if (map.getSource(SOURCE_ID)) map.removeSource(SOURCE_ID);
    };
  }, [map, points, visible]);
}
