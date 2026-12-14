# Reference values from R for tests/median-error-bars.check.js: MinaStat's median error bars and box plot.
#
# - Median: median().
# - Quartiles by Prism's rule (rank p(n + 1); Hyndman & Fan 1996, definition 6): quantile(x, type = 6).
# - 95% CI of the median: the exact binomial interval of DescTools::MedianCI(method = "exact") (its
#   SignTest), composed from base R as that package does: k = qbinom(0.025, n, 0.5), the interval runs
#   from the kth to the (n - k + 1)th smallest value (none when k = 0), and its actual confidence is
#   1 - 2 pbinom(k - 1, n, 0.5).
# - Box plot: ggplot2's stat_boxplot through layer_data() (quartiles by quantile(type = 7), Tukey
#   whiskers to the most extreme values within 1.5 IQR of the box), and quantile(type = 7).
#
# The samples are read from tests/median-error-bars-reference-scipy.json (median-error-bars-oracle.py).
# Run: Rscript tests/median-error-bars-reference.R   (writes tests/median-error-bars-reference.json)
suppressPackageStartupMessages({ library(jsonlite); library(ggplot2) })
here <- dirname(normalizePath(sub('^--file=', '', grep('^--file=', commandArgs(FALSE), value = TRUE))))
S <- fromJSON(file.path(here, 'median-error-bars-reference-scipy.json'), simplifyVector = FALSE)
out <- list(R = R.version.string, ggplot2 = as.character(packageVersion('ggplot2')), samples = list())
for (name in names(S$samples)) {
  x <- as.numeric(unlist(S$samples[[name]]$values)); n <- length(x); s <- sort(x)
  q6 <- unname(quantile(x, c(0.25, 0.75), type = 6))
  q7 <- unname(quantile(x, c(0.25, 0.5, 0.75), type = 7))
  k <- qbinom(0.025, n, 0.5)
  ci <- if (k >= 1) c(s[k], s[n - k + 1]) else c(NA, NA)
  level <- if (k >= 1) 1 - 2 * pbinom(k - 1, n, 0.5) else NA
  ld <- layer_data(ggplot(data.frame(g = 'a', y = x), aes(g, y)) + geom_boxplot(), 1)
  out$samples[[name]] <- list(median = median(x), q1 = q6[1], q3 = q6[2], ciLo = ci[1], ciHi = ci[2], level = level,
    box = list(q1 = q7[1], med = q7[2], q3 = q7[3], lower = ld$lower, middle = ld$middle, upper = ld$upper,
      ymin = ld$ymin, ymax = ld$ymax, outliers = I(sort(as.numeric(unlist(ld$outliers))))))
}
writeLines(toJSON(out, auto_unbox = TRUE, digits = NA, na = 'null'), file.path(here, 'median-error-bars-reference.json'))
