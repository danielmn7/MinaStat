# Reference values for the data check in js/stat-advice.js (tests/stat-advice.check.js):
# - the 95% confidence interval of a group's SD, sd * sqrt(df / qchisq(c(.975, .025), df));
# - the smallest P an exact rank test can give on completely separated data: Mann-Whitney
#   (wilcox.test(exact = TRUE), two independent groups of n1 and n2, each 2..8; corrected
#   below only for n1 = n2) and Wilcoxon
#   signed-rank (n = 2..8 differences, all of one sign);
# - those floors corrected for m = 1..6 comparisons that all reach the floor: p.adjust's
#   Bonferroni, Holm, BH and BY, and Sidak as 1 - (1 - p)^m. The smallest adjusted P is the one
#   reported (min over the family).
# Not part of `npm test` (needs R); the output is frozen in stat-advice-reference.json.
#
#   Rscript tests/stat-advice-reference.R
#
# Packages: stats, jsonlite.
lib <- Sys.getenv("STATLAB_RLIB")
if (nzchar(lib)) .libPaths(c(lib, .libPaths()))
suppressPackageStartupMessages(library(jsonlite))
args <- commandArgs(FALSE)
here <- dirname(normalizePath(sub("^--file=", "", args[grep("^--file=", args)])))

sd_groups <- list(
  c(10.2, 11.8, 9.6, 12.4),
  c(3.4, 3.7, 3.5),
  c(118, 131, 109, 124, 127),
  c(4.1, 5.0, 4.4, 3.8, 6.2, 7.1, 5.9, 6.8),
  c(1, 2),
  c(0.012, 0.019, 0.011, 0.025, 0.016, 0.021, 0.014, 0.018, 0.02, 0.013, 0.017, 0.015))
sd_ci <- lapply(sd_groups, function(v) {
  df <- length(v) - 1; s <- sd(v)
  list(values = v, sd = s, ci = s * sqrt(df / qchisq(c(0.975, 0.025), df)))
})

adjusted <- function(p) {
  out <- list()
  for (m in 1:6) {
    ps <- rep(p, m)
    out[[m]] <- list(m = m,
      bonferroni = min(p.adjust(ps, "bonferroni")), holm = min(p.adjust(ps, "holm")),
      `fdr-bh` = min(p.adjust(ps, "BH")), `fdr-by` = min(p.adjust(ps, "BY")),
      sidak = 1 - (1 - p)^m)
  }
  out
}

suppressWarnings({
  mw <- list()
  for (n1 in 2:8) for (n2 in 2:8) {
    p <- wilcox.test(seq_len(n1), seq_len(n2) + 100, exact = TRUE)$p.value
    # Corrected floors for equal groups only (the unequal pairs check the raw floor).
    mw[[length(mw) + 1]] <- if (n1 == n2) list(n1 = n1, n2 = n2, p = p, adjusted = adjusted(p)) else list(n1 = n1, n2 = n2, p = p)
  }
  wsr <- list()
  for (n in 2:8) {
    p <- wilcox.test(seq_len(n), mu = 0, exact = TRUE)$p.value
    wsr[[length(wsr) + 1]] <- list(n = n, p = p, adjusted = adjusted(p))
  }
})

out <- list(
  sdCI = sd_ci,
  mannWhitney = mw,
  wilcoxon = wsr,
  source = list(sdCI = "sd * sqrt(df / qchisq(c(0.975, 0.025), df))",
    mannWhitney = "stats::wilcox.test(a, b, exact = TRUE), a = 1..n1, b = 101..100+n2",
    wilcoxon = "stats::wilcox.test(1..n, mu = 0, exact = TRUE)",
    adjusted = "min(stats::p.adjust(rep(p, m), method)); sidak = 1 - (1 - p)^m"),
  versions = list(R = R.version.string, jsonlite = as.character(packageVersion("jsonlite"))))
writeLines(toJSON(out, auto_unbox = TRUE, digits = 15, pretty = TRUE), file.path(here, "stat-advice-reference.json"))
