# Reference values for tests/twoway-intervals.check.js: 95% simultaneous confidence intervals of
# the comparisons after two-way ANOVA (ordinary, repeated measures, mixed-effects model), taken
# from released R packages. Not part of `npm test` (needs R); the output is frozen in
# twoway-intervals-reference.json.
#
#   STATLAB_RLIB=/path/to/library Rscript tests/twoway-intervals-reference.R
#
# Packages: stats, lme4, pbkrtest, emmeans, mvtnorm, jsonlite.
# Each case records the function that produced it in `source`. "COMPOSED" marks values put
# together from library pieces; "[MC]" marks a Monte Carlo integral (compare more loosely).
lib <- Sys.getenv("STATLAB_RLIB")
if (nzchar(lib)) .libPaths(c(lib, .libPaths()))
suppressPackageStartupMessages({ library(lme4); library(pbkrtest); library(emmeans); library(mvtnorm); library(jsonlite) })
options(contrasts = c("contr.sum", "contr.poly"))
emm_options(lmer.df = "kenward-roger", pbkrtest.limit = 1e5)
args <- commandArgs(trailingOnly = FALSE)
here <- dirname(sub("^--file=", "", args[grep("^--file=", args)]))
FX <- fromJSON(file.path(here, "twoway-intervals-fixtures.json"), simplifyVector = FALSE)
RMFX <- fromJSON(file.path(here, "rm-mixed-fixtures.json"), simplifyVector = FALSE)
out <- list(versions = list(R = R.version.string))
for (p in c("lme4", "pbkrtest", "emmeans", "mvtnorm")) out$versions[[p]] <- as.character(packageVersion(p))
tight <- lmerControl(optimizer = "nloptwrap", optCtrl = list(xtol_abs = 1e-12, ftol_abs = 1e-14, maxeval = 1e5), check.conv.singular = "ignore")
set.seed(20261210)
DASH <- "\u2014"

# MinaStat names a cell "R1 · C1"; emmeans writes a combination as "C1 R1", sometimes in parentheses.
cell_name <- function(s) { x <- strsplit(gsub("[()]", "", s), " ", fixed = TRUE)[[1]]; paste0(x[2], " \u00b7 ", x[1]) }
# One entry per comparison: its family (`within`), the two levels, estimate, SE, df and interval.
rows_of <- function(s, within = NULL, cells = FALSE) {
  s <- as.data.frame(s)
  lapply(seq_len(nrow(s)), function(k) {
    ab <- strsplit(as.character(s$contrast[k]), " - ", fixed = TRUE)[[1]]
    ab <- if (cells) vapply(ab, cell_name, "") else gsub("[()]", "", ab)
    list(within = if (is.null(within)) DASH else as.character(s[[within]][k]), a = unname(ab[1]), b = unname(ab[2]),
         diff = s$estimate[k], se = s$SE[k], df = s$df[k], lo = s$lower.CL[k], hi = s$upper.CL[k])
  })
}
case <- function(source, rows) list(source = source, rows = rows)
# Dunnett: emmeans gives each contrast and its SE; the two-sided 95% critical value of the family's
# multivariate t, with correlations from the contrasts' covariance, comes from mvtnorm::qmvt.
dunnett_rows <- function(ctr, within = NULL) {
  s <- as.data.frame(summary(ctr, infer = c(FALSE, FALSE)))
  V <- vcov(ctr)
  groups <- if (is.null(within)) list(seq_len(nrow(s))) else split(seq_len(nrow(s)), as.character(s[[within]]))
  res <- list()
  for (g in groups) {
    df <- unique(round(s$df[g], 8)); stopifnot(length(df) == 1)
    q <- if (length(g) == 1) qt(0.975, df) else qmvt(0.95, tail = "both.tails", df = df, corr = cov2cor(V[g, g, drop = FALSE]), algorithm = GenzBretz(maxpts = 2e6, abseps = 1e-7))$quantile
    for (k in g) {
      ab <- strsplit(as.character(s$contrast[k]), " - ", fixed = TRUE)[[1]]
      res[[length(res) + 1]] <- list(within = if (is.null(within)) DASH else as.character(s[[within]][k]), a = ab[1], b = ab[2],
        diff = s$estimate[k], se = s$SE[k], df = s$df[k], crit = q, lo = s$estimate[k] - q * s$SE[k], hi = s$estimate[k] + q * s$SE[k])
    }
  }
  res
}
long_cells <- function(cells) {
  rows <- list()
  for (i in seq_along(cells)) for (j in seq_along(cells[[i]])) for (v in cells[[i]][[j]]) rows[[length(rows) + 1]] <- data.frame(y = v, R = paste0("R", i), C = paste0("C", j))
  d <- do.call(rbind, rows)
  d$R <- factor(d$R, levels = paste0("R", seq_along(cells))); d$C <- factor(d$C, levels = paste0("C", seq_along(cells[[1]]))); d
}
long_grid <- function(grid, matching) {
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
# Both directions in one family: rbind drops the `by` groups, so the adjustment counts every
# comparison. The first part's rows come first.
joined <- function(p1, w1, p2, w2, adj) {
  s <- as.data.frame(confint(rbind(p1, p2, adjust = adj))); n1 <- nrow(as.data.frame(p1))
  c(rows_of(s[seq_len(n1), ], w1), rows_of(s[-seq_len(n1), ], w2))
}

# ---- Ordinary two-way ANOVA ----
d <- long_cells(FX$unbal$cells); fit <- lm(y ~ R * C, data = d)
cr <- pairs(emmeans(fit, ~ C | R)); rc <- pairs(emmeans(fit, ~ R | C))
cm <- pairs(emmeans(fit, ~ C)); rm <- pairs(emmeans(fit, ~ R))
S <- "emmeans::confint(pairs(emmeans(lm(y ~ R * C, contr.sum), "
U <- list()
for (adj in c("tukey", "sidak", "bonferroni", "none")) U[[paste0("colsWithinRow/", adj, "/each")]] <- case(paste0(S, "~ C | R)), adjust = '", adj, "'), one family per row"), rows_of(confint(cr, adjust = adj), "R"))
for (adj in c("sidak", "bonferroni")) U[[paste0("colsWithinRow/", adj, "/all")]] <- case(paste0(S, "~ C | R)), by = NULL, adjust = '", adj, "'), one family"), rows_of(confint(cr, by = NULL, adjust = adj), "R"))
U[["rowsWithinCol/tukey/each"]] <- case(paste0(S, "~ R | C)), adjust = 'tukey')"), rows_of(confint(rc, adjust = "tukey"), "C"))
U[["cells/tukey"]] <- case(paste0(S, "~ C * R)), adjust = 'tukey')"), rows_of(confint(pairs(emmeans(fit, ~ C * R)), adjust = "tukey"), NULL, cells = TRUE))
U[["colMeans/sidak"]] <- case(paste0(S, "~ C)), adjust = 'sidak')"), rows_of(confint(cm, adjust = "sidak")))
U[["colsWithinRow/dunnett/each"]] <- case("COMPOSED [MC]: emmeans::contrast(emmeans(fit, ~ C | R), 'trt.vs.ctrl', ref = 2) estimate and SE; mvtnorm::qmvt(0.95, tail = 'both.tails') on each row's contrast correlations",
  dunnett_rows(contrast(emmeans(fit, ~ C | R), "trt.vs.ctrl", ref = 2), "R"))
U[["simpleBoth/sidak/all"]] <- case("emmeans::confint(rbind(pairs(~ C | R), pairs(~ R | C), adjust = 'sidak'))", joined(cr, "R", rc, "C", "sidak"))
U[["simpleBoth/bonferroni/all"]] <- case("emmeans::confint(rbind(pairs(~ C | R), pairs(~ R | C), adjust = 'bonferroni'))", joined(cr, "R", rc, "C", "bonferroni"))
U[["simpleBoth/sidak/each"]] <- case("emmeans::confint(pairs(~ C | R), adjust = 'sidak') and confint(pairs(~ R | C), adjust = 'sidak'), one family per row and per column group",
  c(rows_of(confint(cr, adjust = "sidak"), "R"), rows_of(confint(rc, adjust = "sidak"), "C")))
U[["meansBoth/sidak/all"]] <- case("emmeans::confint(rbind(pairs(~ C), pairs(~ R), adjust = 'sidak'))", joined(cm, NULL, rm, NULL, "sidak"))
d2 <- long_cells(FX$bal$cells); fitA <- lm(y ~ R + C, data = d2)
cA <- pairs(emmeans(fitA, ~ C))
B <- list(
  "colMeans/tukey" = case("emmeans::confint(pairs(emmeans(lm(y ~ R + C), ~ C)), adjust = 'tukey')", rows_of(confint(cA, adjust = "tukey"))),
  "colMeans/bonferroni" = case("emmeans::confint(pairs(emmeans(lm(y ~ R + C), ~ C)), adjust = 'bonferroni')", rows_of(confint(cA, adjust = "bonferroni"))),
  "colMeans/dunnett" = case("COMPOSED [MC]: emmeans::contrast(emmeans(lm(y ~ R + C), ~ C), 'trt.vs.ctrl', ref = 2) estimate and SE; mvtnorm::qmvt(0.95, tail = 'both.tails')",
    dunnett_rows(contrast(emmeans(fitA, ~ C), "trt.vs.ctrl", ref = 2))))
out$ordinary <- list(unbal = U, bal = B)

# ---- Repeated measures with the sphericity assumption, and the mixed-effects model ----
# Both use the fitted model; each comparison has its own Kenward-Roger df (emmeans' Tukey
# critical value then uses each comparison's own df).
REP <- list()
for (name in c("splitBalanced", "splitMissing", "bothMissing")) {
  f <- RMFX[[name]]; dd <- long_grid(f$grid, f$matching)
  form <- if (f$matching == "both") y ~ R * C + (1 | S) + (1 | S:R) + (1 | S:C) else y ~ R * C + (1 | S)
  m <- lmer(form, data = dd, REML = TRUE, control = tight)
  mcr <- pairs(emmeans(m, ~ C | R)); mrc <- pairs(emmeans(m, ~ R | C))
  S2 <- "emmeans::confint(pairs(emmeans(lme4::lmer(REML), lmer.df = 'kenward-roger', "
  cases <- list()
  for (adj in c("tukey", "sidak", "none")) cases[[paste0("colsWithinRow/", adj, "/each")]] <- case(paste0(S2, "~ C | R)), adjust = '", adj, "')"), rows_of(confint(mcr, adjust = adj), "R"))
  cases[["colsWithinRow/sidak/all"]] <- case(paste0(S2, "~ C | R)), by = NULL, adjust = 'sidak')"), rows_of(confint(mcr, by = NULL, adjust = "sidak"), "R"))
  cases[["rowsWithinCol/tukey/each"]] <- case(paste0(S2, "~ R | C)), adjust = 'tukey')"), rows_of(confint(mrc, adjust = "tukey"), "C"))
  cases[["colMeans/bonferroni"]] <- case(paste0(S2, "~ C)), adjust = 'bonferroni')"), rows_of(confint(pairs(emmeans(m, ~ C)), adjust = "bonferroni")))
  REP[[name]] <- list(matching = f$matching, cases = cases)
}
out$repeated <- REP

# ---- Repeated measures without the sphericity assumption: each comparison uses only its two
# means' data (paired t for the same subjects, Welch for different subjects). stats::t.test at the
# Šídák confidence level 0.95^(1/m); Tukey COMPOSED from t.test's estimate, SE and df with qtukey.
f <- RMFX$splitBalanced; dd <- long_grid(f$grid, f$matching)
paired <- function(adj) {
  res <- list()
  for (cj in levels(dd$C)) {
    dc <- dd[dd$C == cj, ]; pr <- combn(levels(dd$R), 2); m <- ncol(pr)
    for (k in seq_len(m)) {
      x <- dc$y[dc$R == pr[1, k]][order(dc$S[dc$R == pr[1, k]])]; y <- dc$y[dc$R == pr[2, k]][order(dc$S[dc$R == pr[2, k]])]
      tt <- t.test(x, y, paired = TRUE, conf.level = if (adj == "sidak") 0.95^(1 / m) else 0.95)
      est <- unname(tt$estimate); se <- est / unname(tt$statistic); df <- unname(tt$parameter)
      ci <- if (adj == "sidak") tt$conf.int else est + c(-1, 1) * qtukey(0.95, nlevels(dd$R), df) / sqrt(2) * se
      res[[length(res) + 1]] <- list(within = cj, a = pr[1, k], b = pr[2, k], diff = est, se = se, df = df, lo = ci[1], hi = ci[2])
    }
  }
  res
}
welch <- lapply(levels(dd$R), function(ri) {
  dr <- dd[dd$R == ri, ]; tt <- t.test(dr$y[dr$C == "C1"], dr$y[dr$C == "C2"], var.equal = FALSE)
  list(within = ri, a = "C1", b = "C2", diff = unname(tt$estimate[1] - tt$estimate[2]), df = unname(tt$parameter), lo = tt$conf.int[1], hi = tt$conf.int[2])
})
out$data <- list(splitBalanced = list(
  "rowsWithinCol/sidak/each" = case("stats::t.test(paired = TRUE, conf.level = 0.95^(1/m)), m comparisons per column group", paired("sidak")),
  "rowsWithinCol/tukey/each" = case("COMPOSED: stats::t.test(paired = TRUE) estimate, SE and df; qtukey(0.95, rows, df) / sqrt(2)", paired("tukey")),
  "colsWithinRow/sidak/each" = case("stats::t.test(var.equal = FALSE): one comparison per row, so Šídák is the plain 95% Welch interval", welch)))

# ---- Tukey critical values at many df (critTable's interpolation) ----
out$qtukey <- lapply(FX$qtukeyGrid$k, function(k) list(k = k, df = unlist(FX$qtukeyGrid$df), q = qtukey(0.95, k, unlist(FX$qtukeyGrid$df)), source = "stats::qtukey(0.95, k, df)"))

writeLines(toJSON(out, auto_unbox = TRUE, digits = 15, pretty = TRUE, null = "null"), file.path(here, "twoway-intervals-reference.json"))
cat("wrote twoway-intervals-reference.json\n")
