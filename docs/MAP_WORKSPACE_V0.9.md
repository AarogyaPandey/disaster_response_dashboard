# FloodScope Map v0.9 — Retrospective Flood Layer

## Purpose and scope
The 2026 historical Flood tab is an **additional** visualization in support of
the approved course proposal: coverage-aware 5 km river-reach comparison of
observed impacts and mapped building/road exposure. The authoritative R course
analysis remains `analysis/R/01_exposure_analysis.R` with input contract
`docs/DATA_CONTRACT.md`. The Flood tab does not replace this analysis or
claim to provide complete reach-specific observations.

### What is implemented now
- Sat/nav map opens Nepal as before. Weather Monitor/Forecast remain independent.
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
- The small Flood panel displays the **spatial OOF validation PR-AUC** and
  the **footprint-intersected building count** from validated ML output tables,
  with explicit study scope and research-only status.

## Source provenance and frozen outputs
All included source artifacts were copied byte-identically from commit
`d6a1f66bef1e885a2c210d888e12c47d879051c5` of
[AarogyaPandey/bhotekoshi-2026-flash-flood-ml](https://github.com/AarogyaPandey/bhotekoshi-2026-flash-flood-ml),
under `updated_code_block/`. The original filenames are preserved under
`data/ml_2026/` (except the original subdirectories are flattened).

| Dashboard asset | Upstream source |
| --- | --- |
| `susceptibility_class_2026_30m.tif` | `outputs/final_susceptibility/susceptibility_class_2026_30m.tif` |
| `final_model_metadata.json` | `outputs/final_susceptibility/final_model_metadata.json` |
| `susceptibility_class_summary.csv` | `outputs/final_susceptibility/susceptibility_class_summary.csv` |
| `table_model_performance.csv` | `outputs/publication/tables/table_model_performance.csv` |
| `building_validation_summary.csv` | `outputs/exposure_validation/building_validation_summary.csv` |
| `hot_flood_npl_flood_extent.geojson` | `data/raw/exposure/hot/hot_flood_npl_flood_extent.geojson` |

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
- `backend/app/flood/routes.py`: event, footprint, tile, identify and
  reach-analysis status APIs
- `backend/app/weather_frames.py`: national weather interpolation and
  color scales, isolated from flood ML processing
- `frontend/src/lib/flood.ts`: typed HTTP client
- `frontend/src/components/MapView.tsx`: source/layer visibility rendering
- `frontend/src/pages/Explore.tsx`: four-tab map controls
- `frontend/src/map-v9.css`: layout and cartography adjustments

The Flood XYZ tiles are created on demand for the visible map extent, avoiding
loading a full GeoTIFF or model into the client. Original class values always
use nearest-neighbor resampling; antialiasing is not treated as a model output.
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
