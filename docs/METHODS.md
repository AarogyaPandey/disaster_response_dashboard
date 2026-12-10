# Methods and interpretation

## Reproduce the reach analysis

Install the pinned R environment, then run `make reproduce` from the project
root. The target checks the source manifest and reviewed reach geometry before
running `analysis/R/01_exposure_analysis.R`. The R analysis uses `sf` for
geometry validation, projection, intersection, and clipping; `dplyr` for
table assembly; and `terra` for raster summaries. Its outputs are CSV and
GeoJSON reach tables, corridor summary, data dictionary, and provenance JSON
under `data/processed/`.

The analysis requires the distinct UNOSAT observed-impact and satellite
analysis-coverage layers, reviewed non-overlapping approximately 5 km reaches,
and historical pre-event OSM building and road assets. It rejects missing,
invalid, duplicate-ID, or overlapping inputs rather than filling gaps with
invented values. The R script measures area and distance in EPSG:32645.

## Exposure metrics

- Mapped impact area is `area(reach ∩ coverage ∩ impact)`, converted to
  hectares. Coverage is `100 * area(reach ∩ coverage) / area(reach)`.
- Building exposure counts assessed unique input features intersecting mapped
  impact. The building share is `100 * exposed / assessed`.
- Exposed road length is the length of the union of clipped road geometries
  intersecting mapped impact. The length share divides it by unioned road
  length within assessed coverage.
- Road-way exposure is separately counted from unique OSM `asset_id` ways
  touching assessed coverage and mapped impact. Its interval applies to this
  count share, not the continuous road-length share.
- Normalized indicators divide exposed buildings, impact hectares, and
  exposed road kilometres by the reviewed channel kilometres for that reach.
- Terrain summaries use `terra` zonal extraction over the reviewed reach
  polygons. Elevation is reported as mean, minimum, and maximum; slope,
  valley width, and channel gradient are reported as means. They are context,
  not flood depth or damage.

## Wilson 95% intervals

Building and road-way count proportions use the Wilson score interval. For
success count `x`, denominator `n`, and `z = 1.959964`, let `p = x/n`,
`d = 1 + z²/n`, `c = (p + z²/(2n))/d`, and
`h = z * sqrt(p(1-p)/n + z²/(4n²))/d`. The reported bounds are
`100 * max(0, c-h)` and `100 * min(1, c+h)`. A zero or missing denominator
produces missing bounds. Smaller denominators yield wider intervals; this
does not make the underlying inventory complete or unbiased.

## Coverage sensitivity

The dashboard compares building-share and exposed-building rankings after
including reaches at minimum coverage thresholds of 50%, 75%, and 90%. The
comparison is descriptive: each threshold can contain a different set of
reaches. The main coverage slider remains a separate view filter and does not
recalculate Moran’s I.

## Relating corridor results to UNOSAT headline values

The source manifest records approximately 37.35 km² of mapped impact and
363.01 km² of satellite analysis coverage. The reviewed 17-reach corridor
covers 234.48 km²; the R result reports 2,019.78 ha (about 20.20 km²) of
impact inside the assessed corridor and 91.84% area coverage. The impact area
is therefore spatially clipped to the reach corridor and assessed portions,
not the full UNOSAT product.

The corridor asset assessment uses the pre-event OpenStreetMap snapshot at
2026-08-25T18:14:59Z and counts only assets in assessed reach portions. It
reports 3,088 potentially exposed of 27,106 assessed buildings and 97.31 km
of exposed OSM roads. UNOSAT’s approximately 5,000 buildings and 120 km of
roads are not established in this repository as like-for-like counts from
the same inventory, geography, or denominator. The available data support
the differences in extent, OSM source/date, and coverage scope above; they
do not establish how much each factor explains the residual building or road
count difference. Do not infer a cause beyond those documented facts.

## Historical weather context and limitations

Open-Meteo historical precipitation and temperature are model/reanalysis
context, not observations, causal attribution, a real-time prediction, or a
warning. A satellite-mapped intersection is potential exposure, not verified
damage. Areas outside analysis coverage are unknown, never labelled
unaffected. The model-validation polygon subset uses 8,337 buildings; the
corridor assessment uses 27,106 assessed buildings. These denominators must
not be combined.

## Provenance

The reproducibility output contains source URLs and dates from the UNOSAT and
OSM manifests, reviewed-reach source details, SHA-256 checksums for input
layers and terrain rasters, and the processing script and CRS. The published
results are only reproducible for those exact local inputs and their recorded
checksums.
