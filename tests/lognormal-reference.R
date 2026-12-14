# Reference values for the lognormal analyses in tests/lognormal.check.js: the lognormal t test
# (Student's and Welch's t test on the logarithms, reported as geometric means and their ratio),
# the Hodges–Lehmann ratio reported with the Lognormal option of the Mann-Whitney test, the
# normality tests run on the logarithms (lognormality tests), and the likelihood comparison of a
# normal and a lognormal fit (Burnham and Anderson 2002, section 6.7.2).
# Not part of `npm test` (needs R); the output is frozen in lognormal-reference.json. Afterwards run
# tests/lognormal-oracle.py, which adds the D'Agostino-Pearson values from SciPy.
#
#   STATLAB_RLIB=/path/to/library Rscript tests/lognormal-reference.R
#
# Packages: stats, MASS, nortest, jsonlite. Each value records the function that produced it in
# `source`; "COMPOSED" marks values put together from library pieces.
lib <- Sys.getenv("STATLAB_RLIB")
if (nzchar(lib)) .libPaths(c(lib, .libPaths()))
suppressPackageStartupMessages({ library(MASS); library(nortest); library(jsonlite) })
args <- commandArgs(FALSE)
here <- dirname(normalizePath(sub("^--file=", "", args[grep("^--file=", args)])))

# ---- two groups ----
set.seed(20261211)
two <- list(
  # No ties, different spreads: Student's and Welch's differ.
  ec50 = list(a = c(103, 48.2, 391, 77.5, 260, 21.4, 155, 612, 88.9), b = c(302, 1210, 455, 198, 870, 2650, 330, 515)),
  # Unequal sizes and geometric SDs; the first group is the larger one.
  unequal = list(a = c(5.1, 7.9, 6.4, 5.8, 7.2), b = c(2.2, 14.5, 0.9, 31.7, 6.6, 3.8, 48.1, 1.7, 9.3, 22.4, 0.6, 12.8)),
  # Tied values inside and across the groups.
  ties = list(a = c(4, 8, 8, 16, 32, 32, 64), b = c(2, 4, 4, 8, 8, 16)),
  # Three against three: no finite interval reaches 95%.
  tiny = list(a = c(1.5, 2.5, 4.5), b = c(3, 6, 12)),
  # Four against four: the narrowest interval reaching 95%.
  four = list(a = c(1.1, 2.9, 3.4, 7.7), b = c(4.2, 9.1, 15.5, 6.3)),
  # 150 against 300: past the exact U distribution (n1 x n2 > 40,000), so the normal approximation.
  large = list(a = signif(exp(rnorm(150, 1, 0.8)), 6), b = signif(exp(rnorm(300, 1.3, 0.8)), 6))
)
geo <- function(x) {
  l <- log(x); ci <- exp(t.test(l)$conf.int)
  list(gmean = exp(mean(l)), gsd = exp(sd(l)), lo = ci[1], hi = ci[2])
}
lnt <- function(a, b, welch) {
  two_sided <- t.test(log(a), log(b), var.equal = !welch)
  tails <- sapply(c("two.sided", "greater", "less"), function(alt) t.test(log(a), log(b), var.equal = !welch, alternative = alt)$p.value)
  list(ratio = exp(unname(two_sided$estimate[1] - two_sided$estimate[2])),
    lo = exp(two_sided$conf.int[1]), hi = exp(two_sided$conf.int[2]),
    t = unname(two_sided$statistic), df = unname(two_sided$parameter),
    p = list(two_sided = tails[["two.sided"]], greater = tails[["greater"]], less = tails[["less"]]),
    source = "stats::t.test on log values; ratio and interval exp()")
}
# The Hodges–Lehmann interval as R 4.6's .wilcox_test_two_cint_exact cuts it, from R's own
# qwilcox/pwilcox and sorted differences: used where wilcox.test itself does not take the exact
# route (tied values), and checked against wilcox.test wherever it does.
hl_composed <- function(la, lb, conf = 0.95) {
  nx <- length(la); ny <- length(lb); alpha <- 1 - conf
  diffs <- sort(outer(la, lb, `-`)); toler <- 10 * .Machine$double.eps
  qu <- qwilcox(alpha / 2, nx, ny)
  if (pwilcox(qu, nx, ny) <= alpha / 2 + toler) qu <- qu + 1
  if (qu == 0) return(list(estimate = median(diffs), lo = -Inf, hi = Inf, level = 1))
  list(estimate = median(diffs), lo = diffs[qu], hi = diffs[nx * ny - qu + 1], level = 1 - 2 * pwilcox(qu - 1, nx, ny))
}
# The normal approximation MinaStat uses past n1 x n2 = 40,000: the same order statistics, with the
# U distribution replaced by a normal one with a continuity correction (qnorm/pnorm).
hl_normal <- function(la, lb, conf = 0.95) {
  nx <- length(la); ny <- length(lb); mn <- nx * ny; alpha <- 1 - conf
  diffs <- sort(outer(la, lb, `-`)); sigma <- sqrt(mn * (nx + ny + 1) / 12)
  qu <- max(0, floor(mn / 2 - 0.5 - qnorm(1 - alpha / 2) * sigma) + 1)
  list(estimate = median(diffs), lo = diffs[qu], hi = diffs[mn - qu + 1], level = 1 - 2 * pnorm((qu - 0.5 - mn / 2) / sigma))
}
expd <- function(h) list(ratio = exp(h$estimate), lo = exp(h$lo), hi = exp(h$hi), level = h$level)
out_two <- lapply(names(two), function(key) {
  a <- two[[key]]$a; b <- two[[key]]$b; la <- log(a); lb <- log(b)
  tied <- anyDuplicated(c(a, b)) > 0
  large <- length(a) * length(b) > 40000
  hl <- if (large) {
    asym <- suppressWarnings(wilcox.test(la, lb, conf.int = TRUE, exact = FALSE))
    c(expd(hl_normal(la, lb)), list(method = "normal approximation", source = "COMPOSED: sorted outer() differences cut at qnorm (MinaStat's normal approximation)",
      r_asymptotic = list(ratio = exp(unname(asym$estimate)), lo = exp(asym$conf.int[1]), hi = exp(asym$conf.int[2]),
        source = "stats::wilcox.test(exact = FALSE, conf.int = TRUE): root-finding interval, a different approximation")))
  } else if (tied) {
    c(expd(hl_composed(la, lb)), list(method = "exact", source = "COMPOSED: sorted outer() differences cut at qwilcox/pwilcox as R's exact interval"))
  } else {
    w <- wilcox.test(la, lb, conf.int = TRUE, exact = TRUE)
    lev <- attr(w$conf.int, "conf.level")
    chk <- expd(hl_composed(la, lb))
    stopifnot(isTRUE(all.equal(chk$lo, exp(w$conf.int[1]))), isTRUE(all.equal(chk$hi, exp(w$conf.int[2]))))
    list(ratio = exp(unname(w$estimate)), lo = exp(w$conf.int[1]), hi = exp(w$conf.int[2]), level = lev,
      method = "exact", source = "stats::wilcox.test(log a, log b, exact = TRUE, conf.int = TRUE); exp()")
  }
  list(a = a, b = b,
    geo = list(a = geo(a), b = geo(b), source = "exp of mean, sd and stats::t.test interval of log values"),
    welch = lnt(a, b, TRUE), student = lnt(a, b, FALSE), hl = hl)
})
names(out_two) <- names(two)

# ---- one group: normality and lognormality tests, normal or lognormal ----
one <- list(
  skewed = c(103, 48.2, 391, 77.5, 260, 21.4, 155, 612, 88.9, 302, 1210, 455, 198, 870, 2650, 330, 515, 64, 140, 37),
  symmetric = c(9.8, 10.4, 11.1, 9.2, 10.9, 10.1, 9.6, 10.6, 11.4, 8.9, 10, 10.3),
  short = c(2.1, 3.4, 5.9)
)
tests_on <- function(x) {
  sw <- shapiro.test(x)
  r <- list(sw = list(W = unname(sw$statistic), p = sw$p.value, source = "stats::shapiro.test"))
  if (length(x) >= 8) {
    ad <- ad.test(x)
    r$ad <- list(A2 = unname(ad$statistic), p = ad$p.value, source = "nortest::ad.test")
  }
  r
}
out_one <- lapply(names(one), function(key) {
  x <- one[[key]]
  fn <- fitdistr(x, "normal"); fl <- fitdistr(x, "lognormal")
  d <- fl$loglik - fn$loglik
  list(values = x, raw = tests_on(x), logs = tests_on(log(x)),
    fit = list(llNormal = fn$loglik, llLognormal = fl$loglik, pNormal = 1 / (1 + exp(d)), pLognormal = 1 / (1 + exp(-d)),
      source = "MASS::fitdistr(normal / lognormal)$loglik; the two scaled to sum to 1 is COMPOSED (Burnham and Anderson 6.7.2)"))
})
names(out_one) <- names(one)

ref <- list(generated = list(R = R.version.string, MASS = as.character(packageVersion("MASS")), nortest = as.character(packageVersion("nortest"))),
  two = out_two, one = out_one)
writeLines(toJSON(ref, auto_unbox = TRUE, digits = NA, pretty = TRUE), file.path(here, "lognormal-reference.json"))
cat("wrote lognormal-reference.json\n")
