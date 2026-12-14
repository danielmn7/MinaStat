# Reference values for tests/holm-pairwise.check.js taken from released R packages: the
# Holm-Bonferroni correction (S1) and per-pair Mann-Whitney / Wilcoxon comparisons with a
# correction after Kruskal-Wallis / Friedman (S2), project version 24.
# Not part of `npm test` (needs R); the output is frozen in holm-pairwise-reference.json.
#
#   STATLAB_RLIB=/path/to/library Rscript tests/holm-pairwise-reference.R
#
# Packages: stats (p.adjust, pairwise.wilcox.test, wilcox.test), exactRankTests (wilcox.exact,
# exact P with tied values), jsonlite. Each block records the function that produced it in
# `source`. "COMPOSED" marks a value put together from library pieces rather than returned by
# one function (Šídák and Holm-Šídák from raw P, with the formula of multi-t-reference.R; the
# each-vs-control and chosen-pair families from raw P plus p.adjust over that family only).
lib <- Sys.getenv("STATLAB_RLIB")
if (nzchar(lib)) .libPaths(c(lib, .libPaths()))
suppressPackageStartupMessages({ library(exactRankTests); library(jsonlite) })
out <- list(versions = list(R = R.version.string, exactRankTests = as.character(packageVersion("exactRankTests")),
  jsonlite = as.character(packageVersion("jsonlite"))))

holm_sidak <- function(p) {  # step-down Šídák: Holm's order with 1 - (1 - p)^(m - rank + 1)
  m <- length(p); o <- order(p); adj <- numeric(m); prev <- 0
  for (r in seq_len(m)) { prev <- max(prev, 1 - (1 - p[o[r]])^(m - r + 1)); adj[o[r]] <- min(1, prev) }
  adj
}
# Every MinaStat correction that has an R function or a pinned formula. NA (a pair R cannot
# test) stays NA and is left out of the family, as p.adjust does.
adjust_all <- function(p) {
  ok <- !is.na(p); q <- p[ok]
  put <- function(v) { r <- rep(NA_real_, length(p)); r[ok] <- v; r }
  list(none = put(q), holm = put(p.adjust(q, "holm")), bonferroni = put(p.adjust(q, "bonferroni")),
    `fdr-bh` = put(p.adjust(q, "BH")), `fdr-by` = put(p.adjust(q, "BY")),
    sidak = put(1 - (1 - q)^length(q)), `holm-sidak` = put(holm_sidak(q)))
}

# ---- S1: p.adjust(method = "holm") on fixed vectors ----
VECTORS <- list(
  ties = c(0.01, 0.02, 0.02, 0.04, 0.03),
  one_is_1 = c(0.2, 1, 0.01, 0.6),
  one_is_0 = c(0, 0.03, 0.5, 0.004),
  single = c(0.04),
  two_equal_smallest = c(0.005, 0.2, 0.005, 0.03),
  running_max = c(0.012, 0.01, 0.011),
  m10 = c(0.042, 0.001, 0.216, 0.008, 0.06, 0.039, 0.205, 0.041, 0.074, 0.212),
  capped = c(0.3, 0.45, 0.6, 0.02))
out$padjust <- lapply(VECTORS, function(p) list(p = p, holm = p.adjust(p, "holm"), bonferroni = p.adjust(p, "bonferroni")))
out$padjust_source <- "stats::p.adjust(method = \"holm\" / \"bonferroni\")"

# ---- S2 fixtures ----
long <- function(groups) list(x = unlist(groups), g = factor(rep(seq_along(groups), lengths(groups))))
k_pairs <- function(k) { r <- list(); for (i in 1:(k - 1)) for (j in (i + 1):k) r[[length(r) + 1]] <- c(i, j); r }
# Raw P of every pair from pairwise.wilcox.test with no correction (its matrix has row j, column i).
pw_raw <- function(groups, paired, exact) {
  d <- long(groups)
  m <- suppressWarnings(pairwise.wilcox.test(d$x, d$g, p.adjust.method = "none", paired = paired, exact = exact)$p.value)
  sapply(k_pairs(length(groups)), function(pr) m[pr[2] - 1, pr[1]])
}
pw_adjusted <- function(groups, paired, exact, method) {
  d <- long(groups)
  m <- suppressWarnings(pairwise.wilcox.test(d$x, d$g, p.adjust.method = method, paired = paired, exact = exact)$p.value)
  sapply(k_pairs(length(groups)), function(pr) m[pr[2] - 1, pr[1]])
}
ert_raw <- function(groups, paired) sapply(k_pairs(length(groups)), function(pr)
  wilcox.exact(groups[[pr[1]]], groups[[pr[2]]], paired = paired, exact = TRUE)$p.value)
# MinaStat's family orders (0-based pairs): every pair i < j; each vs control [i, control]; chosen pairs as given.
families <- function(k, control, chosen) list(
  list(family = "all", pairs = lapply(k_pairs(k), function(pr) pr - 1)),
  list(family = "control", control = control, pairs = lapply(setdiff(0:(k - 1), control), function(i) c(i, control))),
  list(family = "custom", pairs = chosen))
build <- function(name, groups, paired, raw, raw_source, pw = NULL, control = 2, chosen = list(c(0, 3), c(1, 2))) {
  all <- k_pairs(length(groups))
  lookup <- function(pr) { a <- min(pr) + 1; b <- max(pr) + 1; raw[which(sapply(all, function(x) x[1] == a && x[2] == b))] }
  fams <- lapply(families(length(groups), control, chosen), function(f) {
    p <- sapply(f$pairs, lookup)
    f$adjusted <- adjust_all(p)
    f$source <- paste0("COMPOSED: raw P (", raw_source, ") + stats::p.adjust over this family; Šídák and Holm-Šídák from the formula")
    f
  })
  # Every pair, straight from pairwise.wilcox.test where it is the reference.
  if (!is.null(pw)) fams[[1]]$pairwise <- list(holm = pw$holm, bonferroni = pw$bonferroni, `fdr-bh` = pw$BH, `fdr-by` = pw$BY,
    source = "stats::pairwise.wilcox.test(p.adjust.method = \"holm\" / \"bonferroni\" / \"BH\" / \"BY\")")
  list(name = name, paired = paired, groups = groups, raw = raw, raw_source = raw_source, families = fams)
}
pw_set <- function(groups, paired, exact) {
  ms <- c("holm", "bonferroni", "BH", "BY"); r <- lapply(ms, function(m) pw_adjusted(groups, paired, exact, m)); names(r) <- ms; r
}

# A. Kruskal-Wallis groups without ties: R's exact Mann-Whitney P (n < 50, no ties).
KW_EXACT <- list(c(3.1, 4.7, 2.2, 5.9, 4.0, 3.6), c(6.8, 7.4, 5.5, 8.1, 6.3), c(4.4, 5.1, 3.3, 6.0, 4.9, 5.7, 2.8), c(9.2, 7.9, 8.8, 10.4, 7.0))
stopifnot(!anyDuplicated(unlist(KW_EXACT)))
# B. Tied values in small groups: MinaStat gives the exact P with ties, which base R does not
#    compute; exactRankTests::wilcox.exact does.
#    The last two groups are one value each, all equal: that pair is tested and has P = 1.
KW_TIES <- list(c(2, 3, 3, 5, 6, 6), c(5, 7, 7, 8, 9), c(3, 4, 6, 6, 7, 10), c(8, 9, 9, 11, 12, 10), c(7, 7, 7, 7), c(7, 7, 7))
# C. Tied values in groups of more than 100 (MinaStat's normal approximation with continuity and
#    tie correction, R's exact = FALSE).
set.seed(20261210)
KW_LARGE <- list(sample(0:9, 101, TRUE), sample(1:11, 104, TRUE), sample(3:7, 101, TRUE), sample(2:9, 102, TRUE))
# D. Friedman columns, matched rows, no tied or zero differences: R's exact signed-rank P. The
#    fifth column repeats the third, so that pair has only zero differences (P = 1 in R's exact test).
#    The first seed from 1 whose rounded values give no tied or zero difference in any other pair.
tie_free <- function(cols) all(sapply(k_pairs(length(cols)), function(pr) {
  if (pr[1] == 3 && pr[2] == 5) return(TRUE)
  d <- round(cols[[pr[1]]] - cols[[pr[2]]], 6); all(d != 0) && !anyDuplicated(abs(d))
}))
for (seed in 1:1000) {
  set.seed(seed)
  subj <- rnorm(8, 10, 1.5)
  FR_EXACT <- lapply(c(0, 1.2, -0.4, 2.1), function(shift) round(subj + shift + rnorm(8, 0, 0.8), 1))
  FR_EXACT[[5]] <- FR_EXACT[[3]]
  if (tie_free(FR_EXACT)) break
}
stopifnot(tie_free(FR_EXACT))
out$friedman_exact_seed <- seed
# E. Tied and zero differences in a small table: exact P with ties from exactRankTests.
FR_TIES <- list(c(4, 6, 5, 7, 3, 6, 5, 8, 6), c(5, 6, 7, 9, 4, 8, 5, 9, 8), c(3, 5, 5, 6, 3, 4, 6, 7, 5), c(6, 8, 7, 9, 6, 8, 7, 10, 9))
# F. More than 200 matched rows with ties and zeros: normal approximation in MinaStat and in R (exact = FALSE).
set.seed(20261211)
base <- sample(1:12, 210, TRUE)
FR_LARGE <- list(base, base + sample(-2:3, 210, TRUE), base + sample(-3:2, 210, TRUE), base + sample(-1:4, 210, TRUE))
for (pr in k_pairs(4)) {  # keep clear of |V - mean| < 0.5, where R's continuity correction and MinaStat's differ
  d <- FR_LARGE[[pr[1]]] - FR_LARGE[[pr[2]]]; d <- d[d != 0]; r <- rank(abs(d)); v <- sum(r[d > 0])
  stopifnot(abs(v - length(d) * (length(d) + 1) / 4) >= 0.5)
}

out$sets <- list(
  build("kruskal_exact", KW_EXACT, FALSE, pw_raw(KW_EXACT, FALSE, NULL), "stats::pairwise.wilcox.test, exact (no ties)", pw_set(KW_EXACT, FALSE, NULL)),
  build("kruskal_ties_small", KW_TIES, FALSE, ert_raw(KW_TIES, FALSE), "exactRankTests::wilcox.exact(exact = TRUE), tied values"),
  build("kruskal_ties_large", KW_LARGE, FALSE, pw_raw(KW_LARGE, FALSE, FALSE), "stats::pairwise.wilcox.test(exact = FALSE), continuity and tie correction",
    pw_set(KW_LARGE, FALSE, FALSE), control = 2, chosen = list(c(0, 1), c(2, 3))),
  build("friedman_exact", FR_EXACT, TRUE, pw_raw(FR_EXACT, TRUE, NULL), "stats::pairwise.wilcox.test(paired = TRUE), exact (no ties, no zeros)",
    pw_set(FR_EXACT, TRUE, NULL), control = 3, chosen = list(c(0, 3), c(2, 4), c(1, 2))),
  build("friedman_ties_small", FR_TIES, TRUE, ert_raw(FR_TIES, TRUE), "exactRankTests::wilcox.exact(paired = TRUE, exact = TRUE), tied and zero differences"),
  build("friedman_ties_large", FR_LARGE, TRUE, pw_raw(FR_LARGE, TRUE, FALSE), "stats::pairwise.wilcox.test(paired = TRUE, exact = FALSE), continuity and tie correction",
    pw_set(FR_LARGE, TRUE, FALSE)))

here <- sub("--file=", "", grep("--file=", commandArgs(FALSE), value = TRUE))
target <- file.path(if (length(here)) dirname(here) else ".", "holm-pairwise-reference.json")
writeLines(toJSON(out, digits = NA, auto_unbox = TRUE, pretty = TRUE, na = "null"), target)
cat("wrote", target, "\n")
