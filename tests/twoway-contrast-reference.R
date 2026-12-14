# Reference values for tests/twoway-contrast.check.js: the difference in change (interaction
# contrast) of an ordinary two-way ANOVA with its 95% CI, pooled and unequal-variance (Welch), and
# the Brown-Forsythe spread check across the cells (statistic S3).
# Not part of `npm test` (needs R); the output is frozen in twoway-contrast-reference.json.
#
#   STATLAB_RLIB=/path/to/library Rscript tests/twoway-contrast-reference.R
#
# Fixtures are synthetic (seeded rnorm, rounded to 2 decimals) and are written to the JSON so the
# check runs the engine on exactly these values.
# Sources, recorded per block in `source`:
#   pooled line   emmeans::contrast(emmeans(lm(y ~ r * cc), ~ r * cc), interaction = "pairwise"),
#                 sum-to-zero contrasts, adjust = "none" (a released package value).
#   Welch line    COMPOSED in base R from the cell means, variances and counts:
#                 SE = sqrt(sum(s^2 / n)), df = SE^4 / sum((s^2 / n)^2 / (n - 1)), qt / pt.
#                 No released package in this R gives a Welch-Satterthwaite factorial contrast, so
#                 this line is checked against the published formula only. The independent anchor:
#                 with the same n and the same variance in every cell, Welch equals pooled.
#   interaction F stats::anova(lm(y ~ r * cc)) (last term, so sequential = Type III).
#   Brown-Forsythe stats::anova(lm(abs(y - ave(y, cell, FUN = median)) ~ cell)).
lib <- Sys.getenv("STATLAB_RLIB")
if (nzchar(lib)) .libPaths(c(lib, .libPaths()))
suppressPackageStartupMessages({ library(emmeans); library(jsonlite) })
options(contrasts = c("contr.sum", "contr.poly"))
out <- list(versions = list(R = R.version.string, emmeans = as.character(packageVersion("emmeans")),
  jsonlite = as.character(packageVersion("jsonlite"))))

# cells[[i]][[j]]: the values of row level i, column group j.
make <- function(seed, rowNames, colNames, ns, mus, sds) {
  set.seed(seed)
  a <- length(rowNames); b <- length(colNames)
  cells <- lapply(seq_len(a), function(i) lapply(seq_len(b), function(j) {
    k <- (i - 1) * b + j
    round(rnorm(ns[k], mus[k], sds[k]), 2)
  }))
  list(rowNames = rowNames, colNames = colNames, cells = cells)
}
# Each cell = its mean + the same deviations, so every cell has the same n and variance.
same_spread <- function(rowNames, colNames, mus, dev) {
  b <- length(colNames)
  cells <- lapply(seq_along(rowNames), function(i) lapply(seq_len(b), function(j) mus[(i - 1) * b + j] + dev))
  list(rowNames = rowNames, colNames = colNames, cells = cells)
}

FIX <- list(
  unbalanced_2x2 = c(make(11, c("Pre", "Post"), c("WT", "CXCR3-KO"), c(6, 12, 18, 12), c(50, 52, 58, 71), c(4, 5, 6, 5)),
    rowFactor = "Time", colFactor = "Genotype"),
  balanced_2x2 = c(make(12, c("Pre", "Post"), c("WT", "KO"), c(8, 8, 8, 8), c(10, 11, 13, 12), c(2, 2, 2, 2)),
    rowFactor = "Time", colFactor = "Genotype"),
  f2x3 = c(make(13, c("Day 0", "Day 7"), c("Vehicle", "Low", "High"), rep(7, 6), c(20, 21, 19, 22, 27, 33), c(3, 3, 3, 3, 4, 4)),
    rowFactor = "Day", colFactor = "Dose"),
  f3x2 = c(make(14, c("Liver", "Kidney", "Heart"), c("Before", "After"), c(5, 6, 7, 5, 6, 8), c(5, 7, 6, 6, 4, 9), c(1, 1, 1.5, 1.5, 1, 2)),
    rowFactor = "Organ", colFactor = "Treatment"),
  unequal_var_2x2 = c(make(15, c("Pre", "Post"), c("WT", "KO"), c(10, 6, 12, 5), c(30, 31, 33, 45), c(1, 1, 9, 0.6)),
    rowFactor = "Time", colFactor = "Genotype"),
  same_n_same_var_2x2 = c(same_spread(c("Pre", "Post"), c("WT", "KO"), c(5, 6, 8, 12), c(-2.5, -1, 0, 0.5, 3)),
    rowFactor = "Time", colFactor = "Genotype"),
  zero_var_cell_2x2 = c(list(rowNames = c("Pre", "Post"), colNames = c("WT", "KO"),
    cells = list(list(c(4, 4, 4, 4, 4), c(5.1, 6.3, 4.8, 5.9, 6.6)), list(c(7.2, 6.1, 8.4, 7.7, 6.9), c(11.3, 9.8, 12.6, 10.4, 11.9)))),
    rowFactor = "Time", colFactor = "Genotype"),
  # The four cells of the A-B line are constant (Welch undefined there); group C varies.
  zero_var_line_2x3 = c(list(rowNames = c("Pre", "Post"), colNames = c("A", "B", "C"),
    cells = list(list(c(2, 2, 2), c(3, 3, 3), c(4.1, 5.3, 3.6)), list(c(5, 5, 5), c(9, 9, 9), c(6.2, 8.8, 7.1)))),
    rowFactor = "Time", colFactor = "Group"))

long <- function(f) {
  d <- do.call(rbind, lapply(seq_along(f$rowNames), function(i) do.call(rbind, lapply(seq_along(f$colNames), function(j)
    data.frame(y = f$cells[[i]][[j]], r = f$rowNames[i], cc = f$colNames[j], stringsAsFactors = FALSE)))))
  d$r <- factor(d$r, levels = f$rowNames); d$cc <- factor(d$cc, levels = f$colNames)
  d$cell <- interaction(d$r, d$cc, lex.order = TRUE)
  d
}

ref_one <- function(f) {
  d <- long(f); a <- length(f$rowNames); b <- length(f$colNames)
  changeIsRow <- a == 2
  groupNames <- if (changeIsRow) f$colNames else f$rowNames
  levelNames <- if (changeIsRow) f$rowNames else f$colNames
  cellOf <- function(g, l) if (changeIsRow) d$r == levelNames[l] & d$cc == groupNames[g] else d$r == groupNames[g] & d$cc == levelNames[l]
  fit <- lm(y ~ r * cc, data = d)
  em <- as.data.frame(summary(contrast(emmeans(fit, ~ r * cc), interaction = "pairwise", adjust = "none"), infer = c(TRUE, TRUE), level = 0.95))
  groupCol <- if (changeIsRow) "cc_pairwise" else "r_pairwise"
  lines <- list()
  for (x in 1:(length(groupNames) - 1)) for (y in (x + 1):length(groupNames)) {
    A <- groupNames[x]; B <- groupNames[y]
    cellsABL <- list(c(y, 2), c(y, 1), c(x, 2), c(x, 1))  # B L2, B L1, A L2, A L1
    v <- lapply(cellsABL, function(gl) d$y[cellOf(gl[1], gl[2])])
    m <- sapply(v, mean); s2 <- sapply(v, var); n <- sapply(v, length)
    est <- (m[1] - m[2]) - (m[3] - m[4])
    # base-R pooled formula, to confirm emmeans' sign and orientation
    sePool <- sigma(fit) * sqrt(sum(1 / n))
    # emmeans puts a level holding a space or "-" in parentheses: "WT - (CXCR3-KO)"
    row <- em[gsub("[()]", "", as.character(em[[groupCol]])) == paste(A, "-", B), ]
    stopifnot(nrow(row) == 1)
    # emmeans gives (A - B) x (L1 - L2) = (B L2 - B L1) - (A L2 - A L1), our estimate
    stopifnot(abs(row$estimate - est) < 1e-9 * max(1, abs(est)), abs(row$SE - sePool) < 1e-9 * max(1, sePool), row$df == df.residual(fit))
    pooled <- list(estimate = row$estimate, se = row$SE, df = row$df, t = row$t.ratio, p = row$p.value, lo = row$lower.CL, hi = row$upper.CL)
    w <- s2 / n; seW <- sqrt(sum(w))
    welch <- if (all(n >= 2) && seW > 0) {
      dfW <- seW^4 / sum(w^2 / (n - 1)); tW <- est / seW; q <- qt(0.975, dfW)
      list(se = seW, df = dfW, t = tW, p = 2 * pt(-abs(tW), dfW), lo = est - q * seW, hi = est + q * seW)
    } else NULL
    lines[[length(lines) + 1]] <- list(A = A, B = B, estimate = est, pooled = pooled, welch = welch)
  }
  av <- anova(fit)
  bf <- anova(lm(abs(y - ave(y, cell, FUN = median)) ~ cell, data = d))
  list(changeIsRow = changeIsRow, lines = lines,
    interactionF = av["r:cc", "F value"], interactionP = av["r:cc", "Pr(>F)"],
    brownForsythe = list(W = bf["cell", "F value"], df1 = bf["cell", "Df"], df2 = bf["Residuals", "Df"], p = bf["cell", "Pr(>F)"]))
}

out$fixtures <- FIX
out$reference <- lapply(FIX, ref_one)
out$source <- list(
  pooled = "emmeans::contrast(emmeans(lm(y ~ r * cc), ~ r * cc), interaction = \"pairwise\", adjust = \"none\"), summary(infer = TRUE)",
  welch = "COMPOSED: base R mean/var/length per cell + qt/pt with the Welch-Satterthwaite df (formula only; no released package)",
  interactionF = "stats::anova(lm(y ~ r * cc)) row r:cc",
  brownForsythe = "stats::anova(lm(abs(y - ave(y, cell, FUN = median)) ~ cell))")
# Two further cases need no R value: a cell with one value (nothing shown) and every cell with two
# values (Brown-Forsythe undefined: all absolute deviations within a cell are equal).
out$no_reference <- list(
  one_value_cell_2x2 = list(rowNames = c("Pre", "Post"), colNames = c("WT", "KO"),
    cells = list(list(c(4.2, 5.1, 3.9), c(6.0)), list(c(7.4, 6.6, 8.1), c(9.9, 10.4, 11.0)))),
  two_per_cell_2x2 = list(rowNames = c("Pre", "Post"), colNames = c("WT", "KO"),
    cells = list(list(c(4.2, 5.1), c(6.0, 6.8)), list(c(7.4, 6.6), c(9.9, 11.0)))))
cat(toJSON(out, auto_unbox = TRUE, digits = NA, pretty = TRUE, null = "null"), file = "tests/twoway-contrast-reference.json")
cat("wrote tests/twoway-contrast-reference.json\n")
