# Reference values for tests/twoway-both.check.js: the two-way Compare choices "Both simple
# effects" (simpleBoth) and "Both main effects" (meansBoth), taken from released R packages.
# Not part of `npm test` (needs R); the output is frozen in twoway-both-reference.json.
#
#   STATLAB_RLIB=/path/to/library Rscript tests/twoway-both-reference.R
#
# Packages: stats, emmeans, lme4, pbkrtest, jsonlite.
# One family for all comparisons: rbind(pairs(emmeans(fit, ~ C | R)), pairs(emmeans(fit, ~ R | C)),
#   adjust = ...) (rbind drops the `by` groups, so the adjustment counts every comparison).
# One family per row and per column group / per factor: each pairs(..., adjust = ...) on its own
#   (emmeans adjusts within each `by` group).
# Holm-Sidak has no emmeans/p.adjust method: it is COMPOSED from emmeans' unadjusted P values
# with the step-down Sidak formula, as in the existing references.
lib <- Sys.getenv("STATLAB_RLIB")
if (nzchar(lib)) .libPaths(c(lib, .libPaths()))
suppressPackageStartupMessages({ library(emmeans); library(lme4); library(pbkrtest); library(jsonlite) })
options(contrasts = c("contr.sum", "contr.poly"))
emm_options(lmer.df = "kenward-roger", pbkrtest.limit = 1e5)
args <- commandArgs(trailingOnly = FALSE)
here <- dirname(sub("^--file=", "", args[grep("^--file=", args)]))
out <- list(versions = list(R = R.version.string))
for (p in c("emmeans", "lme4", "pbkrtest")) out$versions[[p]] <- as.character(packageVersion(p))
tight <- lmerControl(optimizer = "nloptwrap", optCtrl = list(xtol_abs = 1e-12, ftol_abs = 1e-14, maxeval = 1e5), check.conv.singular = "ignore")

holm_sidak <- function(p) {
  o <- order(p); m <- length(p); adj <- numeric(m); run <- 0
  for (r in seq_len(m)) { v <- 1 - (1 - p[o[r]])^(m - r + 1); run <- max(run, v); adj[o[r]] <- min(1, run) }
  adj
}
# Rows of a summary of pairs(): direction tag, the `by` level (or "—"), the two levels.
frame_rows <- function(s, dir) {
  lapply(seq_len(nrow(s)), function(k) {
    ab <- strsplit(as.character(s$contrast[k]), " - ", fixed = TRUE)[[1]]
    within <- if ("R" %in% names(s) && dir == "colsWithinRow") as.character(s$R[k]) else if ("C" %in% names(s) && dir == "rowsWithinCol") as.character(s$C[k]) else "—"
    list(dir = dir, within = within, a = ab[1], b = ab[2], diff = s$estimate[k], se = s$SE[k], df = s$df[k], t = s$t.ratio[k], p = s$p.value[k])
  })
}
METHODS <- c(sidak = "sidak", bonferroni = "bonferroni", holm = "holm", lsd = "none", "fdr-bh" = "BH", "fdr-by" = "BY")
both_reference <- function(fit, scope) {
  forms <- if (scope == "simpleBoth") list(colsWithinRow = ~ C | R, rowsWithinCol = ~ R | C) else list(colMeans = ~ C, rowMeans = ~ R)
  prs <- lapply(forms, function(f) pairs(emmeans(fit, f)))
  res <- list()
  for (key in names(METHODS)) {
    adj <- METHODS[[key]]
    all <- as.data.frame(summary(rbind(prs[[1]], prs[[2]], adjust = adj), infer = c(FALSE, TRUE)))
    n1 <- nrow(as.data.frame(prs[[1]]))
    s1 <- as.data.frame(summary(prs[[1]], adjust = adj)); s2 <- as.data.frame(summary(prs[[2]], adjust = adj))
    # rbind keeps the rows in order: the first direction's comparisons, then the second's.
    p_all <- all$p.value
    stopifnot(nrow(all) == nrow(s1) + nrow(s2), isTRUE(all.equal(all$estimate, c(s1$estimate, s2$estimate))))
    rows_all <- c(frame_rows(s1, names(forms)[1]), frame_rows(s2, names(forms)[2]))
    for (k in seq_along(rows_all)) rows_all[[k]]$p <- p_all[k]
    res[[key]] <- list(all = rows_all, each = c(frame_rows(s1, names(forms)[1]), frame_rows(s2, names(forms)[2])))
  }
  # Holm-Sidak, COMPOSED from the unadjusted P values.
  raw <- c(frame_rows(as.data.frame(summary(prs[[1]], adjust = "none")), names(forms)[1]), frame_rows(as.data.frame(summary(prs[[2]], adjust = "none")), names(forms)[2]))
  pr <- sapply(raw, function(x) x$p)
  hsAll <- raw; adjAll <- holm_sidak(pr); for (k in seq_along(hsAll)) hsAll[[k]]$p <- adjAll[k]
  hsEach <- raw; grp <- sapply(raw, function(x) paste(x$dir, x$within))
  for (g in unique(grp)) { idx <- which(grp == g); a <- holm_sidak(pr[idx]); for (q in seq_along(idx)) hsEach[[idx[q]]]$p <- a[q] }
  res[["holm-sidak"]] <- list(all = hsAll, each = hsEach)
  # Tukey: one family per row / column group / factor only (emmeans' tukey within each by group).
  res[["tukey"]] <- list(each = c(frame_rows(as.data.frame(summary(prs[[1]], adjust = "tukey")), names(forms)[1]), frame_rows(as.data.frame(summary(prs[[2]], adjust = "tukey")), names(forms)[2])))
  res
}
long_cells <- function(cells) {
  rows <- list()
  for (i in seq_along(cells)) for (j in seq_along(cells[[i]])) for (v in unlist(cells[[i]][[j]])) rows[[length(rows) + 1]] <- data.frame(y = v, R = paste0("R", i), C = paste0("C", j))
  d <- do.call(rbind, rows)
  d$R <- factor(d$R, levels = paste0("R", seq_along(cells))); d$C <- factor(d$C, levels = paste0("C", seq_along(cells[[1]]))); d
}

# ---- ordinary two-way ANOVA: lm with sum-to-zero contrasts ----
FX <- list(
  unbalanced2x2 = list(list(c(12.1, 14.3, 13.8, 15.2), c(18.4, 16.9, 19.7)), list(c(11.2, 12.9, 10.4, 13.3, 12.0), c(13.1, 15.8, 14.2, 12.7))),
  balanced2x2 = list(list(c(5.1, 6.3, 5.8, 7.0), c(6.2, 7.9, 7.1, 8.4)), list(c(5.6, 6.1, 4.9, 6.6), c(9.8, 10.7, 9.1, 11.3))),
  d2x3 = list(list(c(20, 23, 21, 25), c(26, 24, 29), c(30, 28, 33, 31)), list(c(19, 22, 20), c(21, 25, 23, 22), c(24, 22, 27))),
  d3x2 = list(list(c(3.2, 4.1, 3.8), c(4.9, 5.6, 5.2, 6.0)), list(c(4.4, 3.9, 5.1, 4.7), c(5.0, 4.6, 5.8)), list(c(6.2, 5.7, 6.9), c(7.8, 8.4, 7.1, 8.0))),
  missingCell = list(list(c(10, 12, 11), c(14, 15, 13, 16), c(18, 17, 20)), list(c(9, 11, 10, 12), numeric(0), c(15, 16, 14)))
)
out$ordinary <- list()
for (name in names(FX)) {
  d <- long_cells(FX[[name]])
  if (name == "missingCell") {
    # With an empty cell MinaStat cannot fit the interaction and fits the additive model, so
    # both simple effects are answered with both main effects (estimated marginal means).
    fitA <- lm(y ~ R + C, data = d)
    out$ordinary[[name]] <- list(cells = FX[[name]], additive = TRUE, source = "emmeans on lm(y ~ R + C, contr.sum)", meansBoth = both_reference(fitA, "meansBoth"))
    next
  }
  fit <- lm(y ~ R * C, data = d)
  out$ordinary[[name]] <- list(cells = FX[[name]], source = "emmeans::pairs(emmeans(lm(y ~ R * C, contr.sum), ~ C | R / ~ R | C / ~ C / ~ R)); one family: rbind(..., adjust =); per family: pairs(adjust =) by group; holm-sidak COMPOSED from adjust = 'none'",
    simpleBoth = both_reference(fit, "simpleBoth"), meansBoth = both_reference(fit, "meansBoth"))
}
# Main effects only (no interaction term): estimated marginal means of the additive model.
d <- long_cells(FX$unbalanced2x2); fitA <- lm(y ~ R + C, data = d)
out$additive <- list(cells = FX$unbalanced2x2, source = "emmeans on lm(y ~ R + C, contr.sum)", meansBoth = both_reference(fitA, "meansBoth"))

# ---- repeated measures / mixed model (fixtures shared with rm-mixed.check.js) ----
fx <- fromJSON(file.path(here, "rm-mixed-fixtures.json"), simplifyVector = FALSE)
long_of <- function(grid, matching) {
  rows <- list()
  for (i in seq_along(grid)) for (j in seq_along(grid[[i]])) for (s in seq_along(grid[[i]][[j]])) {
    v <- grid[[i]][[j]][[s]]
    if (is.null(v)) next
    subj <- switch(matching, rows = paste0("g", j, "s", s), cols = paste0("r", i, "s", s), both = paste0("s", s))
    rows[[length(rows) + 1]] <- data.frame(y = v, R = paste0("R", i), C = paste0("C", j), S = subj)
  }
  d <- do.call(rbind, rows)
  d$R <- factor(d$R, levels = paste0("R", seq_along(grid))); d$C <- factor(d$C, levels = paste0("C", seq_along(grid[[1]]))); d$S <- factor(d$S); d
}
out$repeated <- list()
for (name in c("splitBalanced", "splitBalancedCols", "bothComplete", "colsMissing")) {
  f <- fx[[name]]; d <- long_of(f$grid, f$matching)
  form <- if (f$matching == "both") y ~ R * C + (1 | S) + (1 | S:R) + (1 | S:C) else y ~ R * C + (1 | S)
  m <- lmer(form, data = d, REML = TRUE, control = tight)
  out$repeated[[name]] <- list(source = "emmeans::pairs(emmeans(lmer, lmer.df = 'kenward-roger')); one family: rbind(..., adjust =); per family: pairs(adjust =) by group; holm-sidak COMPOSED",
    simpleBoth = both_reference(m, "simpleBoth"), meansBoth = both_reference(m, "meansBoth"))
}
writeLines(toJSON(out, auto_unbox = TRUE, digits = 15, pretty = TRUE, null = "null"), file.path(here, "twoway-both-reference.json"))
cat("wrote twoway-both-reference.json\n")
