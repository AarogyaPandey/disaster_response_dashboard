# FloodScope Nepal — reproducible reach-level exposure statistics.
# Run: Rscript analysis/R/01_exposure_analysis.R
# Required files: data/raw/impact.geojson, coverage.geojson, reaches.geojson,
#                 buildings.geojson, roads.geojson (see docs/DATA_CONTRACT.md).
# Reach polygons must be non-overlapping, mutually exclusive and labelled reach_id.
# No outputs are generated when any mandatory input is absent.
suppressPackageStartupMessages({
  library(sf)
  library(dplyr)
  library(jsonlite)
  library(terra)
})
source(file.path("analysis", "R", "exposure_metrics.R"))
sf_use_s2(TRUE)
root <- normalizePath(getwd(), mustWork = TRUE)
raw <- file.path(root, 'data', 'raw')
out <- file.path(root, 'data', 'processed')
required <- c(impact='impact.geojson', coverage='coverage.geojson', reaches='reaches.geojson', buildings='buildings.geojson', roads='roads.geojson')
paths <- setNames(file.path(raw, unname(required)), names(required))
if (!all(file.exists(paths))) stop('Mandatory files missing: ', paste(names(required)[!file.exists(paths)], collapse=', '), '. See docs/DATA_CONTRACT.md')
predictor_root <- file.path(root, "data", "ml_2026", "predictors")
terrain_files <- c(
  elevation = file.path(predictor_root, "elevation.tif"),
  slope_deg = file.path(predictor_root, "slope_deg.tif"),
  valley_width_m = file.path(predictor_root, "valley_width_m.tif"),
  channel_gradient = file.path(predictor_root, "channel_gradient.tif")
)
if (!all(file.exists(terrain_files))) {
  stop("Required terrain rasters missing: ", paste(basename(terrain_files[!file.exists(terrain_files)]), collapse=", "))
}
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
if (!"channel_km" %in% names(reaches) || anyNA(reaches$channel_km) || any(reaches$channel_km <= 0)) {
  stop("Reviewed reaches.geojson needs a positive channel_km value for every reach")
}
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
reaches_vect <- terra::vect(reaches)
terrain_rasters <- lapply(terrain_files, terra::rast)
reference_raster <- terrain_rasters$elevation
for (name in names(terrain_rasters)) {
  raster <- terrain_rasters[[name]]
  if (terra::nlyr(raster) != 1L || !isTRUE(terra::same.crs(raster, reference_raster))) {
    stop("Terrain raster ", basename(terrain_files[[name]]), " must be single-band and aligned to the elevation CRS")
  }
  if (!isTRUE(terra::compareGeom(raster, reference_raster, stopOnError=FALSE))) {
    stop("Terrain raster ", basename(terrain_files[[name]]), " is not aligned to the elevation grid")
  }
}
zonal_stat <- function(raster, fun) {
  values <- terra::extract(raster, reaches_vect, fun=fun, na.rm=TRUE, ID=FALSE)[[1]]
  if (length(values) != nrow(reaches)) stop("Terrain extraction did not return one value per reach")
  as.numeric(values)
}
terrain <- data.frame(
  reach_id=as.character(reaches$reach_id),
  elevation_mean_m=zonal_stat(terrain_rasters$elevation, mean),
  elevation_min_m=zonal_stat(terrain_rasters$elevation, min),
  elevation_max_m=zonal_stat(terrain_rasters$elevation, max),
  slope_mean_deg=zonal_stat(terrain_rasters$slope_deg, mean),
  valley_width_mean_m=zonal_stat(terrain_rasters$valley_width_m, mean),
  channel_gradient_mean=zonal_stat(terrain_rasters$channel_gradient, mean)
)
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
  if(observed_area <= 0) return(data.frame(
    reach_id=as.character(reaches$reach_id[i]),
    observed_buildings=NA_integer_, observed_road_km=NA_real_, area_ha=NA_real_,
    coverage_pct=0, buildings_exposed=NA_integer_, roads_exposed_km=NA_real_,
    building_exposure_pct=NA_real_, road_exposure_pct=NA_real_,
    road_assets_assessed=NA_integer_, road_assets_exposed=NA_integer_
  ))
  # Intersections with the single unioned observed footprint, not raw overlapping impact parts.
  bb <- lengths(st_intersects(b, observed))>0
  bi <- if(length(impacted)) lengths(st_intersects(b[bb,], impacted))>0 else rep(FALSE,sum(bb))
  total_buildings <- sum(bb); exposed_buildings <- sum(bi)
  # Intersect roads with coverage and impact; all lengths are unique unioned line geometry.
  total_roads <- clip_lines_length(r, observed)
  exposed_roads <- if(length(impacted)) clip_lines_length(r, impacted) else 0
  assessed_road_ids <- which(lengths(st_intersects(r, observed)) > 0)
  exposed_road_assets <- if (length(assessed_road_ids) && length(impacted)) {
    sum(lengths(st_intersects(r[assessed_road_ids, ], impacted)) > 0)
  } else 0L
  data.frame(
    reach_id=as.character(reaches$reach_id[i]),
    observed_buildings=total_buildings,
    observed_road_km=total_roads/1000,
    area_ha=impact_area/10000,
    coverage_pct=min(100,100*observed_area/reach_area),
    buildings_exposed=exposed_buildings,
    roads_exposed_km=exposed_roads/1000,
    building_exposure_pct=if(total_buildings)100*exposed_buildings/total_buildings else NA_real_,
    road_exposure_pct=if(total_roads>0)100*exposed_roads/total_roads else NA_real_,
    road_assets_assessed=length(assessed_road_ids),
    road_assets_exposed=exposed_road_assets
  )
}) |> dplyr::bind_rows()
source(file.path(root,'analysis','R','river_moran.R'))
stats <- river_moran(result$reach_id, result$building_exposure_pct)
result <- cbind(result,stats$local)
result$channel_km <- reaches$channel_km
result <- dplyr::left_join(result, terrain, by="reach_id")
building_intervals <- t(vapply(seq_len(nrow(result)), function(i) {
  wilson_interval(result$buildings_exposed[i], result$observed_buildings[i])
}, numeric(2)))
road_intervals <- t(vapply(seq_len(nrow(result)), function(i) {
  wilson_interval(result$road_assets_exposed[i], result$road_assets_assessed[i])
}, numeric(2)))
result$building_exposure_ci_lower_pct <- building_intervals[, "lower"]
result$building_exposure_ci_upper_pct <- building_intervals[, "upper"]
result$road_asset_exposure_pct <- ifelse(
  result$road_assets_assessed > 0,
  100 * result$road_assets_exposed / result$road_assets_assessed,
  NA_real_
)
result$road_asset_exposure_ci_lower_pct <- road_intervals[, "lower"]
result$road_asset_exposure_ci_upper_pct <- road_intervals[, "upper"]
normalized <- t(vapply(seq_len(nrow(result)), function(i) {
  normalized_exposure_metrics(
    result$buildings_exposed[i],
    result$area_ha[i],
    result$roads_exposed_km[i],
    result$channel_km[i]
  )
}, numeric(3)))
result$buildings_exposed_per_channel_km <- normalized[, "buildings_per_channel_km"]
result$impact_ha_per_channel_km <- normalized[, "impact_ha_per_channel_km"]
result$roads_exposed_km_per_channel_km <- normalized[, "roads_km_per_channel_km"]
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
dictionary <- data.frame(
  column=c(
    "reach_id", "area_ha", "coverage_pct", "channel_km",
    "observed_buildings", "buildings_exposed", "building_exposure_pct",
    "building_exposure_ci_lower_pct", "building_exposure_ci_upper_pct",
    "observed_road_km", "roads_exposed_km", "road_exposure_pct",
    "road_assets_assessed", "road_assets_exposed", "road_asset_exposure_pct",
    "road_asset_exposure_ci_lower_pct", "road_asset_exposure_ci_upper_pct",
    "buildings_exposed_per_channel_km", "impact_ha_per_channel_km",
    "roads_exposed_km_per_channel_km", "elevation_mean_m", "elevation_min_m",
    "elevation_max_m", "slope_mean_deg", "valley_width_mean_m",
    "channel_gradient_mean", "local_i", "local_p", "local_q", "cluster"
  ),
  unit=c(
    "identifier", "ha", "%", "km", "buildings", "buildings", "%", "%", "%",
    "km", "km", "% of assessed road length", "OSM ways", "OSM ways", "% of assessed OSM ways",
    "%", "%", "buildings/km", "ha/km", "km/km", "m", "m", "m", "degrees", "m",
    "ratio", "dimensionless", "probability", "adjusted probability", "category"
  ),
  formula=c(
    "Stable reviewed reach ID", "Area(intersection of reach, coverage, impact)",
    "100 * area(reach intersect coverage) / area(reach)", "Reviewed channel length inside reach",
    "Unique buildings intersecting assessed reach", "Unique assessed buildings intersecting impact",
    "100 * buildings_exposed / observed_buildings", "95% Wilson lower bound",
    "95% Wilson upper bound", "Unioned road length inside assessed reach",
    "Unioned road length intersecting impact", "100 * roads_exposed_km / observed_road_km",
    "Unique assessed road asset IDs", "Assessed road asset IDs intersecting impact",
    "100 * road_assets_exposed / road_assets_assessed", "95% Wilson lower bound",
    "95% Wilson upper bound", "buildings_exposed / channel_km", "area_ha / channel_km",
    "roads_exposed_km / channel_km", "Mean zonal elevation", "Minimum zonal elevation",
    "Maximum zonal elevation", "Mean zonal slope", "Mean zonal valley width",
    "Mean zonal channel gradient", "Global-standardized rate times spatial lag",
    "Conditional permutation p-value", "Benjamini-Hochberg adjusted local p-value",
    "Local Moran cluster category"
  ),
  source=c(
    rep("data/raw/reaches.geojson", 4),
    rep("data/raw/buildings.geojson and data/raw/coverage.geojson", 5),
    rep("data/raw/roads.geojson and data/raw/coverage.geojson", 8),
    rep("R output and reviewed channel length", 3),
    rep("data/ml_2026/predictors/*.tif", 6),
    rep("analysis/R/river_moran.R", 4)
  ),
  stringsAsFactors=FALSE
)
write.csv(dictionary,file.path(out,"data_dictionary.csv"),row.names=FALSE)
sha256_file <- function(path) digest::digest(file=path, algo="sha256", serialize=FALSE)
unosat_manifest <- jsonlite::read_json(file.path(raw,"unosat_2026_source_manifest.json"), simplifyVector=TRUE)
osm_manifest <- jsonlite::read_json(file.path(raw,"osm_source_manifest.json"), simplifyVector=TRUE)
reach_manifest <- jsonlite::read_json(file.path(raw,"reach_generation_qc.json"), simplifyVector=TRUE)
manifest_files <- c(
  unosat_manifest=file.path(raw, "unosat_2026_source_manifest.json"),
  osm_manifest=file.path(raw, "osm_source_manifest.json"),
  reach_review_manifest=file.path(raw, "reach_generation_qc.json")
)
source_files <- c(paths, terrain_files, manifest_files)
output_files <- c(
  reach_statistics_csv=file.path(out,"reach_statistics.csv"),
  reach_statistics_geojson=file.path(out,"reach_statistics.geojson"),
  corridor_summary=file.path(out,"corridor_summary.json"),
  data_dictionary=file.path(out,"data_dictionary.csv")
)
provenance <- list(
  generated_utc=format(Sys.time(), "%Y-%m-%dT%H:%M:%SZ", tz="UTC"),
  sources=list(
    unosat=list(
      citation=unosat_manifest$citation,
      source_urls=unosat_manifest$downloaded_from,
      observation_dates=unosat_manifest$observation_dates,
      source_archive_sha256=unosat_manifest$input_zip_sha256
    ),
    openstreetmap=list(
      source_url=osm_manifest$source_url,
      snapshot_utc=osm_manifest$snapshot_utc,
      license=osm_manifest$license,
      output_sha256=osm_manifest$files
    ),
    reach_geometry=list(
      source=reach_manifest$source,
      source_sha256=reach_manifest$source_sha256,
      review_date=reach_manifest$review_date,
      reviewer=reach_manifest$reviewer,
      method=reach_manifest$method
    )
  ),
  input_sha256=as.list(stats::setNames(vapply(source_files, sha256_file, character(1)), names(source_files))),
  output_sha256=as.list(stats::setNames(vapply(output_files, sha256_file, character(1)), names(output_files))),
  processing=list(
    script="analysis/R/01_exposure_analysis.R",
    crs="EPSG:32645",
    exposure_interpretation="Potential exposure from spatial intersection, not verified damage",
    coverage_interpretation="Outside satellite analysis coverage is unknown, not unaffected"
  )
)
jsonlite::write_json(provenance,file.path(out,"provenance.json"),auto_unbox=TRUE,na="null",pretty=TRUE,digits=12)
cat('Wrote ',nrow(final),' reach records.\n',sep='')
