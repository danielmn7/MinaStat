# Reference values for Welch's ANOVA (one-way ANOVA without assuming equal SDs; project
# version 26) in tests/anova.check.js, from base R's stats::oneway.test(var.equal = FALSE).
# Not part of `npm test` (needs R); the output is frozen in welch-anova-reference.json.
#
#   Rscript tests/welch-anova-reference.R
#
# Data sets: equal n; unequal n with unequal SDs (where the ordinary ANOVA's P and Welch's P
# fall on opposite sides of 0.05, the Analyze-dialog fixture of tests/anova-ui.check.js); four groups.
suppressPackageStartupMessages(library(jsonlite))
sets <- list(
  equal_n = list(c(22, 24, 21, 25, 23), c(30, 28, 31, 27, 29), c(26, 25, 27, 24, 28)),
  unequal_sd = list(c(10.1, 9.8, 10.4, 10.0, 9.7, 10.3), c(10.5, 10.9, 10.4, 10.8, 10.6, 10.7), c(4, 25, 8, 20)),
  four_groups = list(c(22, 24, 21, 25, 23, 26), c(30, 28, 31, 27, 29), c(26, 25, 27, 24, 28, 30, 31), c(35, 31, 38, 29))
)
out <- list(versions = list(R = R.version.string))
for (name in names(sets)) {
  g <- sets[[name]]
  y <- unlist(g)
  f <- factor(rep(seq_along(g), lengths(g)))
  w <- oneway.test(y ~ f, var.equal = FALSE)
  o <- oneway.test(y ~ f, var.equal = TRUE)
  out[[name]] <- list(groups = g, F = unname(w$statistic), df1 = unname(w$parameter[1]), df2 = unname(w$parameter[2]),
    p = w$p.value, ordinaryP = o$p.value, source = "stats::oneway.test(var.equal = FALSE); ordinaryP: var.equal = TRUE")
}
here <- sub("--file=", "", grep("--file=", commandArgs(FALSE), value = TRUE))
target <- file.path(if (length(here)) dirname(here) else ".", "welch-anova-reference.json")
writeLines(toJSON(out, digits = NA, auto_unbox = TRUE, pretty = TRUE), target)
