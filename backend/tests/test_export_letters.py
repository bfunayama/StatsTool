import io
import unittest

import pandas as pd
from openpyxl import load_workbook

from app import export
from app.models import (
    CrosstabDisplay,
    CrosstabRowSpec,
    DatasetMeta,
    ExportSheet,
    ExportTable,
    SavedCrosstabSpec,
    Variable,
)


class ExportLetterTests(unittest.TestCase):
    def test_hidden_columns_leave_no_letter_gaps(self):
        # X is mostly "yes", Y mostly "no", Z in between; Y is hidden.
        answers = {"X": (27, 3), "Y": (3, 27), "Z": (15, 15)}
        rows = [
            (col, ans)
            for col, (yes, no) in answers.items()
            for ans in ["yes"] * yes + ["no"] * no
        ]
        df = pd.DataFrame(rows, columns=["col", "ans"])
        meta = DatasetMeta(
            id="t", source_filename="t.csv", n_rows=len(df), n_cols=2,
            variables=[Variable(name=n, label=n, type="categorical") for n in ("col", "ans")],
        )
        spec = SavedCrosstabSpec(
            row=CrosstabRowSpec(kind="variable", ref="ans"),
            column="col",
            column_hidden=["Y"],
            display=CrosstabDisplay(cell_stats=["col_pct"], significance=["letters"]),
        )
        data = export.build_workbook(
            meta, df, [ExportSheet(name="S", tables=[ExportTable(name="T", spec=spec)])]
        )
        ws = load_workbook(io.BytesIO(data)).active
        values = [[c.value for c in row] for row in ws.iter_rows()]
        header = next(r for r in values if "X (A)" in r)
        self.assertEqual([v for v in header if v and "(" in str(v)], ["X (A)", "Z (B)"])
        yes_row = next(r for r in values if r[0] == "yes")
        # X beats hidden Y and Z; only Z (now "B") is reported.
        self.assertIn("B", str(yes_row[1]))
        self.assertNotIn("C", str(yes_row[1]))


if __name__ == "__main__":
    unittest.main()
