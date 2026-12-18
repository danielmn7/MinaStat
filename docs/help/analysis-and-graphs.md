# Analyses and graphs

[Help home](README.md) · [Getting started and data](getting-started.md)

## Run an analysis

1. Open a populated table and select **Analyze**. The available tests depend on table type and, for Column tables, the number of groups.
2. Choose the test and inspect its options and inline guidance. Set a comparison method, control group, factors, alternative hypothesis, or other options as appropriate.
3. Select **Run analysis**. Open the resulting item under the table's **Results** in the navigator. Results include statistical details and explanatory text; review these alongside the graph and experimental design.
4. Data edits can recompute linked results and graphs. If an edit makes an analysis invalid, inference can be unavailable rather than nonsignificant; correct the source data and inspect the result again.

### Export a table as CSV

**⤓ CSV** saves a .csv file for Excel or R. On a result, it sits after **⧉ Copy** and writes every table of the result in order, each under its card or section heading; a key/value table gets the header `Statistic,Value`. Numbers are as shown on the sheet, except that where the sheet prints `< 0.0001` or `> 0.9999` the file holds the exact P value. On a data table, it sits after **◧ Graph** and writes the column names and values exactly as entered, in the layout **Data → Import data** reads back (for a Grouped table, set **Replicates per group** to the table's replicates; Sample IDs come back as an ordinary first column). Files are UTF-8 with a byte-order mark, so Excel shows Šídák and η² correctly.

Not sure which analysis fits? Use **Help → Which test should I use?**: with a Column or Grouped table open it reads the table and asks only what it cannot see; otherwise it is a decision tree. The words on the test cards in **Analyze** give the same advice (see **Choosing a test and a multiple-comparisons method** below). Both are aids, not a substitute for a prespecified analysis plan or expert review.

## Available analyses

| Table | Tests and summaries |
|---|---|
| Column, one group | One-sample t test and Wilcoxon signed-rank against a hypothetical value; diagnostics and descriptive statistics. |
| Column, two groups | Unpaired t test (Welch or Student; normal or lognormal), Mann–Whitney U (with a ratio for lognormal data), paired t test and Wilcoxon matched-pairs; the permutation t test and paired permutation test; variance, normality and outlier diagnostics and descriptive statistics. |
| Column, three or more groups | One-way ANOVA (normal or lognormal), Kruskal–Wallis and the permutation ANOVA for independent groups; repeated-measures ANOVA and the Friedman test when each row is one subject or matched set; the two-group tests between two columns you choose (see below); variance, normality and outlier diagnostics, and descriptive statistics. |
| Grouped | Two-way ANOVA, ordinary or repeated measures, with a mixed-effects model when values are missing; multiple t tests, one per row (t, rank or permutation tests); Scheirer–Ray–Hare; normality and outlier diagnostics, and descriptive statistics. |
| XY | Simple linear regression, Pearson correlation, Spearman correlation and descriptive statistics. |
| Survival | Kaplan–Meier curves and group comparisons including log-rank and Gehan–Breslow–Wilcoxon. |

Normality diagnostics include Shapiro–Wilk, D’Agostino–Pearson and Anderson–Darling, on the values or on their logarithms (see Lognormal data below); Grubbs' test covers outliers. Availability and meaningful interpretation depend on valid, sufficient data. Rank-based tests and Spearman correlation report an exact p-value for small samples and an approximation for larger ones; each result says which was used, and the sample-size limits are listed under [Notes & limits](../../README.md#notes--limits). The ANOVA options are described under the two ANOVA headings below.

### Two columns of a larger table

On a Column table with three or more columns, the **Unpaired t test**, **Mann-Whitney U**, **Paired t test**, **Wilcoxon matched-pairs**, **Permutation t test** and **Paired permutation test** compare two columns you choose. Pick them under **Compare** (for example CD4 vs CD8); picking the column already on the other side swaps the two, and the order sets the direction of a one-tailed test and of the difference. Only those two columns are tested, with the same calculation as on a two-column table. The graph still shows every column, with one bracket for the chosen pair. The chosen pair stays when you switch between these tests.

Use this for one comparison planned before looking at the data. Running several such tests does not correct for making several comparisons: to compare several pairs, run one-way ANOVA (or Kruskal–Wallis, the permutation ANOVA, repeated-measures ANOVA, the Friedman test) with **Choose specific comparisons…**. Projects saved since this option was added are version 19, so older MinaStat builds open them only as unsaved copies.

### Lognormal data

Values that vary by multiplying, such as concentrations, EC50s, cell counts and titers, are often lognormal: their logarithms follow a normal distribution. MinaStat follows the lognormal methods described in GraphPad's Statistics Guide.

- **Unpaired t test, Distribution: Lognormal** runs Welch's t test (recommended) or Student's t test on the natural logarithms of the values. The result gives each group's geometric mean with its 95% CI and its geometric SD, and the ratio of the geometric means with its 95% CI. The spread check runs on the logarithms (equal geometric SDs). The graph shows the values on a log axis with their geometric means (**Error bars → Geometric mean only**, offered on bar and dot graphs).
- **One-way ANOVA, Distribution: Lognormal** follows the lognormal one-way ANOVA described in GraphPad's Statistics Guide: the ANOVA (or Welch's ANOVA, with **Don't assume equal geometric SDs**) and the multiple comparisons run on the natural logarithms of the values. The result gives each group's geometric mean with its 95% CI and its geometric SD, and each comparison as the ratio of the two geometric means: the first group's over the second's, or each group's over the control's. The ratio's 95% CI is given wherever the comparison method gives intervals; a ratio of 1 means no difference. The Brown–Forsythe and Bartlett tests run on the logarithms and test for equal geometric SDs. The test for linear trend is not offered with this option. The graph shows the values on a log axis with their geometric means.
- **Mann-Whitney U, Distribution: Lognormal** gives the same U and P as without the option: taking logarithms keeps the order of the values, and the test uses only their order. It adds the ratio between the groups (the Hodges–Lehmann estimate, the median of the ratios between a value of one group and a value of the other) with its interval. Ranks reach only certain confidence levels, so the result states the level the interval reaches, for example 96.5%; with very few values no finite interval exists, and none is shown.
- **Normality and lognormality tests, Test for: Lognormal** (or **Normal and lognormal distributions**) runs Shapiro–Wilk, D'Agostino–Pearson and Anderson–Darling on the logarithms, and says which of a normal and a lognormal distribution fits better, as two likelihoods (Burnham and Anderson's method, the one GraphPad's Statistics Guide describes). It compares only these two distributions, and with small groups data often pass both tests, so also consider what was measured.
- A lognormal distribution has only positive values. With a zero or negative value the lognormal t test and the lognormal one-way ANOVA are unavailable and the Mann-Whitney option cannot be used; the dialog and the result name those values.
- In the **Your data** panel, the answer **Log-normal** to *Outside evidence of normality* points a comparison of two groups, or a one-way ANOVA, to this option, and the report sentence then says the t test or the ANOVA was run on the logarithms.
- Projects saved since this option was added are version 27 (version 29 for the lognormal one-way ANOVA), so older MinaStat builds open them only as unsaved copies.

### Log transform: a table of the logarithms

**Log transform…** makes a new table holding the logarithm of each value of a table, so that any analysis can be run on the log scale, much like GraphPad Prism's Transform analysis (for example a one-way ANOVA with multiple comparisons on lognormal values). The table you transform is not changed.

- **Where to find it.** Right-click a table in the sidebar and choose **㏒ Log transform…**; or choose **Data → ㏒ Log transform…** on the top bar, which acts on the open table (or the table of the open result or graph); or choose the **Log transform** card at the end of the Analyze dialog's list.
- **The dialog.** Choose **log₁₀** (the default), **ln** or **log₂**. For an XY table, tick **Y values** (ticked at first), **X values** or both. A preview shows the first rows with each value and its logarithm. The new table's name starts as the table's name with the logarithm in brackets, for example “IL-6 level (log10)”. Nothing is made until you press **Create table**.
- **Zero and negative values have no logarithm.** Their cells are left blank in the new table, so its analyses leave them out. The dialog lists them before you create the table, and a line above the new table's sheet lists them again. Text in a cell is copied as it is.
- **In the sidebar** the new table sits inside the table it came from, above its Results and Graphs, and is labelled by its logarithm (**log10**) while it keeps its suggested name. Its own results and graphs are listed under it.
- **It follows the table it came from.** Change a value, a column or group name, a row title, a Sample ID or the table's type there, and the log table changes with it; its analyses and graphs are run again. The log table itself cannot be edited: its cells, column and group names, row titles and Type are locked, and **Open** with the original's name, above its sheet, takes you to the table to edit. The sheet shows 4 decimals; analyses use the full value. A log table that keeps its suggested name is renamed with the table it came from.
- **Deleting a table deletes its log tables too**, with their results and graphs; the confirmation names them.
- **Results on a log table are on the log scale.** A difference between the means of log₁₀ values is the log₁₀ of the ratio of the geometric means: 10 to the power of the difference, and of each end of its confidence interval, gives the ratio and its interval (e to the power with ln, 2 to the power with log₂). Say so in the figure legend and in the Methods, for example “data are mean ± SD of log10-transformed values; … statistics: one-way ANOVA on log10-transformed values followed by Tukey's multiple comparisons test”.
- Survival tables, and a table that already holds logarithms, cannot be log-transformed; the command is greyed and says why.
- Projects with a log table are saved as version 29, so older MinaStat builds open them only as unsaved copies.

### One-way ANOVA, repeated measures and rank-based tests

The One-way ANOVA result also reports **Welch and Brown–Forsythe ANOVA**, which do not assume equal variances, and two **Equal-variance tests** (Brown–Forsythe and Bartlett). A small p-value from an equal-variance test is evidence of unequal SDs; a large one does not prove them equal. To run Welch's ANOVA as the test, with its own comparisons, choose **Standard deviations → Don’t assume equal SDs (Welch’s ANOVA)** in the options (see **One-way ANOVA with unequal SDs** under **Choosing a test and a multiple-comparisons method** below).

**Comparisons** sets which means are compared, and **Method** (or **Correction** for chosen pairs) sets how the family of comparisons is handled:

| Comparisons | Methods for one-way ANOVA |
|---|---|
| Every pair | Tukey, Holm–Šídák, Holm–Bonferroni, Bonferroni, Šídák, Newman–Keuls, Fisher's LSD, false discovery rate. With **Don’t assume equal SDs (Welch’s ANOVA)**: Dunnett T3, Games–Howell and Tamhane T2. |
| Each vs. a control | Dunnett, Holm–Šídák, Holm–Bonferroni, Bonferroni, Šídák, Fisher's LSD, false discovery rate; with Welch's ANOVA, Dunnett T3 and Tamhane T2. Choose the **Control group**. |
| Choose specific comparisons… | Tick the pairs, then Šídák, Bonferroni, Holm–Šídák, Holm–Bonferroni, Fisher's LSD or false discovery rate; with Welch's ANOVA, Dunnett T3 or Tamhane T2. |
| Linear trend across column order | Tests whether the means rise or fall steadily from the first column to the last; arrange the columns in their natural order (dose, time) first. One-way ANOVA assuming equal SDs only. |
| No multiple comparisons | The overall test alone. |

- The false discovery rate methods are Benjamini–Hochberg, two-stage Benjamini–Krieger–Yekutieli and Benjamini–Yekutieli. They control the false discovery rate at Q = 5% and report a q value in place of an adjusted p-value.
- Holm–Bonferroni is the step-down Holm method with Bonferroni's formula at each step: what R's `p.adjust(method = "holm")` reports. Holm–Šídák uses the same steps and is never less powerful. Holm–Bonferroni is offered wherever Holm–Šídák is (also for permutation comparisons, two-way ANOVA and multiple t tests), always directly after it. Neither gives confidence intervals.
- Fisher's LSD applies no correction: each comparison is judged on its own at α = 0.05.
- Newman–Keuls is more powerful than Tukey but does not hold the family-wise error rate at 5% with four or more groups, and gives no confidence intervals.
- **Confidence intervals:** Tukey, Dunnett, Šídák, Bonferroni and the three unequal-variance methods show a simultaneous 95% CI for each comparison, over the same family as the adjusted P value, so zero lies outside the interval exactly when the comparison is significant; Fisher's LSD shows an uncorrected 95% CI. Holm–Šídák and Holm–Bonferroni are step-down methods: the bar each comparison must clear depends on where its P value ranks among the others, so no interval matches them. Newman–Keuls sets each pair's bar by how many of the ordered means the pair spans, so no interval matches it either. The false discovery rate methods give q values. With these methods the table has no 95% CI column; a note under it, and under **Method** in the dialog, says which of the offered methods give intervals.
- Games–Howell, Tamhane T2 and Dunnett T3 do not assume equal SDs: each comparison uses only its own two groups. They are listed under **Don’t assume equal SDs (Welch’s ANOVA)**; an ordinary one-way ANOVA saved with one of them keeps it.

**Repeated-measures ANOVA** treats each row as one subject, or matched set, measured in every column. It offers the same comparisons and methods except the linear trend and the three unequal-variance methods. **Analyze with** chooses what happens when a row has a missing value:

| Analyze with | What runs |
|---|---|
| Automatic (recommended) | Repeated-measures ANOVA when no values are missing; otherwise a mixed-effects model that uses every value. |
| Repeated-measures ANOVA always | Rows with a missing value are left out; the dialog says how many values are used. |
| Mixed-effects model always | The mixed-effects model even when the data are complete. |

**Sphericity** offers the **Geisser-Greenhouse correction** (recommended, no sphericity assumption) or **Assume sphericity**; the panel under it explains whether the choice matters for the data at hand. The mixed-effects model assumes sphericity, so the correction does not apply to it. The result also answers **Was the matching effective?** Trust a mixed-effects result only if the values are missing for reasons unrelated to the treatment or the result.

**Kruskal–Wallis** and the **Friedman test** compare every pair, each group against a control, or chosen pairs, with Holm–Šídák, Holm–Bonferroni, Bonferroni or Šídák correction, no correction, or a false discovery rate method. With Dunn's test, Bonferroni is listed as **Dunn's multiple comparisons test**: each P value is multiplied by the number of comparisons, which is what Prism reports under that name. The Friedman test ranks values within each row and leaves out rows with a missing value. **Comparison test** chooses how each pair is tested:

| Comparison test | What runs |
|---|---|
| Dunn's test (the default) | Kruskal–Wallis: the mean ranks from all groups ranked together. Friedman: the rank sums from ranks within each row. |
| Mann-Whitney test for each pair (Kruskal–Wallis) | Each pair is ranked and tested on its own two groups, as R's `pairwise.wilcox.test` does, then one correction runs over the pairs. |
| Wilcoxon matched-pairs test for each pair (Friedman) | Each pair of columns is tested on the rows the Friedman test analyzed, then one correction runs over the pairs. |

With a test for each pair, adding or removing a group does not change the other pairs, and each P value is exact or approximate by the same rules as the two-group test. The table shows each pair's n, U (or W), raw P, how it was found and the adjusted P; the graph, the report text and the figure legend use the adjusted P. Dunn's test and the per-pair tests answer slightly different questions: choose one before looking at the results. Projects saved since these choices were added are version 24 or later, so older MinaStat builds, which would compute these choices as Holm–Šídák and Dunn's test, open them only as unsaved copies.

### Permutation tests

A permutation test finds its P value by rearranging the values themselves instead of reading it from a t or F table, so it does not assume the data are normal. With no real difference, every way of dividing the values among the groups is equally likely; P is the share of those rearrangements that give a result at least as extreme as the one observed. Use them when the groups are too small to check normality: the AHA journals' statistical recommendations, which Circulation Research follows, name "non-parametric tests or permutation analysis" for that case.

- **Permutation t test** (two columns, or two you choose): compares the means of two independent groups, with Welch's t as the measure, so the two groups may have different SDs. One- or two-tailed. It gives a P value but no confidence interval; Welch's t test gives an interval if the values are roughly normal.
- **Paired permutation test** (two matched columns, or two you choose): flips the sign of each row's difference in every possible way. A row missing either value is left out.
- **Permutation ANOVA** (three or more columns): an overall test with Welch's F as the measure, and **Permutation comparisons** of every pair, each group against a control, or chosen pairs. Each comparison is a Welch permutation test of its own two groups; the **Correction** is Holm–Šídák (recommended), Holm–Bonferroni, Bonferroni, Šídák, no correction, or a false discovery rate method.
- **Exact or estimated:** P is exact when there are at most 200,000 rearrangements (for example 9 vs 9 values, or up to 17 pairs). Beyond that it is estimated from 100,000 random rearrangements with a fixed seed, so the same data always give the same P; near P = 0.05 the estimate is within about ±0.002 of the exact value. Each result says which was used.
- **Two-tailed P** counts the rearrangements whose t is at least as far from zero as the one observed, in either direction.

The graph is a dot plot with the mean and SD. Projects with a permutation test are saved as version 23, so older MinaStat builds open them only as unsaved copies.

### Two-way ANOVA, repeated measures and the mixed-effects model

Two-way ANOVA on a Grouped table reports both factors and their interaction, with Type III sums of squares and partial η².

- **Model:** **Fit the interaction (recommended)** or **Main effects only (no interaction term)**. Without an interaction term, or with one value per cell, only main effects can be compared; they use the model's estimated marginal means.
- **Repeated measures:** tick **The same subject was measured in every row**, **…in every column group**, or both. With neither ticked the analysis is the ordinary two-way ANOVA and every value is treated as a different subject. The preview under the questions colours the table by subject: the same colour and label mean the same subject. Check it before running.
- **Which subcolumn is which subject:** with rows repeated, each subcolumn of a column group is one subject measured in every row. With column groups repeated, the same subcolumn number within one row is the same subject in every column group. With both, the subcolumn number is the subject throughout.
- **Analyze with** and **Sphericity** appear once a question is ticked and work as described above. Repeated-measures ANOVA needs every subject complete. The mixed-effects model uses every value, is fitted by restricted maximum likelihood with a random effect for each subject, and uses Kenward-Roger degrees of freedom. With repeated measures the interaction is always fitted.
- **Multiple comparisons:** Šídák, Tukey, Holm–Šídák, Holm–Bonferroni, Bonferroni, Dunnett against a control, Fisher's LSD or a false discovery rate method. A new analysis starts with the method recommended for what you compare, and follows **Compare** until you pick a method yourself: Tukey when one set compares three or more means (three column groups within each row, for example), Šídák when each set has two means, and Šídák for **Both simple effects** and **Both main effects**, which correct every comparison as one family. Tukey uses each comparison's own group sizes (the Tukey–Kramer method), so it suits unequal group sizes. Šídák, Tukey, Bonferroni and Dunnett show a simultaneous 95% CI for each comparison, over the same family as the adjusted P value, and Fisher's LSD an uncorrected one; Holm–Šídák, Holm–Bonferroni and the false discovery rate methods give none (see **Confidence intervals** above). With repeated measures and the mixed-effects model each comparison's interval uses that comparison's own degrees of freedom, as its P value does.
- **Compare:** column groups within each row, rows within each column group, column-group means, row means, every cell against every cell, **Both simple effects** (column groups within each row and rows within each column group, in one analysis) or **Both main effects** (column-group means and row means, in one analysis). Without an interaction term, Both simple effects is answered with Both main effects.
- **Families:** for comparisons within rows or within column groups, **One family per row** (or per column group; recommended) corrects each row's comparisons separately, and **One family for all comparisons** counts every comparison in the table together, which is stricter. Tukey and Dunnett always use one family per row or column group.
- **Families with both directions:** **One family for all comparisons (recommended)** counts every comparison of the choice together (4 in a 2×2 table for Both simple effects); **One family per row and per column group** (or **One family per factor** for Both main effects) corrects each set separately. Each comparison has the same difference, statistic and degrees of freedom as in its single direction; only the correction differs. Tukey always uses one family per row, column group or factor, and Dunnett is not available with these choices because it needs one control level. The result shows one table per direction under one heading. On the graph, Both simple effects draws every comparison as a bracket, non-significant ones too, when there are 8 or fewer; with more, the significant ones are shown (up to 8) and **Comparisons shown** turns any of them on or off. Main-effect comparisons are not drawn.
- **Difference in change:** an ordinary two-way ANOVA (no repeated measures) with the interaction fitted, at least two values in every cell and a factor with exactly two levels also shows a **Difference in change** table under the ANOVA table. The two-level factor is the change (the row factor when both have two levels). Each line compares two levels of the other factor, for example "KO − WT: change from Pre to Post" = (KO Post − KO Pre) − (WT Post − WT Pre), with its 95% CI and P from the pooled residual variance, and again with unequal variances (Welch–Satterthwaite), which does not assume the same spread in every cell; "—" means the unequal-variance version cannot be computed (no spread in any of its four cells). For a 2×2 table the first P value is the interaction P value of the ANOVA table, and the report text gives the difference with its CI. With more than one line the P values are not corrected for the number of lines.
- **Spread check:** every ordinary two-way ANOVA with at least two values in every cell adds a Brown–Forsythe test of equal spread across the cells under the residual-normality line, also with main effects only or no two-level factor. It is left out when it cannot be computed (for example with two values in every cell). When the Difference in change table is shown, a small P value points you to its unequal-variance columns; a large one does not prove the spreads are equal.

### Multiple t tests, one per row

**Multiple t tests** on a Grouped table runs one two-group test on each row, using that row's values only. Use it when each row is its own measurement, such as one marker or gene per row, compared between two conditions. **Compare** can instead test two rows within each column group, such as WT male vs WT female and RAGKO male vs RAGKO female, or both directions as one family.

- **Compare:** *Column groups within each row* (the default; for example Male: WT vs RAGKO), *Rows within each column group* (for example WT: Male vs Female), or *Both*. The list below follows the choice, and so do the words of the options (**Test for each column group**, **Test for each comparison**). Two-way ANOVA's **Compare** offers the same directions with one SD pooled from every group; Multiple t tests test each comparison on its own two groups.
- **Test for each row:** Welch's t test (recommended), Student's t test, the paired t test, the Mann–Whitney test, the Wilcoxon matched-pairs test, or a permutation test (Welch's t, or paired), which does not assume normality (see Permutation tests above). The paired tests match values by subcolumn: the first value under one column group is paired with the first value under the other; within a column group, the first value in one row is paired with the first value in the other row.
- **Rows to compare:** each row has a tick box and two column-group lists. Untick a row to leave it out, and choose the two column groups that row compares. Rows may compare different groups. **All** and **None** tick or untick every row. **Column groups to compare** works the same way, with two rows for each column group (the first two rows with data unless you choose others); with **Both**, both lists are shown, each with its own **All** and **None**.
- **Multiple comparisons:** Holm–Šídák (recommended), Holm–Bonferroni, Šídák, Bonferroni, no correction, or a false discovery rate method. The rows (or column groups, or with **Both** all of them) tested form one family. A row or column group that is left out, or that cannot be tested, does not count toward the correction.
- The result lists each row's individual P value beside its adjusted P value or q value. P values are two-tailed. The graph draws a bracket over the two bars compared in each row; a column group's bracket spans from its bar in one row to its bar in the other. With **Both**, the result shows one table per direction.
- If you leave every row ticked between the first two column groups, rows you add to the table later are tested as well. Any other choice is saved row by row. Likewise, every column group ticked between the first two rows covers column groups added later. Projects that save **Rows within each column group** or **Both** are version 27, so older MinaStat builds open them only as unsaved copies.

### Choosing a test and a multiple-comparisons method

MinaStat reads the table you analyze and says which tests, and which multiple-comparisons methods (post tests), published guidance supports for it. The advice comes from the group sizes, the spread of the values and two questions you answer. It never reads the P value of the comparison you are choosing. The sources are listed at the end of this section.

**The words on the test cards.** In **Analyze** on a Column or Grouped table, a test card can carry one word; point at the word to see its one-line reason. The **Your data** panel gives the word and reason of the test you selected:

| Word | Meaning |
|---|---|
| Recommended | The standard choice for this design and these data. At most one test gets it. |
| Also acceptable | Defensible; the reason gives the trade-off. |
| Use with care | Valid only under a stated condition, such as outside evidence of normality. |
| Cannot reach P < 0.05 here | At these group sizes the test cannot give P < 0.05, however large the difference; the reason gives its smallest possible P (see **The smallest possible P** below). |
| Not recommended | Kept so that older analyses still open; the reason names the problem. In the **Method** lists, Newman–Keuls carries it. |

The words are advice. Every test stays offered, and **Run analysis** works whatever the word. A new analysis opens on the Recommended test; when no test is Recommended, it opens on the usual first choice (**One-way ANOVA**, **Unpaired t test** or **Two-way ANOVA**). Until you click a card, changing an answer in **Your data** moves the selection to the new Recommended test. Once you click a card, MinaStat never changes it.

Some cards get no word. **Analyze** cannot see whether the rows of a Column table are matched, so **Paired t test**, **Wilcoxon matched-pairs**, **Paired permutation test**, **Repeated-measures ANOVA** and the **Friedman test** get a word only when the rows complete in every column are too few to reach P < 0.05. A test of two columns on a table of three or more columns gets a word only when no pair of columns can reach P < 0.05.

**The "Your data" panel.** For the comparison tests of a Column table, and for **Two-way ANOVA**, **Multiple t tests** and **Scheirer-Ray-Hare** on a Grouped table, the options start with a panel titled **Your data**, directly under the test cards. Its first line gives the number of groups (or of cells, rows × column groups), n per group and the range of the SDs. Below it is one finding per line: ⚠️ a caution, ⛔ something these group sizes rule out, ℹ️ information. The panel reads only the values the chosen test uses: the two columns compared, or for a matched test the rows complete in every column. It looks for:

- fewer than 6 values per group, or 6 to 9 (see **Small groups** below);
- spreads that differ (a variance ratio, largest variance over smallest, above 1.5) together with unequal group sizes, with three or more groups;
- a column with no spread, such as a control normalized so that every value is 1 or 100;
- sample IDs used more than once, which suggests several values from one animal;
- whole numbers with many ties, which look like scores on a scale (a rank test suits them);
- how many comparisons each family makes, with three or more groups;
- for a rank or permutation test, whether its comparisons can reach P < 0.05 at these sizes. This line follows **Comparisons**, **Comparison test** and **Method** as you change them.

With 6 to 9 per group MinaStat also runs a Shapiro–Wilk test on the residuals (each value minus its group mean; at least 8 are needed) and uses its result for the words on the cards. **Sources** at the foot of the panel lists the references its findings cite.

The panel asks two questions. MinaStat cannot see either answer in the numbers:

| Question | Answer | What it changes |
|---|---|---|
| **Outside evidence of normality** | Not sure (the default) | Below 6 per group, a test that does not assume normality is Recommended, if it can reach P < 0.05 here. |
| | Roughly normal in earlier, larger datasets | The t test or ANOVA is Recommended at any group size; below 10 per group the report adds the limitation sentence. |
| | Log-normal (concentrations, expression) | Below 10 per group, the t test or ANOVA is Recommended on log values: make a table of the logarithms with **Log transform** and analyse that table. Rank tests read Use with care (consider logs first). |
| **One value is** | One independent animal or sample (the default) | Nothing. |
| | Several values come from the same animal | Every test that treats the values as independent reads Use with care, and none is Recommended. The panel says to average each animal's values first, or to use repeated measures or a mixed model. On a Grouped table, Two-way ANOVA reads Use with care: it treats such values as independent unless you choose repeated measures in its options. |

The answers belong to the table: they are saved with it in the project (project version 26, so older MinaStat builds open such projects only as unsaved copies), the guide uses the same answers, and the result sheets of the table's group comparisons show them under **Analysis choices**. Changing an answer updates those sheets.

**Small groups.** MinaStat's cutoff is 6 per group:

- **Fewer than 6 per group:** the data cannot show whether they are normally distributed. The AHA journals ask for outside evidence of normality from larger samples before a t test or ANOVA; without it, tests that do not assume normality: non-parametric or permutation tests. With **Not sure**, the rank test is Recommended if its comparisons can reach P < 0.05, otherwise the permutation test if it can; the t test or ANOVA reads Use with care ("Needs outside evidence of normality at this group size.").
- **6 to 9 per group:** the AHA route. When the residual check shows no departure from normality (or cannot be computed), the t test or ANOVA is Recommended and the report adds the limitation sentence the AHA journals ask for ("With n = 7 per group, violations of the test’s assumptions may not have been detected because of low power."). When the check shows a departure (P < 0.05) and the answer is **Not sure**, the rank test is Recommended (consider analysing logs first) and the t test or ANOVA reads Use with care.
- **10 or more per group:** the t test or ANOVA is Recommended, with no extra sentence.

GraphPad notes that the choice between parametric and non-parametric tests matters most when samples are small (fewer than about a dozen values) and that normality tests have little power in tiny samples. A t test is not wrong at 3 to 5 per group when the values are normal: in simulations its false-positive rate stayed close to 5%, and the problem is power (de Winter 2013). A fixed minimum such as n ≥ 5 has no mathematical justification (Motulsky 2018).

**The smallest possible P.** Rank and permutation tests find P by counting arrangements of the values. With few values there are few arrangements, so even completely separated groups give a P value that cannot go below a certain size. A correction for several comparisons raises that limit further. MinaStat computes the limit for your own group sizes, comparisons and method with the same calculations as the tests:

| Test | Group sizes | Smallest possible P |
|---|---|---|
| Mann–Whitney, two groups | 3 and 3 | 0.100 |
| Mann–Whitney, two groups | 4 and 4 | 0.029 |
| Mann–Whitney, two groups | 3 and 4 | 0.057 |
| Permutation t test, two groups | 3 and 4 | 0.029 |
| Wilcoxon matched-pairs | 5 pairs | 0.063 |
| Wilcoxon matched-pairs | 6 pairs | 0.031 |
| Four groups, every pair (6 comparisons), Holm–Šídák: Mann–Whitney for each pair | 4 per group | 0.160 |
| The same with Dunn's test | 4 per group | 0.0022 |

So with 4 animals per group, a Mann–Whitney test (or a permutation test) for each pair cannot give P < 0.05 for any pair once all six pairs are corrected, however large the effect. Dunn's test can, because it ranks all the groups together, so a pair's ranks are not limited to the values of those two groups. The panel says so: "Cannot reach P < 0.05 here: Kruskal-Wallis with a Mann-Whitney test for each pair, every pair (6 comparisons, Holm-Šídák). Smallest possible P 0.160, however large the difference. Dunn’s test can (0.0022). One chosen pair can (0.029)."

The same holds for **Multiple t tests** with a rank or permutation test for each row: every row tested is one more comparison for the correction. With 4 vs 4 values and Mann–Whitney, one row can reach 0.029, but two rows corrected with Holm–Šídák cannot (0.056). With 5 vs 5, at most 6 rows can reach P < 0.05 together; with 10 rows the smallest possible P is 0.077, and the panel says how many rows could reach it.

When no test that avoids assuming normality can reach P < 0.05 (two groups of 3, or 5 pairs or fewer), no test is Recommended and the panel says, for example: "No test that avoids assuming normality can reach P < 0.05 with 3 per group, however large the difference (smallest possible P 0.100). With outside evidence of normality, Welch’s t test can; otherwise more samples are needed."

**Choosing the test.** For independent groups on a Column table (**Unpaired t test** and **One-way ANOVA**, the rank tests **Mann-Whitney U** and **Kruskal-Wallis**, and the permutation tests):

| Your data and answers | Recommended | The others |
|---|---|---|
| 10 or more per group | Unpaired t test (two groups) or One-way ANOVA | Rank and permutation tests: Also acceptable. |
| 6 to 9 per group, no departure on the residual check | The same, with the limitation sentence | As above. |
| 6 to 9 per group, a departure, Not sure | The rank test if it can reach P < 0.05, otherwise the permutation test | t test or ANOVA: Use with care. |
| Fewer than 10, Roughly normal | t test or ANOVA, with the limitation sentence | Rank and permutation tests: Also acceptable, or Cannot reach P < 0.05 here. |
| Fewer than 10, Log-normal | t test or ANOVA on log values | Rank tests: Use with care; permutation tests: Also acceptable. |
| Fewer than 6, Not sure | The rank test if it can reach P < 0.05, otherwise the permutation test, otherwise none | t test or ANOVA: Use with care. |
| A column with no spread | None | Use with care. |
| Several values from the same animal | None | Use with care. |

- **One column:** the **One-sample t test** follows the same size rules; the **Wilcoxon** signed-rank test cannot reach P < 0.05 with 5 values or fewer.
- **Values from the same animal:** several values from one animal are not independent, and treating them as independent inflates n (Sullivan et al. 2016). Average each animal's values first, or use repeated measures or a mixed model (AHA journals).
- **Matched rows:** answer **The same subjects measured again** in the guide, and the matched tests (**Paired t test**, **Repeated-measures ANOVA**, **Wilcoxon matched-pairs**, **Friedman test**, **Paired permutation test**) take the rules above, with the rows complete in every column as the group size. The tests for independent groups then read Use with care ("Ignores that the rows are matched.").
- **A normalized control column:** when every control value is 1 (or 100), that column has no spread and the t test, ANOVA and rank tests read Use with care ("A column with no spread breaks the equal-SD assumption."). GraphPad advises testing each other column against that value with a one-sample t test. In MinaStat today, put that column's values in a Column table of its own and run the **One-sample t test** with **Hypothetical mean (H₀)** set to 1 (or 100).
- **Grouped tables:** **Two-way ANOVA** with the interaction is Recommended, as the AHA journals ask for two crossed factors. **Multiple t tests** read Also acceptable ("One comparison per row, corrected across rows."). Small groups do not change these words; the panel adds the small-sample finding.
- **Scheirer-Ray-Hare** reads Use with care at every group size: "Misses effects when the other factor also has an effect; two-way ANOVA is preferred." Its panel adds three sentences. When the other factor also changes the values, the test becomes much less likely to detect an effect, including the interaction, while two-way ANOVA keeps its power (Toothaker & Chang 1980; Lüpsen). A non-significant interaction from it is weak evidence that there is none: with main effects present, it almost never reports an interaction (Toothaker & Chang 1980; Mangiafico). For skewed values such as concentrations, two-way ANOVA on log values is the usual route, and with equal group sizes ANOVA tolerates moderate non-normality (GraphPad FAQ). For a rank-based test of the interaction, the aligned rank transform ANOVA is the method usually recommended; MinaStat does not offer it (Wobbrock et al. 2011).

**One-way ANOVA with unequal SDs.** **One-way ANOVA** has a **Standard deviations** choice above **Comparisons**: **Assume equal SDs (ordinary ANOVA)**, the default, or **Don’t assume equal SDs (Welch’s ANOVA)**. One of them is marked "(recommended)":

- Usually **Assume equal SDs**: Prism's default, and with very small groups Welch's ANOVA loses power (de Winter 2013).
- **Don’t assume equal SDs** when group sizes are unequal and the variance ratio is above 1.5, where the ordinary ANOVA becomes unreliable (Blanca et al. 2018). The ordinary choice then reads Use with care, the One-way ANOVA card adds "Spreads differ: choose “Don’t assume equal SDs” (Welch’s ANOVA) in its options.", and the panel says the same.

The selection stays on **Assume equal SDs** until you change it. The choice decides which comparison methods are offered:

| Comparisons | Assume equal SDs | Don’t assume equal SDs (Welch’s ANOVA) |
|---|---|---|
| Every pair | Tukey (recommended), Holm–Šídák, Holm–Bonferroni, Bonferroni, Šídák, Newman–Keuls, Fisher's LSD, false discovery rate | Dunnett T3 (recommended), Games–Howell, Tamhane T2 |
| Each vs. a control | Dunnett (recommended), Holm–Šídák, Holm–Bonferroni, Bonferroni, Šídák, Fisher's LSD, false discovery rate | Dunnett T3 (recommended), Tamhane T2 |
| Choose specific comparisons… | Šídák (recommended), Bonferroni, Holm–Šídák, Holm–Bonferroni, Fisher's LSD, false discovery rate | Dunnett T3 (recommended), Tamhane T2 |
| Linear trend across column order | Offered | Not offered |

Under Welch's ANOVA each comparison uses only its own two groups. MinaStat does not offer Games–Howell for comparisons with a control or for chosen pairs there, nor Holm–Šídák, Holm–Bonferroni, false discovery rate or uncorrected comparisons. GraphPad recommends Dunnett T3 below 50 per group and Games–Howell from 50; with every pair and 50 or more per group, Games–Howell becomes the recommended method. Below 15 per group Games–Howell reads Use with care, because it can be too liberal with small groups (ImmunoHorizons 2025). With unequal group sizes and a variance ratio above 1.5, the ordinary ANOVA's methods read Use with care and none is marked "(recommended)"; the default method does not change. A project saved earlier with an ordinary ANOVA that uses Games–Howell, Tamhane T2 or Dunnett T3 keeps computing and showing that method.

**Choosing the multiple-comparisons method.** In every **Method** (or **Correction**) list, "(recommended)" follows the method published guidance recommends for the comparisons you chose. The line under the list gives the chosen method's word and why, and **Which method? · published guidance** lists every method offered with its word, reason and sources. The labels never change a list's order, and a new analysis starts on the list's usual first method (a new two-way analysis starts on the recommended one; see **Two-way ANOVA, repeated measures and the mixed-effects model** above).

| Comparisons | Recommended | Also acceptable | Use with care |
|---|---|---|---|
| One-way or repeated-measures ANOVA, every pair | Tukey: gives 95% confidence intervals | Holm–Šídák (can find differences Tukey misses, no intervals), Holm–Bonferroni, Bonferroni, Šídák, false discovery rate | Fisher's LSD. Newman–Keuls: Not recommended. |
| Each vs. a control | Dunnett | Holm–Šídák, Holm–Bonferroni, Bonferroni, Šídák, false discovery rate | Fisher's LSD |
| Chosen pairs | Šídák | Bonferroni, Holm–Šídák, Holm–Bonferroni, false discovery rate | Fisher's LSD |
| Welch's ANOVA | Dunnett T3 (Games–Howell from 50 per group, every pair) | Tamhane T2, Games–Howell | Games–Howell below 15 per group |
| After Kruskal–Wallis or Friedman: every pair, or each vs. a control | Holm–Šídák, with Dunn's test or a test for each pair | Holm–Bonferroni, Bonferroni (Dunn's multiple comparisons test), Šídák, false discovery rate | No correction |
| After Kruskal–Wallis or Friedman: chosen pairs | Šídák | Bonferroni, Holm–Šídák, Holm–Bonferroni, false discovery rate | No correction |
| Permutation ANOVA | Holm–Šídák | Holm–Bonferroni, Bonferroni, Šídák, false discovery rate | No correction |
| Two-way ANOVA, two means in each set | Šídák | Tukey, Holm–Šídák, Holm–Bonferroni, Bonferroni, Dunnett, false discovery rate | Fisher's LSD |
| Two-way ANOVA, a set of three or more means | Tukey | Šídák, Holm–Šídák, Holm–Bonferroni, Bonferroni, Dunnett, false discovery rate | Fisher's LSD |
| Two-way ANOVA, **Both simple effects** or **Both main effects** | Šídák | Tukey, Holm–Šídák, Holm–Bonferroni, Bonferroni, false discovery rate | Fisher's LSD |
| Multiple t tests, one per row | Holm–Šídák | Holm–Bonferroni, Šídák, Bonferroni; false discovery rate for screening many rows | No correction |

Dunnett makes fewer comparisons than every pair, so it has more power when the paper asks only about a control. A false discovery rate method limits the share of false discoveries rather than the chance of any false positive: it suits screening many comparisons in exploratory work, not confirming a few. Fisher's LSD and no correction correct nothing: use them only with a very good reason, such as one comparison planned in advance, and say in the paper that the P values are not corrected. What each method assumes about comparisons that share a group is described under **What the comparison methods assume about related comparisons** below.

Reasonable analysts differ on some of these choices. MinaStat states both views and takes one:

| Question | The views | What MinaStat does |
|---|---|---|
| Correct for multiple comparisons at all? | Required in confirmatory studies whose tests feed one conclusion (Bender & Lange 2001). The AHA journals leave it to the authors, but every paper must say whether P values were adjusted. | Corrects by default; no correction reads Use with care and adds a sentence to the report. |
| Tukey or Holm–Šídák for every pair? | Tukey gives confidence intervals; Holm–Šídák can be more powerful (GraphPad). | Tukey is recommended and stays the default; Holm–Šídák is Also acceptable. |
| Ordinary or Welch's ANOVA? | Welch's by default (Delacre et al. 2019); equal SDs by default, as in Prism, because Welch's loses power with very small groups (de Winter 2013). | Assume equal SDs stays the default; Welch's ANOVA is recommended with unequal group sizes and a variance ratio above 1.5 (Blanca et al. 2018). |
| Small groups without outside evidence | Tests that do not assume normality (AHA journals); but these have little or no power in tiny samples (GraphPad), and a t test can be valid at 3 to 4 per group with large effects (Motulsky 2018). | Asks for the evidence, shows the smallest possible P of each route and recommends only a route that can reach P < 0.05. |
| Use a normality test to choose? | Don't automate the choice (GraphPad); the two-stage procedure kept acceptable overall error rates in one simulation (Rochon et al. 2012). | Reads the residual check only at 6 to 9 per group, to choose the words; it never changes the test you picked. |
| Unequal SDs, chosen pairs | GraphPad lists Games–Howell for prespecified pairs; Dunnett T3 below 50 per group, and Games–Howell can be liberal below about 15 (ImmunoHorizons 2025). | Dunnett T3 is recommended; Games–Howell is not offered for chosen pairs. |
| Dunn's test or a test for each pair after Kruskal–Wallis? | Dunn's test for unplanned comparisons of every pair; a Mann–Whitney test for each pair for planned comparisons (Midway et al. 2020). | Dunn's test stays the default; the panel shows when one of them cannot reach P < 0.05. |

**What goes into the report.**

- **The number of comparisons.** The comparisons table of a result lists every comparison its analysis made. Give the method and the number of comparisons in the figure legend, for example "one-way ANOVA followed by Tukey's multiple comparisons test (6 comparisons)", and say so when they were not adjusted. Circulation Research asks authors to state the method and how many hypotheses were adjusted for.
- **The basis sentence**, with fewer than 10 per group, says how normality was handled, for example "Normality was not assumed because n = 4 per group is too small to assess it.", "Normality was assumed on outside evidence (earlier, larger datasets); n = 4 per group is too small to assess it." or "Normality was assumed without outside evidence; n = 4 per group is too small to assess it." After the Log-normal answer it reads "Values were treated as log-normal on outside evidence (concentrations, expression); this analysis used the values as entered, not their logarithms."
- **The limitation sentence**, for a t test or ANOVA with 6 to 9 per group and no departure on the residual check, or with fewer than 6 per group and outside evidence: "With n = 7 per group, violations of the test’s assumptions may not have been detected because of low power."
- **The not-adjusted sentence**, when two or more comparisons were not corrected: "P values were not adjusted for multiple comparisons (6 comparisons)."
- **The same-animal sentence**, after the answer **Several values come from the same animal**, for a test that treats values as independent: "Several values came from the same animal and were analysed as independent values."

These sentences follow the sheet's **Report text** (a sheet without one gets one). Under it, the closed **Analysis choices** block records the data (the panel's first line), your answers, the test and the comparison method with their words and reasons, the other suitable tests, and the panel's findings, with sources. After an ANOVA, a rank test or the permutation ANOVA with comparisons (other than Fisher's LSD), it also says "Comparisons were run whatever the overall P value: none of these methods requires a significant overall test first." Apart from Fisher's protected LSD, the common follow-up tests do not need a significant ANOVA first (Motulsky 2018).

**The guide.** **Help → Which test should I use?** reads the table when a Column or Grouped table with data is open (its data, a result or a graph). Its first line names the table and its facts, beside **Answer for other data instead**. It then asks only what it cannot see in the table: whether the columns are **Different subjects** or **The same subjects measured again**, the outside evidence of normality, what one value is, and, with three or more columns, which comparisons the paper asks for. It ends with every test that has a word, grouped by word, each with **Open in Analyze**, which opens the dialog on that test with your answers and comparisons. The panel's findings, the Recommended test's assumptions and the sources follow. With a table, the guide never runs an analysis itself. Without a table, or after **Answer for other data instead**, it is the decision tree, whose normality questions ask for outside evidence of normality.

**What the advice never does.** It never switches the test or method you picked, never reads the P value or any result of the comparison being chosen, never blocks **Run analysis**, and never removes an option or reorders a list. It does not claim design facts it cannot see, such as matched rows or which animal a value came from: it asks, and the **Analysis choices** block says what was assumed.

**Sources for this section:**

- [American Heart Association journals. Statistical Reporting Recommendations (updated December 2023).](https://www.ahajournals.org/statistical-recommendations)
- [Circulation Research statistical editors. Revisiting some useful statistical guidelines in Circulation Research in response to a changing landscape. Circ Res.](https://doi.org/10.1161/CIRCRESAHA.120.317360)
- [GraphPad Prism 11 Statistics Guide. Nonparametric tests with small and large samples.](https://www.graphpad.com/guides/prism/latest/statistics/choosing_parametric_vs__nonpar.htm)
- [GraphPad Prism 11 Statistics Guide. The power of nonparametric tests (with 3 per group, Mann-Whitney cannot give P < 0.05).](https://www.graphpad.com/guides/prism/latest/statistics/stat_the_power_of_nonparametric_tes.htm)
- [GraphPad Prism 11 Statistics Guide. Advice: when to choose a nonparametric test.](https://www.graphpad.com/guides/prism/latest/statistics/when_to_choose_a_nonparametric.htm)
- [GraphPad Prism 11 Statistics Guide. Advice: don’t automate the decision to use a nonparametric test.](https://www.graphpad.com/guides/prism/latest/statistics/using_a_normality_test_to_choo.htm)
- [GraphPad Prism 11 Statistics Guide. Options tab: multiple comparisons, one-way ANOVA. Which test for every pair, each vs. a control, and chosen pairs.](https://www.graphpad.com/guides/prism/latest/statistics/stat_options_tab_1wayanova.htm)
- [GraphPad Prism 11 Statistics Guide. Options tab: multiple comparisons, two-way ANOVA.](https://www.graphpad.com/guides/prism/latest/statistics/stat_options_tab_two-way_anova.htm)
- [GraphPad Prism 11 Statistics Guide. How the Dunnett T3, Games-Howell and Tamhane T2 tests work (comparisons without assuming equal SDs).](https://www.graphpad.com/guides/prism/latest/statistics/stat_multiple-comparisons-without-a.htm)
- [GraphPad Knowledgebase #229. Comparing values normalized so that every control value is 100%.](https://www.graphpad.com/support/faq/how-can-i-compare-values-measured-before-and-after-an-experimental-treatment-when-values-are-normalized-such-that-all-initial-values-are-100/)
- [GraphPad FAQ (2004). With two-way ANOVA, why doesn’t Prism offer a nonparametric alternative? Analyze the logarithms of skewed values with two-way ANOVA.](https://www.graphpad.com/support/faq/with-two-way-anova-why-doesnt-prism-offer-a-nonparametric-alternative-test-for-normality-test-for-homogeneity-of-variances-test-for-outliers)
- [Sullivan, Weinberg & Keaney (2016). Common statistical pitfalls in basic science research. Journal of the American Heart Association 5, e004142.](https://doi.org/10.1161/JAHA.116.004142)
- [Midway, Robertson, Flinn & Kaller (2020). Comparing multiple comparisons: practical guidance for choosing the best multiple comparisons test. PeerJ 8, e10387.](https://doi.org/10.7717/peerj.10387)
- [Making multiple comparisons easy: a decision tree and visual statistics guide for data with more than two groups. ImmunoHorizons.](https://doi.org/10.1093/immhor/vlaf072)
- [Lee & Lee (2018). What is the proper way to apply the multiple comparison test? Korean Journal of Anesthesiology 71, 353–360.](https://doi.org/10.4097/kja.d.18.00242)
- [Bender & Lange (2001). Adjusting for multiple testing — when and how? Journal of Clinical Epidemiology 54, 343–349 (abstract).](https://doi.org/10.1016/s0895-4356(00)00314-0)
- [Blanca, Alarcón, Arnau, Bono & Bendayan (2018). Effect of variance ratio on ANOVA robustness: might 1.5 be the limit? Behavior Research Methods 50, 937–962 (abstract).](https://doi.org/10.3758/s13428-017-0918-2)
- [Delacre, Leys, Mora & Lakens (2019). Taking parametric assumptions seriously: arguments for the use of Welch’s F-test instead of the classical F-test in one-way ANOVA. International Review of Social Psychology 32, 13.](https://doi.org/10.5334/irsp.198)
- [de Winter (2013). Using the Student’s t-test with extremely small sample sizes. Practical Assessment, Research & Evaluation 18(10).](https://doi.org/10.7275/e4r6-dj05)
- [Motulsky (2018). Commentary on the BJP’s new statistical reporting guidelines. British Journal of Pharmacology.](https://doi.org/10.1111/bph.14441)
- [Rochon, Gondan & Kieser (2012). To test or not to test: preliminary assessment of normality when comparing two independent samples. BMC Medical Research Methodology 12, 81.](https://doi.org/10.1186/1471-2288-12-81)
- [Toothaker & Chang (1980). Journal of Educational Statistics 5, 169–176. Simulation of the Scheirer-Ray-Hare tests in a 3 × 2 design: their distribution and power depend on the other effects, and their use is discouraged.](https://doi.org/10.3102/10769986005002169)
- [Lüpsen. Comparison of nonparametric analysis of variance methods: a vote for van der Waerden (preprint). The Puri & Sen (Scheirer-Ray-Hare) tests lack power when other effects are present.](https://uni-koeln.de/~a0032/statistik/texte/vdWaerden.pdf)
- [Lüpsen (2018). Comparison of nonparametric analysis of variance methods: a vote for van der Waerden. Communications in Statistics – Simulation and Computation 47(9) (abstract).](https://doi.org/10.1080/03610918.2017.1353613)
- [Mangiafico. R Handbook: Scheirer-Ray-Hare test. In the author’s experience it is less likely to find an interaction than ANOVA or the aligned rank transform.](https://rcompanion.org/handbook/F_14.html)
- [Wobbrock, Findlater, Gergle & Higgins (2011). The aligned rank transform for nonparametric factorial analyses using only ANOVA procedures. CHI ’11, 143–146.](https://doi.org/10.1145/1978942.1978963)

### What the comparison methods assume about related comparisons

Every comparison method assumes independent values: one value per animal or sample. Several values from the same animal are not independent: analyze them with repeated measures or the mixed-effects model, or reduce them to one value per animal first.

Comparisons that share a group are related: A vs B and A vs C both use A's mean. The methods differ in what they assume about that. The line under **Method** (or **Correction**) says it for the method chosen, and **Which method?** says it for every method offered, with sources.

| Methods | What they assume about related comparisons |
|---|---|
| Tukey, Dunnett, Games–Howell, Newman–Keuls | Nothing: they allow for it. Tukey, Games–Howell and Newman–Keuls refer each comparison to the studentized range of the means, and Dunnett allows for the link through the shared control. This is where Tukey's and Dunnett's power over Šídák and Bonferroni comes from. Newman–Keuls still does not hold the chance of any false positive at 5% with four or more groups. |
| Šídák, Holm–Šídák, Tamhane T2, Dunnett T3 | They treat the comparisons as independent: close to exact when the comparisons share no means (one comparison per row), and conservative when they share a group. Šídák's formula (Šídák, Holm–Šídák, Tamhane T2) needs the tests not to be negatively dependent. |
| Bonferroni, Holm–Bonferroni (and Dunn's multiple comparisons test, which is Bonferroni) | Nothing. Conservative when the comparisons are positively correlated. |
| Benjamini–Hochberg, two-stage Benjamini–Krieger–Yekutieli | That the tests are independent or positively dependent; comparing each group with one control qualifies. |
| Benjamini–Yekutieli | Nothing, at the cost of much less power. |
| Fisher's LSD, no correction | Nothing: the comparisons are not corrected. |

After a rank test, and for permutation comparisons, Holm–Šídák is recommended; Holm–Bonferroni is the choice that assumes nothing about how the comparisons relate, for almost the same power.

**Repeated measures:** with sphericity assumed, the comparisons share the residual mean square (one-way) or the fitted model's pooled error terms (two-way). Without that assumption (the Geisser-Greenhouse correction), each comparison uses only the data of the two means it compares: the differences between its own two columns after a one-way repeated-measures ANOVA, and after a two-way ANOVA a paired t test for the same subjects or Welch's t test for different subjects. The mixed-effects model assumes sphericity.

### Removing an outlier

On the Grubbs' outlier test sheet, each group with a significant outlier (p < 0.05) has a **Remove outlier** button (in iterative mode, **Remove N outliers**). When two or more groups have one, **Remove all detected outliers** removes them all at once. Groups without a significant outlier get no button.

- Your table is never changed. MinaStat makes a new table named “… (outlier removed)” with the tested value's cell left blank, so the other rows and their sample IDs stay where they were.
- Every analysis of the original except the outlier test is run again on the new table, and each graph is recreated with its styling. The new table is filed under the same figure as the original.
- The new table is a snapshot: later edits to the original do not reach it.
- In the sidebar the new table's row says **outlier removed** under its name.
- Report the removal in the figure legend or the Methods: the removed value, its group, the test and α, for example “One outlier (30, B) was removed by Grubbs' test (α = 0.05).”
- A yellow ⚠ at the right end of the top bar of the new table's data, results and graphs names the removed value, the test and α, and where the original data is. Click it to open the original table.

### Important choices and cautions

- **Independent or paired:** paired analyses require genuinely matched observations in the same rows. Do not select a paired test simply because sample sizes match.
- **Welch or Student:** Welch's unpaired t test is the recommended default and does not assume equal population variances. Student's pooled test assumes equal variances. Brown–Forsythe is a variance diagnostic, not a test of means; a nonsignificant diagnostic does not prove equality or automatically select a test. See [Welch guidance](../../README.md#welchs-or-students-unpaired-t-test).
- **Direction:** supported t tests, Wilcoxon, Mann–Whitney, correlation and regression slopes offer two-tailed or directional one-tailed alternatives. Specify a one-tailed direction before examining the data. The chosen direction and original group order matter; confidence intervals and regression bands remain two-sided 95% intervals.
- **Multiple comparisons:** choose the family of comparisons and correction to match the question; review the printed method and comparisons rather than interpreting every unadjusted p-value as a separate conclusion.
- **Diagnostics:** inspect the plot and design as well as diagnostic p-values. A normality or variance test does not establish that assumptions are true, especially with small samples. Investigate outliers rather than removing them automatically.
- **Matched or repeated designs:** use a repeated-measures analysis only when the same subject, or a genuinely matched set, supplies the values being linked, and check the subject preview for Grouped tables.
- Three-way ANOVA, nested designs and Cox regression are not included. Choose other software when the design requires them.

### Combining tables on one graph

Data entered in separate tables can be shown together. **Combine data…** on the top bar makes a new table and graph from two or more Column tables, or from two or more Grouped tables. Your tables are never changed.

- **Choose the tables.** In the sidebar, ⌘-click (Ctrl-click on Windows) or Shift-click tables to pick several (a line above the list says so), then press **Combine data…**; or right-click a table and choose **Combine with…**. You can also tick or untick tables in the dialog. Column tables combine with Column tables, and Grouped tables with Grouped tables: once a table is ticked, tables of the other kind are greyed out until you untick it. XY and Survival tables cannot be combined.
- **Choose the arrangement.** **Side by side** gives every group its own place on one axis and makes a Column table. **Grouped by table** is offered when every table has the same group names in the same order: it makes a Grouped table that compares the same groups across the tables, ready for two-way ANOVA, with either the groups or the tables on the x axis.
- **Groups with the same name** stay separate and are named by their table, for example “Sham (male)”. **Pool into one group** puts them in one column instead. Pooling treats samples from separate tables as one group, so use it only when they were run under the same conditions.
- **Names and order.** Rename groups or tables and move groups with ▲ and ▼ before anything is made. The preview is the graph the new table will get.
- **Create table** makes the table and its graph and opens the graph. Each group keeps the colour it has on its own graph, and the y-axis title, error bars, points and chart type are kept where the graphs of the tables agree. When their y-axis titles differ, the dialog says so and the new axis is titled “Value” until you rename it.
- The new table starts with no analysis and no comparison brackets: results of the original tables are not carried over. Rows are not matched between the tables combined, so paired and repeated-measures tests are valid only between groups that came from the same table. Sample IDs are not carried over for the same reason.
- In the sidebar the new table's row says **combined** under its name, and it is filed under the same figure as the tables it came from. **⚠ Combined from N tables** at the right end of the top bar of its data, results and graphs names those tables; click it to open one.

**Grouped tables.** Two experiments laid out the same way, for example Pre and Post × WT and KO #1, and Pre and Post × WT and KO #2, can be put in one Grouped table, ready for two-way ANOVA. The dialog offers two arrangements and suggests the one that fits:

- **Groups side by side**: rows with the same title line up (Pre with Pre, Post with Post) and every table's groups are added, giving WT, KO #1 and KO #2. It needs a row title that every table has.
- **Rows one after another**: groups with the same name line up and every table's rows are added. It needs a group name that every table has.
- A row (or group) that only some tables have is kept; the other tables' cells are blank there, and the dialog names it.
- A group two tables share starts separate, named by table (“WT (Exp 1)” and “WT (Exp 2)”). **Pool into one group** puts them together: the pooled WT holds the replicate columns of the first table, then those of the second. Each replicate column stays whole, so each animal keeps its own Pre and Post values; nothing is moved up to fill a blank.
- **Repeated measures after pooling.** In a table made with Groups side by side, a two-way ANOVA or mixed model with repeated measures across the rows (each replicate column one subject measured at Pre and Post) stays valid, pooled or not. Repeated measures across the groups would match replicate column 1 of WT with replicate column 1 of KO #2, which belong to different experiments: replicate columns of different groups are matched only within the table they came from, and Analyze says so. For Rows one after another, the same holds with rows and groups exchanged.
- Sample IDs do not apply to Grouped tables, so there are none to carry over.

The new table is a copy. When a value or a group in one of its source tables changes later, the sidebar says **sources changed** and a message above the table's sheet lists each change with its table, group and row.

- **Update from sources** brings in the current values. The arrangement, the names and the graph's styling are kept, and analyses of the table are run again. If you had changed values in the combined table yourself, MinaStat first lists the edits that updating would replace and offers **Update a copy instead**, which keeps your table and makes a new one. A group you renamed keeps its name.
- **Keep as is** leaves the table on the earlier values and hides the message until a source table changes again. The ⚠ still says that the sources changed.
- A source table that was deleted is not a change: the values saved with the combined table stand in for it.

## Make and customize a graph

From a data table select **Graph** to create or open its linked graph; use the navigator to return to it later. A graph can also be linked to analysis results. The navigator's **All** action creates or refreshes one graph for each table. Use a graph's **More → Duplicate** for a separate version, or **More → Delete** to remove it.

**Statistics on a graph you have already styled.** A graph you have styled can take the statistics of any analysis of its table, so it does not have to be styled again for each one. There are two ways:

- **Analyze from the graph.** Open the graph and choose **Analyze** there. The dialog says that the statistics will be shown on that graph; no new graph is made, the graph stays open, and the full result is listed under **Results** in the sidebar. An analysis you have already run is offered as **Show on this graph** instead of being run again. An analysis that draws no graph opens its result as usual. **Analyze** on a table still gives the analysis a graph of its own, in the standard look.
- **Right-click the graph** (the graph itself, or its row in the sidebar), point at **Statistics** and choose. The list holds **None** and every analysis of the graph's table that draws a graph, in the order you ran them, with a tick on each one shown now. Analyses that draw no graph (normality, outlier and variance tests) are not listed, and one that cannot be computed now is greyed out with the reason.

The graph stays the same graph: its chart type (where the analysis can be drawn that way), title, axis titles, colours, sizes and error bars are kept, and only the brackets, P values or fitted line change. **None** shows the table's plain graph. The choice is saved with the project and follows data edits like any linked graph.

**Several tests on one graph.** Tests of two columns (unpaired t, Mann-Whitney, paired t and Wilcoxon matched-pairs, each run on its own pair of columns) can share a graph, one bracket each. Run them one after another from the graph's **Analyze**, or tick them under **Statistics**: the submenu stays open while you tick and untick them. A graph shows one test for each pair of columns, so a second test of the same two columns takes the first one's place. Any other analysis (ANOVA, Kruskal-Wallis and so on) stands alone and takes the place of what the graph shows; choosing a ticked analysis again takes it off. These are separate tests: each P value is the one its own result reports. To adjust a set of comparisons for multiple comparisons, use one-way ANOVA or Kruskal-Wallis with **Choose specific comparisons** instead. Deleting one of the results takes its bracket off the graph and leaves the others. If a test on the graph can no longer be computed (a column it compares was deleted), the graph says which one instead of drawing; right-click the graph's row in the sidebar and untick that test under **Statistics**.

**An analysis stays with its columns.** A test of two columns, a control group and the comparisons you chose belong to the columns they were run on, not to their places in the table. Deleting, adding, emptying or filling another column, or moving any column to another place, does not change what is compared; only a test for linear trend, which is about the order of the columns, follows the new order. A renamed column is still the same column: the result's tables and the graph's bracket show its new name, and the result keeps the title it has in the sidebar. If a column of the analysis is deleted or has no data left, the analysis says that it can no longer be computed, and returns if the column gets data again. Of several chosen comparisons, one with such a column is left out and the others are adjusted as the set that remains; with none left, the analysis says so. Transposing the table replaces its columns, so analyses of them become unavailable until the table is transposed back.

**The order of groups is the table's order.** Dragging groups (or the rows or series of a grouped graph) into another order on a graph moves them in the table too, and every graph of that table follows, each group keeping its brackets; so does moving a group in the table itself. Each group keeps its colour too on every graph that has been opened in Analysis; a graph never opened there has no colours of its own yet and colours its groups by their place. A note under **Category order** says so. A graph of an XY or Survival table keeps an order given on it alone, through data edits and changes of statistics, as does a graph saved by an earlier version in an order of its own, until a group of its table is moved: a renamed column keeps its place there, a deleted one is left out, and a column added to the table goes after the others.

Depending on data and chart family, graph types include bar, column scatter, box-and-whisker, paired before–after, grouped bar, line, XY scatter/regression and Kaplan–Meier. Use the ribbon above the graph to choose chart type and available options: individual points, chart options, axes, text and title size, colors and style, markers, comparisons, order, and compact column spacing. The **Slant x-axis labels** button beside compact spacing draws the names under the x axis at 45° (click again to level them); long names then no longer widen their columns, so the graph gets narrower, and every figure that places the graph follows unless a figure sets its own (it is greyed out for graphs whose x axis shows numbers). The **Show legend** button next to it hides the key that names each data set on grouped bar, grouped line and survival graphs (click again to bring it back); the plot takes the key's room, and every figure that places the graph follows unless a figure sets its own (it is greyed out for graphs without a key). The **Points beside error bars** button after it moves the data points that sit on an error bar just to its side (click again to put them back on the centre line); see **Where data points sit** below. Error bars can show the mean with its SD, SEM or 95% CI, the geometric mean, or the median with its interquartile range, range or 95% CI; see **What the error bars show** below. Hover a bar for summary statistics; double-click an individual point to change that replicate's symbol when that control is available.

**A second row of x-axis labels.** On bar, column scatter and box graphs, and on the grouped bar and line graphs of a Grouped table, **X-axis group labels** in **Axis labels and scale** on the ribbon adds a row of labels under the group names, for example a genotype under its treatments. There is one box per group: type the same label in neighbouring boxes and they join under one line, and leave a box empty for a group with no label. **Fill from first word** fills each box with the first word of its group's name ("WT Vehicle" gives "WT"), and **Clear** empties them all. **Line under each label** draws a line (the default), a bracket whose ends turn up, or no line. **Shorten names under a label** leaves the label's word off the names above it ("Vehicle" instead of "WT Vehicle"), on this graph only; the table keeps the full names. Click a label on the graph to jump to its box. The labels move with their groups when you reorder them. On a Grouped table's graph the boxes are the rows'; after **Swap factors** they are the column groups', which keep labels of their own, so swapping back brings the rows' labels back. The labels are saved with the graph (project version 30; an older MinaStat opens such a project only as an unsaved copy).

**What the error bars show.** **Error bars**, in **Error bars and chart options** on the ribbon, sets what the bars, lines and points of a bar, column scatter, grouped bar or grouped line graph mark, and what the error bar drawn through them spans:

| Choice | Bar, line or point at | Error bar spans |
|---|---|---|
| Mean ± SEM, Mean ± SD | the mean | one SEM or one SD either side |
| Mean ± 95% CI | the mean | the 95% confidence interval of the mean |
| Mean only | the mean | no error bar |
| Geometric mean only (bar and column scatter graphs) | the geometric mean | no error bar |
| Median with interquartile range | the median | the 25th to the 75th percentile |
| Median with range | the median | the smallest to the largest value |
| Median with 95% CI | the median | the 95% confidence interval of the median |
| Median only | the median | no error bar |

A key at the bottom right of the graph names the choice ("median with IQR"). The choice stays when you change the chart type.

**How the median and its bars are computed.** They follow the methods described in GraphPad's Statistics Guide for Prism:

- The **median** is the middle value, or the average of the two middle values.
- The **25th and 75th percentiles** (the ends of the interquartile range) use Prism's rule, definition 6 of Hyndman and Fan (1996): the value at rank p(n + 1), interpolated between the values ranked either side of it. For 68 values the 25th percentile lies a quarter of the way from the 17th to the 18th smallest; for 9 values it lies halfway between the 2nd and the 3rd. When the rank falls below 1 or above n, the smallest or largest value is used, so with three values the interquartile range runs from the smallest to the largest.
- The **95% CI of the median** is the binomial interval Prism uses (Zar, *Biostatistical Analysis*). Each value lies above or below the population median like the toss of a fair coin. The interval runs from the (c + 1)th to the (n − c)th smallest value, where c is the largest number for which c heads or fewer in n tosses has a chance of at most 2.5%. Its ends are data values, it need not be symmetric about the median, and its actual confidence is at least 95% (96.9% with 6 values, 96.1% with 9). With five values or fewer no interval reaches 95%, so those groups get no error bar, and a note under the graph says how many ("Median 95% CI needs 6 or more values — not drawn for 2 groups").

MinaStat checks these numbers against R (`quantile` type 6, and the binomial interval of DescTools' `MedianCI`, computed with `qbinom`) and SciPy (`quantile_test`). Prism itself was not run, so MinaStat does not promise output identical to Prism's. On a log axis, an error bar that reaches zero or below runs off the bottom of the plot.

**Box-and-whisker plots.** The box runs from the 25th to the 75th percentile, with a line at the median. The whiskers reach the most extreme values within 1.5 × IQR of the box (Tukey's rule); a value beyond that is drawn on its own as an open circle, and a whisker with no value between the box and that limit ends at the box. The box's percentiles interpolate between ordered values at rank 1 + (n − 1)p, definition 7 of Hyndman and Fan (1996). This is the default of R's `quantile`, NumPy and Excel's QUARTILE.INC, and the rule ggplot2 and Matplotlib draw their box plots with; MinaStat's box plots are checked against both. Prism computes percentiles with definition 6 (as SPSS and Minitab do), and so does **Median with interquartile range**. The two are among the nine standard definitions Hyndman and Fan compare, and they agree more closely as groups grow; for small groups they differ. For the values 1, 2, 3, 4 and 5 a MinaStat box runs from 2 to 4, while Prism's quartiles, and the ends of a **Median with interquartile range** bar, are 1.5 and 4.5. If a figure shows both, or will be compared with Prism, say in the legend which one each panel uses.

**Which factor runs along the x axis.** A grouped graph draws the table's rows along the x axis and its column groups as the series, each in its own colour in the legend. **Swap factors** on the ribbon, after **Points beside error bars**, puts the column groups along the x axis and the rows in the legend instead; click it again to swap back. With time points in the rows and genotypes in the column groups, the bars are then grouped by genotype and coloured by time point. Only the graph changes: the table and its analysis stay as they are, and each comparison bracket still joins its own two bars in their new places (to compare the rows within each column group instead, choose that under **Compare** in the analysis). Colours and point symbols go with the places in the legend, and while the factors are swapped **Category order** lists the column groups first. Every figure that places the graph follows. The button is greyed out for other graphs.

**Font.** Graphs are drawn in Arial, the typeface journals such as Circulation Research prefer. **Text → Font** offers Times New Roman, Georgia, Verdana and Courier New instead; each is installed with both macOS and Windows. The font is used on screen and in the graph's SVG and PNG downloads.

**Points over bars and bar transparency.** On a bar or grouped bar graph, use **Show individual points** on the ribbon. Points take the colour of their bar; **Custom point color** in **Palette and style** draws every point in one colour instead. **Bar transparency** in the same menu runs from 0% (a solid bar) to 100% (outline only). Until it is set, bars are drawn lighter when points are shown over them.

**Point symbols and the series key.** **Point symbols** sets one symbol per group, or one per series on line graphs and on grouped bar graphs that show points. The key beside those graphs then shows each series with its symbol in place of a colour square. On line graphs the symbols in the key follow **Point size** and **Point border**, up to a limit that keeps the entries of the key apart. Points on grouped bar graphs have no size setting, so the symbols in their key keep one size.

Comparison brackets can display stars, exact p-values or thresholds, with configurable styling. Their meaning depends on the linked analysis and comparison method. Source edits that invalidate a linked analysis suppress its significance display and can make the graph unavailable for export or addition to a figure until corrected.

On bar, dot and box charts, a bracket sits above every data point and outlier in the columns it spans, and never lower than its usual place above the error bars. A high point in a column the bracket does not span does not move it. Saved graphs are drawn the same way, and you can still move any bracket up or down yourself. If you lower a bracket into the points, a point that would sit under its label is moved sideways within its column; where there is no room it is drawn faint so the label can be read. Its value is unchanged.

**Where data points sit.** Data points sit on the centre line of their column, one above another. A point moves sideways only when it would cover a point of nearly the same value; such values line up side by side, centred on the column. By default points sit on the column's error bar, which is drawn over them. To keep the error bar uncovered, click **Points beside error bars** on the ribbon, after **Show legend**: each point on the bar then sits just to its left or right, and a second click puts it back. The button is for bar graphs that show individual points, column scatter graphs and grouped bar graphs that show points; it is greyed out for other graphs. Every figure that places the graph follows unless a figure sets its own. A point's height, which shows its value, never changes.

To move a bracket yourself, click its line or its label on the graph. The ribbon then shows its name with ▲ and ▼, just left of **Fit**; the ↑ and ↓ keys move it 1 pt, and Shift+↑ or Shift+↓ 5 pt. **All** picks every bracket, so ▲, ▼ and the keys move them together; **Reset** puts the picked bracket back in its usual place. Esc, or a click elsewhere on the graph, unpicks it.

The same moves are in **Comparison brackets** on the ribbon. **Move all brackets (pt)** moves every bracket together: type a number of points, or use ▲ and ▼ to move 1 pt at a time (negative numbers move down). The ▲ and ▼ beside each comparison in **Comparisons shown** move that one bracket; its number is how far it sits from its usual place. A bracket never goes below the bars, error bars or whiskers it spans, and brackets stacked above it move up with it. Raised brackets get more room at the top of the graph, so the plot area shrinks a little. **Reset positions** puts every bracket back. A comparison keeps its position when the data change and the analysis recomputes.

When several brackets stack on a bar, dot or box chart, the graph makes room above the plot so the top one stays below the title and inside the figure; the plot gets a little shorter.

**Line and point sizes** on the ribbon sets the thickness and size of the graph's marks in points at 100 % size. Only the sizes that the chart type draws are shown:

| Field | Changes |
|---|---|
| Bar and box border | The outline of bars and boxes. |
| Point size | The size of data points. |
| Point border | The outline of data points. |
| Error bars | Error bars. |
| Lines and curves | Connecting lines, fitted lines and survival curves. |
| Axes | Axis lines; tick marks match the axis. |

An empty field uses the standard look, and **Reset sizes** clears them all. Double-click a line, bar, error bar or axis to open the popup at the matching field; double-clicking a data point still opens its symbol menu. These sizes belong to the graph, so they also apply when the graph is exported on its own.

**Fit** changes the on-screen preview, not exported artwork or print size. Use **Export → SVG** or **PNG** (beside **Analyze**) to download a graph.
