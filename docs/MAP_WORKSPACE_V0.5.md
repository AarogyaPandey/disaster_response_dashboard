# FloodScope map workspace v0.5

## Scope
This development increment is intentionally restricted to the map, a minimal Data Library upload table,
and a live reflection of visible browser layers in Analytics. No new flood-impact findings are fabricated.

## Cartography and navigation
- Light theme opens with OSM Standard.
- Added a topographic raster via openmaps.fr/OpenTopoMap (subject to fair tile usage)
  and OpenFreeMap Positron (light grey canvas), Liberty, Bright.
- Night theme uses OpenFreeMap Fiord, a blue-grey style, with a modest contrast lift
  instead of the previous near-black style.
- Right map toolbar is vertically centred and docked at the viewport edge.
- Basemaps open in an anchored, illustrated popover to the left of the rail.
- Status instrument at map bottom centre shows a zoom value, current cursor latitude/longitude
  and a geodesically approximated scale bar computed at the map centre.
- Zoom-to-extent is the separate control that returns to the corridor bounding box.
- Distance/area measurement is browser-only and approximate (WGS84 sphere); click vertices,
  Finish, Undo, Clear. Do not treat as engineering or cadastral survey values.

## Three map modes
- **Monitor:** fixed representative sampling locations (not weather stations);
  current Open-Meteo model-derived temperature, rain, humidity and wind.
- **Forecast:** a 72-hour series of hourly model-derived air temperature and rainfall
  probability; drag or play the time slider. Playback moves values on a *point weather marker*.
  No predicted flood depth, inundation or warning is implied.
- **Archive:** reflects the same browser-stored GeoJSON previews and layer visibility
  as Data Library. Research-grade UNOSAT data will be ingested separately.

## API design
- `GET /api/weather/monitor?location=corridor`
- `GET /api/weather/forecast?location=corridor&days=3`
- Allowed locations: `corridor`, `rasuwagadhi`, `syabrubesi`
- Responses include `provider`, `location_id`, `latitude`, `longitude`,
  `timezone: UTC`, ISO 8601 `data_time` or `hours[].time`, and a model limitation disclaimer.
- API requests are proxied through FastAPI, timeout 12 seconds, with short in-memory cache (5 minutes).
  Do not add secret keys or make uncontrolled requests on every React render.
- Temperature is returned as Celsius and displayed as Fahrenheit in the browser.
- Shapefile ZIP conversion still requires the backend at port 8000.

## Data Library and Analytics
- Upload and searchable table only, with a visibility toggle and delete confirmation.
- Data is stored in browser IndexedDB; no multiuser database yet.
- Analytics includes a separate **Map-linked datasets** section derived only from
  visible previews; R-validated reach statistics remain independent of these imports.
- Do not assume an uploaded footprint proves flood damage.

## Required manual visual QA before production promotion
1. Light OSM, topo, grey canvas, Liberty and Bright raster/vector styles load or report a tile error.
2. Map dark Fiord is legible at Nepal zoom 9–11; all overlays readable on both themes.
3. 1920×1080, 1366×768 and 390×844: map does not scroll, left panel can collapse,
   right edge toolbar remains centered, popovers fit and are not behind the map.
4. Scale responds to zoom, mouse longitude/latitude changes; attribution remains visible.
5. Add/finish/clear measure distance and polygon area; map pan remains normal when finished.
6. FastAPI running: Monitor and Forecast return current timestamped data.
7. Forecast slider plays, pauses, and changes point marker values.
8. Upload GeoJSON in Data Library, toggle it in Archive, confirm map overlay and Analytics summary;
   reload to verify browser-local persistence.
9. Backend and frontend CI green. Do not merge to master yet.

## Usage and licensing
- Open-Meteo: https://open-meteo.com/en/docs
- OSM tiles: https://operations.osmfoundation.org/policies/tiles/
- OpenTopoMap via openmaps.fr: https://openmaps.fr/tile-usage-policy.html
- OpenFreeMap: https://openfreemap.org/
Public high-traffic use should use an approved scalable tile provider or self-host tiles.
