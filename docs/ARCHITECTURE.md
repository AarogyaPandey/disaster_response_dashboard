# Architecture and roadmap

## Goal

A professional research and disaster-response analytics portal, initially targeting the August 2026 Bhotekoshi–Trishuli cascading event. This is not a flood alert service or hydraulically modelled flood-depth animation.

## Why a hybrid stack?

The course proposal explicitly requires original analysis in **R** and an **R Shiny** interface. A professional multipage React web frontend and optional Python API support long-term design and extension. The original R analysis remains an auditable, independent tool. The small Shiny explorer can be run by the instructor without the frontend.

```text
Source archive [immutable, date-stamped] -> QA/CRS/geometry checks
    -> R sf analysis -> processed GeoJSON / CSV -> Python FastAPI -> React UI
                      \-> R Shiny explorer
External Open-Meteo ----> Python proxy (timeout and errors) -> weather panel
Future: PostgreSQL/PostGIS, event catalogue, raster tiles, validated ML layers
```

## Research novelty (proposed, not claimed proven)

Coverage-aware river-reach comparisons: distinguish mapped positive impact, analysed unaffected area, and unobserved area; intersect pre-event assets; normalize exposure and present uncertainty/provenance. A research gap requires a real structured literature review before claiming novelty in a publication.

## Interface contract

- Five navigable pages: Overview, Map explorer, Spatial analytics, Data library, Methodology
- `Manrope` headings, `DM Sans` reading text, subdued slate/teal palette, warm impact accent
- Maps: Carto raster base, accessible legends, no misleading flood layer, north/reset controls
- MapLibre supports pitch (pseudo-3D perspective). **True elevation terrain** needs an audited DEM tile source and is intentionally not enabled yet.
- Uploaded GeoJSON is only a local preview; shapefile ZIP is read ephemerally by Python and returned as GeoJSON. This does not update research layers.
- Popups, when added, should live within the map's isolated stacking context; map controls and overlays must have explicit stacking priorities.
- Dates use ISO 8601. Weather UTC metadata must be explicit.

## Milestones

1. **M0 scaffold** — the current code. Core navigation, basemap, upload preview, weather requests, API, R analysis, R Shiny stub. No invented metrics.
2. **M1 evidence pipeline** — download real UNOSAT footprint and coverage, pre-event OSM, validate schemas, QA-derived reach corridor, run R. Add layer endpoints and georeferenced provenance.
3. **M2 analytical depth** — measured comparison tables, downstream profile, selection linking, export, optional DEM and Copernicus damage comparison. Validate cross-reach uniqueness.
4. **M3 production** — PostGIS migrations, user roles and controlled uploads, persisted layer catalogue, caching, Cloud Optimized GeoTIFF/PMTiles, index tuning and deployment tests.
5. **M4 research expansion** — validated susceptibility/uncertainty surfaces from independent ML project, additional events, controlled scenario displays. No real-time warning without independent validation and operational approvals.

## Reference inspirations

- USGS National Water Dashboard: https://dashboard.waterdata.usgs.gov/
- Copernicus Global Flood Awareness System: https://global-flood.emergency.copernicus.eu/
- Copernicus Emergency Mapping: https://rapidmapping.emergency.copernicus.eu/
- MapLibre GL JS: https://maplibre.org/maplibre-gl-js/docs/
- Open-Meteo: https://open-meteo.com/en/docs/
