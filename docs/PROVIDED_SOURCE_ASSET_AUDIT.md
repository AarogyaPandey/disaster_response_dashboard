# Audit: committed river and observed building-status data

**Source:** `develop:data/building_and_river/` in the FloodScope repository.
This is an inspection of the user-provided shapefiles, **not** an assertion
that all reach-level flood exposure data are already available.

## Source geometry

| | River | Observed building-status layer |
| --- | --- | --- |
| Source stem | `river_main_rasuwagadhi_galchhi` | `observed_building_status` |
| CRS from .prj | EPSG:32645 (WGS84 UTM 45N) | EPSG:4326 (WGS84) |
| Shape type | PolylineZ | PointZ |
| Records | 1 | 11,564 |
| River vertices | 1,687 | — |
| Main-stem length | approximately 81.50915 km (in projected metres) | — |
| First endpoint lon, lat | approximately 85.376979, 28.278055 | — |
| Last endpoint lon, lat | approximately 84.988308, 27.805496 | — |

The centreline is oriented from the northern Rasuwagadhi endpoint toward
Galchhi in the supplied geometry. A 5 km chainage scheme produces
**16 complete 5 km reaches and one final approximately 1.509 km reach**.
These are analytical partitions, not administrative divisions.

All features in the uploaded observed-status building shapefile are **points**,
even though the attribute `source_geo` documents the geometry type from
which each point was originally derived.

### Source attribute summary (read directly from .dbf)

| Attribute | Distinct values and counts |
| --- | --- |
| `status` | Standing: 8,330; Damaged: 416; Destroyed: 2,818 |
| `source_geo` | Polygon: 8,337; LineString: 3,167; Point: 60 |
| `suscepti_1` | Very low: 6,551; Low: 434; Moderate: 347; High: 476; Very high: 3,756 |
| `id` | 11,564 unique values |
| Numeric score | `suscepti_2`; values observed in [0,1] |

**Critical source-bias warning:** `status` and `source_geo` are strongly
associated: 8,330 of the 8,337 original Polygon representations are
Standing; 2,752 of the 3,167 LineString representations are Destroyed,
and 415 are Damaged. All 60 original Point representations are Destroyed.
Do not treat this dataset as an unbiased random sample of buildings or
infer independent flood severity from OSM geometry type. Investigate the
mapping/validation rules and label provenance before academic reporting.

The model repository also has a separate upstream
`updated_code_block/data/raw/exposure/hot/buildings.gpkg`. Verify its
original geometries and history before choosing it as a polygon inventory.
There is no demonstrated pre-event snapshot time in the uploaded Shapefile
attributes.

## Commands added

From the repository root:

```powershell
# Read-only audit, QA warnings and SHA-256 for constituent source files:
python -m analysis.python.pipeline project-assets

# Generate DRAFT river-reach polygons from the actual uploaded centreline:
python -m analysis.python.pipeline project-assets --generate-reaches

# Check scientific readiness, including other mandatory data:
python -m analysis.python.pipeline status
```

`--generate-reaches` creates `data/raw/reaches.geojson` and
`data/raw/reach_generation_qc.json` (gitignored processed inputs).
The generator checks that the connected centreline is correctly oriented,
generates 5 km partitions using Voronoi cells along channel chainage, and
rejects gaps/overlaps. Manual QA remains mandatory:
`needs_manual_geometry_review: true`. **Do not publish exposure rates**
until the reach geometry is approved, UNOSAT analyzed-area and observed-impact
polygons are validated, and pre-event OSM asset baseline is documented.

**Keep roles separate:**
1. `observed_building_status.shp` — point-based observed status/classification
   analysis after map-label provenance review; NOT building area.
2. Original building polygons — footprint intersections and building-area
   or polygon-based exposure calculations, requiring a verified source.
3. Pre-event dated building/road inventory — comparable exposure denominator.
4. UNOSAT analyzed-area mask — only assessed portions can support
   observed-impact rates; outside coverage is unknown, not unaffected.

Neither the source audit nor the provisional reach segmentation changes the
production FloodScope map or reports unverified losses.
