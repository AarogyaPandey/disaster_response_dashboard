# FloodScope Nepal

[River exposure, 3D map, spatial statistics and presentation guide](docs/FLOOD_EXPLORER.md)

**A coverage-aware flood impact and infrastructure exposure intelligence portal.** The first research event is the 2026-08-26 UTC Bhotekoshi–Trishuli cascading disaster in Nepal. The system is designed to evolve into a modular, multipage geospatial decision-support product.

> **Research prototype, not an operational alert system.** No map layer or statistic is presented as verified flood damage unless supported by documented source data and a reproducible analysis. The Map page separates live weather context from a retrospective 2026 XGBoost susceptibility layer and historical mapped footprint. These are not operational forecasts.

## First prototype

- React / TypeScript / Vite with professional multipage design and Lucide React icons
- Map workspace with Event, Weather, Layers and Tools sections; historical rainfall context, editable study overlays and user GeoJSON/shapefile layers
- MapLibre with persistent light/dark basemaps, source-backed administrative filters, weather Point/Grid views and UTC forecast controls
- FLOOD view: 2026 historical mapped extent, 30 m XGBoost susceptibility raster tiles, class identification and sourced validation indicators
- On-demand HAND, TWI, log(SPI), elevation, slope, channel-distance, curvature, vegetation and land-cover predictor overlays
- Spatial analytics dashboard wired to real computed reach outputs; no example/fake exposure values
- Research charts for spatial model comparison, fold stability, susceptibility validation and clearly qualified SHAP importance
- R `sf`/`dplyr` coverage-aware exposure analysis and a standalone R Shiny explorer for the course
- FastAPI proxy for Open-Meteo current and historical weather (ISO dates and UTC time)
- Data catalogue and methodological safeguards

## Quick start (VS Code)

### 1. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173**. The portal works as a basemap and interface shell before real source layers are prepared. API-backed features need the backend below.

### 2. Python backend

From project root:

```bash
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
pip install -r backend/requirements.txt
uvicorn backend.app.main:app --reload --port 8000
```

API documentation: http://localhost:8000/docs

### 3. Coverage-aware reach source preparation (Python)

**Do not run the R exposure analysis before the mandatory sources pass QC.**

```bash
# Validate your newly added river and observed-status point shapefiles
python -m analysis.python.pipeline project-assets

# Generate draft 5-km reach polygons from the actual river centreline
python -m analysis.python.pipeline project-assets --generate-reaches

# Reports remaining mandatory sources and manual QA blockers (exit code 2 if not ready)
python -m analysis.python.pipeline status

# Download the TWO independent UNOSAT official source archives
python -m analysis.python.pipeline unosat --download

# If using a different line, the separate `reaches` command still accepts its path.
```

The committed `building_and_river` centreline is now the initial georeferenced source, but manual approval of the 17 draft reach boundaries is still required. The accompanying `observed_building_status` data contains points, not polygon footprints, and does not establish pre-event asset history. Date-stamped pre-event OSM buildings/roads and their
`osm_source_manifest.json` are also mandatory. See
[Phase 2 preparation](docs/REACH_EXPOSURE_PHASE2.md), including official
UNOSAT source downloads and manual review requirements.

### 4. R statistical analysis (course requirement)

The R environment is pinned in `renv.lock`. From the project root, initialize
or restore it and reproduce the tables with these Windows PowerShell commands:

```powershell
Rscript -e "install.packages('renv'); renv::restore()"
python -m analysis.python.pipeline status
Rscript analysis/R/01_exposure_analysis.R
```

The target first checks input readiness and reviewed 5 km reach geometry, then
validates, projects, clips, and summarizes the supplied sources. It fails
explicitly when mandatory inputs or terrain rasters are missing. Generated
reach tables, the corridor summary, data dictionary, and provenance are
written under `data/processed/`. If `make` is installed, `make reproduce` runs
the same two commands. See [methods](docs/METHODS.md) and the
[data dictionary](docs/DATA_DICTIONARY.md).

### 5. Tests

```bash
python -m pip install -r backend/requirements.txt
python -m pytest -q
cd frontend
npm test
npm run build
```

### Reproduce everything

After restoring the pinned R environment, run the two commands in section 4
(or `make reproduce` where GNU Make is installed) for the source readiness
gate and complete R exposure/terrain analysis. This regenerates
`reach_statistics.csv`, `reach_statistics.geojson`, the corridor summary,
`data_dictionary.csv`, and `provenance.json` from the exact inputs whose
checksums are recorded in the provenance output. Run
`Rscript tests/test_exposure_analysis.R` to check the Wilson intervals and
normalized exposure formulas. The readiness command does not download,
repair, or invent source data.

## Project structure

```text
frontend/              React interface, MapLibre, analytics
backend/app/           FastAPI geospatial and weather endpoints
analysis/R/            Authoritative R spatial-statistics scripts
analysis/python/       UNOSAT import, river segmentation, source QA
analysis/shiny/        R Shiny research explorer
 data/raw/             Immutable raw sources (gitignored)
 data/processed/       Reproducible outputs (gitignored)
docs/                  Architecture, data contract, caveats
 tests/                API regression checks
```

## Retrospective Flood view (2026)

The source-verified ML artifacts from the Practical ML repository are included under `data/ml_2026/` with their source commit and variable mappings documented alongside the data. The Python backend serves transparent, on-demand 30 m susceptibility and terrain-predictor tiles, mapped flood extent geometry and validation summaries. Analytics includes model benchmarks, no-downstream spatial-fold sensitivity, cell/building class validation and a SHAP chart explicitly marked as a pre-ablation artifact. See [Map v0.9 technical notes](docs/MAP_WORKSPACE_V0.9.md).

The dashboard opens directly to the retrospective Event brief on Esri World
Imagery, zooms to the event corridor after metadata loads, and shows the
historical mapped footprint by default. The Layers section lets users adjust
study overlays. The source-coded observed-status point inventory is retained
for research audit but is not shown as candidate review locations because its
status labels are strongly associated with original geometry type and are not
field-verified damage. The Weather section includes Open-Meteo historical
rainfall context for the event window; it does not attribute or predict
flooding. Analytics is split into linked
Overview, Exposure by Reach, Model Validation and Spatial Pattern views.

The historical model map is **not** a forecast, hydraulic inundation/depth result or substitute for the R-based coverage-aware reach analysis.

## What still needs real data?

Prepare `impact.geojson`, `coverage.geojson` and the reviewed `reaches.geojson` locally. The [historical OSM inventory](data/raw/README.md) includes building footprints, road lines and their manifest. Run the source checks before analysis. See the [data contract](docs/DATA_CONTRACT.md).

## Source references

- [UNOSAT flood extent](https://doi.org/10.63253/1y26ihdq)
- [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0. See the [historical extract and attribution](data/raw/README.md).
- [Copernicus Emergency Mapping](https://rapidmapping.emergency.copernicus.eu/)
- [Open-Meteo Historical Weather API](https://open-meteo.com/en/docs/historical-weather-api)

## GitHub contribution workflow

Work in `develop`; merge to protected `master` only after quality checks and review. Avoid committing data files or publishing sensitive assessments without provenance/licensing checks.

## Inspected source layers

The user-supplied `data/building_and_river/` folder contains a single ~81.509 km EPSG:32645 3D river centreline and 11,564 EPSG:4326 PointZ observed-building-status features. These can be audited via `python -m analysis.python.pipeline project-assets`; see [source-asset audit](docs/PROVIDED_SOURCE_ASSET_AUDIT.md). The status point layer is not a footprint polygon or a pre-event OSM asset inventory.
