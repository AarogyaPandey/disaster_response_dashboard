# River exposure and spatial analysis

From the repository root, run the source check and confirm readiness. Then run the R script. Existing local inputs and the reviewed reach file can be reused.

```powershell
python -m analysis.python.pipeline status
Rscript analysis/R/01_exposure_analysis.R
python -m uvicorn backend.app.main:app --reload --port 8000
```

In a second terminal run `cd frontend` and `npm run dev`. Refresh the browser after regenerating outputs. The R script needs sf, dplyr and jsonlite. It writes the reach CSV and GeoJSON, classified footprints, clipped exposed roads and a corridor summary under data/processed. Regenerate these together after input changes.

## Demonstration

1. Open Map → Flood. Compare coverage and mapped impact. Gray reaches have no estimate for the selected indicator. Coverage itself can be zero.
2. Select R010 and Explore 3D buildings. Try the satellite basemap and Mountain terrain. Zoom 12 reveals footprints. Heights are a uniform illustrative 7 m. AWS Terrarium elevation and basemaps require internet. Terrain exaggeration is 1. No flood depth or measured building height is implied.
3. Click a building or road. Red buildings overlap mapped impact within the assessed corridor. Teal footprints intersect coverage without a mapped impact intersection. Gray means outside coverage. Orange lines are the overlapping road portions. A classified footprint retains its full outline. Disable ML susceptibility for exposure popups.
4. Open Analytics. Select an indicator, click a bar or reach ID, export the CSV, or choose Present results. Arrow keys advance the presentation. Escape closes it.
5. Compare Global Moran’s I and adjusted local patterns. Read the coverage column before interpreting a reach. Administrative navigation and uploaded overlays do not recalculate these reach statistics.

## Calculations and limits

R measures in WGS 84 / UTM zone 45N. Coverage is assessed corridor area divided by total corridor area. Each reach uses only its intersection with satellite coverage. Buildings count by footprint intersection, including boundary contact. Roads use dissolved clipped line lengths. The corridor card counts each exposed asset ID once. A footprint spanning two reaches can appear in both rows. Missing denominators yield unavailable percentages. Tracks and service roads are included. Bridges, tunnels, small overlaps and mapping gaps require separate review.

Building exposure percentage is the prespecified spatial variable. Consecutive IDs define upstream and downstream neighbours with row-standardized weights. Missing rates break adjacency. Isolates are excluded. Fewer than five eligible reaches or constant rates suppress inference. The global statistic uses 9,999 random permutations with seed 20260826 and a two-sided distance from the permutation expectation. Local I uses population-standardized rates. Exact conditional tests hold the focal rate fixed, enumerate possible neighbour sets and compare absolute deviations from their conditional mean. Benjamini–Hochberg adjustment covers eligible local tests. Only q ≤ 0.05 receives a quadrant label. This short sequence has low power and uneven denominators. Lack of significance does not establish spatial independence.

Sources include [UNOSAT satellite interpretation](https://doi.org/10.63253/1y26ihdq), [© OpenStreetMap contributors, ODbL 1.0](../data/raw/README.md), the supplied river centreline and [Mapzen terrain tiles](https://registry.opendata.aws/terrain-tiles/). The HOT footprint and ML susceptibility remain separate optional comparisons.

Run `Rscript tests/test_river_moran.R`, `python -m pytest -q` and `npm run build` (inside frontend for npm) to check the implementation.
