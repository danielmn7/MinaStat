# Reference values for the lognormal one-way ANOVA (js/stats-tests.js lognormalANOVA and
# lognormalRatios; project version 29), from base R only: the ANOVA, its Welch line, Tukey's and the
# pooled-SD pairwise t tests, all on the natural logarithms, as GraphPad describes lognormal ANOVA
# ("How lognormal ANOVA differs": the ordinary ANOVA run on the logarithms, comparisons reported as
# ratios of geometric means with the interval of the ratio). Every comparison is written in MinaStat's
# direction: the first group of the pair over the second (R's TukeyHSD gives later − earlier, so its
# difference and interval are negated before exp). Run: Rscript tests/lognormal-anova-reference.R
# → tests/lognormal-anova-reference.json (R 4.6.2 used). tests/lognormal-anova-oracle.py adds SciPy's
# Dunnett and Games-Howell on the same fixtures.
library(jsonlite)

fixtures <- list(
  # The example used for the log transform (IL-6 level, three groups of eight).
  il6 = list(
    Vehicle = c(6.65, 8.22, 27.05, 9.28, 18.08, 13.55, 7.12, 5.8),
    `Drug A` = c(7.26, 15.39, 15.49, 16, 5.2, 12.05, 11.91, 20.56),
    `Drug B` = c(28.28, 37.75, 18.41, 20.05, 33.94, 30.13, 46.06, 26.96)
  )
)
# Four unequal groups with different geometric SDs, so that Welch, Games-Howell and the control family differ.
set.seed(29)
fixtures$unequal <- list(
  Control = signif(rlnorm(6, log(40), 0.25), 6),
  Low = signif(rlnorm(5, log(55), 0.35), 6),
  Mid = signif(rlnorm(9, log(90), 0.6), 6),
  High = signif(rlnorm(4, log(200), 0.3), 6)
)

one <- function(groups) {
  nm <- names(groups); k <- length(nm)
  y <- log(unlist(groups, use.names = FALSE))
  g <- factor(rep(nm, lengths(groups)), levels = nm)
  fit <- aov(y ~ g); tab <- anova(fit)
  w <- oneway.test(y ~ g, var.equal = FALSE)
  bt <- bartlett.test(y ~ g)
  med <- ave(y, g, FUN = median); bf <- anova(aov(abs(y - med) ~ g))
  geo <- lapply(nm, function(n) {
    l <- log(groups[[n]]); tt <- t.test(l)
    list(name = n, n = length(l), gmean = exp(mean(l)), gsd = exp(sd(l)), lo = exp(tt$conf.int[1]), hi = exp(tt$conf.int[2]))
  })
  tk <- TukeyHSD(fit, conf.level = 0.95)$g
  pairs <- list()
  for (i in 1:(k - 1)) for (j in (i + 1):k) {
    row <- tk[paste(nm[j], nm[i], sep = "-"), ]
    pairs[[length(pairs) + 1]] <- list(a = nm[i], b = nm[j], ratio = exp(-row[["diff"]]), lo = exp(-row[["upr"]]), hi = exp(-row[["lwr"]]), p = row[["p adj"]])
  }
  pw <- function(adj) {
    m <- pairwise.t.test(y, g, pool.sd = TRUE, p.adjust.method = adj)$p.value
    out <- list(); for (i in 1:(k - 1)) for (j in (i + 1):k) out[[length(out) + 1]] <- list(a = nm[i], b = nm[j], p = m[nm[j], nm[i]])
    out
  }
  # Bonferroni interval of each ratio: t quantile at 1 − 0.05 / (2 m) with the ANOVA's residual df and MS.
  m <- k * (k - 1) / 2; df <- tab$Df[2]; ms <- tab$`Mean Sq`[2]; tq <- qt(1 - 0.05 / (2 * m), df)
  bon <- list(); for (i in 1:(k - 1)) for (j in (i + 1):k) {
    d <- mean(log(groups[[nm[i]]])) - mean(log(groups[[nm[j]]]))
    se <- sqrt(ms * (1 / length(groups[[nm[i]]]) + 1 / length(groups[[nm[j]]])))
    bon[[length(bon) + 1]] <- list(a = nm[i], b = nm[j], ratio = exp(d), lo = exp(d - tq * se), hi = exp(d + tq * se))
  }
  list(
    groups = lapply(nm, function(n) list(name = n, values = groups[[n]])),
    anova = list(F = tab$`F value`[1], df1 = tab$Df[1], df2 = tab$Df[2], p = tab$`Pr(>F)`[1], ssB = tab$`Sum Sq`[1], ssW = tab$`Sum Sq`[2], source = "anova(aov(log(y) ~ g))"),
    welch = list(F = unname(w$statistic), df1 = unname(w$parameter[1]), df2 = unname(w$parameter[2]), p = w$p.value, source = "oneway.test(log(y) ~ g, var.equal = FALSE)"),
    bartlett = list(T = unname(bt$statistic), df = unname(bt$parameter), p = bt$p.value, source = "bartlett.test(log(y) ~ g)"),
    brownForsythe = list(W = bf$`F value`[1], df1 = bf$Df[1], df2 = bf$Df[2], p = bf$`Pr(>F)`[1], source = "anova(aov(abs(log(y) - group median) ~ g))"),
    geo = geo, tukey = pairs, bonferroni = pw("bonferroni"), holm = pw("holm"), lsd = pw("none"), bonferroniCI = bon,
    source = "R base: aov, TukeyHSD, pairwise.t.test(pool.sd = TRUE), oneway.test, bartlett.test, t.test"
  )
}

out <- lapply(fixtures, one)
out$R <- R.version.string
writeLines(toJSON(out, auto_unbox = TRUE, digits = NA, pretty = TRUE), "tests/lognormal-anova-reference.json")
cat("wrote tests/lognormal-anova-reference.json\n")
