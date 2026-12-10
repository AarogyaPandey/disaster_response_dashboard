source("analysis/R/exposure_metrics.R")

small_sample <- wilson_interval(8, 245)
large_sample <- wilson_interval(499, 4556)

stopifnot(small_sample[["lower"]] > 0)
stopifnot(small_sample[["upper"]] < 100)
stopifnot(
  diff(small_sample) > diff(large_sample),
  small_sample[["lower"]] < 8 / 245 * 100,
  small_sample[["upper"]] > 8 / 245 * 100
)
stopifnot(all(is.na(wilson_interval(0, 0))))

normalized <- normalized_exposure_metrics(8, 2, 1, 2)
stopifnot(isTRUE(all.equal(
  unname(normalized),
  c(4, 1, 0.5)
)))
stopifnot(all(is.na(normalized_exposure_metrics(8, 2, 1, 0))))
