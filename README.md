# MinaStat — Scientific Statistics & Figures

A **desktop application** for analyzing scientific data and graphing the results.
Runs locally — no accounts, no data leaves your machine.

MinaStat was called **StatLab** up to version 1.3.0. Projects made with StatLab open as
they are, and project files keep the `.statlab` extension.

![MinaStat](https://img.shields.io/badge/status-ready-0d9488) ![Electron](https://img.shields.io/badge/desktop-Electron-2563eb) [![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25427139.svg)](https://doi.org/10.5281/zenodo.25427139)

## Download & install

**Windows:** download the installer from the
[**latest release**](https://github.com/danielmn7/MinaStat/releases/latest) —
grab `MinaStat-Setup-1.5.1.exe`, double-click it, and follow the prompts (it adds
Start Menu + desktop shortcuts and lets you pick the install folder). No Node,
npm, or accounts required.

> Windows may show a SmartScreen "unrecognized app" warning because the installer
> isn't code-signed — choose **More info → Run anyway**.

macOS and Linux users can build from source with the steps below.

### Run the latest version from source

The installer `.exe` is only rebuilt for tagged releases, so it can lag behind
`main`. To always run the current code straight from GitHub:

**Requirements:** [Git](https://git-scm.com/downloads) and
[Node.js](https://nodejs.org/) (includes npm).

```bash
git clone https://github.com/danielmn7/MinaStat.git
cd MinaStat
npm install        # first time only, installs Electron
npm start          # launches the MinaStat desktop app
```

Already have a clone? Pull the latest changes and reinstall dependencies before
starting:

```bash
cd MinaStat
git pull
npm install
npm start
```

No install/build step required to try it in a browser instead — see
**"Prefer the browser?"** below.

## How to cite

If MinaStat's statistics or graphs appear in published work, cite the version you used.
Every release is archived on Zenodo with a DOI of its own, shown on its
[Zenodo record](https://doi.org/10.5281/zenodo.25427139). The DOI
[10.5281/zenodo.25427139](https://doi.org/10.5281/zenodo.25427139) stands for all versions
and always leads to the latest one; cite the DOI of the version you used.

> Minassian, D. (2026). *MinaStat: scientific statistics and graphs* (Version 1.5.1)
> [Computer software]. Zenodo. https://doi.org/10.5281/zenodo.25615312

GitHub's **Cite this repository** button gives the same reference in APA and BibTeX form
(it reads [`CITATION.cff`](CITATION.cff)). The version is shown in the installer's name and
in `package.json`. In the Methods, name each test as its result sheet names it (the
**Report text** of a result is written for that), and say how multiple comparisons were
adjusted.

## Quick start (desktop app)

```bash
cd MinaStat
npm install        # first time only
npm start          # launches the MinaStat desktop app
```

Build a standalone installer/executable:

```bash
npm run dist:win   # Windows (.exe installer via electron-builder)
npm run dist       # current platform (mac .dmg / linux AppImage)
```

This writes to `dist/`:
- **`dist/MinaStat-Setup-1.5.1.exe`** — the installer (double-click to install; adds
  Start Menu + desktop shortcuts, lets you pick the install folder).
- **`dist/win-unpacked/MinaStat.exe`** — a portable build that runs without installing.

The desktop app has a native **File** menu (New Table, Open/Save Project,
Import Data, Export Figure) with real file dialogs, plus Edit/View/Analyze menus.

**Prefer the browser?** The same app also runs as a web page — serve the folder
(`python -m http.server 8000`) and open it, or just double-click `index.html`.

Then open **Data → Load example**, **Import data**, or **New table** and start typing.

For step-by-step instructions, see the [MinaStat help guide](docs/help/README.md),
covering projects and data, and analyses and graphs.

### Compact workspace controls

The header keeps **File**, **Data**, **Help**, **Save**, and **Labels** in the same
positions. **File** contains Open project, Save As and Open Prism; the Save icon saves
the current project. **Data** contains New table, Import data and Load example.
**Help → MinaStat help** opens the user guide; **Help → Which test should I use?** opens
the analysis guide. Desktop native menus and shortcuts still work.

Icons show help on hover and keyboard focus. Turn on **Labels** to show their
captions for this session. Secondary settings open in bounded popovers; use
**Escape** or click outside to dismiss them. The navigator's collapse button
leaves a narrow rail; this is separate from the table/group disclosures saved in
the project.

In a graph, the ribbon above the preview holds chart type, individual
points, **Chart options**, **Axes**, **Text** (font, sizes, bold), title size, **Color palette and
style**, **Markers**, **Comparisons**, **Order**, compact column spacing and
**Fit**. Available controls follow the chart family. Fit adjusts only the screen
preview, not print size or exported artwork. **Analyze** remains a text action,
with **Export → SVG / PNG** beside it in the same colour; source data has a
named icon. **More → Duplicate / Delete** holds the remaining graph actions.
Unavailable graphs retain their source-correction warning and cannot be exported.

![MinaStat with a grouped bar graph open: the data tables and their graphs in the sidebar, the graph ribbon above the preview](docs/screenshots/analysis.png)

The left sidebar groups each table's **Results** and **Graphs** underneath that
data table. Click a table's arrow to expand/collapse everything beneath it, or
collapse just its Results or Graphs group. Counts show how many items are inside.
Clicking a table's name opens its data without changing its expanded state.
New analyses and graphs automatically reveal their sidebar entry. Expanded and
collapsed states are autosaved and included in project files; older projects are
grouped automatically. Items whose source table is missing remain accessible under
**Unlinked items**.

The sidebar can also sort the tables into **figure folders**, one for each figure of
the paper (main, then supplemental), followed by **Not in a figure**. A folder is a
name to file tables under, so a project is organised the way its paper is; it holds
no layout and changes no graph. **＋ New figure** at the top of the sidebar adds a
folder (named Figure 1, Figure 2, … in order until you rename it). File a table by
dragging it onto the folder or with right-click ▸ **File under figure…**. **Filter**
narrows the list by name or figure (**fig 2**); **By table** returns to the single
list, where each table's figure is shown beside its name. Right-click a folder to
rename or delete it; deleting a folder deletes no table, result or graph. Folders,
filings and the grouping choice are saved with the project.

Right-click a table, result, or graph in the left sidebar and choose **Rename…**
to give it a descriptive name. Press **Enter** or click **Rename** to apply it;
**Escape** or **Cancel** leaves the original name unchanged. Names are autosaved
and included when you save and reopen a project file. Renaming a sidebar item
does not change its data or a graph's figure title.

### Working with the data grid
The grid behaves like a spreadsheet:
- **Click + drag** to select a range of cells; **Shift+click** or **Shift+arrows** to extend.
- **Ctrl+C / Ctrl+V** to copy/paste ranges — paste straight from **Excel/Sheets/CSV**.
- **Ctrl+Shift+V** pastes **transposed** (rows↔columns), or use the **⇄ Transpose**
  button to flip data that's already in the grid.
- **Type** to start editing a cell; **Enter/Tab/arrows** to move; **Delete** clears the selection.
- **Drag a heading by its ⠿ handle** to move a group (a Grouped table's column groups and rows too),
  or right-click its name for **Move left / Move right** (**Move up / Move down** for rows). The
  table's graphs follow the new order; analyses go on comparing the same groups. Dragging groups into
  another order on a graph moves them in the table too.
- **⤓ CSV** saves a data table, or every table of a result, as a .csv file for Excel or R
  (UTF-8, exact P values where the sheet prints `< 0.0001` or `> 0.9999`).

### Greek letters & scientific symbols
Every text field — table and column names, group names, row titles, Sample IDs,
graph titles and axis labels, notes, dialogs — accepts special symbols
(α β γ Δ μ σ, ± × ≤ ≥ ≈ ∞, ² ⁻¹ ₀, µ ° ℃ Å, → ⇌, ♀ ♂ …):
- Click the small **Ω** button that appears on the field you're typing in to open
  the symbol palette (Greek · Math · Super/sub · Units & arrows, plus your
  recently used symbols). Click a symbol to insert it at the cursor.
- **Ctrl+G** (⌘G on macOS, also **Edit ▸ Insert Symbol**) opens the palette from
  the keyboard — **arrows** + **Enter** insert, **Tab** switches group, **Esc**
  closes. On a selected grid cell it starts editing that cell first.
- **LaTeX-style shortcuts**: type `\alpha` then **Space** → α (`\Delta` → Δ,
  `\mu` → μ, `\micro` → µ for units, `\pm` → ±, `\deg` → °, `\le` → ≤,
  `\^2` → ², `\^-1` → ⁻¹, `\_0` → ₀). Hover a symbol in the palette to see its
  shortcut. **Enter**/**Tab** also complete a shortcut; **Ctrl+Z** undoes it.

## What it does

### Statistical tests
- **t tests** — one-sample, unpaired (Student's, equal variance), unpaired with
  **Welch's correction** (unequal variance), and paired. On a Column table with three
  or more columns, the t tests, Mann-Whitney and Wilcoxon matched-pairs compare two
  columns you choose (e.g. CD4 vs CD8); the graph keeps every column, with one bracket
  for that pair.
- **ANOVA** — one-way, with **Welch's** and **Brown–Forsythe ANOVA** for unequal
  variances and **Brown–Forsythe** and **Bartlett** equal-variance tests reported
  alongside. **Standard deviations → Don’t assume equal SDs (Welch’s ANOVA)** runs
  Welch's ANOVA as the test, with comparisons that use only the two groups compared:
  Dunnett T3, Games-Howell (every pair) and Tamhane T2.
- **Repeated-measures one-way ANOVA** — one subject per row, with the
  **Geisser-Greenhouse** correction (or sphericity assumed) and a test of whether the
  matching was effective; **Friedman test** as its rank-based counterpart. When a row
  has a missing value, a **mixed-effects model** is fitted instead and uses every
  value (or choose ANOVA always, which leaves incomplete rows out, or the model always).
- **Multiple comparisons** — choose what to compare (**every pair**, **each vs. a
  control**, **selected pairs**, a **test for linear trend**, or none) and how:
  **Tukey**, **Dunnett** (exact for unequal group sizes), **Holm-Šídák**,
  **Bonferroni**, **Šídák**, **Newman-Keuls**, **Fisher's LSD**, false discovery rate
  (**Benjamini-Hochberg**, **two-stage Benjamini-Krieger-Yekutieli**,
  **Benjamini-Yekutieli**), and, under Welch's ANOVA, **Games-Howell**,
  **Tamhane T2** and **Dunnett T3**. Simultaneous 95% confidence intervals are shown
  where the method defines them. The method published guidance recommends for the
  comparisons chosen is marked "(recommended)", with a line on why and a
  **Which method?** table of every method offered, with sources.
- **Two-way ANOVA** (Grouped tables) — two factors and their **interaction** (or
  **main effects only**), with **Type III sums of squares** (correct for unbalanced
  designs), partial η² effect sizes, cell means, and multiple comparisons within rows
  or columns, of row or column means, or between cells: Šídák, Tukey, Holm-Šídák,
  Bonferroni, **Dunnett** vs a control, Fisher's LSD or false discovery rate.
  Šídák, Tukey, Bonferroni and Dunnett show simultaneous 95% confidence intervals
  (Fisher's LSD an uncorrected one), also after repeated measures and the mixed-effects
  model; Holm-Šídák and the false discovery rate methods define none, and the result
  says so.
  Comparisons within rows or columns use **one family per row** (or column group) by
  default, or one family for the whole table. A model without an interaction compares
  main effects only, from **estimated marginal means**.
- **Multiple t tests (one per row)** — on a Grouped table, one two-group test for each
  row from that row's values only: Welch's or Student's t test, paired t test,
  Mann-Whitney, Wilcoxon matched-pairs, or a Welch or paired permutation test. Choose which rows are tested and which two
  column groups each row compares; the rows tested form one family for Holm-Šídák,
  Šídák, Bonferroni, no correction or false discovery rate. **Compare** can instead test
  two rows within each column group (e.g. WT male vs WT female), or both directions as
  one family, shown as one table per direction (project version 27).
- **Repeated-measures two-way ANOVA and mixed-effects model** — in the Two-way ANOVA
  options, say whether the same subject was measured in every row, in every column
  group, or both; a preview colours your table by subject before you run. Complete
  data run as repeated-measures ANOVA with the **Geisser-Greenhouse** correction (or
  sphericity assumed); with missing values a mixed-effects model (REML, random
  subjects, **Kenward-Roger** degrees of freedom) uses every value.
- **Non-parametric** — **Mann-Whitney U** and **Wilcoxon** matched-pairs signed rank
  with exact p-values, ties included (normal approximation for large samples),
  **Kruskal-Wallis** and **Friedman** with **Dunn's** post-hoc (every pair, each vs. a
  control or selected pairs; corrected, uncorrected or FDR; with Bonferroni it is what
  Prism calls Dunn's multiple comparisons test), and **Scheirer-Ray-Hare**
  (non-parametric two-way). Every parametric test has a rank-based counterpart.
- **Permutation tests** — P from rearranging the values rather than from a t or F
  table, so normality is not assumed (for groups too small to check it): the
  **permutation t test** (Welch's t, two columns or two you choose), the **paired
  permutation test** (sign-flip), and the **permutation ANOVA** (Welch's F) with
  Welch permutation comparisons of every pair, each vs. a control or selected pairs,
  corrected with Holm-Šídák, Bonferroni, Šídák or FDR, or uncorrected. Exact up to
  200,000 rearrangements, otherwise 100,000 random ones from a fixed seed. Projects
  with one are saved as project version 23. Checked against SciPy's `permutation_test`.
- **Correlation & regression** — Pearson, Spearman, and simple linear regression
  with confidence bands.
- **One-tailed tests** — in **Analyze → Alternative hypothesis**, choose the
  default **Two-tailed**, or **One-tailed** in either direction. Available for
  all t tests, Mann-Whitney, paired/one-sample Wilcoxon, Pearson/Spearman
  correlation, and regression slopes. Group comparisons name the groups in
  their original column order; paired differences are first group minus second
  group. One-sample Wilcoxon also accepts a hypothetical median (default 0).
  Results and report text identify the chosen hypothesis, which is retained
  when projects reopen or data change. Confidence intervals and graph bands
  remain **two-sided 95%** intervals. Choose a direction before inspecting the
  data; an effect in the opposite direction is not significant for that test.
- **Normality** — **Shapiro-Wilk** (Royston), **D'Agostino-Pearson** omnibus K²,
  and **Anderson-Darling**. Parametric tests auto-flag a normality check.
- **Lognormal data** — the **lognormal t test** (Unpaired t test, Distribution:
  Lognormal: Welch's or Student's t test on the logarithms, reported as geometric
  means and their ratio with 95% CIs), the **lognormal one-way ANOVA** (One-way ANOVA,
  Distribution: Lognormal: the ANOVA, Welch's ANOVA and the multiple comparisons on the
  logarithms, reported as geometric means and ratios of geometric means; project version
  29), the **Mann-Whitney** ratio (Hodges–Lehmann,
  with the confidence level its interval reaches), **lognormality tests** (the three
  normality tests on the logarithms) with which of normal and lognormal fits better
  (Burnham and Anderson, the method GraphPad's Statistics Guide describes), and the graph setting **Geometric mean only**
  on a log axis. Project version 27.
- **Log transform** — **㏒ Log transform…** (a table's right-click menu, the Data menu, or the
  last card in Analyze) makes a new table holding log₁₀, ln or log₂ of each value of a Column,
  Grouped or XY table (X, Y or both), nested under the original in the sidebar. It follows the
  original (values, names, type), cannot be edited itself, leaves zero and negative values blank
  and lists them, and is deleted with the original. Any analysis can then run on the log scale,
  as with Prism's Transform analysis. Project version 29.
- **Median error bars** — **Error bars: Median with interquartile range**, **Median with
  range**, **Median with 95% CI** and **Median only** on bar, column scatter, grouped bar
  and grouped line graphs. Quartiles use Hyndman and Fan definition 6, the rule GraphPad documents for Prism;
  the 95% CI of the median is the binomial interval (Zar) that GraphPad documents for Prism, drawn for groups of six
  or more values. Checked against R and SciPy. Box plots keep linear-interpolation
  quartiles (definition 7, as R, ggplot2 and Matplotlib) with Tukey whiskers, which now
  end at the box instead of inside it when no value lies between the box and its fence.
  Project version 28.
- **Variance diagnostic** — **Brown–Forsythe** (median-centered Levene) for two
  or more independent groups in Column tables. Reports each group's n, SD,
  sample variance, W statistic, degrees of freedom, and approximate p-value.
- **Outliers** — **Grubbs'** test (single and iterative/ESD). **Remove outlier** on the result sheet makes a new table without that value (the original is unchanged), reruns its analyses and graphs there and marks every view of it with a ⚠ naming what was removed.
- **Combine data** — two or more Column tables on one graph, in a new table: side by side, or grouped by table when their groups match (ready for two-way ANOVA). Column tables combine with Column tables, and Grouped tables with Grouped tables: Grouped tables line up their rows and add their groups (or line up their groups and add their rows), with same-named groups kept apart or pooled, each replicate column staying one subject. Pick tables with ⌘-click in the sidebar, then **Combine data…** on the top bar. The original tables are never changed; the new table says when one of them has changed since, and can be updated from them or kept as it is. Project version 20 records where a combined table came from; version 25, a table combined from Grouped tables.
- **Survival** — **Kaplan-Meier** curves, **log-rank (Mantel-Cox)** and
  **Gehan-Breslow-Wilcoxon** tests, median survival and hazard ratio.

### Guidance
- **Which test should I use?** reads the open Column or Grouped table, asks only what
  it cannot see (matched or independent, outside evidence of normality, what one value
  is, which comparisons), and lists the tests by word, each with **Open in Analyze**.
  Without a table it is a decision tree that explains the assumptions and runs the test
  on your data with one click.
- **Words on the test cards** in **Analyze**: Recommended, Also acceptable, Use with
  care, Cannot reach P < 0.05 here or Not recommended, each with a one-line reason and
  sources (AHA journals, GraphPad, published simulations). A new analysis opens on the
  Recommended test; a card you click is never changed, and every test stays available.
- A **"Your data"** panel at the top of the options gives the group sizes and SDs and
  flags groups too small to show their shape (fewer than 6; 6–9 follow the AHA route
  with a limitation sentence), unequal SDs with unequal n, a column with no spread,
  repeated sample IDs and score-like values. It asks two questions: **Outside evidence of
  normality** and **One value is**.
- **Smallest possible P:** for rank and permutation tests the panel computes the
  smallest P the chosen comparisons can reach at these group sizes after the correction
  (Mann-Whitney with 3 per group: 0.100; four groups of 4, every pair, Holm-Šídák:
  0.160 for a test of each pair but 0.0022 with Dunn's test), and says which route can
  reach P < 0.05.
- The two answers are saved with the table (project version 26) and shown with the
  test, method and findings in a closed **Analysis choices** block on the result
  sheets of group comparisons; the report text adds the basis, limitation and
  not-adjusted sentences.
- Every analysis dialog has inline "when to use this & how to read it" guidance.
- Unpaired t tests show a live variance diagnostic in **Analyze** and include it
  in the saved results. **Analyze → Variance test** runs it separately without
  creating a graph. Both the diagnostic and the t-test choice survive project
  reopening and recompute when the source data change.
- Results include plain-language verdicts, a ready-to-paste report sentence, and
  automatic assumption checks.

#### Welch’s or Student’s unpaired t test?

Both compare **two independent means**. **Welch’s is the recommended default**:
it does not require equal population variances and generally loses little power
when they are equal. Unequal group sizes make Student’s pooled test particularly
vulnerable when variances differ. Student’s remains available when an
equal-variance model is independently justified, preferably in a prespecified
analysis plan.

Do **not** use a variance-test p-value as an automatic switch. A small p-value
is evidence of different spreads; **p ≥ 0.05 does not establish equal variances**,
especially with small samples. MinaStat never changes your selected t test based
on this diagnostic. Its F reference is approximate; insufficient data or
degenerate absolute deviations are reported as unavailable, not as evidence of
equal variances. This is the Brown–Forsythe **variance test**, not a test of means.

Undefined t-test inference is reported as **unavailable**, never as
"nonsignificant." Invalid source edits also suppress linked graph significance
and export until valid data return, including after saving and reopening.

Welch’s does not solve dependence, severe skew, or influential outliers. Inspect
the data plot, especially with small or unequal sample sizes; use a paired
analysis for matched observations. Different distribution shapes can also
affect the interpretation of a variance diagnostic.

Published guidance (also linked inside the app):
- [Delacre, Lakens & Leys (2017), *Why Psychologists Should by Default Use Welch’s
  t-test Instead of Student’s t-test*](https://doi.org/10.5334/irsp.82), with its
  [2022 correction](https://doi.org/10.5334/irsp.661), which retains the default
  recommendation while limiting conclusions for highly skewed, unequal-size samples.
- [Brown & Forsythe (1974), *Robust Tests for the Equality of Variances*](https://doi.org/10.1080/01621459.1974.10482955).
- [NIST/SEMATECH e-Handbook §1.3.5.10, *Levene Test for Equality of Variances*](https://www.itl.nist.gov/div898/handbook/eda/section3/eda35a.htm),
  which recommends median centering for robustness to non-normal data.

### Figures
Bar charts with error bars (mean with SD / SEM / 95% CI, geometric mean, or median with
interquartile range / range / 95% CI), column scatter (dot) plots, box-and-whisker plots,
before–after paired plots, XY scatter with regression line and
CI band, and Kaplan-Meier curves with censor ticks, numbers-at-risk, and CI bands.
Significance brackets are added automatically — switch them between asterisks
(`*`, `**`, `***`, `****`), an exact **P value**, or a **P < threshold** summary, and
restyle their color, text size, weight, and connecting line. Brackets start above the data
points they span, and points stay on their column's centre line, on the error bar, unless
they would cover one another; **Points beside error bars** on the graph's toolbar
moves them off the bar instead. Click a bracket and press
↑ or ↓ (or the toolbar's ▲ ▼) to move it up or down, one comparison or all together.
To show another analysis on a graph you have
already styled, right-click the graph (or its sidebar row),
point at **Statistics** and choose the analysis, or **None**: the graph
keeps its look, and only its brackets and P values change.
**Analyze** started from a graph puts the new analysis on that graph instead of making
another graph. Tests of two columns (t tests, Mann-Whitney, Wilcoxon matched-pairs) can
share a graph, one bracket for each pair of columns, as separate tests. An analysis stays
with the columns it was run on when other columns are deleted or added. The order you drag
a graph's groups into is kept through data edits and changes of statistics. On a grouped bar
or line graph, **Swap factors** on the toolbar puts the column groups along the x axis and the
rows in the legend (and back), without changing the table or its analysis.
**Hover any bar** to see
that group's **mean, median, mode, and range** at a glance, and optionally overlay
**every individual data point** — the bar turns translucent so the points stay clearly
visible. Bar, column-scatter, box and grouped-bar figures use **compact column
spacing** by default: the plot is sized to its categories, so two or three bars sit
close together as in a journal figure instead of stretching across the full width
(names, titles and dense point columns still get the room they need; turn it off
with the ribbon's *Compact column spacing* toggle). Customize colors, titles, axes, error-bar type, **bar width / point
spacing** — tighten or spread the columns to fine-tune the gap between categories —
and the **font size and bold weight of titles and axis labels** (tick numbers scale
along but stay smaller so they never crowd the plot), then export to **SVG** or **PNG**.
Bar, column scatter, box and grouped bar and line graphs can add a **second row of x-axis
labels** under the group names (*Axis labels and scale → X-axis group labels*): neighbouring
groups with the same label join under one line or bracket, and the names under a label can be
shortened on the graph ("Vehicle" under "WT" instead of "WT Vehicle"). On a Grouped table's
graph the rows and the column groups (after **Swap factors**) each keep labels of their own.
Project version 30.

### Saving
In the desktop app, projects save as one **`.statlab` file** that holds the whole
project, so it can be emailed, kept in OneDrive or Teams, and opened on another
computer. A `.statlab` file is an ordinary ZIP archive (any unzip tool can open it).
Saving writes a temporary file and then replaces the project in one step, so a crash
or a sync conflict never leaves a half-written file. Older `.json` projects open and
save as before. A project saved by a newer MinaStat opens as an unsaved copy, so it is
never overwritten.

#### Inside a `.statlab` file
```
mimetype         application/vnd.statlab.project+zip (first entry, uncompressed)
project.json     tables, analyses, graphs and figure folders (the same JSON as a .json
                 project). A graph's line and point sizes are its `markStyle`.
manifest.json    format version, MinaStat version and the SHA-256 of every entry
```
Writes are deterministic: the same project saved by the same MinaStat version produces
the same file. On open, MinaStat checks `project.json` against its SHA-256 value; a
damaged `project.json` refuses to open. Old projects are upgraded on open; their file is
not touched until you save. Anything else a project file holds is written back unchanged
when it is saved.

Your work autosaves locally for session recovery. In the desktop app, **Open**
links a project file to its original location, **Save** updates that file, and
**Save As** always asks for a destination. After restarting, **Restore previous
session** recovers your latest autosaved workspace and reconnects its project
file; restoring does not itself overwrite the file. **Start fresh** clears the
active destination while keeping the previous recovery until you make changes.

Explicit **Save** and **Save As** also commit the value currently being typed in
a data cell, including saves invoked from the native menu or keyboard shortcut.

If the original file was moved/deleted, or the recovered session predates file
association tracking, your work still restores but needs **Save As** once. Dropping
a JSON project also requires **Save As**, so it cannot overwrite a previously open
project by accident. Absolute local paths are kept in desktop recovery metadata,
never in portable project JSON.

If a native recovery write fails, a newer local backup is recovered without
reusing an older file link. Choose **Save As** to confirm its destination; this
prevents stale recovery data from overwriting a newer explicitly saved project.

In a browser, **Save** updates a file only while a writable file handle is
available; otherwise it opens **Save As** or downloads a JSON copy. Use **Open** to
load a project back. Project files remain portable across machines.

### Opening GraphPad Prism files
**Open Prism** (or drag a `.prism` file onto the window) reads a modern GraphPad
Prism project. Each Prism data table becomes a MinaStat table — Column, Grouped
(two-way), XY, and Survival layouts are recognized, along with group names,
replicate counts, and row titles. Anything Prism recorded about a table — **which
analyses were run and their result notes** — is dropped into that table's **Notes**,
marked as imported from Prism, ready for the numbers to be re-analyzed in MinaStat.
MinaStat is not affiliated with GraphPad Software (see [Trademarks](#trademarks)).

### Notes
Every data table has a **Notes** panel beside it (collapsible with **Hide**). Write
observations, methods, or context there; it saves with your project. When you open a
`.prism` file, Prism's recorded tests and results land here automatically, with room
left below for your own notes.

## Accuracy

The statistics engine is verified against authoritative references — see
`tests/`. Examples that are reproduced exactly:

- Studentized-range (Tukey) critical values vs published tables.
- Dunnett critical values vs Monte-Carlo simulation and canonical tables.
- ANOVA variants and multiple-comparison methods vs released R packages (car, emmeans,
  multcomp, mvtnorm, onewaytests, PMCMRplus; `tests/anova-reference.R`, frozen in
  `tests/anova-reference-r.json`), with SciPy and a second numerical formulation as a
  further check (`tests/anova-oracle.py`, `tests/anova-reference.json`).
- Repeated-measures two-way ANOVA and the mixed-effects model vs car, lme4, lmerTest,
  pbkrtest and emmeans (`tests/rm-mixed-reference.R`, frozen in
  `tests/rm-mixed-reference.json`; data in `tests/rm-mixed-fixtures.json`).
- Shapiro-Wilk coefficients vs Shapiro & Wilk (1965) Table 5.
- Grubbs' G vs the NIST example.
- Kaplan-Meier medians and log-rank χ² = 16.79 vs the Freireich leukemia dataset.

MinaStat is checked against R, SciPy and published references, not against GraphPad Prism: Prism was not run to build or test it. Where this guide says a method is "as in Prism" or follows Prism's Statistics Guide, it means the method is the one GraphPad documents. MinaStat does not promise output identical to Prism's, so check anything that matters.

Run the checks (requires Node and Python):

```bash
node tests/check.js         # stats tests vs an independent Python oracle
node tests/prism.check.js   # .prism import mapping (pure Node, no Python)
npm run test:ui             # renderer checks and native project recovery across app restarts (requires Electron/display)
STATLAB_HEADLESS=1 npm run test:ui   # same checks with no windows, Dock icons or focus changes (for CI and background runs)
```

`npm run test` prints one line per suite with its count of passed checks (for example `900 passed, 0 failed`); it stops at the first failure. `npm run test:ui` opens the real MinaStat interface in Electron and drives it automatically: clicking, typing, saving, reopening and restarting the app. A green run ends with `Native project-session restart checks passed`.

## Data formats

| Table type | Layout |
|---|---|
| **Column** | Each column is a group/condition; each row a replicate. For paired tests, columns are matched row-by-row. |
| **Grouped** | Two-factor layout: each **row** is a level of factor 1 (e.g. time), each **column group** is a level of factor 2 (e.g. genotype), and the side-by-side **subcolumns** are replicates. Drives two-way ANOVA. |
| **XY** | First column X, second column Y. |
| **Survival** | One row per subject: `Time`, `Status` (1 = event, 0 = censored), `Group`. |

Empty cells are ignored. Paste tab- or comma-separated data anywhere.

## Project layout

```
MinaStat/
  package.json          npm scripts + Electron/electron-builder config
  electron/main.js      desktop shell: window, native menu, file dialogs
  electron/project-file.js  .statlab project packages (ZIP: the project and any files attached to it)
  electron/asset-carry.js   keeps files attached to a project unchanged between open and save
  index.html            app shell (renderer — also the web entry point)
  css/styles.css        styling
  js/
    stats-core.js       distributions (gamma, beta, t, F, χ², studentized range)
    stats-tests.js      t-tests, ANOVA (1- & 2-way), post-hoc, non-parametric, regression
    stats-mixed.js      repeated-measures two-way ANOVA and the mixed-effects model
    stats-normality.js  Shapiro-Wilk, D'Agostino-Pearson, Anderson-Darling, Grubbs
    survival.js         Kaplan-Meier, log-rank, Gehan-Breslow
    charts.js           SVG graph engine
    data.js             data model, CSV/clipboard parsing, samples
    combine.js          Combine data: several tables on one graph, in a new table
    log-transform.js    log tables that follow their original
    prism-import.js     reads GraphPad Prism .prism files (ZIP → tables + notes)
    zip.js              ZIP reading/writing shared by .prism import and .statlab projects
    project-migrations.js  project format versions (upgrades older projects)
    nav-figures.js      figure folders in the sidebar
    guidance.js         test-selection decision tree + reference guidance
    stat-advice.js      which test fits the open table, and why
    symbols.js          symbol palette + \shortcuts for Greek letters & science symbols
    app.js              UI controller (spreadsheet grid, analyses, graphs)
  tests/                verification harness (Node, R and Python references)
  tools/build-help.js   builds the in-app help from docs/help/
```

The renderer (`index.html` + `js/`) is identical in the desktop and web versions;
the Electron shell only adds the native window, menu, and file dialogs.

## Notes & limits
- p-values use exact algorithms where practical and well-established approximations
  otherwise; each result states the method used. Exact: Wilcoxon signed rank up to 200
  pairs, Spearman up to 17 pairs, Mann-Whitney while the smaller group
  has at most 100 values (untied data: up to 40,000 for the product of the group sizes),
  Friedman while (columns!)^rows is at most 10⁹, and Kruskal-Wallis for small samples
  (no group above 35 values and a table small enough to enumerate: about 15 per group
  with three groups, 5 per group with four). Permutation tests are exact up to 200,000
  rearrangements (10 vs 10 values, 17 pairs) and otherwise use 100,000 random ones from a
  fixed seed, P = (b + 1) / (B + 1); their two-tailed P counts |t| at least as large as observed.
- Repeated-measures ANOVA needs every subject complete; subjects with a missing value
  are left out and named. The mixed-effects model uses every value, assumes sphericity
  (no Geisser-Greenhouse correction) and always fits the interaction; it needs at least
  one value in every combination of the two factors. Its degrees of freedom are
  Kenward-Roger only. Which subcolumn is which subject: rows repeated, one subject per
  subcolumn of a column group; column groups repeated, the same subcolumn number within
  a row; both, the subcolumn number. Three-way ANOVA, nested designs and Cox regression
  are not included.
- Larger Kruskal-Wallis and Friedman tables use the tie-corrected chi-square
  approximation. Multiple comparisons use α = 0.05 (Q = 5% for FDR).
- This tool supports analysis and figure-making; always sanity-check results
  against your experimental design.

## License

Copyright © 2026 Daniel Minassian.

From version 1.4.0, MinaStat is free software licensed under the
[GNU Affero General Public License, version 3](LICENSE) (`AGPL-3.0-only`): you may use,
study, share and change it, and anything you distribute or offer over a network that is
built on it must be offered under the same license, with its source. It comes with no
warranty. Versions 1.3.0 and earlier were released, under the name StatLab, under the MIT
License.

### Trademarks

GraphPad and GraphPad Prism are trademarks of GraphPad Software, LLC. MinaStat is independent software. It is not affiliated with, sponsored by or endorsed by GraphPad Software, and the names are used only to say which files MinaStat opens and which published methods it follows.
