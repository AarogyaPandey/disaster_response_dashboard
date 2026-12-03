# Prototype validation — 2026-12-02

## Completed

- Reviewed the original R proposal supplied in this project and translated the stated requirements into an independent R analysis and Shiny app.
- Confirmed repository is empty via GitHub connector; attempted write received `403 Resource not accessible by integration`. This version is provided as a local source archive rather than falsely claiming a remote commit.
- Compiled backend Python modules with `python -m compileall`.
- Automated API tests: **4 passed** (`pytest -q tests/test_api.py`).
- GeoJSON preview checks request FeatureCollection and caps feature count; ZIP shapefile preview is API-side with file size, entry count, path and CRS checks.
- No fabricated statistical values or flood geometry included.

## Not yet validated

- `npm install` did not finish because dependency fetching timed out in this execution environment. The TypeScript/React production build is not yet verified; run `npm install && npm run build` in VS Code and fix any issues surfaced.
- R is not installed in the build environment. The R script and Shiny app were authored but not executed; test on a machine with R and packages installed.
- Full UNOSAT and pre-event OSM datasets not downloaded/inspected; attribute schemas, footprint and coverage alignment, and flood observation metadata require confirmation.
- The `reaches.geojson` segmentation QA workflow remains a separate M1 milestone and is not automated in this scaffold.
- Live Open-Meteo historical/current responses not tested in a network-connected backend.
- Map basemap tiles require connectivity. True 3D DEM terrain and depth animation are not implemented.
- Browser visual QA and cross-device accessibility audit require local frontend execution.

## Important scientific review item

The current reach statistics count a building in each reach that it intersects. This is acceptable for a reach-level rate when clearly labelled, but the sum of reach counts is **not** a corridor-unique building count. Before publishing a corridor total, implement a deterministic reach assignment (e.g., centroid-based) and cross-check asset IDs. Source road lines also need topological deduplication. This is documented in the data contract.
