# Map workspace — v0.4 (development only)

## Delivered
- Initial basemap is OpenStreetMap standard raster (OSMF tile use policy and attribution apply).
- Full study extent, zoom +/−, north reset, and perspective tilt.
- Right toolbar opens basemap chooser and current-weather card, with no new overlay above the map header.
- Actual map cursor latitude/longitude and zoom readout at bottom, plus MapLibre metric scale control.
- Dark mode in the header switches the *whole application* and the map to OpenFreeMap Dark vector style. Original chosen light style is restored on return to light mode.
- The map panel only lists layers, never uploads. The Data Library imports GeoJSON or zipped shapefiles, lists them, toggles visibility, and deletes previews.
- Local previews persist in IndexedDB in the current browser only, not on the backend or GitHub. Zipped shapefile conversion needs FastAPI; the result is stored as GeoJSON preview.
- Weather uses existing Open-Meteo current endpoint and transforms Celsius to Fahrenheit in the client. The scenic animation is decorative, not an inferred meteorological condition. Time is displayed in UTC.
- The map retains documented satellite-data limitations: imports do not affect exposure results.

## Manual checks before merging into master
1. Open Map in light theme: OSM standard appears immediately. Zoom/pan and pointer coordinate updates work.
2. Scale is readable in bottom left; latitude, longitude and zoom values are at bottom center; OSM attribution remains visible.
3. KMC-style vertical toolbar opens basemap chooser and weather without hiding the map popup.
4. Switch to dark theme: OpenFreeMap Dark loads and the interface is readable. Switch back: OSM standard returns. Other pages remain legible.
5. Data Library: import valid EPSG:4326 GeoJSON, toggle on/off there and in Map; reload browser to confirm persistence.
6. Import zipped shapefile with backend running; error appears when server is unavailable.
7. Use 1366x768, 1920x1080, 390x844; check panel overflow, zoom rail and footer controls.
8. CI Typescript/Vite build passes on develop.

## Deferred
- Official UNOSAT footprint and observation coverage ingestion
- Server-side multiuser data storage / PostgreSQL
- Validated R model output maps and charts
- Real terrain DEM; current tilt is a perspective effect

## Tile usage
- OSM standard: https://operations.osmfoundation.org/policies/tiles/
- OpenFreeMap: https://openfreemap.org/
- For production-scale traffic, self-host or contract for appropriate tile capacity. No bulk prefetching.
