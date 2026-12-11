# StatsTool
Building a quant research stats analysis tool

This project is for a quantitative research statistical analysis tool, similar to DisplayR, Q and SPSS.
The project should be built as a local web application.

Key Capabilities:
- Load survey data (.csv and .sav)
- Crosstabbing tool
- Nested banners
- Filters
- Variable editing and creation
- Charting
- Saving/Loading projects
- Driver analysis
- Significance testing
- Weighting
- Export to Excel and Powerpoint

Core user journey:

CREATE PROJECT
      ↓
IMPORT DATA
      ↓
REVIEW / DEFINE METADATA
      ↓
CREATE VARIABLES / FILTERS
      ↓
CREATE CROSSTABS
      ↓
CREATE CHARTS
      ↓
SAVE PROJECT
      ↓
REOPEN LATER
      ↓
CONTINUE ANALYSIS

MVP: I can import one of my real Bupa survey datasets, label the variables, create an age group, filter to a customer segment, build a satisfaction-by-age crosstab, turn it into a chart, save the project, and reopen it next week without rebuilding anything.

## Running locally

The app has two parts: a Python (FastAPI) backend and a React (Vite) frontend. Run each in its own terminal.

### First-time setup (once)

Backend:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Frontend:

```bash
cd frontend
npm install
```

### Start the app (every time)

Terminal 1 — backend API on port 8000:

```bash
cd backend
source .venv/bin/activate
uvicorn app.main:app --reload
```

Terminal 2 — frontend on port 5173:

```bash
cd frontend
npm run dev
```

Then open http://localhost:5173 in your browser.

### Notes

- Keep both terminals running. Vite proxies `/api` requests to the backend at http://localhost:8000.
- Stop either server with Ctrl+C.
- Both auto-reload on code changes (uvicorn `--reload`, Vite HMR).
- Datasets are stored locally under `data/datasets/`.

### Tests

- Frontend (Node's built-in test runner, no extra dependencies): `npm test` from `frontend/`.
- Backend (`unittest`): from `backend/`, with the virtualenv active, run `python -m unittest discover -s tests -p 'test_*.py'`.

### Crosstab weighting

When a crosstab uses a weight, respondent weights are calculated on the full
dataset before applying the table filter. Filtering retains those weights without
re-raking or renormalising them. Equivalent respondent subsets therefore produce
the same weighted results whether selected through a filter or a table column.
This applies to standard crosstabs, grid and correlation tables, and Excel exports.
Weighted bases are sums of respondent weights, not actual respondent counts.

### Managing tables

- Selected tables and folders are highlighted. Shift-click selects a range and
  Cmd/Ctrl-click adds or removes a single table. A table and a folder cannot be
  selected together.
- **Delete selected** asks for confirmation before removing the selection. Deleting a
  folder removes its contents too.
- With several tables, or a folder, selected, the panel applies Row, Column, Filter,
  Weight, and Cell/Summary statistics to all of them. Settings that differ show
  "(mixed)", and statistics that differ show "(some tables)". Significance and
  correlation are set per table. Drivers and segmentations are skipped, and so are
  grid-row tables when changing the Column.
- **+ Table** copies the selected table (or the last one opened) into the active
  folder and selects the copy.
- Right-click a row or column header (or a banner column) to **Rename**, **Hide**,
  or **Remove** it. Remove hides the item and rebases the table on the visible
  respondents: removed rows drop out of column bases, and removed columns drop out of
  row and table bases. Unhide (from the menu or the hidden-items chip) restores it.
  Hide alone changes only the display. Grid tables rebase on items (an answered item
  leaves every base) and on scale points (a respondent who gave a removed point to any
  item leaves every base). Correlation tables have no shared base, and the Total row or
  column would remove every respondent, so **Remove** is unavailable for those; use Hide.
- A new table is named "[ROW] by [COLUMN]" and follows its Row and Column. Typing a
  title makes the name fixed. Tables saved before this change keep their names.
- Category settings for a variable (groups, renames, hidden categories, and order)
  are shared across every table that uses that variable as a row or column. Edits
  apply to all of those tables and are stored with the dataset. Advanced banners stay
  per table. Tables that have not been edited keep their own settings until that
  variable's settings are next changed.

### Derived variable sources

Expand a derived variable with **View** or the expand arrow to see a source
footnote beneath its values. It lists only the original source variable names
and labels, tracing through intermediate derived inputs and removing duplicates.
Derived grouped variables show the same footnote beneath their member list.

### Relabelling values

Use **Edit values…** on a categorical or numeric variable to create a new
categorical variable from its values. Give each source value a label, and give
several values the same label to merge them (for example, 1–3 as "Disagree").
A blank label treats those values as missing. The original variable is left
unchanged. The new variable is derived, so its footnote lists the source variable.
Re-open **Edit values…** on a relabelled variable to change its labels.
Segmentation source indicators are recorded when saving a membership variable;
older variables use their linked saved segmentation where available, or explicitly
show that the source variables were not recorded.

### Resizing the workspace

The workspace expands with the window. In the Variables tab, drag the right edge
of the Variable, Label or Type header to adjust adjacent column widths. You can
also focus a column separator and use the arrow keys (Shift for larger steps).
Column widths are remembered in this browser; narrow windows scroll the table
horizontally as needed.

### Filtering Pick Any questions

The filter condition variable dropdown groups Pick Any options under their
question. Choose an option (for example **None of the above**) and use **is
selected** or **is not selected**. Conditions can be combined with AND/OR to
match several options. These filters also work in rule-based variable creation.
Selecting an option tests its non-missing member value, as in Pick Any crosstabs;
**is not selected** includes respondents with no answer to the question.