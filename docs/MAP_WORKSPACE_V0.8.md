# FloodScope Map v0.8 — Python weather frames and persistent basemaps

## Root-cause fix: map themes never destroy overlays
Earlier versions used `map.setStyle(...)` to change light/dark basemaps.
MapLibre removes custom user, weather, and administrative layers when the style
is replaced; state restored only at certain `style.load` events, creating a
race and blank maps.

v0.8 uses **one MapLibre style** (OpenFreeMap Fiord) for the entire page
lifetime. All light raster basemaps—OSM Standard, OpenTopoMap, Esri Light Gray,
Esri Street, Esri World Topographic and Esri World Imagery—are added once as
raster sources. Changing themes or basemaps only toggles layer visibility.
Dark mode shows Fiord vector style (unless Satellite is selected, when imagery
stays visible beneath the dark UI). All uploaded layers, weather overlays,
measurements and boundaries stay attached to the same MapLibre instance.

MapLibre source visibility controls:
https://maplibre.org/maplibre-style-spec/layers/#visibility

## Python-driven national weather map
`GET /api/weather/frame` returns ready-to-render GeoJSON for a selected hour,
variable, and geographic mask. Examples:

- `/api/weather/frame?mode=monitor&variable=temperature`
- `/api/weather/frame?mode=forecast&variable=precipitation&hour=10`
- `/api/weather/frame?mode=forecast&variable=temperature&hour=1&level=ward&id=123`

Python performs:
1. Reuse cached Open-Meteo model-derived national hourly and current samples
2. Select geographic boundary from original Province/District/Municipality/Ward shapefiles
3. Interpolate and clip the display grid in geospatial backend code
4. Create labelled point features and grid cells with consistent color ramps
5. If selected ward is smaller than the sample spacing, calculate **one
   interpolated estimate** inside that ward and explicitly flag
   `properties.estimate=true`; never mislabel a sample as a weather station
6. Return minimum/maximum for the selected geography and display type

The browser only renders the returned features. It cancels stale requests
during rapid slider changes. API responses are compressed with FastAPI GZip
when size exceeds 1500 bytes.

This is a weather context display, **not a hydrological flood forecast**.
Fine-scale values for small wards are IDW estimates, not native high-resolution
weather model cells and not observed measurements.

## Administrative boundaries
- `/api/admin/province-boundaries` serves simplified national and all
  seven provincial boundary line features from the repository shapefiles,
  in WGS 84, with faint grey reference symbology
- Drawn below weather and uploaded layers, so outlines remain visible
- Geographic filter is a single compact control which opens a horizontal
  drawer with four searchable cascade/independent selections
- Selection zooms to source boundary and clips weather both in Point and Grid
  views

## New raster basemaps and licensing
- OSM Standard: © OpenStreetMap contributors (OSMF tile policy)
- OpenTopoMap via openmaps.fr: © OpenTopoMap / OSM contributors
- Esri World Light Gray, Esri Street, Esri World Topographic:
  Esri basemap tile services
- Satellite: Esri World Imagery (Esri and imagery providers)
- OpenFreeMap Fiord: dark vector basemap
Production high-traffic usage must confirm each provider's terms and
attribution and move to an approved paid or self-hosted tile strategy.

## Verification (do not merge to master until visual checks pass)
- Backend tests use real committed Nepal shapefiles and mocked Open-Meteo data.
- Python tests verify hourly changes, original province boundaries,
  geographically clipped maps and ward interpolation.
- Frontend TypeScript/Vite build and lint-free type checks via GitHub Actions.
- Playwright Chromium browser regression tests use mock API/tile responses and
  assert layers survive theme and satellite switching, GeoJSON uploads, and
  forecast Point/Grid mode changes.
- Browser snapshots are uploaded to the `floodscope-map-browser` job artifact.
- Manual UI QA still required against the **live** Open-Meteo and third-party
  basemap services, desktop and phone sizes.

Never merge to master until all automated checks are green.
