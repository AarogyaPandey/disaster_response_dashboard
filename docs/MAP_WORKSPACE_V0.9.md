# FloodScope Map v0.9 — Retrospective Flood Layer

## Purpose and scope
The 2026 historical Flood tab is the initial map experience and an
**additional** visualization in support of the approved course proposal:
coverage-aware 5 km river-reach comparison of
observed impacts and mapped building/road exposure. The authoritative R course
analysis remains `analysis/R/01_exposure_analysis.R` with input contract
`docs/DATA_CONTRACT.md`. The Flood tab does not replace this analysis or
claim to provide complete reach-specific observations.

### What is implemented now
- The map opens on Esri World Imagery, fits the Bhotekoshi–Trishuli event bounds
  when its metadata loads, and shows the HOT historical footprint and 30 m
  model-susceptibility classes by default. The footprint fill recedes beneath
  the class colors while its blue outline remains visible; turning the model
  layer off restores the footprint fill. The two layers represent independent
  historical mapping and retrospective modelled susceptibility, not a forecast.
  Weather Monitor/Forecast remain one-click modes.
- The primary navigation is Map, Analytics and Data library. The placeholder
  Overview page was removed; study context and sourced validation indicators
  now appear in the Flood map panel. Methods and interpretation safeguards
  remain accessible from the Data library.
- Temperature grid uses more saturated, perceptually ordered cold/warm colors
  and a higher but still translucent fill opacity. Point and grid legend use
  the same ramp. Source values, coordinates, filtering and forecast playback
  remain calculated in Python.
- Geographic Filter button is shifted toward the right map rail. Clicking
  opens a vertical four-level selection with the existing searchable/cascading
  province/district/municipality/ward controls; the right-hand controls and
  map viewport remain accessible.
- A new **FLOOD** tab shows two distinct, optional layers:
  1. XGBoost 2026 retrospective categorical susceptibility at **30 m**, served
     from the exact georeferenced EPSG:32645 class raster with on-demand
     transparent PNG XYZ tiles (Python rasterio + PIL). Categories are 1–5,
     matched to the original 0–1 output class intervals. Outside the model
     domain, tiles are **transparent**, not "low risk."
  2. HOT historical mapped event extent, transformed from its declared
     original EPSG:32645 geometry to WGS84 by GeoPandas, drawn as a distinct
     blue outline with faint fill; not labelled an independently confirmed
     damage or depth footprint.
- Map clicks in the Flood view return the **actual cell category** from the
  source raster via `GET /api/flood/identify`. The popup shows its class
  interval rather than inventing a precise 30 m flood probability.
- The Flood panel can render the source-backed HAND, TWI, log(SPI), elevation,
  slope, channel-distance, channel-gradient, valley-width, curvature, NDVI and
  categorical WorldCover layers. Continuous display ranges use the sampled
  2nd–98th percentiles; the source raster values remain unchanged. The model
  layer can be switched off to inspect predictors clearly.
- Predictor controls and the Analytics link remain visible even if historical
  event metadata fails to load; the event card offers an explicit retry. The
  predictor/map controls are ordered before the longer reach-exposure controls
  so they are discoverable in the scrollable side panel.
- The small Flood panel displays the **spatial OOF validation PR-AUC** and
  the **footprint-intersected building count** from validated ML output tables,
  with explicit study scope and research-only status.
- Analytics includes mean ± standard deviation model-comparison metrics,
  five held-out no-downstream sensitivity folds, cell/building validation by
  susceptibility class, and terrain feature importance. The SHAP source is
  explicitly labelled as a pre-ablation artifact because it includes
  `downstream_km`, excluded from the final susceptibility model.
- The mountain toolbar control enables DEM-backed 3D terrain; the separate
  hillshade checkbox is a 2D relief overlay. Both the main map and the
  Analytics map use the same terrain control.
- Reach Analytics labels the 17 rows as sequential river reaches (not model
  folds), embeds the exposure map, and cross-filters its descriptive chart,
  scatter plot, table and reach polygons by minimum assessment coverage.
  Corridor summaries and R-computed Moran/local tests remain unchanged by the
  display filter.
- Building and road overlays use high-contrast casing, and map popups expose
  available OpenStreetMap tags, source timestamps, mapped-overlap status and
  reach statistics. An overlap is potential exposure, not verified damage.
- Building susceptibility symbology samples the 30 m XGBoost class raster at
  each footprint's representative point. It is a location-based overlay, not
  a building condition score; outside-domain and NoData footprints remain
  unclassified.
- Analytics offers an on-demand 3D terrain path preview sampled from the
  30 m `elevation.tif`: 181 positions along the digitized channel and a
  500 m-wide terrain strip. The moving marker indicates route position only.
  Terrain height and valley width are visually exaggerated; this is not
  simulated water, flood depth, or flow velocity. NoData terrain cells remain
  gaps rather than being filled with invented elevations.

## Source provenance and frozen outputs
Core event artifacts were sourced from commit
`d6a1f66bef1e885a2c210d888e12c47d879051c5` of
[AarogyaPandey/bhotekoshi-2026-flash-flood-ml](https://github.com/AarogyaPandey/bhotekoshi-2026-flash-flood-ml),
under `updated_code_block/`. Losslessly compressed predictor GeoTIFFs and
compact, source-value-preserving diagnostic CSV snapshots are also provided;
their source paths and any column reduction are recorded in the accompanying
data READMEs.

| Core dashboard asset | Upstream source |
| --- | --- |
| `susceptibility_class_2026_30m.tif` | `outputs/final_susceptibility/susceptibility_class_2026_30m.tif` |
| `final_model_metadata.json` | `outputs/final_susceptibility/final_model_metadata.json` |
| `susceptibility_class_summary.csv` | `outputs/final_susceptibility/susceptibility_class_summary.csv` |
| `table_model_performance.csv` | `outputs/publication/tables/table_model_performance.csv` |
| `building_validation_summary.csv` | `outputs/exposure_validation/building_validation_summary.csv` |
| `hot_flood_npl_flood_extent.geojson` | `data/raw/exposure/hot/hot_flood_npl_flood_extent.geojson` |
| `predictors/*.tif` | `data/processed/ml_predictors/` (losslessly compressed GeoTIFFs; see `data/ml_2026/predictors/README.md`) |
| `research/*.csv` | `outputs/final_model/`, `outputs/robustness/` and `outputs/exposure_validation/` (compact snapshots; see `data/ml_2026/research/README.md`) |

**Observed metrics from these outputs:** XGBoost spatial PR-AUC 0.963150;
95,093 training cells; 11,564 mapped buildings within the model domain;
8,337 polygon buildings in footprint-overlap validation; 1,384 buildings
intersecting the validated comparison footprint. None of these are estimates
for Nepal as a whole. The last number means *mapped polygon intersection*,
not independently confirmed damage.

The susceptibility class raster is produced using the final full-fit model,
not an out-of-fold prediction map. Report validation metrics separately from
that final model map. Model domain is the limited Bhotekoshi–Trishuli river
corridor; **do not extrapolate across Nepal or to future flood events.**

## API and modular implementation
- `backend/app/flood/catalog.py`: data contracts, immutable provenance,
  class palette, reports
- `backend/app/flood/tiles.py`: CRS-safe, nearest-neighbor categorical
  Web Mercator raster tile processing with transparent NoData
- `backend/app/flood/routes.py`: event, footprint, susceptibility and
  predictor tile, diagnostics, identify and reach-analysis status APIs
- `backend/app/main.py`: R-derived exposure, asset-layer, and DEM-sampled
  river-profile APIs
- `backend/app/weather_frames.py`: national weather interpolation and
  color scales, isolated from flood ML processing
- `frontend/src/lib/flood.ts`: typed HTTP client
- `frontend/src/components/MapView.tsx`: source/layer visibility rendering
- `frontend/src/pages/Explore.tsx`: flood predictor controls and map tabs
- `frontend/src/components/FloodResearchInsights.tsx`: sourced research charts
- `frontend/src/map-v9.css`: layout and cartography adjustments

The Flood XYZ tiles are created on demand for the visible map extent, avoiding
loading a full GeoTIFF or model into the client. Original class values always
use nearest-neighbor resampling; antialiasing is not treated as a model output.
The river profile endpoint samples the source elevation raster in its projected
CRS, then returns WGS84 centerline positions and nullable terrain-strip cells.
The profile is topographic context only; it is not a hydraulic model.
The raster and historic outline are cached and persist across light/dark
basemap changes without calling `setStyle()`.

## What remains for the course objective
The course proposal specifically calls for observed **reach-level** impact area,
roads and buildings, coverage-normalized exposure rates and reproducible R
statistical charts. Those values are **not** ready. They require:
1. A separate UNOSAT observed-area coverage polygon and its companion event
   impact polygon (not simply the HOT research footprint bundled here).
2. A source-dated pre-event OpenStreetMap building/road extract.
3. Nonoverlapping, validated ~5 km channel-segmented reach analysis units.
4. QA and run of `analysis/R/01_exposure_analysis.R`, followed by ingestion
   of `data/processed/reach_statistics.geojson`.
5. Avoid double counting buildings at reach boundaries; record denominator
   coverage, source dates, and the difference between exposure and damage.

Only after those steps should reach-specific exposure metrics be published.
A second downstream 2025 event or operational weather-to-flood forecast
is outside this initial release.

## Verification
`pytest -q tests` includes model source metadata, actual raster class/CRS,
PNG tile opacity, clicked 30 m class, footprint reprojection, and explicit
unavailable reach-metric status. Browser tests verify Flood view layer toggles,
independence from Monitor, and persistence through theme changes. View all
CI checks on the `develop` branch before merging to `master`.
