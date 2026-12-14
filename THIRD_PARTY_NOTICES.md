# Third-party notices

MinaStat's own license is in `LICENSE`, which ships with the app.

The desktop app ships no third-party npm packages: everything under `js/`, `css/` and
`electron/` is MinaStat's own code, and `package.json` has no runtime `dependencies`.
Electron and Chromium, the app's runtime, come with their own license files in the
Electron distribution. The packages under `devDependencies` (Electron, electron-builder
and marked) are used to run, package and document the app and are not part of it; the
in-app help is generated from `docs/help/*.md` at build time and contains no library code.

`tests/third-party-notices.check.js` fails when a package that ships with the app is
missing from the table below or listed with the wrong version or license, so add a row and
the package's own license text here whenever a runtime dependency is added.

| Package | Version | License | Used for |
|---|---|---|---|

## Colour palettes

The named graph palettes in `js/charts.js` reproduce published colour values (lists of
colours, not code) from these sources:

- ColorBrewer (Set1, Set2, Dark2, Set3, Paired, Accent, Pastel1). This product includes
  color specifications and designs developed by Cynthia Brewer (https://colorbrewer2.org/).
- Tableau (Tableau 10, Tableau Colorblind) and D3 (Category 10).
- The matplotlib colormaps viridis, cividis, plasma, magma and inferno, sampled to
  separate swatches.
- The journal palettes collected in the R package ggsci (NPG, AAAS, Lancet, NEJM, JAMA).
- Okabe–Ito, Paul Tol's Bright, Muted and Vibrant schemes, and the IBM palette.
