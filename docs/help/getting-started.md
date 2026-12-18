# Getting started, projects and data

[Help home](README.md) · [Analyses and graphs](analysis-and-graphs.md)

## Start and navigate

Install and start the desktop app as described in the [project README](../../README.md#download--install).

The header keeps **File**, **Data**, **Help**, **Save**, and **Labels** in consistent positions. **Help → MinaStat help** opens this guide. Type in **Search help** at its top to list the sections that contain every word you type; case and accents are ignored, so *sidak* finds Šidák. Select a section (or press Enter for the first, or the Down arrow to move through the list) to jump to it with your words highlighted; the **← results** button returns to the list. Escape clears the search, and a second Escape closes help; Cmd/Ctrl+F returns to the search field. Turn on **Labels** to show icon captions for the current session; icons also have hover and keyboard-focus help. Escape or clicking outside closes a popover.

The navigator organizes each table with its Results and Graphs underneath. Select an item to open it; use its arrows to expand or collapse its groups. The navigator can also be collapsed to a narrow rail. Right-click a table, result, or graph to rename it or see other actions. A sidebar name is distinct from the title printed on a graph. Items without their source table appear under **Unlinked items**.

The navigator can also sort the tables into **figure folders**, one for each figure of the paper (main figures, then supplemental), followed by **Not in a figure**. A folder is a name to file tables under, so the project is organised the way the paper is; it holds no layout and changes no graph. Folders are named **Figure 1**, **Figure 2**, … in order until you rename them. In the single list (**By table**), the label beside a table names its figure (**Fig 2**); hover over it for the full name. Select a folder's name to close or open it.

- **＋ New table** and **＋ New figure** sit at the top of the sidebar, under **Data tables**. **＋ New table** adds an empty table and opens it, as **Data → ＋ New table** does. **＋ New figure** adds an empty figure folder to file tables under; in **By table** the navigator switches to **By figure** to show it.
- Right-click a figure's folder (or press Shift+F10 on its name) for **Rename…** and **Delete figure**. A renamed folder keeps its number, so the folders after it keep their names. Deleting a folder moves the tables filed under it to **Not in a figure**, and asks first when there are any, because it cannot be undone. Tables, results and graphs are never deleted with a folder.
- **Filter** narrows the list as you type: a table, result or graph name, or a figure (**fig 2**). **not in a figure** works too.
- **By figure / By table** switches between the folders and a single list of every table, where each table's figure is shown beside its name.
- **⊟** beside **◧ All** collapses everything at once, leaving only the figure folders (or, By table, only the tables); a folder you then open shows just its tables. A closed folder that holds the open item is shown in the accent colour. Once everything is closed the button becomes **⊞** and expands everything again.
- To file a table under a figure, drag it onto the folder's name, or right-click it and choose **File under figure…**; **No figure** in that menu takes it out again. **＋ New figure** below the folders makes another folder.


## Create and fill a table

Choose **Data → New table**, **Import data**, or **Load example**. In a table, select its **Type** according to the design:

| Type | Data layout |
|---|---|
| Column | One group per column and one replicate per row. For paired tests, matching observations must be on the same row. |
| Grouped | Each row is a level of one factor; each column group is a level of the other, with adjacent replicate subcolumns. |
| XY | X in the first column and Y in the next. |
| Survival | One subject per row: follow-up time, status (1 = event, 0 = censored), and group label. |

**Import data** accepts pasted tab- or comma-separated text from spreadsheets or CSV; indicate whether the first row contains column names. For grouped import, the first column contains row labels; set the number of replicate subcolumns per group. You can also paste directly into the grid. Check the imported layout and values before analysis.

Click a column heading to rename it; right-click it for options including deletion. To put the groups in another order, drag a heading by its ⠿ handle to a new place, or right-click the name and choose **Move left** or **Move right**; on a Grouped table the rows move the same way, by the ⠿ beside each row title (**Move up**, **Move down**). The table's graphs show the groups in the new order, and every analysis goes on comparing the same groups. Each group keeps its colour on every graph that has been opened in Analysis; a graph never opened there has no colours of its own yet and colours its groups by their place. Use **+ Row**, **+ Column** or, for grouped tables, **+ Group** and **+ Replicate**; the sheet keeps your place and scrolls just enough to show what was added, and selects a cell in it so you can type straight in. **Clear data** clears values; deleting a table also deletes its analyses and graphs. Changing table type can reshape and truncate data, particularly when switching to or from Grouped: save a separate copy first and check the resulting table.

The **Sample ID** column, where shown, is a row label and is not used in calculations. Record methods, observations and other context in the table's **Notes** panel; use **Hide** and the notes button to collapse and reopen it.

### Spreadsheet controls

- Click and drag to select; Shift-click or Shift-arrow extends a selection.
- Copy and paste with the normal platform clipboard shortcuts. Type to edit; Enter, Tab and arrow keys move; Delete clears selected cells.
- Ctrl+Shift+V pastes transposed where supported. Otherwise paste normally and use **Transpose**. That button swaps existing rows and columns for non-survival tables; sample IDs and column names exchange roles. Grouped transpose swaps the two factors.
- Right-click a cell for **Cut**, **Copy**, **Paste**, **Paste transposed** and **⇄ Transpose table** (not for survival tables). A right-click inside the selection keeps it; elsewhere it selects that cell first. If the clipboard is blocked, a message names the keyboard shortcut to use instead.

## Greek letters and scientific symbols

Text fields accept symbols such as α, β, Δ, µ, ±, ≤, ², ⁻¹, ° and →. This covers table, column and group names, row titles, Sample IDs, graph titles and axis labels, notes, and the text fields of dialogs. There are three ways to enter one:

- **Ω button:** click into a text field and select the small **Ω** at its lower-right corner. The palette has the groups **Greek**, **Math**, **Super / sub** and **Units & arrows**, plus **Recent** once you have used some. Click a symbol to insert it at the cursor; the palette stays open so you can add several. Point at a symbol to see its name and typed shortcut.
- **Keyboard:** Cmd/Ctrl+G, or **Edit → Insert Symbol** in the desktop app, opens the palette for the field you are typing in. Arrow keys move through the symbols, Enter inserts, Tab changes group, and Escape closes the palette without leaving the field. On a selected grid cell, the cell opens for editing first.
- **Typed shortcuts:** type a backslash and a name, then press Space. For example `\alpha` gives α, `\Delta` Δ, `\mu` μ, `\micro` µ (the unit prefix), `\pm` ±, `\deg` °, `\le` ≤, `\^2` ², `\^-1` ⁻¹ and `\_0` ₀. Names are case-sensitive. Enter and Tab also complete a shortcut and then do their usual job.

For a superscript or subscript the palette does not have (a genotype such as fl/fl raised after a gene name, or "max" lowered after V), select the words in an axis label and click **x²** or **x₂** beside the box. The box shows them as `^{…}` (raised) or `_{…}` (lowered), and the graph draws them smaller and raised or lowered. Typing `^{` or `_{` and a closing `}` does the same; a lone `^` or `_` stays as typed. This works in the Y-axis and X-axis labels.

Number cells in the data grid do not show the Ω button, but typed shortcuts and Cmd/Ctrl+G still work there. In a graph menu such as **Title and typography** or **Axis labels and scale**, the Ω button and the palette open over the menu and the menu stays open; the first Escape closes the palette and the second closes the menu.

## Open Prism projects

Choose **File → Open Prism** or drag a modern `.prism` file onto the window. MinaStat imports recognized Column, Grouped, XY and Survival data layouts and puts Prism's recorded analyses and result notes in each table's Notes. The notes are historical context, not converted live MinaStat results: re-run analyses in MinaStat and verify the imported data. MinaStat is not affiliated with GraphPad Software; see [Help home](README.md).

## Save, open and recover

- **Save** writes the current linked project; **File → Save As** chooses a new destination. Explicit desktop saves also commit a value still being typed into a cell. The **Save** icon is grey when there is nothing to save and shows a small coloured dot when there are unsaved changes (selecting items and folding the sidebar do not count); it can be clicked in both states.
- A desktop `.statlab` file holds the whole project in one file; keep it as the portable copy. Legacy JSON projects remain supported.
- **Open project** links an opened desktop project to its location. A project from a newer version opens as an unsaved copy, preventing accidental overwrite.
- Local autosave offers **Restore previous session** after restart. Restore does not itself overwrite the saved project. **Start fresh** clears the active destination; the prior recovery remains until new changes are made. If the file has moved, a recovery lacks a valid association, or a newer fallback backup is recovered after a write failure, use **Save As**. A dropped JSON project also requires Save As.
- In a browser, Save updates a file only while a writable handle is available; otherwise use Save As or download a JSON copy. Browser storage is not a substitute for an explicit backup.

See [Saving](../../README.md#saving) for package integrity and recovery details.

## Desktop shortcuts

| Action | Shortcut |
|---|---|
| New table / open project | Cmd/Ctrl+N / Cmd/Ctrl+O |
| Save / Save As | Cmd/Ctrl+S / Cmd/Ctrl+Shift+S |
| Open Prism / import data | Cmd/Ctrl+Shift+O / Cmd/Ctrl+I |
| Export figure | Cmd/Ctrl+E |
| Insert symbol | Cmd/Ctrl+G |
| Search help (while help is open) | Cmd/Ctrl+F |

Keyboard shortcuts for individual controls may depend on focus and platform.
