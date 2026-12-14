# Reference values for Dunn's multiple comparisons test in tests/anova.check.js: Dunn's test with
# the Bonferroni correction, which is what GraphPad Prism reports under that name (z from the mean
# ranks of all groups ranked together, tie-corrected; the two-sided P times the number of
# comparisons, at most 1). After the Friedman test the mean ranks come from ranks within each row.
# Not part of `npm test` (needs R); the output is frozen in dunn-reference.json.
#
#   STATLAB_RLIB=/path/to/library Rscript tests/dunn-reference.R
#
# Packages: dunn.test, PMCMRplus, jsonlite. Each case records the function that produced it in
# `source`; "COMPOSED" marks values put together from library pieces.
lib <- Sys.getenv("STATLAB_RLIB")
if (nzchar(lib)) .libPaths(c(lib, .libPaths()))
suppressPackageStartupMessages({ library(dunn.test); library(PMCMRplus); library(jsonlite) })
args <- commandArgs(FALSE)
here <- dirname(normalizePath(sub("^--file=", "", args[grep("^--file=", args)])))

# Pairs in MinaStat's order, 0-based: (0,1) (0,2) (0,3) (1,2) (1,3) (2,3).
pairs_all <- function(k) { out <- list(); for (i in 1:(k - 1)) for (j in (i + 1):k) out[[length(out) + 1]] <- c(i, j); out }
# A lower-triangular PMCMRplus p-value matrix, read for levels i < j.
tri <- function(pv, names, i, j) pv[names[j], names[i]]

# ---- Kruskal-Wallis: four groups of unequal size, ties inside and across groups ----
kw <- list(names = c("Ctl", "A", "B", "C"),
  groups = list(c(3.1, 4.2, 4.2, 5.0, 3.8), c(5.5, 6.1, 4.2, 7.3, 6.8, 5.9), c(8.2, 7.7, 9.1, 6.8, 8.8), c(4.9, 5.0, 6.1, 5.5)))
x <- unlist(kw$groups)
g <- factor(rep(kw$names, lengths(kw$groups)), levels = kw$names)
P <- pairs_all(4)
# dunn.test labels a comparison "<level> - <level>"; look each pair up in either order.
dunn_p <- function(method) {
  d <- invisible(capture.output(r <- dunn.test(x, g, method = method, altp = TRUE, kw = FALSE, table = FALSE, list = FALSE)))
  if (is.null(r$altP.adjusted)) stop("dunn.test returned no altP.adjusted: ", paste(names(r), collapse = ", "))
  function(i, j) {
    k <- match(paste(kw$names[i], "-", kw$names[j]), r$comparisons)
    if (is.na(k)) k <- match(paste(kw$names[j], "-", kw$names[i]), r$comparisons)
    if (is.na(k)) stop("no comparison ", kw$names[i], " / ", kw$names[j], " in: ", paste(r$comparisons, collapse = "; "))
    r$altP.adjusted[k]
  }
}
bonf <- dunn_p("bonferroni"); raw <- dunn_p("none")
pm <- kwAllPairsDunnTest(x, g, p.adjust.method = "bonferroni")$p.value
all_p <- sapply(P, function(ij) bonf(ij[1], ij[2]))
all_pm <- sapply(P, function(ij) tri(pm, kw$names, ij[1], ij[2]))
# Each vs a control that is not the first group (A): kwManyOneDunnTest compares with the first level.
g_ctl <- relevel(g, ref = "A")
mo <- kwManyOneDunnTest(x, g_ctl, p.adjust.method = "bonferroni")$p.value
others <- c("Ctl", "B", "C")
# Two chosen pairs: Bonferroni over a family of two.
chosen <- list(c(1, 3), c(2, 4))
chosen_p <- sapply(chosen, function(ij) min(1, 2 * raw(ij[1], ij[2])))

# ---- Friedman: six rows (subjects) by four columns, ties within rows ----
fr <- list(names = c("Base", "Wk1", "Wk2", "Wk3"),
  rows = list(c(5.1, 6.0, 6.0, 7.2), c(4.8, 5.5, 6.3, 6.1), c(6.2, 6.2, 7.0, 7.9), c(5.0, 5.9, 5.4, 6.8), c(4.4, 5.2, 6.6, 6.6), c(5.7, 6.1, 6.9, 7.5)))
y <- unlist(fr$rows)
grp <- factor(rep(fr$names, times = length(fr$rows)), levels = fr$names)
blk <- factor(rep(seq_along(fr$rows), each = length(fr$names)))
sg <- frdAllPairsSiegelTest(y, grp, blk, p.adjust.method = "bonferroni")$p.value
fr_p <- sapply(P, function(ij) tri(sg, fr$names, ij[1], ij[2]))

zero <- function(l) lapply(l, function(ij) ij - 1)
out <- list(
  kw = list(names = kw$names, groups = kw$groups,
    all = list(pairs = zero(P), p = all_p, p_pmcmr = all_pm,
      source = "dunn.test::dunn.test(method = 'bonferroni', altp = TRUE); PMCMRplus::kwAllPairsDunnTest(p.adjust.method = 'bonferroni')"),
    control = list(control = 1, names = others, p = as.numeric(mo[others, 1]),
      source = "PMCMRplus::kwManyOneDunnTest(p.adjust.method = 'bonferroni'), control A"),
    chosen = list(pairs = zero(chosen), p = chosen_p,
      source = "COMPOSED: dunn.test::dunn.test(method = 'none', altp = TRUE) times 2 selected pairs")),
  friedman = list(names = fr$names, rows = fr$rows,
    all = list(pairs = zero(P), p = fr_p,
      source = "PMCMRplus::frdAllPairsSiegelTest(p.adjust.method = 'bonferroni'): z on the mean ranks within rows, sqrt(k(k+1)/(6n))")),
  versions = list(R = R.version.string, dunn.test = as.character(packageVersion("dunn.test")), PMCMRplus = as.character(packageVersion("PMCMRplus"))))
writeLines(toJSON(out, auto_unbox = TRUE, digits = 15, pretty = TRUE), file.path(here, "dunn-reference.json"))
cat("wrote dunn-reference.json\n")
