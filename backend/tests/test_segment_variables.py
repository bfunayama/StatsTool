import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import pandas as pd

from app import compute, crosstab, storage
from app.models import (
    Condition,
    CrosstabRequest,
    CrosstabRowSpec,
    DatasetMeta,
    Filter,
    SegmentRecode,
    ValueAttribute,
    Variable,
)


def _segment_var(assignments):
    return Variable(
        name="seg",
        label="Segment",
        type="categorical",
        recode=SegmentRecode(k=2, assignments=assignments),
        values=[
            ValueAttribute(source_value="1", value=1, label="Class 1"),
            ValueAttribute(source_value="2", value=2, label="Class 2"),
        ],
    )


class SegmentVariableTests(unittest.TestCase):
    def setUp(self):
        self.df = pd.DataFrame(
            {"group": ["A", "B", "A", "B", "A", "B"], "q": ["Y", "N", "Y", "Y", "N", "Y"]}
        )
        self.df.attrs[compute.FULL_ROWS_ATTR] = len(self.df)
        self.seg = _segment_var([1, 2, 2, None, 1, 2])
        self.meta = DatasetMeta(
            id="test",
            source_filename="test.csv",
            n_rows=6,
            n_cols=2,
            variables=[
                Variable(name="group", label="group", type="categorical"),
                Variable(name="q", label="q", type="categorical"),
                self.seg,
            ],
            filters=[
                Filter(
                    id="a",
                    name="A",
                    conditions=[Condition(variable="group", operator="in", values=["A"])],
                )
            ],
        )
        self.index = compute.build_index(self.meta.variables)

    def series(self, df):
        return compute.compute_display_series(df, self.index, self.seg)

    def test_full_frame(self):
        self.assertEqual(
            self.series(self.df).tolist(),
            ["Class 1", "Class 2", "Class 2", pd.NA, "Class 1", "Class 2"],
        )

    def test_filtered_frame_keeps_classes_aligned_by_row(self):
        subset = self.df[self.df["group"] == "A"]
        result = self.series(subset)
        self.assertEqual(list(result.index), [0, 2, 4])
        self.assertEqual(result.tolist(), ["Class 1", "Class 2", "Class 1"])

    def test_head_preview_keeps_classes(self):
        self.assertEqual(self.series(self.df.head(2)).tolist(), ["Class 1", "Class 2"])

    def test_stale_assignments_show_as_missing(self):
        seg = _segment_var([1, 2, 1])
        index = {**self.index, "seg": seg}
        subset = self.df[self.df["group"] == "A"]
        for frame in (self.df, subset):
            result = compute.compute_display_series(frame, index, seg)
            self.assertTrue(result.isna().all())

    def test_filtered_crosstab_uses_segment(self):
        result = crosstab.compute_crosstab(
            self.df,
            self.meta,
            CrosstabRequest(row=CrosstabRowSpec(kind="variable", ref="seg"), filter_id="a"),
        )
        counts = {
            label: result.cells[i][0].count for i, label in enumerate(result.row_labels)
        }
        self.assertEqual(counts, {"Class 1": 2, "Class 2": 1})
        self.assertEqual(result.total_base, 3)

    def test_load_data_frame_records_full_row_count(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "data.parquet"
            self.df.to_parquet(path, index=False)
            with patch.object(storage, "_data_path", return_value=path):
                loaded = storage.load_data_frame("x")
        self.assertEqual(loaded.attrs[compute.FULL_ROWS_ATTR], 6)
        self.assertEqual(loaded[loaded["group"] == "B"].attrs[compute.FULL_ROWS_ATTR], 6)


if __name__ == "__main__":
    unittest.main()
