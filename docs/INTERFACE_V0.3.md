# FloodScope Nepal — interface update v0.3

## Why the basemap changed
CARTO raster basemaps began requiring API keys in 2026. Previous
`basemaps.cartocdn.com` raster tiles display an API-key watermark when used without one.

The application now uses:
- **Light (default)**: OpenFreeMap Positron, `https://tiles.openfreemap.org/styles/positron`
- **Streets**: OpenFreeMap Liberty, `https://tiles.openfreemap.org/styles/liberty`
- **OpenStreetMap**: Standard raster via `https://tile.openstreetmap.org/{z}/{x}/{y}.png`
- If a vector style fails to load, the map attempts an OpenStreetMap fallback.
- All maps retain provider attribution and the metric scale bar.

OpenFreeMap: https://openfreemap.org/
OSM tile policy: https://operations.osmfoundation.org/policies/tiles/

The free community-hosted providers suit a research prototype. For a heavily used
public portal, evaluate a paid tile service or self-hosted vector tiles; avoid bulk downloading.
We are not affiliated with Nepal government agencies.

## Interface
- Horizontal navigation across the top; separate Map, Overview, Analytics,
  Data library and Methods routes
- First screen is the map, without document scrolling
- White floating layer panel with compact tabs, event context and import control
- Right basemap picker and optional current-weather panel
- Minimal blue/neutral design with Inter and Plus Jakarta Sans
- Imported GeoJSON or zipped shapefile remains **preview only**
- Reach metrics remain empty until R has generated reliable results
- The perspective button tilts the map, not a hydrodynamic or real DEM surface

## Visual QA checklist
- [ ] Basemap shows correct terrain/roads rather than an "API key required" tile
- [ ] Map fills available screen at 1920x1080, 1366x768 and 390x844
- [ ] No vertical scrolling on the map page; panel scrolls internally
- [ ] Open, close, and select basemap styles
- [ ] Open and close layer panel; Open-Meteo weather request is non-blocking
- [ ] GeoJSON import, feature zoom, safe popup, and removal
- [ ] Zipped shapefile import with running FastAPI or appropriate error
- [ ] Attribution and scale stay readable on the map
- [ ] Analytics, Data library and Methods scroll normally
- [ ] Check keyboard navigation and responsive mobile menu
- [ ] Confirm npm/TypeScript/Vite CI green before release

No new 2026 flood observations or exposure metrics have been added in this UI pass.
