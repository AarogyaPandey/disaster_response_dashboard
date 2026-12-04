# Pre-event OpenStreetMap assets

The two GeoJSON layers in this directory are distributed under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Credit **[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)** on maps, downloads and reports.

The snapshot is 25 August 2026 at 23:59:59 Nepal time (18:14:59 UTC). It represents features mapped in OSM by that time. Mapping completeness varies, and intersection with satellite-mapped impact indicates potential exposure. Keep the supplied observed building-status points separate.

- `buildings.geojson` contains 29,501 mapped footprints. Closed building ways and building multipolygons were considered. Building=no, open outlines and duplicate outer members were excluded.
- `roads.geojson` contains 1,200 OSM ways. These include service roads and tracks. Footways, paths, cycleways, steps, proposed roads, construction and area features were excluded. The highway field supports narrower definitions. Bridge and tunnel crossings need care when interpreting exposure.
- `osm_source_manifest.json` records the historical Overpass queries, database timestamps, class list, source and output checksums. Database timestamps describe server freshness. The date in each query selects the historical state.

Both layers use WGS84 longitude/latitude. Full features intersecting the 1,500 m main-channel corridor were retained. The corridor uses flat ends and mitred joins in EPSG:32645. Overlapping query results were merged by OSM type and ID (`asset_id`). The feature timestamp is the last edit to that OSM object. No contributor identifiers are included.

Use the intersection of each reach with UNOSAT analysis coverage for exposure statistics. Clip roads before measuring length. Count buildings consistently across reach boundaries. The inventory totals include assets outside the satellite footprint and must not be reported as exposed counts.

Run `python -m analysis.python.pipeline status` from the repository root after preparing the local reach and UNOSAT files. Keep other raw inputs local unless their licensing and size have been reviewed.
