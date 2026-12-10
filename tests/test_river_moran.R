source('analysis/R/river_moran.R')
ids <- sprintf('R%03d',1:9)
x <- c(1,2,3,NA,11,12,13,14,NA)
a <- river_moran(ids,x,999)
stopifnot(a$global$n==7, a$global$statistic>0,
          identical(as.numeric(a$local$neighbours),c(1,2,1,0,1,2,2,1,0)),
          is.na(a$local$local_i[4]), all(a$local$local_q>=a$local$local_p,na.rm=TRUE),
          identical(a,river_moran(ids,x,999)),
          is.na(river_moran(ids,rep(1,9))$global$statistic),
          is.na(river_moran(ids,rep(NA_real_,9))$global$statistic))
