import { useEffect, useState } from "react";
import { Notice, SectionHead } from "../../components/UI";
import FloodResearchInsights from "../../components/FloodResearchInsights";
import { fetchFloodEvent, type FloodEvent } from "../../lib/flood";

export default function ModelValidation() {
  const [event, setEvent] = useState<FloodEvent>();
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetchFloodEvent(controller.signal)
      .then(setEvent)
      .catch(() => {
        if (!controller.signal.aborted) setError("Model validation metadata is unavailable.");
      });
    return () => controller.abort();
  }, []);

  return (
    <div className="analytics-tab-content">
      <section className="analytics-intro">
        <SectionHead
          title="Flood susceptibility model validation"
          subtitle="Spatial cross-validation and mapped-event overlap are distinct from the reach-level corridor exposure analysis."
        />
      </section>
      {error && <p role="alert">{error}</p>}
      {event && (
        <div className="analytics-validation-grid">
          <article className="analytics-validation-card">
            <span>Spatial CV · PR-AUC</span>
            <strong>{event.model_metrics.spatial_cv_pr_auc.toFixed(3)}</strong>
            <small>{event.model_metrics.validation}</small>
          </article>
          <article className="analytics-validation-card">
            <span>Validation polygon subset</span>
            <strong>{event.building_validation.polygon_buildings_used_for_overlap_validation.toLocaleString()}</strong>
            <small>Polygon footprints used in the overlap validation subset</small>
          </article>
          <article className="analytics-validation-card">
            <span>Mapped-footprint intersections</span>
            <strong>{event.building_validation.footprint_intersected_buildings.toLocaleString()}</strong>
            <small>Potential overlap; not verified damage</small>
          </article>
        </div>
      )}
      <FloodResearchInsights />
      <Notice>
        The validation subset is not the 27,106-building corridor assessment
        denominator. Its 8,337 polygon buildings and mapped-footprint
        intersections must not be added to or substituted for corridor totals.
      </Notice>
    </div>
  );
}
