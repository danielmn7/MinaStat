/*
 * guidance.js — Test-selection decision tree + per-test reference guidance.
 * Pure data + helpers; rendered by app.js. Exposes global `Guidance`.
 */
const Guidance = (function () {
  'use strict';

  // Decision tree. Each node is either a question (q + opts) or a recommendation (rec).
  const NODES = {
    q_goal: {
      q: 'What do you want to find out?',
      opts: [
        { ico: '⚖️', label: 'Compare groups or conditions', sub: 'Is there a difference between means/medians?', next: 'q_ngroups' },
        { ico: '📈', label: 'Relationship between two variables', sub: 'Do X and Y move together? Fit a line?', next: 'q_relation' },
        { ico: '⏱️', label: 'Survival / time-to-event', sub: 'Compare time until an event happens', next: 'rec_survival' },
        { ico: '🔍', label: 'Check data quality', sub: 'Check normality, variances, or outliers', next: 'q_quality' },
      ],
    },
    q_ngroups: {
      q: 'How are your groups structured?',
      opts: [
        { ico: '1️⃣', label: 'One group vs a fixed value', sub: 'e.g. is the mean different from 100?', next: 'q_one_normal' },
        { ico: '2️⃣', label: 'Two groups, one factor', sub: 'e.g. control vs treated', next: 'q_two_design' },
        { ico: '3️⃣', label: 'Three or more groups, one factor', sub: 'e.g. several doses', next: 'q_many_design' },
        { ico: '🔲', label: 'Two factors at once (grouped)', sub: 'e.g. genotype × time — each combination has replicates', next: 'rec_twoway' },
      ],
    },
    // one sample
    // The five normality questions ask for outside evidence (plan T3.5): small groups cannot show
    // their shape. An option with `log: true` leads to the parametric test on log-transformed values.
    q_one_normal: {
      q: 'Is there outside evidence that these values are normally distributed?',
      hint: 'With fewer than 6 values the data cannot show whether they are normal: answer from earlier, larger datasets or published data for this measurement. Positive, right-skewed values (concentrations, expression levels) are often log-normal: consider analyzing their logs before a rank-based test. A normality test (button below) is one input, not a deciding rule.',
      opts: [
        { ico: '✅', label: 'Yes: earlier, larger datasets or published data, or 10 or more per group with no departure', sub: 'One-sample t test', next: 'rec_onesample_t' },
        { ico: '📈', label: 'They are log-normal (concentrations, expression)', sub: 'One-sample t test on log-transformed values', next: 'rec_onesample_t', log: true },
        { ico: '❔', label: 'Not sure, small groups, or scores on a scale', sub: 'Rank-based test; with 5 or fewer values it cannot reach P < 0.05', next: 'rec_wilcoxon_one' },
      ],
    },
    // two groups
    q_two_design: {
      q: 'Are the two groups independent or paired?',
      hint: 'Paired = each value in group 1 is matched to a specific value in group 2 (same subject before/after, littermates, etc.).',
      opts: [
        { ico: '↔️', label: 'Independent (unpaired)', sub: 'Different, unrelated subjects', next: 'q_two_normal' },
        { ico: '🔗', label: 'Paired / matched', sub: 'Same subjects or matched pairs', next: 'q_two_paired_normal' },
      ],
    },
    q_two_normal: {
      q: 'Is there outside evidence that these values are normally distributed?',
      hint: 'With fewer than 6 values per group the data cannot show whether they are normal: answer from earlier, larger datasets or published data for this measurement. Positive, right-skewed values (concentrations, expression levels) are often log-normal: consider analyzing their logs before a rank-based test. Inspect the data plot for strong skew and influential outliers; Welch’s handles unequal variances, not every distributional problem.',
      opts: [
        { ico: '✅', label: 'Yes: earlier, larger datasets or published data, or 10 or more per group with no departure', sub: 'Compare means with a t test', next: 'q_two_var' },
        { ico: '📈', label: 'They are log-normal (concentrations, expression)', sub: 'Compare means of log-transformed values with a t test', next: 'q_two_var', log: true },
        { ico: '❔', label: 'Not sure, small groups, or scores on a scale', sub: 'Consider a rank-based comparison (a different question from comparing means; with 3 per group it cannot reach P < 0.05)', next: 'rec_mannwhitney' },
      ],
    },
    q_two_var: {
      q: 'Is there an independent justification for equal population variances?',
      hint: 'Both Welch’s and Student’s are unpaired t tests. Welch’s is the recommended default. Do not use a nonsignificant variance test as proof of equal variances or as an automatic test-selection rule.',
      opts: [
        { ico: '↕️', label: 'No / unsure — use Welch’s', sub: 'Does not require equal variances; especially important with unequal group sizes', next: 'rec_welch_t' },
        { ico: '🟰', label: 'Yes — justified independently', sub: 'Student’s pooled t test; not justified by p ≥ 0.05 on a variance check alone', next: 'rec_student_t' },
      ],
    },
    q_two_paired_normal: {
      q: 'Is there outside evidence that these values are normally distributed?',
      hint: 'With fewer than 6 pairs the differences cannot show whether they are normal: answer from earlier, larger datasets for this measurement. A Wilcoxon or sign-flip test on 5 or fewer pairs cannot reach P < 0.05.',
      opts: [
        { ico: '✅', label: 'Yes: earlier, larger datasets or published data, or 10 or more per group with no departure', sub: 'Paired t test', next: 'rec_paired_t' },
        { ico: '📈', label: 'They are log-normal (concentrations, expression)', sub: 'Paired t test on log-transformed values', next: 'rec_paired_t', log: true },
        { ico: '❔', label: 'Not sure, small groups, or scores on a scale', sub: 'Wilcoxon matched-pairs', next: 'rec_wilcoxon_paired' },
      ],
    },
    // many groups
    q_many_design: {
      q: 'Are the groups independent or repeated/matched?',
      opts: [
        { ico: '↔️', label: 'Independent groups', sub: 'Different subjects per group', next: 'q_many_normal' },
        { ico: '🔗', label: 'Repeated / matched', sub: 'Same subjects across conditions', next: 'q_many_rm_normal' },
      ],
    },
    q_many_rm_normal: {
      q: 'Is there outside evidence that these values are normally distributed?',
      hint: 'Each row must be one subject (or matched set) measured in every column. With fewer than 6 subjects the differences cannot show whether they are normal: answer from earlier, larger datasets for this measurement.',
      opts: [
        { ico: '✅', label: 'Yes: earlier, larger datasets or published data, or 10 or more per group with no departure', sub: 'Repeated-measures one-way ANOVA', next: 'rec_rm_anova' },
        { ico: '📈', label: 'They are log-normal (concentrations, expression)', sub: 'Repeated-measures one-way ANOVA on log-transformed values', next: 'rec_rm_anova', log: true },
        { ico: '❔', label: 'Not sure, small groups, or scores on a scale', sub: "Friedman test + Dunn's", next: 'rec_friedman' },
      ],
    },
    q_many_normal: {
      q: 'Is there outside evidence that these values are normally distributed?',
      hint: 'With fewer than 6 values per group the data cannot show whether they are normal: answer from earlier, larger datasets or published data for this measurement. Positive, right-skewed values (concentrations, expression levels) are often log-normal: consider analyzing their logs before a rank-based test. With very small groups a rank test for each pair may be unable to reach P < 0.05 once corrected; Dunn’s test ranks all groups together and can reach significance at smaller sizes.',
      opts: [
        { ico: '✅', label: 'Yes: earlier, larger datasets or published data, or 10 or more per group with no departure', sub: 'One-way ANOVA + post-hoc tests', next: 'rec_anova' },
        { ico: '📈', label: 'They are log-normal (concentrations, expression)', sub: 'One-way ANOVA on log-transformed values', next: 'rec_anova', log: true },
        { ico: '❔', label: 'Not sure, small groups, or scores on a scale', sub: "Kruskal-Wallis + Dunn's", next: 'rec_kruskal' },
      ],
    },
    q_relation: {
      q: 'Do you want a correlation or to fit/predict a line?',
      opts: [
        { ico: '🔵', label: 'Strength of association', sub: 'Correlation coefficient (r or ρ)', next: 'q_corr_normal' },
        { ico: '📉', label: 'Fit a line / predict Y from X', sub: 'Linear regression', next: 'rec_regression' },
      ],
    },
    q_corr_normal: {
      q: 'Linear relationship with roughly normal data?',
      opts: [
        { ico: '✅', label: 'Yes', sub: 'Pearson correlation', next: 'rec_pearson' },
        { ico: '❌', label: 'No / monotonic / ranks', sub: 'Spearman correlation', next: 'rec_spearman' },
      ],
    },
    q_quality: {
      q: 'What do you want to check?',
      opts: [
        { ico: '🔔', label: 'Is my data normal?', sub: 'Normality tests', next: 'rec_normality' },
        { ico: '↕️', label: 'Do group variances differ?', sub: 'Brown–Forsythe variance diagnostic (median-centered Levene)', next: 'rec_variance' },
        { ico: '🎯', label: 'Are there outliers?', sub: "Grubbs' test", next: 'rec_grubbs' },
      ],
    },

    // ----- recommendations -----
    rec_onesample_t: rec('One-sample t test', 'onesample-t', {}, 'Compares the mean of one sample to a hypothetical value you specify.'),
    rec_wilcoxon_one: rec('Wilcoxon signed-rank (one sample)', 'wilcoxon', { oneSample: true }, 'Rank-based alternative to the one-sample t test; tests whether the median differs from a value.'),
    rec_student_t: rec("Unpaired t test (Student's)", 'unpaired-t', { welch: false }, 'Compares two independent means using a pooled variance. Use only when equal population variances are justified independently, preferably in a prespecified analysis plan.'),
    rec_welch_t: rec("Welch's unpaired t test", 'unpaired-t', { welch: true }, 'Compares two independent means without assuming equal variances — the recommended default, even if a variance diagnostic is nonsignificant.'),
    rec_mannwhitney: rec('Mann-Whitney U test', 'mannwhitney', {}, 'Rank-based comparison of two independent groups; no normality assumption.'),
    rec_paired_t: rec('Paired t test', 'paired-t', {}, 'Compares two matched measurements by analyzing their differences.'),
    rec_wilcoxon_paired: rec('Wilcoxon matched-pairs signed rank test', 'wilcoxon', {}, 'Rank-based alternative to the paired t test.'),
    // No comparison method here: a run from the guide takes the Analyze dialog's default for the test.
    rec_anova: rec('One-way ANOVA', 'anova', {}, 'Compares means across 3+ independent groups, with post-hoc tests to see which pairs differ.'),
    rec_kruskal: rec('Kruskal-Wallis test', 'kruskal', {}, "Rank-based comparison of 3+ groups, with Dunn's post-hoc tests."),
    rec_rm_anova: rec('Repeated-measures one-way ANOVA', 'rm-anova', { rmMethod: 'auto' }, 'Compares 3+ conditions measured on the same subjects. Matching removes between-subject variation; the Geisser-Greenhouse correction avoids assuming sphericity.'),
    rec_friedman: rec('Friedman test', 'friedman', {}, "Rank-based comparison of 3+ matched conditions, with Dunn's post-hoc tests."),
    rec_rm_note: rec('Repeated-measures design', 'anova', { note: true }, 'For truly repeated/matched designs a repeated-measures ANOVA or Friedman test is ideal. This version runs an ordinary one-way ANOVA — interpret with care if subjects are matched.'),
    rec_pearson: rec('Pearson correlation', 'pearson', {}, 'Measures linear association between two continuous variables (r).'),
    rec_spearman: rec('Spearman correlation', 'spearman', {}, 'Measures monotonic association using ranks (ρ); robust to outliers and non-linearity.'),
    rec_regression: rec('Simple linear regression', 'regression', {}, 'Fits Y = slope·X + intercept; gives slope, R², and confidence bands.'),
    rec_normality: rec('Normality tests', 'normality', {}, "Shapiro-Wilk, D'Agostino-Pearson and Anderson-Darling assess whether data could come from a normal distribution."),
    rec_variance: rec('Brown–Forsythe variance test', 'variance', {}, 'Checks for differences in spread across two or more independent groups. This diagnostic does not automatically select or change your mean-comparison test.'),
    rec_grubbs: rec("Grubbs' outlier test", 'grubbs', {}, 'Detects a single outlier (or, iteratively, several) in roughly normal data.'),
    rec_survival: rec('Kaplan-Meier survival analysis', 'survival', {}, 'Estimates survival curves and compares them with the log-rank test.'),
    rec_twoway: rec('Two-way ANOVA', 'twoway', {}, 'Tests two factors at once (e.g. genotype and time) plus their interaction, using a Grouped data table.'),
  };

  function rec(title, kind, params, why) {
    return { rec: true, title, why, analysis: Object.assign({ kind }, params), guidance: kind };
  }

  const REFERENCES = {
    delacre2017: {
      label: 'Delacre, Lakens & Leys (2017). Why Psychologists Should by Default Use Welch’s t-test Instead of Student’s t-test. International Review of Social Psychology, 30, 92–101.',
      url: 'https://doi.org/10.5334/irsp.82',
    },
    delacre2022: {
      label: 'Delacre, Lakens & Leys (2022). Correction to the 2017 article. Retains the Welch recommendation but limits conclusions for highly skewed distributions with unequal sample sizes.',
      url: 'https://doi.org/10.5334/irsp.661',
    },
    brownForsythe1974: {
      label: 'Brown & Forsythe (1974). Robust Tests for the Equality of Variances. Journal of the American Statistical Association, 69, 364–367.',
      url: 'https://doi.org/10.1080/01621459.1974.10482955',
    },
    nistLevene: {
      label: 'NIST/SEMATECH e-Handbook, §1.3.5.10. Levene Test for Equality of Variances. Formula and recommendation for median centering.',
      url: 'https://www.itl.nist.gov/div898/handbook/eda/section3/eda35a.htm',
    },
    // Sources of the test and multiple-comparison guidance (each was read in full or, where
    // the label says so, as its abstract; quotes are kept with the plan that introduced them).
    graphpadMC: {
      label: 'GraphPad Prism 11 Statistics Guide. Options tab: multiple comparisons, one-way ANOVA. Which test for every pair, each vs. a control, and chosen pairs.',
      url: 'https://www.graphpad.com/guides/prism/latest/statistics/stat_options_tab_1wayanova.htm',
    },
    graphpadMC2way: {
      label: 'GraphPad Prism 11 Statistics Guide. Options tab: multiple comparisons, two-way ANOVA.',
      url: 'https://www.graphpad.com/guides/prism/latest/statistics/stat_options_tab_two-way_anova.htm',
    },
    graphpadUnequalSD: {
      label: 'GraphPad Prism 11 Statistics Guide. How the Dunnett T3, Games-Howell and Tamhane T2 tests work (comparisons without assuming equal SDs).',
      url: 'https://www.graphpad.com/guides/prism/latest/statistics/stat_multiple-comparisons-without-a.htm',
    },
    graphpadSmallSamples: {
      label: 'GraphPad Prism 11 Statistics Guide. Nonparametric tests with small and large samples.',
      url: 'https://www.graphpad.com/guides/prism/latest/statistics/choosing_parametric_vs__nonpar.htm',
    },
    graphpadNPPower: {
      label: 'GraphPad Prism 11 Statistics Guide. The power of nonparametric tests (with 3 per group, Mann-Whitney cannot give P < 0.05).',
      url: 'https://www.graphpad.com/guides/prism/latest/statistics/stat_the_power_of_nonparametric_tes.htm',
    },
    graphpadWhenNP: {
      label: 'GraphPad Prism 11 Statistics Guide. Advice: when to choose a nonparametric test.',
      url: 'https://www.graphpad.com/guides/prism/latest/statistics/when_to_choose_a_nonparametric.htm',
    },
    graphpadNoAutomate: {
      label: 'GraphPad Prism 11 Statistics Guide. Advice: don’t automate the decision to use a nonparametric test.',
      url: 'https://www.graphpad.com/guides/prism/latest/statistics/using_a_normality_test_to_choo.htm',
    },
    graphpadKB229: {
      label: 'GraphPad Knowledgebase #229. Comparing values normalized so that every control value is 100%.',
      url: 'https://www.graphpad.com/support/faq/how-can-i-compare-values-measured-before-and-after-an-experimental-treatment-when-values-are-normalized-such-that-all-initial-values-are-100/',
    },
    aha2023: {
      label: 'American Heart Association journals. Statistical Reporting Recommendations (updated December 2023).',
      url: 'https://www.ahajournals.org/statistical-recommendations',
    },
    circres2020: {
      label: 'Circulation Research statistical editors. Revisiting some useful statistical guidelines in Circulation Research in response to a changing landscape. Circ Res.',
      url: 'https://doi.org/10.1161/CIRCRESAHA.120.317360',
    },
    midway2020: {
      label: 'Midway, Robertson, Flinn & Kaller (2020). Comparing multiple comparisons: practical guidance for choosing the best multiple comparisons test. PeerJ 8, e10387.',
      url: 'https://doi.org/10.7717/peerj.10387',
    },
    immunohorizons2025: {
      label: 'Making multiple comparisons easy: a decision tree and visual statistics guide for data with more than two groups. ImmunoHorizons.',
      url: 'https://doi.org/10.1093/immhor/vlaf072',
    },
    rochon2012: {
      label: 'Rochon, Gondan & Kieser (2012). To test or not to test: preliminary assessment of normality when comparing two independent samples. BMC Medical Research Methodology 12, 81.',
      url: 'https://doi.org/10.1186/1471-2288-12-81',
    },
    sullivan2016: {
      label: 'Sullivan, Weinberg & Keaney (2016). Common statistical pitfalls in basic science research. Journal of the American Heart Association 5, e004142.',
      url: 'https://doi.org/10.1161/JAHA.116.004142',
    },
    delacre2019: {
      label: 'Delacre, Leys, Mora & Lakens (2019). Taking parametric assumptions seriously: arguments for the use of Welch’s F-test instead of the classical F-test in one-way ANOVA. International Review of Social Psychology 32, 13.',
      url: 'https://doi.org/10.5334/irsp.198',
    },
    dewinter2013: {
      label: 'de Winter (2013). Using the Student’s t-test with extremely small sample sizes. Practical Assessment, Research & Evaluation 18(10).',
      url: 'https://doi.org/10.7275/e4r6-dj05',
    },
    motulsky2018: {
      label: 'Motulsky (2018). Commentary on the BJP’s new statistical reporting guidelines. British Journal of Pharmacology.',
      url: 'https://doi.org/10.1111/bph.14441',
    },
    blanca2018: {
      label: 'Blanca, Alarcón, Arnau, Bono & Bendayan (2018). Effect of variance ratio on ANOVA robustness: might 1.5 be the limit? Behavior Research Methods 50, 937–962 (abstract).',
      url: 'https://doi.org/10.3758/s13428-017-0918-2',
    },
    bender2001: {
      label: 'Bender & Lange (2001). Adjusting for multiple testing — when and how? Journal of Clinical Epidemiology 54, 343–349 (abstract).',
      url: 'https://doi.org/10.1016/s0895-4356(00)00314-0',
    },
    leelee2018: {
      label: 'Lee & Lee (2018). What is the proper way to apply the multiple comparison test? Korean Journal of Anesthesiology 71, 353–360.',
      url: 'https://doi.org/10.4097/kja.d.18.00242',
    },
    // Sources of what each method assumes about related comparisons (METHODS[m].related). Each
    // was read with quotes kept in the session ledger; the Wikipedia pages summarise the original
    // papers (Šidák 1967, Holm 1979).
    hothorn2008: {
      label: 'Hothorn, Bretz & Westfall (2008). Simultaneous inference in general parametric models. Biometrical Journal 50, 346–363 (read as the authors’ technical report). Tukey’s and Dunnett’s procedures as simultaneous inference for correlated estimates.',
      url: 'https://doi.org/10.1002/bimj.200810425',
    },
    graphpadBonfSidak: {
      label: 'GraphPad Prism 11 Statistics Guide. How the Bonferroni and Šídák methods work (Šídák’s formula is the calculation for independent comparisons).',
      url: 'https://www.graphpad.com/guides/prism/latest/statistics/stat_how_the_bonferroni_and_sidak_m.htm',
    },
    graphpadFDR: {
      label: 'GraphPad Prism 11 Statistics Guide. Pros and cons of the three methods used to control the FDR (what each assumes about how the comparisons correlate).',
      url: 'https://www.graphpad.com/guides/prism/latest/statistics/stat_pros_and_cons_of_the_three_met.htm',
    },
    benjaminiYekutieli2001: {
      label: 'Benjamini & Yekutieli (2001). The control of the false discovery rate in multiple testing under dependency. Annals of Statistics 29, 1165–1188 (abstract).',
      url: 'https://doi.org/10.1214/aos/1013699998',
    },
    wikiSidak: {
      label: 'Wikipedia. Šidák correction: exact for independent tests, conservative for positively dependent ones, liberal for negatively dependent ones.',
      url: 'https://en.wikipedia.org/wiki/%C5%A0id%C3%A1k_correction',
    },
    wikiHolm: {
      label: 'Wikipedia. Holm–Bonferroni method: valid without assumptions about dependence; the Šídák version needs tests that are not negatively dependent.',
      url: 'https://en.wikipedia.org/wiki/Holm%E2%80%93Bonferroni_method',
    },
    wikiBonferroni: {
      label: 'Wikipedia. Bonferroni correction: no assumption about dependence among the P values; conservative when the tests are positively correlated.',
      url: 'https://en.wikipedia.org/wiki/Bonferroni_correction',
    },
    // Sources on the Scheirer-Ray-Hare test (.hermes/verification/stat-guidance/srh-evidence.md,
    // each opened and quoted there; the user approved the sentences that cite them, 2026-12-11).
    toothakerChang1980: {
      label: 'Toothaker & Chang (1980). Journal of Educational Statistics 5, 169–176. Simulation of the Scheirer-Ray-Hare tests in a 3 × 2 design: their distribution and power depend on the other effects, and their use is discouraged.',
      url: 'https://doi.org/10.3102/10769986005002169',
    },
    luepsenPreprint: {
      label: 'Lüpsen. Comparison of nonparametric analysis of variance methods: a vote for van der Waerden (preprint). The Puri & Sen (Scheirer-Ray-Hare) tests lack power when other effects are present.',
      url: 'https://uni-koeln.de/~a0032/statistik/texte/vdWaerden.pdf',
    },
    luepsen2018: {
      label: 'Lüpsen (2018). Comparison of nonparametric analysis of variance methods: a vote for van der Waerden. Communications in Statistics – Simulation and Computation 47(9) (abstract).',
      url: 'https://doi.org/10.1080/03610918.2017.1353613',
    },
    graphpadFAQ2way: {
      label: 'GraphPad FAQ (2004). With two-way ANOVA, why doesn’t Prism offer a nonparametric alternative? Analyze the logarithms of skewed values with two-way ANOVA.',
      url: 'https://www.graphpad.com/support/faq/with-two-way-anova-why-doesnt-prism-offer-a-nonparametric-alternative-test-for-normality-test-for-homogeneity-of-variances-test-for-outliers',
    },
    mangiaficoSRH: {
      label: 'Mangiafico. R Handbook: Scheirer-Ray-Hare test. In the author’s experience it is less likely to find an interaction than ANOVA or the aligned rank transform.',
      url: 'https://rcompanion.org/handbook/F_14.html',
    },
    wobbrock2011: {
      label: 'Wobbrock, Findlater, Gergle & Higgins (2011). The aligned rank transform for nonparametric factorial analyses using only ANOVA procedures. CHI ’11, 143–146.',
      url: 'https://doi.org/10.1145/1978942.1978963',
    },
  };
  // The four roles a choice can have; StatAdvice decides which applies where.
  const TIERS = { recommended: 'Recommended', acceptable: 'Also acceptable', care: 'Use with care', avoid: 'Not recommended' };
  const role = (tier, why, refs = []) => ({ tier, why, refs });
  const contexts = (names, r) => Object.fromEntries(names.map((c) => [c, r]));
  const EVERY_CONTEXT = ['all', 'control', 'custom', 'rank', 'rank-custom', 'perm', 'twoway-independent', 'twoway-pairs', 'twoway-joined', 'rows'];
  const NO_CORRECTION_WHY = 'Use it only with a very good reason, such as one comparison planned in advance or openly exploratory work, and say in the paper that the P values are not corrected.';
  const FDR_ROLE = role('acceptable', 'Limits the share of false discoveries rather than the chance of any false positive: suited to screening many comparisons in exploratory work, not to confirming a few.', ['graphpadMC', 'bender2001']);
  const HOLM_ROLE = role('acceptable', 'A valid step-down correction.');
  // Where Holm-Šídák is recommended for comparisons that are not t tests from one model.
  const HOLM_SIDAK_CONDITION = 'It assumes the comparisons are not negatively dependent; Holm-Bonferroni assumes nothing, for almost the same power.';
  // The role of each multiple-comparisons method in each context it is offered in (contexts:
  // StatAdvice.methodContext). In each context exactly one method is recommended. A recommended,
  // use-with-care or not-recommended role always cites a source; an acceptable role without one
  // states a property of the method itself (a step-down correction rejects every comparison its
  // single-step version does).
  const METHODS = {
    tukey: { roles: {
      all: role('recommended', 'The standard for comparing every pair of means when the SDs can be assumed equal. Gives a 95% confidence interval for each difference.', ['graphpadMC', 'midway2020']),
      'twoway-pairs': role('recommended', 'GraphPad recommends Tukey when every mean in a row, column group or factor is compared with every other. Gives a 95% confidence interval for each difference.', ['graphpadMC2way']),
      'twoway-independent': role('acceptable', 'Valid. With two means in each set of comparisons, GraphPad recommends Šídák for independent comparisons like these.', ['graphpadMC2way']),
      'twoway-joined': role('acceptable', 'Keeps one family for each set of means instead of one family across both directions.'),
    } },
    dunnett: { roles: {
      control: role('recommended', 'The standard for comparing each group with one control. It makes fewer comparisons than every pair, so it has more power, and gives a 95% confidence interval for each difference.', ['graphpadMC', 'leelee2018']),
      ...contexts(['twoway-independent', 'twoway-pairs', 'twoway-joined'], role('acceptable', 'The standard when each level is compared with one control. Choosing it changes the comparisons to each level against the control you pick.', ['graphpadMC2way'])),
    } },
    sidak: { roles: {
      all: role('acceptable', 'Valid, but more conservative than Tukey for every pair. Gives confidence intervals.', ['graphpadMC', 'midway2020']),
      control: role('acceptable', 'Valid, but more conservative than Dunnett for comparisons with a control. Gives confidence intervals.', ['graphpadMC']),
      custom: role('recommended', 'The standard for a few comparisons chosen in advance: slightly more power than Bonferroni, with confidence intervals.', ['graphpadMC', 'graphpadMC2way']),
      'rank-custom': role('recommended', 'The standard correction for a few comparisons chosen in advance, as GraphPad recommends for chosen pairs.', ['graphpadMC']),
      ...contexts(['rank', 'perm', 'rows'], role('acceptable', 'Valid. Holm-Šídák rejects every comparison Šídák does, and these comparisons have no confidence intervals to lose.')),
      'twoway-independent': role('recommended', 'GraphPad recommends Šídák for independent comparisons, such as one comparison in each row: slightly more power than Bonferroni, with confidence intervals.', ['graphpadMC2way']),
      'twoway-pairs': role('acceptable', 'Valid, but for comparing every mean with every other, GraphPad recommends Tukey.', ['graphpadMC2way']),
      'twoway-joined': role('recommended', 'Corrects every comparison of both directions as one family, with confidence intervals; GraphPad recommends Šídák for a set of separate comparisons like these. Tukey would keep one family per set of means.', ['graphpadMC2way']),
    } },
    bonferroni: { roles: {
      all: role('acceptable', 'Valid but conservative for every pair: Tukey has more power and also gives intervals.', ['graphpadMC', 'midway2020']),
      control: role('acceptable', 'Valid but conservative: Dunnett has more power and also gives intervals.', ['graphpadMC']),
      custom: role('acceptable', 'The most commonly used correction for chosen comparisons; Šídák has slightly more power.', ['graphpadMC']),
      'rank-custom': role('acceptable', 'Valid; Šídák has slightly more power.', ['graphpadMC']),
      ...contexts(['rank', 'perm', 'rows'], role('acceptable', 'Valid. Holm-Šídák rejects every comparison Bonferroni does.')),
      ...contexts(['twoway-independent', 'twoway-pairs', 'twoway-joined'], role('acceptable', 'Valid; Šídák has slightly more power.', ['graphpadMC2way'])),
    } },
    'holm-sidak': { roles: {
      all: role('acceptable', 'Can find differences that Tukey misses, but gives no confidence intervals; GraphPad prefers Tukey for that reason.', ['graphpadMC']),
      control: role('acceptable', 'May have more power than Dunnett, but gives no confidence intervals; GraphPad prefers Dunnett for that reason.', ['graphpadMC']),
      custom: role('acceptable', 'More power than Šídák, but no confidence intervals.', ['graphpadMC']),
      rank: role('recommended', 'Dunn’s test, or a rank test for each pair, is the standard follow-up to a rank test. These comparisons have no confidence intervals, so the step-down Holm-Šídák correction gives the most power while still limiting the chance of any false positive. ' + HOLM_SIDAK_CONDITION, ['midway2020', 'immunohorizons2025', 'wikiHolm']),
      'rank-custom': role('acceptable', 'More power than Šídák; rank comparisons have no confidence intervals either way.'),
      perm: role('recommended', 'Each comparison is its own permutation test with no confidence interval, so the step-down Holm-Šídák correction gives the most power while still limiting the chance of any false positive. ' + HOLM_SIDAK_CONDITION, ['immunohorizons2025', 'wikiHolm']),
      'twoway-independent': role('acceptable', 'More power than Šídák, but no confidence intervals.', ['graphpadMC2way']),
      'twoway-pairs': role('acceptable', 'With some data more powerful than Tukey, but no confidence intervals.', ['graphpadMC2way']),
      'twoway-joined': role('acceptable', 'More power than Šídák, but no confidence intervals.', ['graphpadMC2way']),
      rows: role('recommended', 'The recommended correction after multiple t tests: more power than the single-step corrections, while still limiting the chance of any false positive.', ['immunohorizons2025']),
    } },
    holm: { roles: contexts(EVERY_CONTEXT, HOLM_ROLE) },
    snk: { roles: {
      all: role('avoid', 'It does not hold the chance of any false positive at 5% with four or more groups. It is offered so that older analyses still open.', ['graphpadMC', 'midway2020']),
    } },
    lsd: { roles: {
      ...contexts(['all', 'control', 'custom'], role('care', NO_CORRECTION_WHY, ['graphpadMC', 'aha2023'])),
      ...contexts(['twoway-independent', 'twoway-pairs', 'twoway-joined'], role('care', NO_CORRECTION_WHY, ['graphpadMC2way', 'aha2023'])),
    } },
    none: { roles: contexts(['rank', 'rank-custom', 'perm', 'rows'], role('care', NO_CORRECTION_WHY, ['aha2023', 'bender2001'])) },
    ...Object.fromEntries(['fdr-bh', 'fdr-bky', 'fdr-by'].map((m) => [m, { roles: {
      ...contexts(EVERY_CONTEXT, FDR_ROLE),
      rows: role('acceptable', 'Suited to screening many rows, such as genes or markers, in exploratory work. For a few rows that support one conclusion, use Holm-Šídák.', ['bender2001', 'circres2020']),
    } }])),
    // all / control / custom: a saved ordinary ANOVA that uses one of them (new ones list them only
    // under Welch's ANOVA, the *-unequal contexts; project version 26).
    'games-howell': { roles: {
      all: role('acceptable', 'For unequal SDs. GraphPad recommends it from 50 per group; with small groups it can be too liberal, so Dunnett T3 is preferred below 50.', ['graphpadUnequalSD', 'immunohorizons2025']),
      'all-unequal': role('acceptable', 'GraphPad recommends it from 50 per group; with small groups it can be too liberal, so Dunnett T3 is preferred below 50.', ['graphpadUnequalSD', 'immunohorizons2025']),
    } },
    'tamhane-t2': { roles: {
      ...contexts(['all', 'control', 'custom'], role('acceptable', 'For unequal SDs; more conservative than Games-Howell.', ['immunohorizons2025', 'leelee2018'])),
      'all-unequal': role('acceptable', 'Valid without equal SDs; more conservative than Games-Howell.', ['immunohorizons2025', 'leelee2018']),
      ...contexts(['control-unequal', 'custom-unequal'], role('acceptable', 'Valid without equal SDs; more conservative than Dunnett T3.', ['graphpadMC'])),
    } },
    'dunnett-t3': { roles: {
      ...contexts(['all', 'control', 'custom'], role('acceptable', 'For unequal SDs. GraphPad recommends Dunnett T3 below 50 per group.', ['graphpadUnequalSD', 'graphpadMC'])),
      'all-unequal': role('recommended', 'Without equal SDs, GraphPad recommends Dunnett T3 below 50 per group (Games-Howell from 50).', ['graphpadUnequalSD', 'graphpadMC']),
      'control-unequal': role('recommended', 'GraphPad recommends Dunnett T3 for comparing each group with a control without assuming equal SDs.', ['graphpadMC']),
      'custom-unequal': role('recommended', 'Without equal SDs, GraphPad recommends Dunnett T3 below 50 per group for chosen comparisons.', ['graphpadUnequalSD', 'graphpadMC']),
    } },
  };
  // What each method assumes about comparisons that share a group (A vs B and A vs C both use A's
  // mean), grouped by how MinaStat computes it (js/stats-tests.js finishComparisons): `joint` refers
  // each comparison to a distribution of all of them (the studentized range; Dunnett's
  // correlations), `independent` treats them as independent (Šídák's formula; the studentized
  // maximum modulus), `any` assumes nothing, `positive` needs independent or positively dependent
  // tests, `uncorrected` corrects nothing. A line that states a published property cites a source;
  // one that only says how MinaStat computes the method needs none.
  const related = (kind, text, refs = []) => ({ kind, text, refs });
  const RELATED = {
    tukey: related('joint', 'Allows for comparisons that share a group (A vs B and A vs C both use A) by referring each one to the studentized range of all the means. That is where its power over Šídák and Bonferroni comes from.', ['hothorn2008']),
    dunnett: related('joint', 'Allows for the link that the shared control creates between the comparisons. That is where its power over Šídák and Bonferroni comes from.', ['hothorn2008']),
    snk: related('joint', 'Refers each pair to the studentized range of the ordered means it spans, so it allows for comparisons that share a group.'),
    'games-howell': related('joint', 'Like Tukey, refers each pair’s Welch t to the studentized range, so it allows for comparisons that share a group.', ['graphpadUnequalSD']),
    sidak: related('independent', 'Treats the comparisons as independent: close to exact when they share no means, such as one comparison per row, and conservative when they share a group. Unlike Bonferroni, its guarantee needs the tests not to be negatively dependent.', ['graphpadBonfSidak', 'wikiSidak']),
    'holm-sidak': related('independent', 'Holm’s steps with Šídák’s formula, which treats the comparisons as independent, so it needs the tests not to be negatively dependent. Holm-Bonferroni needs no such condition.', ['wikiHolm']),
    'tamhane-t2': related('independent', 'Applies Šídák’s formula to each pair’s Welch t test, so it treats the comparisons as independent and is conservative when they share a group.', ['graphpadUnequalSD', 'wikiSidak']),
    'dunnett-t3': related('independent', 'Refers each pair’s Welch t to the studentized maximum modulus, the largest of several independent t values, so it treats the comparisons as independent and is conservative when they share a group.', ['graphpadUnequalSD']),
    bonferroni: related('any', 'Assumes nothing about how the comparisons relate, so it suits any set of comparisons, but it is conservative when they are positively correlated.', ['wikiBonferroni']),
    holm: related('any', 'Assumes nothing about how the comparisons relate.', ['wikiHolm']),
    'fdr-by': related('any', 'Assumes nothing about how the comparisons relate, at the cost of much less power.', ['graphpadFDR']),
    'fdr-bh': related('positive', 'Assumes the tests are independent or positively dependent; comparing each group with one control qualifies.', ['graphpadFDR', 'benjaminiYekutieli2001']),
    'fdr-bky': related('positive', 'Assumes, like Benjamini-Hochberg, that the tests are independent or positively dependent.', ['graphpadFDR']),
    lsd: related('uncorrected', 'Not corrected, so how the comparisons relate does not matter.'),
    none: related('uncorrected', 'Not corrected, so how the comparisons relate does not matter.'),
  };
  Object.entries(RELATED).forEach(([m, r]) => { METHODS[m].related = r; });
  // Every method assumes independent values; said under the "Which method?" table.
  const INDEPENDENT_VALUES = {
    text: 'Every method here assumes independent values: one value per animal or sample. Several values from one animal need repeated measures, a mixed-effects model or one value per animal.',
    refs: ['sullivan2016', 'aha2023'],
  };
  const VARIANCE_GUIDANCE = {
    default: 'Welch’s is the recommended default for comparing two independent means. It does not require equal population variances and generally loses little power when variances are equal; unequal sample sizes make the pooled test more vulnerable to unequal variances.',
    student: 'Student’s unpaired t test pools the variances. Use it only with an independently justified equal-variance model, preferably specified before examining the data.',
    pretest: 'Do not choose between the t tests using the variance-test p-value alone. A nonsignificant result does not establish equal variances, especially with small samples. This diagnostic never changes your selected test.',
    limits: 'Both t tests require independent observations. Inspect plots for severe skew and influential outliers, especially with small or unequal sample sizes; Welch’s is not a cure for these issues. Use a paired analysis for matched observations.',
    references: ['delacre2017', 'delacre2022', 'brownForsythe1974', 'nistLevene'],
  };

  // Per-test reference guidance shown in results and the analyze dialog.
  const TESTS = {
    'onesample-t': {
      name: 'One-sample t test',
      use: 'Compare the mean of a single group to a specific value you choose (e.g. a known standard or target). Values normalized so that every control value is 100%? Test each column against 100.',
      assumptions: ['Data are continuous', 'Sampled values are independent', 'Population is approximately normal (or n is large)'],
      interpret: 'A small p-value means the sample mean is unlikely to equal your hypothetical value by chance alone.',
      alt: 'If data are skewed or ordinal, use the Wilcoxon signed-rank test.',
      refs: ['graphpadKB229'],
    },
    'unpaired-t': {
      name: 'Unpaired (two-sample) t test',
      use: 'Compare the means of two independent groups.',
      assumptions: ['Two independent groups', 'Each group approximately normal', "Equal variances (Student's) — Welch's drops this"],
      interpret: 'A small p-value indicates the two group means differ more than expected by chance. Report the difference and its 95% CI, not just p.',
      alt: 'Matched data? Use the paired t test. Values that vary by multiplying (concentrations, EC50s, cell counts)? Choose Distribution: Lognormal, which compares geometric means and reports their ratio. Strong skew or outliers? Consider a justified transformation or robust method; Mann-Whitney compares ranks/distributions, not necessarily means.',
    },
    'variance': {
      name: 'Brown–Forsythe variance test (median-centered Levene)',
      use: 'Assess differences in spread across two or more independent groups. It is a diagnostic, not a prerequisite for Welch’s t test.',
      assumptions: ['Independent observations within and between groups', 'At least two numeric observations per group', 'Similar distribution shapes for a pure variance interpretation; the F reference is approximate'],
      interpret: 'H₀: population variances are equal. A small p-value is evidence of different spreads; p ≥ 0.05 is insufficient evidence of a difference, not proof of equality. With 3+ groups this is an omnibus test, not a pairwise comparison.',
      alt: 'Prefer Welch’s for two independent means when variances are uncertain. Do not automatically switch to Student’s after a nonsignificant variance test. This is not the Brown–Forsythe test of means.',
    },
    'paired-t': {
      name: 'Paired t test',
      use: 'Compare two measurements made on the same subjects (before/after, two methods, matched pairs).',
      assumptions: ['Pairs are matched correctly', 'The paired differences are approximately normal'],
      interpret: 'Tests whether the mean of the within-pair differences is zero. Pairing increases power when measurements are correlated.',
      alt: 'Non-normal differences? Use the Wilcoxon matched-pairs test.',
    },
    'mannwhitney': {
      name: 'Mann-Whitney U test',
      use: 'Compare two independent groups when data are ordinal, include values too low or too high to measure, or are clearly not normal.',
      assumptions: ['Two independent groups', 'Values can be ranked', 'Similar distribution shapes if interpreting as a median difference'],
      interpret: 'Compares the whole distributions via ranks. An exact p-value is computed unless the samples are large. With Distribution: Lognormal it also reports the ratio between the groups (Hodges–Lehmann) with its 95% CI; the P value is the same.',
      alt: 'If data are normal, the t test is more powerful. Skewed positive values (concentrations, expression levels)? A t test on their logs is often better. With very small groups it may be unable to reach P < 0.05: with 3 per group the smallest possible P is 0.10.',
      refs: ['graphpadWhenNP', 'graphpadNoAutomate', 'graphpadNPPower'],
    },
    'wilcoxon': {
      name: 'Wilcoxon signed-rank test',
      use: 'Non-parametric alternative to the paired/one-sample t test.',
      assumptions: ['Paired or single sample', 'Differences are symmetric about the median (ideally)'],
      interpret: 'Ranks the absolute differences and compares positive vs negative rank sums.',
      alt: 'Normal differences? The paired t test is more powerful. With 5 or fewer pairs it cannot reach P < 0.05.',
      refs: ['graphpadNPPower'],
    },
    'anova': {
      name: 'One-way ANOVA',
      use: 'Compare means across three or more independent groups in a single test.',
      assumptions: ['Independent groups', 'Approximately normal residuals', 'Roughly equal variances (else use Welch ANOVA)'],
      interpret: 'A significant ANOVA says at least one group differs. Multiple comparisons say which: Tukey for every pair, Dunnett against a control, Šídák for a few pairs chosen in advance. They do not need a significant ANOVA first (only the protected form of Fisher’s LSD does).',
      alt: 'Values that vary by multiplying (concentrations, EC50s, cell counts)? Choose Distribution: Lognormal, which compares geometric means and reports their ratios. Other skewed values? Kruskal-Wallis. Unequal SDs? Welch’s ANOVA (reported alongside) with Dunnett T3 comparisons below 50 per group, Games-Howell above. Same subjects in every column? Repeated-measures ANOVA.',
      refs: ['graphpadMC', 'motulsky2018', 'graphpadUnequalSD', 'graphpadNoAutomate'],
    },
    'rm-anova': {
      name: 'Repeated-measures one-way ANOVA',
      use: 'Compare three or more conditions measured on the same subjects (or matched sets), one subject per row.',
      assumptions: ['Each row is one subject measured in every column', 'Differences between conditions are approximately normal', 'Sphericity, unless the Geisser-Greenhouse correction is used (the default)'],
      interpret: 'A significant result says at least one condition mean differs. Epsilon (ε) near 1 means sphericity holds; smaller values mean a larger correction. The matching test shows whether pairing the measurements removed real between-subject variation.',
      alt: 'Non-normal or ordinal? Friedman test. Independent groups? Ordinary one-way ANOVA. A row with a missing value? With “Analyze with: Automatic” a mixed-effects model is fitted, which uses every value.',
    },
    'friedman': {
      name: 'Friedman test',
      use: 'Compare three or more matched conditions without assuming normality.',
      assumptions: ['Each row is one subject measured in every column', 'Values can be ranked within each row'],
      interpret: "A significant result means at least one condition tends to rank higher or lower within subjects. Use Dunn's post-hoc tests for pairwise comparisons.",
      alt: 'Roughly normal differences? Repeated-measures ANOVA is more powerful. Independent groups? Kruskal-Wallis. A Wilcoxon test for each pair needs at least 6 subjects to reach P < 0.05.',
      refs: ['graphpadNPPower'],
    },
    'kruskal': {
      name: 'Kruskal-Wallis test',
      use: 'Compare three or more independent groups without assuming normality.',
      assumptions: ['Independent groups', 'Values can be ranked'],
      interpret: "A significant result means at least one group's ranks differ. Use Dunn's post-hoc tests for pairwise comparisons.",
      alt: 'Normal data? One-way ANOVA is more powerful. With very small groups a Mann-Whitney test for each pair may be unable to reach P < 0.05 once corrected (with 4 per group, no pair can when two or more pairs are compared); Dunn’s test ranks all groups together and can.',
      refs: ['graphpadNPPower', 'midway2020'],
    },
    'perm-t': {
      name: 'Permutation test (Welch’s t)',
      use: 'Compare the means of two independent groups without assuming normality, for example when groups are too small to check it.',
      assumptions: ['Two independent groups', 'Values are exchangeable between the groups when there is no difference', 'SDs may differ: Welch’s t is used as the statistic'],
      interpret: 'P is the share of all ways of dividing the values between the two groups that give a t at least as far from zero as the one observed. It is exact when there are at most 200,000 such divisions; otherwise it is estimated from 100,000 random ones with a fixed seed, so it does not change between runs.',
      alt: 'Roughly normal data? Welch’s t test gives the same answer with a confidence interval. Ranks rather than means? Mann-Whitney. With 3 per group it cannot reach P < 0.05.',
      refs: ['aha2023'],
    },
    'perm-paired': {
      name: 'Paired permutation test',
      use: 'Compare two matched columns (each row one subject) without assuming the differences are normal.',
      assumptions: ['Each row is one subject or matched pair', 'Differences are symmetric about zero when there is no effect'],
      interpret: 'Flips the sign of each pair’s difference in every possible way; P is the share of sign patterns whose mean difference is at least as far from zero as the one observed.',
      alt: 'Normal differences? The paired t test. Ranks rather than means? The Wilcoxon matched-pairs test.',
    },
    'perm-anova': {
      name: 'Permutation ANOVA (Welch’s F)',
      use: 'Compare the means of three or more independent groups without assuming normality, with comparisons of chosen pairs.',
      assumptions: ['Independent groups', 'Values are exchangeable between the groups when there is no difference', 'SDs may differ: Welch’s F and Welch’s t are used as the statistics'],
      interpret: 'The overall P is the share of random divisions of the values among the groups that give a Welch F at least as large. Each comparison is a Welch permutation test of its own two groups, corrected for the number of comparisons (Holm-Šídák by default).',
      alt: 'Roughly normal data? One-way ANOVA (Welch’s, with Dunnett T3 comparisons). Ranks? Kruskal-Wallis with Dunn’s comparisons. With 4 per group, the comparison of a pair cannot reach P < 0.05 once two or more pairs are corrected.',
      refs: ['aha2023'],
    },
    'pearson': {
      name: 'Pearson correlation',
      use: 'Quantify the strength and direction of a linear relationship between two continuous variables.',
      assumptions: ['Linear relationship', 'Both variables approximately normal', 'No strong outliers'],
      interpret: 'r ranges −1…+1. r² is the fraction of variance shared. Correlation is not causation.',
      alt: 'Non-linear or ordinal? Use Spearman.',
    },
    'spearman': {
      name: 'Spearman correlation',
      use: 'Measure a monotonic relationship using ranks; robust to outliers and non-linearity.',
      assumptions: ['Monotonic relationship', 'Ordinal or continuous data'],
      interpret: 'ρ ranges −1…+1 based on ranked values.',
      alt: 'Linear & normal? Pearson is slightly more powerful.',
    },
    'regression': {
      name: 'Simple linear regression',
      use: 'Model and predict Y from X; estimate the slope and its confidence interval.',
      assumptions: ['Linear relationship', 'Independent residuals', 'Constant variance (homoscedasticity)', 'Normal residuals'],
      interpret: 'Slope = change in Y per unit X. R² = variance explained. The shaded band is the 95% CI of the fitted line.',
      alt: 'Just want association strength? Use correlation.',
    },
    'normality': {
      name: 'Normality and lognormality tests',
      use: 'Check whether data are consistent with a normal distribution, or with a lognormal one (Test for: Lognormal runs the tests on the logarithms). With small groups (fewer than about 10 values) these tests have little power, so passing one says little.',
      assumptions: ['n ≥ 8 for D’Agostino/Anderson-Darling; ≥ 3 for Shapiro-Wilk', 'Lognormal: positive values only'],
      interpret: 'A small p-value means the data deviate significantly from the distribution tested. With large n, trivial deviations become significant — also look at the histogram/skew. “Which fits better” compares a normal and a lognormal fit by likelihood; it does not show that either fits well. With small n, data often pass both tests.',
      alt: 'A small P value is one piece of evidence, not an automatic switch: many biological measurements are lognormal (Test for: Lognormal checks this, and Unpaired t test with Distribution: Lognormal compares such data), and with small groups rely on earlier, larger datasets for this measurement. Neither normal nor lognormal? Consider a rank-based test.',
      refs: ['graphpadNoAutomate', 'graphpadSmallSamples', 'aha2023'],
    },
    'grubbs': {
      name: "Grubbs' outlier test",
      use: 'Identify whether the most extreme value in a sample is a statistical outlier.',
      assumptions: ['Data are roughly normal apart from the suspected outlier', 'n ≥ 3'],
      interpret: 'Flags the single most extreme point. Iterative mode removes each flagged value and tests again, stopping at the first value that is not significant, so two similar outliers can hide each other. Never delete data without a documented reason.',
      alt: 'Outliers are real biology sometimes — investigate before removing.',
    },
    'twoway': {
      name: 'Two-way ANOVA',
      use: 'Test the effect of two categorical factors (and their interaction) on a continuous outcome — e.g. treatment × time, or genotype × infection.',
      assumptions: ['Independent observations', 'Approximately normal residuals', 'Roughly equal variances across cells', 'Ideally balanced (equal n per cell) — unbalanced uses Type III SS'],
      interpret: 'Look at the interaction first: if it is significant, the effect of one factor depends on the other, so interpret the main effects with care. Follow up with multiple comparisons (e.g. compare groups within each row).',
      alt: 'One factor only? Use one-way ANOVA. The same subjects measured more than once? Tick the matching “Repeated measures” question in the options: repeated-measures ANOVA, or a mixed-effects model when values are missing.',
    },
    'multi-t': {
      name: 'Multiple t tests (one per row)',
      use: 'Each row is its own measurement (a marker, a gene, a time point) and you want one two-group comparison per row — e.g. control vs treated for each marker. You choose which rows are tested and which two column groups each row compares. Compare can instead test two rows within each column group (e.g. WT: Male vs Female), or both directions as one family.',
      assumptions: ['Independent observations (or genuinely matched subcolumns for the paired tests)', 'Approximately normal values within each group for the t tests', 'Student’s test also assumes equal SDs within a row; Welch’s does not'],
      interpret: 'Each row gets its own two-tailed P value from its own data. The correction then treats the rows tested as one family: read the adjusted P value (or q value) to decide which rows differ. Rows you leave out are not counted.',
      alt: 'Want one model for the whole table, with an interaction between rows and columns? Use two-way ANOVA and compare column groups within each row. Many zeros or skewed values? Choose the Mann-Whitney test for each row.',
    },
    'srh': {
      name: 'Scheirer-Ray-Hare test',
      use: 'Rank-based two-way test (an extension of Kruskal-Wallis). Each test keeps its false-positive rate, but it loses much of its power when the other factor or the interaction also has an effect, so it can miss effects that two-way ANOVA finds.',
      assumptions: ['Independent observations', 'Similar distribution shapes across cells'],
      interpret: 'Reports an H statistic per factor and for the interaction, each compared to chi-square. It is the two-way extension of the Kruskal-Wallis test.',
      alt: 'Usually prefer two-way ANOVA: it tolerates non-normal values when group sizes are equal, and skewed (log-normal) values can be analyzed on the log scale. For a rank-based test of the interaction, the aligned rank transform ANOVA is the method usually recommended (not in MinaStat).',
      refs: ['toothakerChang1980', 'luepsenPreprint', 'luepsen2018', 'graphpadFAQ2way', 'sullivan2016', 'wobbrock2011'],
    },
    'survival': {
      name: 'Kaplan-Meier + log-rank',
      use: 'Estimate survival/time-to-event curves and compare them between groups.',
      assumptions: ['Censoring is non-informative', 'Proportional hazards (for the log-rank to be most powerful)'],
      interpret: 'The log-rank test compares whole curves. Gehan-Breslow weights early events more. Report median survival and the hazard ratio.',
      alt: 'For covariates/adjustment, Cox regression (not included here).',
    },
    'descriptive': {
      name: 'Descriptive statistics',
      use: 'Summarize each group: mean, SD, SEM, median, quartiles, skewness, and 95% CI.',
      assumptions: [],
      interpret: 'Always inspect these (and a plot) before formal testing.',
      alt: '',
    },
  };

  return { NODES, TESTS, REFERENCES, VARIANCE_GUIDANCE, METHODS, TIERS, INDEPENDENT_VALUES, START: 'q_goal' };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Guidance;
