import { useEffect, useState } from "react";

type Provenance = {
  sources: {
    unosat: {
      citation: string;
      source_urls: Record<string, string>;
      observation_dates: string[];
      source_archive_sha256: Record<string, string>;
    };
    openstreetmap: {
      source_url: string;
      snapshot_utc: string;
      license: string;
    };
    reach_geometry: {
      source: string;
      source_sha256: string;
      review_date: string;
      method: string;
    };
  };
  input_sha256: Record<string, string>;
};

export default function ReachSourcesPanel({ reachId }: { reachId: string }) {
  const [provenance, setProvenance] = useState<Provenance>();
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/exposure/provenance", { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.detail || "Provenance is unavailable.");
        setProvenance(result as Provenance);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "Provenance is unavailable.");
        }
      });
    return () => controller.abort();
  }, [reachId]);

  return (
    <details className="analytics-sources">
      <summary>Sources and method for {reachId}</summary>
      {error && <p role="alert">{error}</p>}
      {provenance && (
        <div className="analytics-source-content">
          <h3>Observed event and analysis coverage</h3>
          <p>
            {provenance.sources.unosat.citation} · Observations on{" "}
            {provenance.sources.unosat.observation_dates.join(", ")}.
          </p>
          <ul>
            {Object.entries(provenance.sources.unosat.source_urls).map(([name, url]) => (
              <li key={name}><a href={url} target="_blank" rel="noreferrer">{name} source archive</a></li>
            ))}
          </ul>
          <h3>Infrastructure and reach geometry</h3>
          <p>
            <a href={provenance.sources.openstreetmap.source_url} target="_blank" rel="noreferrer">
              OpenStreetMap snapshot
            </a>{" "}
            at {provenance.sources.openstreetmap.snapshot_utc} ·{" "}
            {provenance.sources.openstreetmap.license}.
          </p>
          <p>
            Reach geometry reviewed {provenance.sources.reach_geometry.review_date};
            {" "}{provenance.sources.reach_geometry.method}.
          </p>
          <p>
            Processing uses `analysis/R/01_exposure_analysis.R`; intersections indicate
            potential exposure, not verified damage. Areas outside satellite coverage
            are unknown, not unaffected.
          </p>
          <details>
            <summary>Input SHA-256 checksums</summary>
            <dl>
              {Object.entries(provenance.input_sha256).map(([path, checksum]) => (
                <div key={path}>
                  <dt>{path}</dt>
                  <dd><code>{checksum}</code></dd>
                </div>
              ))}
            </dl>
          </details>
        </div>
      )}
    </details>
  );
}
