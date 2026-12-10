# FloodScope Map v0.6 — Nepal-wide weather and CRS import

## Key interactions
- Full-Nepal overview replaces the old corridor-only weather map focus.
- **POINT** mode: Open-Meteo sampled locations all across Nepal. Circle colors and
  on-map labels show the chosen temperature or precipitation variable.
  Click a weather point to see its value and valid time.
- **GRID** mode: displays a Nepal-clipped, generalized weather grid using inverse-
  distance weighting of sampled Open-Meteo locations. This is a visualization
  interpolation of weather samples, **not** a native model weather raster.
- Monitor uses latest available current values; Forecast uses valid hourly
  data for the next 48 hours. Dragging/playing the timeline replaces point
  and grid values for the selected hour.
- The North arrow rotates opposite the map bearing and clicking resets north.
- Removed the fixed 63°F single-point weather marker.
- Basemap choice, measurement tools and Archive remain available.

## Architecture
- `backend/app/nepal_weather_grid.py`: generalized Natural Earth Nepal outline,
  weather sampling sites, and lightweight display grid geometry.
- `GET /api/weather/nepal?hours=48`: batch request to Open-Meteo, timestamped
  UTC ISO strings, current and future hourly values per sampled location.
- FastAPI caches identical upstream calls for five minutes.
- `frontend/src/lib/nepal-weather.ts`: type definitions, interpolation and
  color ramps, shared by Map and the weather UI.
- Rendering occurs in MapLibre GeoJSON sources/layers; each forecast hour
  updates those map sources. No hidden pre-simulated flood surface.
- `frontend/src/pages/Data.tsx` now accepts valid 4326 GeoJSON with legacy
  `crs` metadata. A compact source-CRS selection lets users convert projected
  GeoJSON using the FastAPI endpoint `POST /api/layers/import-geojson`.
- Supported conversions: EPSG:4326, EPSG:3857, EPSG:32644, EPSG:32645, EPSG:32646.
  Do not guess projected source CRS. If it is not embedded in the file, the
  user must select its true CRS. Zipped shapefile handling is unchanged.
- Files continue to be saved in IndexedDB as unvalidated previews.
  The same visibility state is reflected in Map Archive and Analytics.

## Data quality
- Sample points represent grid-cell-specific model values, not official
  meteorological ground stations.
- Display grid is **IDW interpolated** from those samples and clipped to a
  small-scale generalized Nepal boundary. Edges are not an authoritative
  national boundary or a native model grid.
- Weather is context and cannot substitute for flood warnings, inundation
  models or impact classification.
- Mask geometry: Natural Earth country polygon based on the public GeoJSON
  distributed at https://github.com/glynnbird/countriesgeojson
- Open-Meteo: https://open-meteo.com/en/docs (attribution required,
  see API noncommercial-use terms).

## Verification
- `python -m pytest -q tests` checks sample coverage, timestamp format,
  downstream conversion for 4326-with-legacy-CRS and selected UTM45N.
- `npm run build` checks TypeScript + Vite.
- Manual browser QA: Point/Grid switches, hourly slider while both views open,
  dark mode, MapLibre popup placement, actual basemap/label loading,
  rotation of north indicator, file upload and layer toggle.
- The test suite cannot establish that external weather-model sample values
  are physically accurate, nor verify every third-party tile endpoint.
