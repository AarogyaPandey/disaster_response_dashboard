# FloodScope Phase 2 — Reach exposure data preparation (v0.10)

This stage prepares **observed event extent, independent satellite analysis coverage,
georeferenced river-reach polygons and pre-event OSM baseline assets** for the
original R-course research question:

> How does observed flood impact and potential exposure of roads and buildings
> vary between approximately 5 km reaches of the Bhotekoshi–Trishuli corridor?

The operational unit is **observed satellite coverage inside a QA-reviewed
river-reach polygon**. A flood susceptibility model is a separate retrospective
context layer; its classes are **not** observed inundation, are **not** rainfall
forecast information and must never be used to construct event impact labels.

## Actual input audit (2026-12-03)

| Input | What is confirmed | Current processing status |
|---|---|---|
| Historical HOT mapped extent | Already copied under `data/ml_2026/`, from frozen Practical ML repo | Research context only, not a substitute for independent UNOSAT impact + coverage |
| UNOSAT observed mudflow/rockflow extent | Official dataset published 2026-08-28 | Official ZIP URL identified; requires download and geometry validation |
| UNOSAT independently **analysed area** | Separately published resource, distinct from large rectangular AOI map frame | Official ZIP URL identified; requires download and geometry validation |
| Bhotekoshi/Trishuli river centreline | **User supplied** `data/building_and_river/river_main_rasuwagadhi_galchhi.shp`, EPSG:32645, approximately 81.509 km, one connected 3D line | Source ready for draft 17-reach segmentation; manual GIS boundary review required |
| Building footprints | **User supplied** `observed_building_status.shp` with 11,564 PointZ features and status labels; `source_geo` records original point/line/polygon type | Valid for provisional point/status inspection, **not** a footprint polygon or date-verified pre-event OSM baseline |
| Roads | Not yet present as a dated source extract | Use a consistent pre-event OSM snapshot and validate geometries |
| 5 km reach polygons | Python generator can use the committed line directly | Draft `R001`–`R017` obtainable via `project-assets --generate-reaches`; manual QA required |
| Real R reach statistics | No compatible production source set yet | **Not calculated**; no synthetic values will be published |

## Verified primary UNOSAT source

UNOSAT (2026), *Satellite-detected mudflow and rockflow extent in Rasuwa
and Nuwakot Districts, Bagmati Province, Nepal (26–27 August 2026)*,
UNESCO IHP-WINS, https://doi.org/10.63253/1y26ihdq.
The catalogue explicitly lists:

- Separate source observed impact shapefile ZIP:
  https://ihp-wins.unesco.org/dataset/054c3516-e2b8-49a4-a256-1de4b7431ec6/resource/9f9498b2-4b48-4e83-8c8c-b227d5938a08/download/floodextent_20260826_nepal.zip
- Separate **satellite analysis-extent** shapefile ZIP:
  https://ihp-wins.unesco.org/dataset/054c3516-e2b8-49a4-a256-1de4b7431ec6/resource/11195e74-c0cb-4c18-b2c4-190eea71059c/download/unosat_analysis_extent_20260826_20260827.zip

**Do not use the third product, "Area of Interest Frame."** The frame
covers a much larger rectangular map extent and cannot be used to imply
absence of impact where imagery wasn't analyzed. The dataset is preliminary
and not field-validated.

## Run the preparation in VS Code

From the project root, after `pip install -r backend/requirements.txt`:

```powershell
git switch develop
git pull --ff-only origin develop

# Safe inventory: exit code 2 means data are still missing, not a bug
python -m analysis.python.pipeline status

# Option A — download the two official archives automatically:
python -m analysis.python.pipeline unosat --download

# Option B — if the hosting website blocks automatic download:
python -m analysis.python.pipeline unosat --impact-zip "C:\\Data\\unosat_impact.zip" --coverage-zip "C:\\Data\\unosat_analysis_extent.zip"
```

Output: `data/raw/impact.geojson`, `data/raw/coverage.geojson`, and
`data/raw/unosat_2026_source_manifest.json` with archived source SHA-256,
feature counts, original CRS, area checks and source citation. Original ZIPs
stay in `data/raw/sources/unosat_2026/` if downloaded automatically.

The downloader validates ZIP safety, required shapefile components, source
CRS, location, positive area and intersection between observed impact and
observed coverage; it does **not** silently replace coverage with an AOI frame
or manufacture any historical source data.

### River centreline and segmentation

The supplied shapefile now provides a georeferenced, single-path main river centreline from Rasuwagadhi toward Galchhi. First run its source audit; the command reads its projected CRS and upstream endpoint automatically. Confirm downstream orientation and reach boundaries in QGIS/ArcGIS before releasing statistics.

```powershell
python -m analysis.python.pipeline project-assets
python -m analysis.python.pipeline project-assets --generate-reaches
```

The algorithm samples channel chainage at 500 m within fixed 5 km reaches,
constructs a nearest-channel Voronoi partition of the 1.5 km analysis corridor,
and writes unique, gap-free, nonoverlapping `R001`, `R002`, ... reach polygons.
The final reach may be shorter than 5 km. Outputs are
`data/raw/reaches.geojson` and `data/raw/reach_generation_qc.json`.

**Important:** Voronoi-based cross-corridor boundaries are an *algorithmic
initial partition*. They must be reviewed around braided channels,
confluences, narrow meanders, river crossings and floodpath divergences.
The QC manifest records `needs_manual_geometry_review=true`. After manual
review, explicitly set `manual_review_approved=true` and include a reviewer
name/date/notes. The preflight refuses to mark the analysis ready otherwise.

The uploaded river shapefile is now the georeferenced source; the older ML chainage/elevation CSV alone is insufficient to create one. The building-status shapefile contains points and cannot be substituted for the required pre-event building polygons. See `docs/PROVIDED_SOURCE_ASSET_AUDIT.md`.

### Pre-event OSM assets

A historical Geofabrik Nepal archive, not `nepal-latest.osm.pbf`, is needed.
A pre-event 2026-06-01 snapshot is referenced in the public Geofabrik
download catalogue; inspect its actual timestamp and use the exact
byte-identified source, keeping the ODbL attribution. Start with
https://download.geofabrik.de/asia/nepal/ to select an available
historical PBF, then extract building polygons and road lines within the
analysis corridor using QGIS/GDAL/osmium.

Output WGS84 GeoJSONs into `data/raw/`:
- `buildings.geojson` with a unique `asset_id` per mapped building,
- `roads.geojson` with a unique `asset_id` per road feature,
- `osm_source_manifest.json` recording:
  ```json
  {
    "snapshot_utc": "REPLACE_WITH_VERIFIED_HISTORICAL_TIMESTAMP",
    "source_url": "REPLACE_WITH_VERIFIED_HISTORICAL_PBF_URL",
    "license": "ODbL-1.0"
  }
  ```

Never copy the example date into the source manifest unless it matches the
downloaded source. The HOT buildings from Practical ML are useful for
**independent validation** but should not be silently treated as a documented
pre-event baseline.

## Readiness gate and the R analysis

```powershell
python -m analysis.python.pipeline status
```

This checks: presence, CRS and geometry types, nonempty features, unique
source IDs, Nepal bounds, overlap of impact with satellite coverage, no
overlapping reach polygons, historical OSM snapshot before 2026-08-26,
independent UNOSAT source manifests and approved reach QC.

Only after the gate reports `"ready_for_exposure_statistics": true` run:

```powershell
Rscript analysis/R/01_exposure_analysis.R
```

The course-R script remains the authoritative source for statistical reach
statistics. The map/analytics API should read its
`data/processed/reach_statistics.geojson` only after scientific QA.
Potential exposure means spatial overlap, **not verified building damage**.
Missing satellite coverage is unknown, **not zero impact**.

## Tests and module ownership

- `analysis/python/contracts.py`: CRS, geometry, ID and provenance contracts
- `analysis/python/unosat.py`: independent official archive download/validation
- `analysis/python/reaches.py`: QA-reviewable chainage partition
- `analysis/python/project_assets.py`: validates and prepares the supplied `building_and_river` shapefiles
- `analysis/python/preflight.py`: scientific readiness gate
- `analysis/python/pipeline.py`: CLI for each independent stage
- `tests/test_reach_preparation.py`: deterministic fixture tests; synthetic
  geometries exist only in the test code, never in real outputs

No visualization of reach-level damage/exposure numbers will be enabled until
the real source set and R statistical calculations pass QA.
