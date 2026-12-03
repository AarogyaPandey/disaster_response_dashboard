# FloodScope Nepal

**A coverage-aware flood impact and infrastructure exposure intelligence portal.** The first research event is the 26 August 2026 Bhotekoshi–Trishuli cascading disaster in Nepal. The system is designed to evolve into a modular, multipage geospatial decision-support product.

> **Research prototype, not an operational alert system.** No map layer or statistic is presented as verified flood damage unless supported by documented source data and a reproducible analysis. The Map page separates live weather context from a retrospective 2026 XGBoost susceptibility layer and historical mapped footprint. These are not operational forecasts.

## First prototype

- React / TypeScript / Vite with professional multipage design and Lucide React icons
- MapLibre map, persistent light/dark basemaps, source-backed administrative filters, weather Point/Grid views, user GeoJSON and zipped shapefile preview
- FLOOD view: 2026 historical mapped extent, 30 m XGBoost susceptibility raster tiles, class identification and sourced validation indicators
- Spatial analytics dashboard wired to real computed reach outputs; no example/fake exposure values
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

### 3. R statistical analysis (course requirement)

```r
install.packages(c('sf', 'dplyr', 'jsonlite', 'shiny', 'leaflet', 'ggplot2'))
```

Copy vetted source layers with the required schema into `data/raw/` (see `docs/DATA_CONTRACT.md`), then from project root:

```bash
Rscript analysis/R/01_exposure_analysis.R
Rscript -e 'shiny::runApp("analysis/shiny")'
```

The analysis intentionally fails with a readable list of missing datasets until input data are supplied. It writes `data/processed/reach_statistics.geojson` and `reach_statistics.csv` only after performing the spatial calculations. The web API loads the GeoJSON dynamically.

### 4. Tests

```bash
pip install pytest
pytest -q
cd frontend && npm run build
```

## Project structure

```text
frontend/              React interface, MapLibre, analytics
backend/app/           FastAPI geospatial and weather endpoints
analysis/R/            Authoritative R spatial-statistics scripts
analysis/shiny/        R Shiny research explorer
 data/raw/             Immutable raw sources (gitignored)
 data/processed/       Reproducible outputs (gitignored)
docs/                  Architecture, data contract, caveats
 tests/                API regression checks
```

## Retrospective Flood view (2026)

The source-verified compact ML artifacts from the Practical ML repository are included under `data/ml_2026/` with their original model-output provenance. The Python backend serves transparent, on-demand 30 m classification tiles, mapped flood extent geometry and real spatial-validation statistics. See [Map v0.9 technical notes](docs/MAP_WORKSPACE_V0.9.md).

The historical model map is **not** a forecast, hydraulic inundation/depth result or substitute for the R-based coverage-aware reach analysis.

## What still needs real data?

`impact.geojson`, `coverage.geojson`, `reaches.geojson`, `buildings.geojson`, `roads.geojson`. Source catalogues have been identified; feature schema and coverage must be verified against downloads before scientific metrics are reported. A reach segmentation and QA workflow must also be implemented for the real centreline. See [data contract](docs/DATA_CONTRACT.md).

## Source references

- [UNOSAT flood extent](https://doi.org/10.63253/1y26ihdq)
- [Pre-event Nepal OSM extracts](https://download.geofabrik.de/asia/nepal.html)
- [Copernicus Emergency Mapping](https://rapidmapping.emergency.copernicus.eu/)
- [Open-Meteo Historical Weather API](https://open-meteo.com/en/docs/historical-weather-api)

## GitHub contribution workflow

Work in `develop`; merge to protected `master` only after quality checks and review. Avoid committing data files or publishing sensitive assessments without provenance/licensing checks.
