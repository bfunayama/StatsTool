"""Write computed crosstabs to a plain-grid Excel workbook (one sheet per table).

Every table is driven by a saved spec, recomputed here so filters, weighting,
nested banners, groups, and display-only hides/renames all apply. Each cell
statistic gets its own row (one value per cell); significance marks are appended
to the column-percent (or first shown) statistic.
"""

from __future__ import annotations

import io

import pandas as pd

from . import crosstab as crosstabbing
from . import drivers as driving
from . import segmentation as segmenting
from .models import (
    CrosstabRequest,
    CrosstabResponse,
    DatasetMeta,
    DriverResponse,
    ExportSheet,
    SavedCrosstabSpec,
    SegmentationResponse,
)

_METHOD_LABELS = {
    "relative_weights": "Relative weights (Johnson)",
    "shapley": "Shapley / LMG",
    "logit": "Binary logit (relative weights)",
    "ordered_logit": "Ordered logit (relative weights)",
}

CATSEP = "\u0001"

CELL_STATS = [
    ("count", "Count"),
    ("col_pct", "Column %"),
    ("row_pct", "Row %"),
    ("total_pct", "Total %"),
    ("correlation", "Correlation (r)"),
]
SUMMARY_ROWS = [
    ("base_n", "Base n"),
    ("eff_n", "Effective n"),
    ("total_count", "Column n"),
    ("total_sum", "Total Sum"),
    ("mean", "Mean"),
]
NUMERIC_SUMMARY = {"total_sum", "mean"}
SUMMARY_COLS = [
    ("row_n", "Row n"),
    ("base_n", "Base n"),
    ("eff_n", "Effective n"),
    ("total_sum", "Total Sum"),
    ("mean", "Mean"),
]
NUMERIC_SUMMARY_COL = {"total_sum", "mean"}

_INVALID_SHEET = set(r"[]:*?/\\")


def _safe_sheet_name(name: str, used: set[str]) -> str:
    clean = "".join(" " if ch in _INVALID_SHEET else ch for ch in name).strip()
    clean = (clean or "Table")[:31]
    base, n = clean, 2
    while clean.lower() in used:
        suffix = f" ({n})"
        clean = base[: 31 - len(suffix)] + suffix
        n += 1
    used.add(clean.lower())
    return clean


def _request_from_spec(spec: SavedCrosstabSpec) -> CrosstabRequest:
    return CrosstabRequest(
        row=spec.row,
        column=spec.column,
        banner=spec.banner,
        banner_groups=spec.banner_groups,
        filter_id=spec.filter_id,
        weight=spec.weight,
        row_groups=spec.row_groups,
        column_groups=spec.column_groups,
        correlation=spec.correlation,
        corr_with=spec.corr_with,
        row_removed=spec.row_removed,
        column_removed=spec.column_removed,
        banner_cat_removed=spec.banner_cat_removed,
        banner_parent_removed=spec.banner_parent_removed,
    )


def build_workbook(
    meta: DatasetMeta, df: pd.DataFrame, sheets: list[ExportSheet]
) -> bytes:
    from openpyxl import Workbook

    wb = Workbook()
    wb.remove(wb.active)
    used: set[str] = set()
    for i, sheet in enumerate(sheets):
        if not sheet.tables:
            continue
        ws = wb.create_sheet(
            title=_safe_sheet_name(sheet.name or f"Sheet {i + 1}", used)
        )
        titled = len(sheet.tables) > 1
        r = 1
        for table in sheet.tables:
            if titled:
                cell = ws.cell(r, 1, table.name)
                cell.font = _bold()
                r += 1
            if table.driver is not None:
                try:
                    dres = driving.compute_driver_analysis(df, meta, table.driver)
                    r = _render_driver(ws, dres, r)
                except driving.DriverError as err:
                    ws.cell(r, 1, f"Could not build this analysis: {err}")
                    r += 1
            elif table.segmentation is not None:
                try:
                    sres = segmenting.compute_segmentation(
                        df, meta, table.segmentation
                    )
                    r = _render_segmentation(ws, sres, r)
                except segmenting.SegmentationError as err:
                    ws.cell(r, 1, f"Could not build this segmentation: {err}")
                    r += 1
            elif table.spec is not None:
                try:
                    result = crosstabbing.compute_crosstab(
                        df, meta, _request_from_spec(table.spec)
                    )
                    r = _render_table(ws, meta, table.spec, result, r)
                except crosstabbing.CrosstabError as err:
                    ws.cell(r, 1, f"Could not build this table: {err}")
                    r += 1
            r += 3  # three blank rows between stacked tables
    if not wb.sheetnames:
        wb.create_sheet(title="Empty")
    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


def _bold():
    from openpyxl.styles import Font

    return Font(bold=True)


def _render_driver(ws, result: DriverResponse, start_row: int) -> int:
    """Write a driver analysis: a header, ranked driver rows, and a fit footer."""
    from openpyxl.styles import Alignment

    r = start_row
    headers = ["Driver", "Importance %", "Correlation", "Beta", "Mean"]
    for col, text in enumerate(headers, start=1):
        c = ws.cell(r, col, text)
        c.font = _bold()
        if col > 1:
            c.alignment = Alignment(horizontal="right")
    r += 1
    for row in result.rows:
        ws.cell(r, 1, row.label)
        pct = ws.cell(r, 2, round(row.signed_pct / 100.0, 4))
        pct.number_format = '0.0"%"'
        ws.cell(r, 3, round(row.correlation, 3))
        ws.cell(r, 4, round(row.beta, 3))
        if row.mean is not None:
            ws.cell(r, 5, round(row.mean, 3))
        r += 1
    r += 1
    r2_label = "Pseudo-R²" if result.method in ("logit", "ordered_logit") else "R²"
    caption = (
        f"{_METHOD_LABELS.get(result.method, result.method)} · "
        f"{r2_label} = {result.r2:.3f}"
    )
    if result.adj_r2 is not None:
        caption += f" (adj. {result.adj_r2:.3f})"
    caption += f" · Filter: {result.filter_label or 'None'}"
    caption += (
        f" · Weighted – {result.weight_label}" if result.weighted else " · Unweighted"
    )
    caption += f" · Base n = {result.base_n}"
    if result.weighted and result.eff_base_n is not None:
        caption += f" · Effective n = {round(result.eff_base_n)}"
    if result.trimmed > 0:
        caption += f" · {result.trimmed} outliers removed"
    ws.cell(r, 1, caption)
    ws.column_dimensions["A"].width = 48
    return r + 1


def _header_row(ws, row: int, headers: list[str]) -> None:
    from openpyxl.styles import Alignment

    for col, text in enumerate(headers, start=1):
        c = ws.cell(row, col, text)
        c.font = _bold()
        if col > 1:
            c.alignment = Alignment(horizontal="right")


def _render_segmentation(ws, result: SegmentationResponse, start_row: int) -> int:
    """Write a segmentation: class sizes, fit by number of classes, a profile table
    per indicator, and a caption with the base and fit details."""
    r = start_row

    _header_row(ws, r, ["Class", "Size %"])
    r += 1
    for cls in result.classes:
        ws.cell(r, 1, f"Class {cls.number}")
        size = ws.cell(r, 2, round(cls.size_pct / 100.0, 4))
        size.number_format = "0.0%"
        r += 1
    r += 1

    _header_row(
        ws,
        r,
        ["Classes", "Log-likelihood", "Parameters", "AIC", "BIC", "Entropy R²"],
    )
    r += 1
    for fit in result.fit:
        label = f"{fit.k} (chosen)" if fit.k == result.k else f"{fit.k}"
        ws.cell(r, 1, label)
        ws.cell(r, 2, round(fit.log_likelihood, 1))
        ws.cell(r, 3, fit.npar)
        ws.cell(r, 4, round(fit.aic, 1))
        ws.cell(r, 5, round(fit.bic, 1))
        if fit.entropy_r2 is not None:
            ws.cell(r, 6, round(fit.entropy_r2, 3))
        r += 1
    r += 1

    for profile in result.profiles:
        ws.cell(r, 1, profile.label).font = _bold()
        r += 1
        headers = ["Answer", "Total %"]
        for cls in result.classes:
            headers += [f"Class {cls.number} %", f"Class {cls.number} index"]
        _header_row(ws, r, headers)
        r += 1
        for row in profile.rows:
            ws.cell(r, 1, row.label)
            _percent_cell(ws, r, 2, row.overall_pct)
            for i, (pct, idx) in enumerate(zip(row.class_pcts, row.class_index)):
                _percent_cell(ws, r, 3 + 2 * i, pct)
                if idx is not None:
                    ws.cell(r, 4 + 2 * i, round(idx))
            r += 1
        r += 1

    mode = "suggested by BIC" if result.k_mode == "auto" else "fixed"
    caption = f"Latent class segmentation · {result.k} classes ({mode})"
    if result.entropy_r2 is not None:
        caption += f" · Entropy R² = {result.entropy_r2:.3f}"
    caption += f" · Filter: {result.filter_label or 'None'}"
    caption += (
        f" · Weighted – {result.weight_label}" if result.weighted else " · Unweighted"
    )
    caption += f" · Base n = {result.base_n}"
    if result.weighted and result.eff_base_n is not None:
        caption += f" · Effective n = {round(result.eff_base_n)}"
    caption += f" · Classified n = {result.classified_n}"
    if result.excluded_missing > 0:
        caption += f" · {result.excluded_missing} excluded for missing answers"
    ws.cell(r, 1, caption)
    ws.column_dimensions["A"].width = 48
    return r + 1


def _percent_cell(ws, row: int, col: int, pct: float) -> None:
    cell = ws.cell(row, col, round(pct / 100.0, 4))
    cell.number_format = "0.0%"


def _render_table(
    ws,
    meta: DatasetMeta,
    spec: SavedCrosstabSpec,
    result: CrosstabResponse,
    start_row: int,
) -> int:
    """Write one table starting at ``start_row``; return the next free row."""
    # A lone Pick-Any segment is the simple column picker (column_* settings).
    advanced = crosstabbing.is_advanced_banner(spec.banner)
    display = spec.display
    cell_stats = [(k, lbl) for k, lbl in CELL_STATS if k in display.cell_stats]
    numeric_ok = any(v is not None for v in result.row_values)
    summary_rows = [
        (k, lbl)
        for k, lbl in SUMMARY_ROWS
        if k in display.summary_rows and (numeric_ok or k not in NUMERIC_SUMMARY)
    ]
    col_numeric_ok = any(v is not None for v in result.col_values)
    summary_cols = [
        (k, lbl)
        for k, lbl in SUMMARY_COLS
        if k in display.summary_cols
        and (col_numeric_ok or k not in NUMERIC_SUMMARY_COL)
    ]
    letters_on = "letters" in display.significance
    arrows_on = "arrows" in display.significance

    def cat_key(c) -> str:
        return f"{c.seg}{CATSEP}{c.label}"

    vis_cols: list[int] = []
    for ci, c in enumerate(result.columns):
        if advanced:
            if cat_key(c) in spec.banner_cat_hidden:
                continue
            if (c.group or "") in spec.banner_parent_hidden:
                continue
        elif c.label in spec.column_hidden:
            continue
        vis_cols.append(ci)
    vis_rows = [
        ri for ri, lbl in enumerate(result.row_labels) if lbl not in spec.row_hidden
    ]
    # Display-only reorder: labels in spec order first, others keep natural order.
    # Columns reorder leaves only within their banner parent/segment (same group).
    if spec.row_order:
        rank = {lbl: i for i, lbl in enumerate(spec.row_order)}
        vis_rows.sort(key=lambda ri: (rank.get(result.row_labels[ri], len(rank)), ri))
    if spec.column_order:
        rank = {lbl: i for i, lbl in enumerate(spec.column_order)}
        runs: list[list[int]] = []
        for ci in vis_cols:
            g = result.columns[ci].group or ""
            if runs and (result.columns[runs[-1][0]].group or "") == g:
                runs[-1].append(ci)
            else:
                runs.append([ci])
        ordered: list[int] = []
        for run in runs:
            run.sort(key=lambda ci: (rank.get(result.columns[ci].label, len(rank)), ci))
            ordered.extend(run)
        vis_cols = ordered
    sig_on = (letters_on or arrows_on) and len(vis_cols) >= 2
    # Re-letter the visible columns in display order, as the UI does, so hidden
    # columns leave no gaps or references to columns that aren't shown.
    shown_letters = [
        result.columns[ci].letter for ci in vis_cols if result.columns[ci].letter
    ]
    letter_map = dict(
        zip(shown_letters, crosstabbing.column_letters(len(shown_letters)))
    )

    def disp_col(c) -> str:
        if advanced:
            return spec.banner_cat_renames.get(cat_key(c), c.label)
        return spec.column_renames.get(c.label, c.label)

    def disp_top(c) -> str:
        return spec.banner_parent_renames.get(c.group or "", c.top_label or "")

    def disp_row(lbl: str) -> str:
        return spec.row_renames.get(lbl, lbl)

    two_level = advanced and any(result.columns[ci].top_label for ci in vis_cols)

    # Margins (mirror the frontend: totals span every column / row).
    n_rows = len(result.cells)
    row_totals = [sum(cell.count for cell in row) for row in result.cells]
    col_sums: list[float] = []
    col_valid: list[float] = []
    for ci in range(len(result.columns)):
        s = 0.0
        v = 0.0
        for ri in range(n_rows):
            value = result.row_values[ri]
            if value is None:
                continue
            s += value * result.cells[ri][ci].count
            v += result.cells[ri][ci].count
        col_sums.append(s)
        col_valid.append(v)
    col_totals = [
        sum(result.cells[ri][ci].count for ri in range(n_rows))
        for ci in range(len(result.columns))
    ]

    def stat_value(ri: int, ci: int, key: str) -> float | None:
        count = result.cells[ri][ci].count
        base = result.columns[ci].base
        if key == "count":
            return count
        if key == "col_pct":
            return count / base * 100.0 if base else None
        if key == "row_pct":
            return count / row_totals[ri] * 100.0 if row_totals[ri] else None
        if key == "total_pct":
            return (
                count / result.total_base * 100.0 if result.total_base else None
            )
        if key == "correlation":
            return result.cells[ri][ci].corr
        return None

    def summary_value(key: str, ci: int) -> float | None:
        col = result.columns[ci]
        if key == "base_n":
            return col.base
        if key == "eff_n":
            return col.eff_base if col.eff_base is not None else col.base
        if key == "total_count":
            return col_totals[ci]
        if key == "total_sum":
            return col_sums[ci]
        if key == "mean":
            return col_sums[ci] / col_valid[ci] if col_valid[ci] else None
        return None

    # Value of a summary-column statistic for one row (aggregated across columns).
    def summary_col_value(key: str, ri: int) -> float | None:
        if key == "row_n":
            return result.row_count[ri] if ri < len(result.row_count) else row_totals[ri]
        if key == "base_n":
            return result.row_base[ri] if ri < len(result.row_base) else row_totals[ri]
        if key == "eff_n":
            if ri < len(result.row_eff_base) and result.row_eff_base[ri] is not None:
                return result.row_eff_base[ri]
            return result.row_base[ri] if ri < len(result.row_base) else row_totals[ri]
        s = 0.0
        n = 0.0
        for ci, cv in enumerate(result.col_values):
            if cv is None:
                continue
            c = result.cells[ri][ci].count
            s += cv * c
            n += c
        if key == "total_sum":
            return s
        return s / n if n else None

    def marks(ri: int, ci: int) -> str:
        cell = result.cells[ri][ci]
        parts = ""
        if arrows_on and cell.sig_arrow == "up":
            parts += "\u25b2"
        elif arrows_on and cell.sig_arrow == "down":
            parts += "\u25bc"
        beaten = sorted(
            (letter_map[x] for x in cell.sig_higher if x in letter_map),
            key=lambda x: (len(x), x),
        )
        if letters_on and beaten:
            parts += (" " if parts else "") + " ".join(beaten)
        return parts

    attach_stat = None
    if cell_stats:
        keys = [k for k, _ in cell_stats]
        attach_stat = "col_pct" if "col_pct" in keys else keys[0]
    multi_stat = len(cell_stats) > 1

    def stat_text(ri: int, ci: int, key: str) -> str:
        v = stat_value(ri, ci, key)
        if key == "correlation":
            return "–" if v is None else f"{v:.2f}"
        if v is None:
            return ""
        return f"{round(v)}" if key == "count" else f"{v:.1f}%"

    first_col = 2  # A = row labels (and the cell-stat legend), data from column B
    r = start_row
    header_row = r + 1 if two_level else r

    # Two-level banner: parent labels span above their leaf columns.
    if two_level:
        prev_group = object()
        pos = first_col
        for ci in vis_cols:
            c = result.columns[ci]
            if c.group != prev_group:
                ws.cell(r, pos, disp_top(c))
                prev_group = c.group
            pos += 1
        r += 1

    # Cell-stat legend in the top-left corner (column A), like the UI.
    if cell_stats:
        corner = ws.cell(header_row, 1, "\n".join(lbl for _k, lbl in cell_stats))
        corner.alignment = _wrap()
    pos = first_col
    for ci in vis_cols:
        c = result.columns[ci]
        label = disp_col(c)
        if letters_on and sig_on and c.letter in letter_map:
            label = f"{label} ({letter_map[c.letter]})"
        ws.cell(r, pos, label)
        pos += 1
    for _k, lbl in summary_cols:
        ws.cell(r, pos, lbl)
        pos += 1
    r += 1

    summary_start = first_col + len(vis_cols)
    for ri in vis_rows:
        ws.cell(r, 1, disp_row(result.row_labels[ri]))
        pos = first_col
        for ci in vis_cols:
            cell = ws.cell(r, pos)
            if multi_stat:
                # Stack the statistics within the cell, matching the UI.
                lines = []
                for key, _lbl in cell_stats:
                    s = stat_text(ri, ci, key)
                    if sig_on and key == attach_stat:
                        m = marks(ri, ci)
                        if m:
                            s = f"{s} {m}".strip()
                    lines.append(s)
                cell.value = "\n".join(lines)
                cell.alignment = _wrap()
            elif cell_stats:
                key = cell_stats[0][0]
                value = stat_value(ri, ci, key)
                mark = marks(ri, ci) if sig_on else ""
                if value is None:
                    cell.value = mark or ""
                elif key == "count":
                    cell.value = f"{round(value)} {mark}" if mark else round(value)
                elif key == "correlation":
                    cell.value = round(value, 2)
                    cell.number_format = "0.00"
                elif mark:
                    cell.value = f"{value:.1f}% {mark}"
                else:
                    cell.value = round(value, 1)
                    cell.number_format = '0.0"%"'
            pos += 1
        spos = summary_start
        for sk, _lbl in summary_cols:
            val = summary_col_value(sk, ri)
            scell = ws.cell(r, spos)
            if val is None:
                scell.value = ""
            elif sk in NUMERIC_SUMMARY_COL:
                scell.value = round(val, 2)
            else:
                scell.value = round(val)
            spos += 1
        r += 1

    for key, label in summary_rows:
        ws.cell(r, 1, label)
        pos = first_col
        for ci in vis_cols:
            value = summary_value(key, ci)
            cell = ws.cell(r, pos)
            if value is None:
                cell.value = ""
            elif key in NUMERIC_SUMMARY:
                cell.value = round(value, 2)
            else:
                cell.value = round(value)
            pos += 1
        r += 1

    ws.cell(r, 1, _caption(meta, spec, result))
    r += 1
    if sig_on:
        ws.cell(r, 1, _legend(arrows_on, letters_on))
        r += 1

    ws.column_dimensions["A"].width = 34
    for i in range(len(vis_cols)):
        ws.column_dimensions[_col_letter(first_col + i)].width = 14
    for j in range(len(summary_cols)):
        ws.column_dimensions[_col_letter(summary_start + j)].width = 12
    return r


def _wrap():
    from openpyxl.styles import Alignment

    return Alignment(wrap_text=True, vertical="top")


def _caption(meta: DatasetMeta, spec: SavedCrosstabSpec, result: CrosstabResponse) -> str:
    total = round(result.total_base)
    if not result.weighted:
        text = f"Unweighted, Total sample = {total}"
    else:
        label = spec.weight or ""
        if spec.weight:
            var = next((v for v in meta.variables if v.name == spec.weight), None)
            label = var.label if var else spec.weight
        text = f"Weighted \u2013 {label}, Total sample = {total}"
        if result.total_eff_base is not None:
            eff = round(result.total_eff_base)
            efficiency = (
                result.total_eff_base / result.total_base * 100.0
                if result.total_base
                else 0.0
            )
            text += (
                f", Effective sample = {eff}, Weighting efficiency = {efficiency:.1f}%"
            )
    if spec.filter_id:
        filt = next((f for f in meta.filters if f.id == spec.filter_id), None)
        if filt is not None:
            text += f", Filter: {filt.name}"
    return text


def _legend(arrows_on: bool, letters_on: bool) -> str:
    parts = []
    if arrows_on:
        parts.append("\u25b2/\u25bc = higher/lower than the rest of the sample")
    if letters_on:
        parts.append("letters = columns this cell is significantly higher than")
    return "Significance at 95%: " + "; ".join(parts) + "."


def _col_letter(idx: int) -> str:
    from openpyxl.utils import get_column_letter

    return get_column_letter(idx)
