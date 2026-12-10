# FloodScope Map Workspace v0.7 — Nepal administrative filters

## Source geometry
This release uses the data committed under `data/files/` in this repository,
rather than a generalized Natural Earth outline:
- Province: `Province/Final_Province_with_bbox.shp` (7 features; `ProvinceId`)
- District: `District/Final_District_with_bbox.shp` (77 features; `ProvinceId`, `districtiD`)
- Municipalities: `Gapanapa/final_gapanapa_with_bbox.shp` (`STATE`, `districid`, `munid`, `LU_Name`)
- Ward: `Ward/ward.shp` (`state`, `districtid`, `munid`, `OBJECTID`, `new_ward_n`)

These are the actual source attribute fields. Geometry is WGS 84 geographic (EPSG:4326).
Dataset naming/count and parent-child relationships must be checked with the owning
source before any authoritative public or legal representation.

## Geographic filters
- Four independent, searchable selections at top-right: Province, District,
  Municipality and Ward. Selecting a parent narrows valid descendants.
- A district, municipality or ward may also be selected alone.
- Changing a non-empty parent clears descendants to avoid inconsistent paths.
- Most specific selected boundary is highlighted on the map.
- On changing region, map flies to its true WGS 84 bounding box.
- The national weather display grid is clipped to the selected geometry on the
  backend. National default grid is clipped to the union of source provinces.
- Weather **point** mode only shows the sparse Open-Meteo weather sampling points
  inside the selected region. Some small wards contain no sample; Grid mode
  remains available for approximate interpolated display. No weather observation
  is fabricated in those wards.

## New API
- `GET /api/admin/hierarchy`: administrative ID/name parent hierarchy.
- `GET /api/admin/region?level=province&id=1`: bbox, simplified selected
  display polygon, source-accurate weather-grid mask and included weather point IDs.
- Frames/union are loaded lazily and cached by server process. City/ward polygon
  data is not shipped to the browser until requested.
- Boundary display polygons may be simplified; weather grid clipping uses the
  unsimplified selected polygon.

## Visual and reliability fixes
- Fresh page sessions default to light theme. Dark mode is opt-in in the UI and
  no longer forces the next new browser session to begin dark.
- Shorter Layer panel; weather legend below it; north indicator moved aside from
  the vertical map toolbar. Small-screen geography bar is collapsible.
- MapLibre style lifecycle uses `style.load` to rebuild user-uploaded layer
  paint layers (not just sources) on every theme/basemap change.
- Visibility toggles and IndexedDB restoration also rehydrate overlay layers
  when a map style becomes ready.

## Verification
- Backend tests verify sourced hierarchy relations, accurate national grid mask,
  ward-alone selection and source-clipped province grid.
- Frontend CI checks TypeScript/Vite.
- Manual QA: select each geography individually, cascade to a ward, clear,
  switch Point/Grid/Forecast while filtering; toggle dark/light and basemaps;
  upload GeoJSON and verify visibility without off/on in Map or Data.
- Before a high-traffic production release, profile all geospatial API endpoints,
  adopt database-backed spatial indexing, and review the shapefile license.

Do not mistake the visual weather interpolation for a hydrological flood forecast.
