# Reach results data dictionary

The authoritative reach table is generated from the reviewed inputs by
`analysis/R/01_exposure_analysis.R`. Area and length calculations use
EPSG:32645. Exposure means potential spatial overlap, not verified damage.
Missing or unobserved values remain null.

| Column | Unit | Formula / meaning | Source |
|---|---|---|---|
| `reach_id` | ID | Stable ID from reviewed reach geometry. | `data/raw/reaches.geojson` |
| `channel_km` | km | Reviewed channel length assigned to the reach. | `data/raw/reaches.geojson` |
| `area_ha` | ha | Area of reach intersected with both observed coverage and impact. | UNOSAT `impact.geojson`, `coverage.geojson` |
| `coverage_pct` | % | `100 * area(reach ∩ coverage) / area(reach)`. | Reach geometry and UNOSAT coverage |
| `observed_buildings` | footprints | Building footprints intersecting the assessed part of the reach. | Pre-event OSM buildings and UNOSAT coverage |
| `buildings_exposed` | footprints | Assessed footprints intersecting mapped impact. | Pre-event OSM buildings and UNOSAT impact |
| `building_exposure_pct` | % | `100 * buildings_exposed / observed_buildings`. | Derived from the preceding counts |
| `building_exposure_ci_lower_pct`, `building_exposure_ci_upper_pct` | % | Lower and upper 95% Wilson bounds for the building count proportion. | Derived from building counts |
| `observed_road_km` | km | Unioned road length in the assessed part of the reach. | Pre-event OSM roads and UNOSAT coverage |
| `roads_exposed_km` | km | Unioned road length intersecting mapped impact. | Pre-event OSM roads and UNOSAT impact |
| `road_exposure_pct` | % of length | `100 * roads_exposed_km / observed_road_km`. | Derived from the preceding lengths |
| `road_assets_assessed`, `road_assets_exposed` | OSM ways | Unique source road ways intersecting assessed reach, and the subset intersecting impact. These are counts, not length. | Pre-event OSM roads, coverage, and impact |
| `road_asset_exposure_pct` | % of ways | `100 * road_assets_exposed / road_assets_assessed`. | Derived from road-way counts |
| `road_asset_exposure_ci_lower_pct`, `road_asset_exposure_ci_upper_pct` | % | Lower and upper 95% Wilson bounds for the road-way count proportion. They do not describe the road-length percentage. | Derived from road-way counts |
| `buildings_exposed_per_channel_km` | footprints/km | `buildings_exposed / channel_km`. | Derived reach values |
| `impact_ha_per_channel_km` | ha/km | `area_ha / channel_km`. | Derived reach values |
| `roads_exposed_km_per_channel_km` | km/km | `roads_exposed_km / channel_km`. | Derived reach values |
| `elevation_mean_m`, `elevation_min_m`, `elevation_max_m` | m | Mean, minimum, and maximum valid elevation raster cells inside the reach. | `data/ml_2026/predictors/elevation.tif` |
| `slope_mean_deg` | degrees | Mean valid slope raster value inside the reach. | `data/ml_2026/predictors/slope_deg.tif` |
| `valley_width_mean_m` | m | Mean valid valley-width raster value inside the reach. | `data/ml_2026/predictors/valley_width_m.tif` |
| `channel_gradient_mean` | ratio | Mean valid channel-gradient raster value inside the reach. | `data/ml_2026/predictors/channel_gradient.tif` |
| `local_i` | dimensionless | Local standardized exposure rate multiplied by its spatial lag. | `analysis/R/river_moran.R` |
| `local_p`, `local_q` | probability | Conditional local permutation p-value and Benjamini-Hochberg adjusted value. | `analysis/R/river_moran.R` |
| `cluster` | category | Local Moran category; “Not significant” is not evidence of no pattern. | `analysis/R/river_moran.R` |

`data/processed/data_dictionary.csv` is regenerated with the tables for
download. `data/processed/provenance.json` records source URLs, dates,
manifests, and SHA-256 checksums for the inputs used.

Buildings crossing reach boundaries can appear in more than one reach. Do not
sum reach-level building counts to create a corridor total; the corridor
summary independently counts unique footprints. Areas outside satellite
analysis coverage are unknown, not unaffected.
