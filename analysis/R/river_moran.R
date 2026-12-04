# Exploratory inference on consecutive reaches. Missing reaches break the chain.
river_moran <- function(id, rate, permutations=9999L, seed=20260826L) {
  stopifnot(length(id)==length(rate), !anyDuplicated(id), all(grepl("^R[0-9]+$",id)))
  index <- as.integer(sub("^R","",id))
  stopifnot(!anyDuplicated(index))
  w <- abs(outer(index,index,"-")) == 1
  w[!is.finite(rate),] <- FALSE
  w[,!is.finite(rate)] <- FALSE
  keep <- which(rowSums(w)>0)
  n <- length(keep)
  local <- data.frame(local_i=rep(NA_real_,length(id)), local_p=NA_real_, local_q=NA_real_,
                      cluster="Unavailable", neighbours=rowSums(w))
  global <- list(n=n,statistic=NA_real_,p=NA_real_,expected=NA_real_,permutations=permutations,seed=seed)
  x <- rate[keep]
  if(n < 5 || sd(x)==0) return(list(global=global,local=local))
  w <- w[keep,keep,drop=FALSE]
  w <- w/rowSums(w)
  z <- (x-mean(x))/sqrt(mean((x-mean(x))^2))
  lag <- drop(w %*% z)
  obs <- mean(z*lag)
  expected <- -1/(n-1)
  set.seed(seed)
  sim <- replicate(permutations,{v <- sample(z); mean(v*drop(w %*% v))})
  global$statistic <- obs
  global$expected <- expected
  global$p <- (1+sum(abs(sim-expected)>=abs(obs-expected)-1e-12))/(permutations+1)
  local$local_i[keep] <- z*lag
  # Exact conditional test. Hold the focal value fixed and enumerate neighbour sets.
  p <- vapply(seq_len(n),function(i){
    null <- z[i]*combn(z[-i],sum(w[i,]>0),mean)
    mean(abs(null-mean(null)) >= abs(z[i]*lag[i]-mean(null))-1e-12)
  },numeric(1))
  q <- p.adjust(p,"BH")
  local$local_p[keep] <- p
  local$local_q[keep] <- q
  quadrant <- paste0(ifelse(z>0,"High","Low"),"–",ifelse(lag>0,"high","low"))
  local$cluster[keep] <- ifelse(q<=0.05 & z*lag!=0,quadrant,"Not significant")
  list(global=global,local=local)
}
