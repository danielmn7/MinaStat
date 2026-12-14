# Reference values for tests/multi-t.check.js taken from released R packages.
# Not part of `npm test` (needs R); the output is frozen in multi-t-reference-r.json.
#
#   STATLAB_RLIB=/path/to/library Rscript tests/multi-t-reference.R
#
# Packages: stats, exactRankTests, jsonlite.
# Each block records the function that produced it in `source`. "COMPOSED" marks a
# value put together from library pieces rather than returned by one function.
lib <- Sys.getenv("STATLAB_RLIB")
if (nzchar(lib)) .libPaths(c(lib, .libPaths()))
suppressPackageStartupMessages({ library(exactRankTests); library(jsonlite) })
out <- list(versions = list(R = R.version.string, exactRankTests = as.character(packageVersion("exactRankTests"))))

# ---- fixtures (the same numbers as tests/multi-t.check.js) ----
# MARKERS: three rows, two column groups, six subcolumns; the first group has five values.
MARKERS <- list(
  CD45 = list(c(0, 2, 1.43, 1.14, 0), c(7.18, 2.28, 5.65, 4.87, 7.14, 6.08)),
  CD140a = list(c(0, 0, 0, 1.96, 0), c(2.76, 2.47, 2.67, 2.34, 0, 0.74)),
  CD31 = list(c(0, 0, 0, 0, 0), c(4.26, 8.33, 13.1, 6.06, 11.4, 3.77)))
# TRIO: four rows, three column groups, five subcolumns, no ties; NA marks a blank cell.
TRIO <- list(
  r1 = list(c(4.1, 5.3, 3.8, 6.2, 4.9), c(6.7, 7.9, 5.6, 8.4, 7.1), c(5.0, 4.4, 6.1, 5.7, 3.9)),
  r2 = list(c(12.2, 10.5, 11.8, 13.1, 9.7), c(12.9, 11.4, 13.6, 12.5, 10.9), c(15.2, 16.8, 14.1, 17.5, 15.9)),
  r3 = list(c(2.2, 3.1, 2.7, NA, 3.6), c(2.9, 2.5, 3.3, 4.0, 3.4), c(1.8, 2.6, 2.0, 3.0, 2.4)),
  r4 = list(c(8.3, 7.6, 9.4, 8.8, 7.1), c(9.9, 10.6, 8.5, 11.2, 9.1), c(7.9, 9.0, 8.1, 9.6, 6.8)))

clean <- function(x) x[!is.na(x)]
tt <- function(a, b, ...) {
  r <- t.test(a, b, ...)
  list(t = unname(r$statistic), df = unname(r$parameter), p = r$p.value, diff = unname(r$estimate[1] - if (length(r$estimate) > 1) r$estimate[2] else 0),
    ci = as.numeric(r$conf.int))
}
holm_sidak <- function(p) {  # step-down Šídák: Holm's order with 1 - (1 - p)^(m - rank + 1)
  m <- length(p); o <- order(p); adj <- numeric(m); prev <- 0
  for (r in seq_len(m)) { prev <- max(prev, 1 - (1 - p[o[r]])^(m - r + 1)); adj[o[r]] <- min(1, prev) }
  adj
}
adjust <- function(p) list(
  bonferroni = p.adjust(p, "bonferroni"), `fdr-bh` = p.adjust(p, "BH"), `fdr-by` = p.adjust(p, "BY"),
  sidak = 1 - (1 - p)^length(p), `holm-sidak` = holm_sidak(p),
  source = "stats::p.adjust for bonferroni, fdr-bh, fdr-by; COMPOSED from raw p for sidak and holm-sidak")

# ---- MARKERS: first group vs second on every row ----
welch <- lapply(MARKERS, function(g) tt(g[[1]], g[[2]]))
student <- lapply(MARKERS, function(g) tt(g[[1]], g[[2]], var.equal = TRUE))
out$markers <- list(
  welch = welch, student = student,
  welch_adjust = adjust(sapply(welch, function(r) r$p)), student_adjust = adjust(sapply(student, function(r) r$p)),
  mannwhitney = lapply(MARKERS, function(g) { r <- wilcox.exact(g[[1]], g[[2]], exact = TRUE); list(p = r$p.value) }),
  source = "stats::t.test (Welch default, var.equal = TRUE for Student); exactRankTests::wilcox.exact (tied values)")
out$markers$mannwhitney_adjust <- adjust(sapply(out$markers$mannwhitney, function(r) r$p))

# ---- TRIO: a different pair of column groups on each row; r3 is left out of some families ----
PAIRS <- list(r1 = c(1, 2), r2 = c(1, 3), r3 = c(2, 3), r4 = c(3, 2))
pick <- function(row) { g <- TRIO[[row]]; p <- PAIRS[[row]]; list(g[[p[1]]], g[[p[2]]]) }
trio_welch <- lapply(names(TRIO), function(row) { g <- pick(row); tt(clean(g[[1]]), clean(g[[2]])) }); names(trio_welch) <- names(TRIO)
trio_paired <- lapply(names(TRIO), function(row) { g <- pick(row); tt(g[[1]], g[[2]], paired = TRUE) }); names(trio_paired) <- names(TRIO)
trio_mw <- lapply(names(TRIO), function(row) { g <- pick(row); r <- wilcox.test(clean(g[[1]]), clean(g[[2]]), exact = TRUE); list(U1 = unname(r$statistic), p = r$p.value) }); names(trio_mw) <- names(TRIO)
trio_wsr <- lapply(names(TRIO), function(row) { g <- pick(row); r <- wilcox.test(g[[1]], g[[2]], paired = TRUE, exact = TRUE); list(Wpos = unname(r$statistic), p = r$p.value) }); names(trio_wsr) <- names(TRIO)
ps <- function(x, rows = names(x)) sapply(x[rows], function(r) r$p)
out$trio <- list(
  welch = trio_welch, paired = trio_paired, mannwhitney = trio_mw, wilcoxon = trio_wsr,
  welch_adjust = adjust(ps(trio_welch)), paired_adjust = adjust(ps(trio_paired)),
  mannwhitney_adjust = adjust(ps(trio_mw)), wilcoxon_adjust = adjust(ps(trio_wsr)),
  # the family when r3 is not chosen: three tests, not four
  welch_adjust_without_r3 = adjust(ps(trio_welch, c("r1", "r2", "r4"))),
  source = "stats::t.test (Welch; paired = TRUE drops incomplete pairs), stats::wilcox.test(exact = TRUE), unpaired and paired")

here <- sub("--file=", "", grep("--file=", commandArgs(FALSE), value = TRUE))
target <- file.path(if (length(here)) dirname(here) else ".", "multi-t-reference-r.json")
writeLines(toJSON(out, digits = NA, auto_unbox = TRUE, pretty = TRUE), target)
cat("wrote", target, "\n")
