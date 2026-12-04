# Map workspace redesign — v0.2

## Interaction and layout
- The map is the first page at `/`; `/explore` remains an alias for old links.
- On the map route, the application fills the viewport and hides the regular page footer; there is no document-level vertical scrolling. On smaller screens, only the floating drawer contents scroll.
- Primary navigation remains visible on desktop and is a dismissible drawer on smaller screens.
- The left drawer is collapsible and contains **Layers & filters** and **Reach insights**.
- Maps have a muted or street basemap, scale bar, north reset, extent reset and perspective tilt (not 3D terrain and not a simulated flood level).
- The weather card is separate, contextual and non-causal. It is not part of flood attribution.
- Imported GeoJSON and zipped shapefiles are **previews only**. Feature popups are constructed using text nodes to prevent HTML injection.
- Actual exposure metrics remain unavailable until the R pipeline has produced validated data.

## Visual system
- Deep slate navigation; muted pine/teal interactive elements; warm copper only for imported highlights and historical-event accents.
- Manrope for headings, DM Sans for reading/UI, with system font fallbacks.
- Map overlays have predictable stacking: basemap, map controls, workspace drawer/header, then weather panel.
- ISO 8601 event date `2026-08-26` is displayed in the event selector.
- The popup, weather card, and collapsed drawer controls are not allowed to inherit map tile stacking contexts.

## Manual QA checklist (required before production release)
- [ ] Desktop 1920×1080: no vertical scrolling on map route; map tiles resize after browser resizing.
- [ ] Laptop 1366×768: left panel internally scrolls and map remains navigable.
- [ ] Mobile 390×844: navigation drawer, map control drawer, weather card, and basemap switch remain usable.
- [ ] Escape dismisses weather and mobile navigation.
- [ ] GeoJSON import displays the feature and zooms to its envelope. Remove restores the basemap.
- [ ] Zipped shapefile shows meaningful API errors when backend is offline.
- [ ] Feature click opens an escaped text popup in front of tiles.
- [ ] Map attribution remains visible in all responsive layouts.
- [ ] Basemap switch retains imported geometry.
- [ ] Keyboard focus is visible on every interactive control.
- [ ] The Analytics, Data Library and Methodology pages still render and scroll normally.
- [ ] The build passes `cd frontend && npm ci && npm run build`.

## Explicitly deferred
- Actual terrain DEM source or 3D elevation (perspective tilt is **not** terrain).
- Validated flood/analysis footprints; reach geometries and map-to-chart linked selection.
- PostGIS ingestion, canonical persisted user uploads, streaming hazard alerts.
- Automated visual regression testing and production alert workflows.

## Why no numerical flood layers in v0.2?
No source geometry from UNOSAT has been ingested and validated in the public app yet.
The basemap and user-uploaded shapes must not be interpreted as flood extent or structural damage.
