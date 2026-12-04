# FloodScope Nepal — reproducible reach-level exposure statistics.
# Run: Rscript analysis/R/01_exposure_analysis.R
# Required files: data/raw/impact.geojson, coverage.geojson, reaches.geojson,
#                 buildings.geojson, roads.geojson (see docs/DATA_CONTRACT.md).
# Reach polygons must be non-overlapping, mutually exclusive and labelled reach_id.
# No outputs are generated when any mandatory input is absent.
suppressPackageStartupMessages({ library(sf); library(dplyr); library(jsonlite) })
sf_use_s2(TRUE)
root <- normalizePath(getwd(), mustWork = TRUE)
raw <- file.path(root, 'data', 'raw')
out <- file.path(root, 'data', 'processed')
required <- c(impact='impact.geojson', coverage='coverage.geojson', reaches='reaches.geojson', buildings='buildings.geojson', roads='roads.geojson')
paths <- setNames(file.path(raw, unname(required)), names(required))
if (!all(file.exists(paths))) stop('Mandatory files missing: ', paste(names(required)[!file.exists(paths)], collapse=', '), '. See docs/DATA_CONTRACT.md')
read_layer <- function(path) {
  x <- st_read(path, quiet=TRUE)
  if (is.na(st_crs(x))) stop('CRS missing in ', path)
  if (nrow(x)==0) stop('Empty layer: ', path)
  x <- st_transform(st_zm(x, drop=TRUE, what='ZM'), 32645)
  if (any(st_is_empty(x)) || any(!st_is_valid(x))) stop('Empty/invalid geometries in ', path, '; repair intentionally before analysis')
  x # Validate and measure in UTM zone 45N.
}
raw_layers <- lapply(paths, read_layer)
reaches <- raw_layers$reaches
if (!'reach_id' %in% names(reaches)) stop('reaches.geojson must contain a reach_id column')
if (anyNA(reaches$reach_id) || anyDuplicated(reaches$reach_id)) stop('Reach IDs must be unique and nonempty')
# Confirm reach polygons do not overlap in positive area.
for (i in seq_len(nrow(reaches))) for (j in seq_len(nrow(reaches))) if (j>i) {
  overlap <- suppressWarnings(st_intersection(st_geometry(reaches[i,]), st_geometry(reaches[j,])))
  if (length(overlap) && as.numeric(sum(st_area(overlap))) > 1) stop('Reach polygons overlap; cannot safely sum statistics')
}
poly_union <- function(x) st_union(st_geometry(x))
impact <- poly_union(raw_layers$impact)
coverage <- poly_union(raw_layers$coverage)
# All detected impacts must be clipped to mapped coverage; warn if mismatched.
outside_impact <- suppressWarnings(st_difference(impact, coverage))
if (as.numeric(sum(st_area(outside_impact))) > 1) warning('Impact polygons extend outside coverage; clipping to mapped coverage')
impact <- suppressWarnings(st_intersection(impact, coverage))
# Asset IDs are essential to avoid double-counting across overlapping source polygons.
# Each road segment should have a stable source ID or be topologically de-duplicated upstream.
for (name in c('buildings','roads')) {
  x<-raw_layers[[name]]
  if (!'asset_id' %in% names(x) || anyNA(x$asset_id) || anyDuplicated(x$asset_id)) stop(name, ' needs a unique non-null asset_id')
}
b <- raw_layers$buildings
r <- raw_layers$roads
if (!all(as.character(st_geometry_type(b)) %in% c('POLYGON','MULTIPOLYGON'))) stop('Buildings must be polygons')
if (!all(as.character(st_geometry_type(r)) %in% c('LINESTRING','MULTILINESTRING'))) stop('Roads must be lines')
# Clip line geometry to each analysis unit; no full road length credited for a touching intersection.
clip_lines_length <- function(lines, mask) {
  clipped <- suppressWarnings(st_intersection(st_geometry(lines), mask))
  if (!length(clipped)) return(0)
  clipped <- clipped[st_dimension(clipped, NA_if_empty=FALSE) == 1L]
  if (!length(clipped)) return(0)
  typed <- suppressWarnings(st_collection_extract(clipped, 'LINESTRING'))
  if (!length(typed)) return(0)
  # Source roads should already be de-duplicated; union avoids repeated segments.
  as.numeric(sum(st_length(st_union(typed))))
}
# The denominator for building percent is the number of unique buildings in observed coverage.
# A building crossing a reach boundary may be counted in each reach; avoid summing reach counts to
# represent unique corridor totals without separately assigning buildings to exactly one reach.
result <- lapply(seq_len(nrow(reaches)),function(i){
  geometry <- st_geometry(reaches[i,])
  observed <- suppressWarnings(st_intersection(geometry, coverage))
  observed_area <- if(length(observed)) as.numeric(sum(st_area(observed))) else 0
  reach_area <- as.numeric(st_area(geometry))
  impacted <- if(length(observed)) suppressWarnings(st_intersection(observed, impact)) else st_sfc(crs=32645)
  impact_area <- if(length(impacted)) as.numeric(sum(st_area(impacted))) else 0
  if(observed_area <= 0) return(data.frame(reach_id=as.character(reaches$reach_id[i]), observed_buildings=NA_integer_,observed_road_km=NA_real_,area_ha=NA_real_, coverage_pct=0, buildings_exposed=NA_integer_, roads_exposed_km=NA_real_, building_exposure_pct=NA_real_, road_exposure_pct=NA_real_))
  # Intersections with the single unioned observed footprint, not raw overlapping impact parts.
  bb <- lengths(st_intersects(b, observed))>0
  bi <- if(length(impacted)) lengths(st_intersects(b[bb,], impacted))>0 else rep(FALSE,sum(bb))
  total_buildings <- sum(bb); exposed_buildings <- sum(bi)
  # Intersect roads with coverage and impact; all lengths are unique unioned line geometry.
  total_roads <- clip_lines_length(r, observed)
  exposed_roads <- if(length(impacted)) clip_lines_length(r, impacted) else 0
  data.frame(reach_id=as.character(reaches$reach_id[i]),observed_buildings=total_buildings,observed_road_km=total_roads/1000,area_ha=impact_area/10000,coverage_pct=min(100,100*observed_area/reach_area),buildings_exposed=exposed_buildings,roads_exposed_km=exposed_roads/1000,building_exposure_pct=if(total_buildings)100*exposed_buildings/total_buildings else NA_real_,road_exposure_pct=if(total_roads>0)100*exposed_roads/total_roads else NA_real_)
}) |> dplyr::bind_rows()
source(file.path(root,'analysis','R','river_moran.R'))
stats <- river_moran(result$reach_id, result$building_exposure_pct)
result <- cbind(result,stats$local)
result$channel_km <- reaches$channel_km
final <- st_sf(result, geometry=st_geometry(reaches))
corridor <- poly_union(reaches)
survey <- st_intersection(corridor,coverage)
hit <- st_intersection(survey,impact)
touches <- function(x,y) lengths(st_intersects(x,y))>0
b$exposure <- ifelse(touches(b,hit),'Exposed',
                     ifelse(touches(b,survey),'No mapped overlap','Outside coverage'))
# Centre the 3D camera on a real footprint near the impacted part of each reach.
final$focus_lon <- final$focus_lat <- NA_real_
for(i in seq_len(nrow(final))) {
  candidates <- which(touches(b,final[i,]))
  exposed <- candidates[b$exposure[candidates]=='Exposed']
  if(length(exposed)) candidates <- exposed
  if(!length(candidates)) next
  centre <- st_centroid(st_geometry(final[i,]))
  closest <- candidates[st_nearest_feature(centre,b[candidates,])]
  xy <- st_coordinates(st_transform(st_point_on_surface(st_geometry(b[closest,])),4326))
  final$focus_lon[i] <- xy[1]
  final$focus_lat[i] <- xy[2]
}
segments <- suppressWarnings(st_intersection(r,hit))
segments <- segments[st_dimension(segments)==1,]
summary <- list(
  coverage_pct=100*as.numeric(sum(st_area(survey))/sum(st_area(corridor))),
  covered_reaches=sum(result$coverage_pct>0),
  observed_buildings=sum(b$exposure!='Outside coverage'),
  exposed_buildings=if(length(survey) && sum(as.numeric(st_area(survey)))>0) sum(b$exposure=='Exposed') else NA_integer_,
  exposed_road_km=if(any(result$coverage_pct>0)) clip_lines_length(r,hit)/1000 else NA_real_,
  impact_ha=if(any(result$coverage_pct>0)) as.numeric(sum(st_area(hit)))/10000 else NA_real_,
  global=stats$global)
dir.create(out,recursive=TRUE,showWarnings=FALSE)
write_map <- function(x,name) {
  path <- file.path(out,paste0(name,'.geojson'))
  if(!nrow(x)) {
    writeLines('{"type":"FeatureCollection","features":[]}',path)
  } else st_write(st_transform(x,4326),path,delete_dsn=TRUE,quiet=TRUE)
}
write_map(b,'building_exposure')
write_map(segments,'road_exposure')
write_map(final,'reach_statistics')
write.csv(result,file.path(out,'reach_statistics.csv'),row.names=FALSE,na='')
jsonlite::write_json(summary,file.path(out,'corridor_summary.json'),auto_unbox=TRUE,na='null',digits=12,pretty=TRUE)
cat('Wrote ',nrow(final),' reach records.\n',sep='')
