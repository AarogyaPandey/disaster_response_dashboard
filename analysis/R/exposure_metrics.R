wilson_interval <- function(successes, total, confidence = 0.95) {
  if (length(successes) != 1L || length(total) != 1L) {
    stop("Wilson interval expects scalar counts")
  }
  if (is.na(successes) || is.na(total) || total <= 0) {
    return(c(lower = NA_real_, upper = NA_real_))
  }
  if (successes < 0 || successes > total || total != as.integer(total)) {
    stop("Wilson interval requires valid integer counts")
  }

  z <- qnorm(1 - (1 - confidence) / 2)
  proportion <- successes / total
  denominator <- 1 + z^2 / total
  centre <- (proportion + z^2 / (2 * total)) / denominator
  half_width <- z * sqrt(
    proportion * (1 - proportion) / total + z^2 / (4 * total^2)
  ) / denominator
  c(
    lower = 100 * max(0, centre - half_width),
    upper = 100 * min(1, centre + half_width)
  )
}

normalized_exposure_metrics <- function(
  buildings_exposed,
  impact_ha,
  roads_exposed_km,
  channel_km
) {
  if (is.na(channel_km) || !is.finite(channel_km) || channel_km <= 0) {
    return(c(
      buildings_per_channel_km = NA_real_,
      impact_ha_per_channel_km = NA_real_,
      roads_km_per_channel_km = NA_real_
    ))
  }
  c(
    buildings_per_channel_km = buildings_exposed / channel_km,
    impact_ha_per_channel_km = impact_ha / channel_km,
    roads_km_per_channel_km = roads_exposed_km / channel_km
  )
}
