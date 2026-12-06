# Terrain predictor rasters

These GeoTIFFs are sourced from
[`AarogyaPandey/bhotekoshi-2026-flash-flood-ml`](https://github.com/AarogyaPandey/bhotekoshi-2026-flash-flood-ml)
at commit `d6a1f66bef1e885a2c210d888e12c47d879051c5`, under
`updated_code_block/data/processed/ml_predictors/`. They are aligned on the
study's EPSG:32645, 30 m grid and retain their original raster values and
georeferencing. The curvature source filenames carry a `90m` suffix even
though those rasters are aligned to the 30 m output grid.

`log_spi.tif` is the log-transformed stream power index, not raw SPI.
`worldcover.tif` contains categorical ESA WorldCover codes. Continuous map
legends use the sampled 2nd and 98th percentiles to keep outliers from
compressing the visible color range; values are not altered in the source.
