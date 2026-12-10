# River exposure and spatial analysis

From the repository root, run the source check and confirm readiness. Then run the R script. Existing local inputs and the reviewed reach file can be reused.

```powershell
python -m analysis.python.pipeline status
Rscript analysis/R/01_exposure_analysis.R
python -m uvicorn backend.app.main:app --reload --port 8000
```

In a second terminal run `cd frontend` and `npm run dev`. Refresh the browser after regenerating outputs. The R script needs sf, dplyr and jsonlite. It writes the reach CSV and GeoJSON, classified footprints, clipped exposed roads and a corridor summary under data/processed. Regenerate these together after input changes.

## Demonstration

1. Open Map → Event for the retrospective study brief. Open Layers to adjust susceptibility opacity, toggle the model or mapped footprint, choose a terrain predictor, and show candidate review points. Gray reaches have no estimate for the selected indicator. Coverage itself can be zero.
2. Select a reach and Explore 3D buildings. Try the satellite basemap and the mountain toolbar control for DEM-backed 3D terrain. The separate Mountain hillshade (2D) checkbox adds relief texture without raising the map. Zoom 10.5 or closer to reveal building footprints. Heights are a uniform illustrative 7 m; they are not measured building heights.
3. **Building colors** defaults to modelled susceptibility; switch to mapped flood overlap to compare observed intersections. Susceptibility colors use the 30 m XGBoost class at each footprint’s representative point: Very low, Low, Moderate, High or Very high. Gray means outside the model domain or no raster class—not very low. This is a grid-cell overlay, not a building condition or damage assessment. In overlap mode, coral means mapped impact, blue-green means no mapped overlap and ochre means outside assessment coverage. Muted outlines keep the 3D footprints distinct without a black casing; orange road sections overlap mapped impact.
4. Open Weather → Rainfall archive to review daily Open-Meteo reanalysis context from 2026-08-20 to 2026-08-28 UTC. It is context only and does not attribute or predict flooding. Open Analytics → Overview, Exposure by Reach, Model Validation or Spatial Pattern. Filter reaches by minimum coverage; this changes the descriptive chart, scatter plot, table and embedded map, but does not recalculate R-based spatial tests. The 17 rows are river reaches; model validation uses five separate spatial folds. Click a chart point or reach ID to open its map.
5. In Analytics, load the interactive 3D downstream terrain path. It samples the 30 m elevation raster around the mapped centerline and animates an amber route-position marker from Rasuwagadhi toward Galchhi. The marker moves in sync on the map, terrain and elevation profile. Use the labeled axes and endpoint names to read the profile; terrain relief and valley width are exaggerated. The marker is not water movement; depth and velocity are not simulated.
6. Compare Global Moran’s I and adjusted local patterns. Read the coverage column before interpreting a reach. The Geographic filter cascades from Province to District, Municipality and Ward; Monitor/Forecast weather responds to the selection. In Flood it only zooms/highlights the boundary: it does not clip the flood layers or recalculate exposure metrics.

## Calculations and limits

The optional candidate review layer contains only Damaged/Destroyed status
records from the supplied observed-status point inventory. They are source-coded
locations, not field-verified damage or an unbiased inspection list: status
labels are strongly associated with `source_geo`. The map inspector exposes
that provenance caveat alongside each selected point.

R measures in WGS 84 / UTM zone 45N. Coverage is assessed corridor area divided by total corridor area. Each reach uses only its intersection with satellite coverage. Buildings count by footprint intersection, including boundary contact. Roads use dissolved clipped line lengths. The corridor card counts each exposed asset ID once. A footprint spanning two reaches can appear in both rows. Missing denominators yield unavailable percentages. Tracks and service roads are included. Bridges, tunnels, small overlaps and mapping gaps require separate review.

Building exposure percentage is the prespecified spatial variable. Consecutive IDs define upstream and downstream neighbours with row-standardized weights. Missing rates break adjacency. Isolates are excluded. Fewer than five eligible reaches or constant rates suppress inference. The global statistic uses 9,999 random permutations with seed 20260826 and a two-sided distance from the permutation expectation. Local I uses population-standardized rates. Exact conditional tests hold the focal rate fixed, enumerate possible neighbour sets and compare absolute deviations from their conditional mean. Benjamini–Hochberg adjustment covers eligible local tests. Only q ≤ 0.05 receives a quadrant label. This short sequence has low power and uneven denominators. Lack of significance does not establish spatial independence.

Sources include [UNOSAT satellite interpretation](https://doi.org/10.63253/1y26ihdq), [© OpenStreetMap contributors, ODbL 1.0](../data/raw/README.md), the supplied river centreline, and the project’s documented 30 m elevation raster. The HOT footprint and ML susceptibility remain separate optional comparisons.

Run `Rscript tests/test_river_moran.R`, `python -m pytest -q` and `npm run build` (inside frontend for npm) to check the implementation.
